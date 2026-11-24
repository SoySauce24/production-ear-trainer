// Ear Trainer: serves the app (static assets) and a small private API for the
// audio library, which lives in an R2 bucket. Every /api request must carry a
// valid Cloudflare Access token, so only people the Access policy admits
// (just you) can read or upload audio.

const MAX_MANIFEST = 20 * 1024 * 1024;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    const auth = await checkAccess(request, env);
    if (!auth.ok) return json({ error: auth.error }, auth.status);

    try {
      return await handleApi(request, env, url, auth);
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 500);
    }
  },
};

async function handleApi(request, env, url, auth) {
  const path = url.pathname.slice('/api/'.length);
  const m = request.method;

  if (path === 'health') return json({ ok: true, user: auth.email || null });

  if (path === 'library') {
    if (m === 'GET') {
      const obj = await env.AUDIO.get('library.json');
      if (!obj) return json({ version: 1, items: [] });
      return new Response(obj.body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    if (m === 'PUT') {
      const text = await request.text();
      if (text.length > MAX_MANIFEST) return json({ error: 'Library file too large' }, 413);
      let data;
      try { data = JSON.parse(text); } catch { return json({ error: 'Invalid JSON' }, 400); }
      if (!data || !Array.isArray(data.items)) return json({ error: 'Expected { items: [...] }' }, 400);
      // keep the previous version as a one-step undo
      const prev = await env.AUDIO.get('library.json');
      if (prev) await env.AUDIO.put('library.prev.json', await prev.text(), { httpMetadata: { contentType: 'application/json' } });
      await env.AUDIO.put('library.json', text, { httpMetadata: { contentType: 'application/json' } });
      return json({ ok: true, count: data.items.length });
    }
    return json({ error: 'Method not allowed' }, 405);
  }

  if (path.startsWith('audio/')) {
    // URL is /api/audio/<key>, and every key itself starts with "audio/"
    const key = safeKey(decodeURIComponent(path.slice('audio/'.length)));
    if (!key) return json({ error: 'Bad key' }, 400);
    if (m === 'GET' || m === 'HEAD') return getObject(request, env, key);
    if (m === 'PUT') {
      await env.AUDIO.put(key, request.body, { httpMetadata: { contentType: request.headers.get('content-type') || 'application/octet-stream' } });
      return json({ ok: true, key });
    }
    if (m === 'DELETE') { await env.AUDIO.delete(key); return json({ ok: true }); }
    return json({ error: 'Method not allowed' }, 405);
  }

  if (path.startsWith('mpu/')) {
    const key = safeKey(url.searchParams.get('key') || '');
    if (!key) return json({ error: 'Bad key' }, 400);
    const action = path.slice(4);
    if (action === 'create' && m === 'POST') {
      const up = await env.AUDIO.createMultipartUpload(key, { httpMetadata: { contentType: request.headers.get('x-content-type') || 'application/octet-stream' } });
      return json({ key: up.key, uploadId: up.uploadId });
    }
    const uploadId = url.searchParams.get('uploadId');
    if (!uploadId) return json({ error: 'Missing uploadId' }, 400);
    const up = env.AUDIO.resumeMultipartUpload(key, uploadId);
    if (action === 'part' && m === 'PUT') {
      const n = parseInt(url.searchParams.get('part') || '', 10);
      if (!(n >= 1 && n <= 10000)) return json({ error: 'Bad part number' }, 400);
      const part = await up.uploadPart(n, request.body);
      return json({ partNumber: part.partNumber, etag: part.etag });
    }
    if (action === 'complete' && m === 'POST') {
      const { parts } = await request.json();
      const obj = await up.complete(parts);
      return json({ ok: true, key: obj.key, size: obj.size });
    }
    if (action === 'abort' && m === 'DELETE') { await up.abort(); return json({ ok: true }); }
    return json({ error: 'Not found' }, 404);
  }

  return json({ error: 'Not found' }, 404);
}

// Stream an object, honouring Range requests so the app can read a few seconds of a big WAV
async function getObject(request, env, key) {
  const obj = await env.AUDIO.get(key, { range: request.headers, onlyIf: request.headers });
  if (!obj) return json({ error: 'Not found' }, 404);
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('etag', obj.httpEtag);
  headers.set('accept-ranges', 'bytes');
  // keys are unique per upload, so the browser may cache them for good (private: never in shared caches)
  headers.set('cache-control', 'private, max-age=31536000, immutable');
  if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers });
  let status = 200;
  if (obj.range && request.headers.has('range')) {
    let offset, length;
    if ('suffix' in obj.range && obj.range.suffix != null) { length = Math.min(obj.range.suffix, obj.size); offset = obj.size - length; }
    else { offset = obj.range.offset || 0; length = obj.range.length != null ? obj.range.length : obj.size - offset; }
    headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set('content-length', String(length));
    status = 206;
  } else {
    headers.set('content-length', String(obj.size));
  }
  return new Response(request.method === 'HEAD' ? null : obj.body, { status, headers });
}

function safeKey(k) {
  if (!k.startsWith('audio/') || k.includes('..') || k.length > 900 || /[\u0000-\u001f]/.test(k)) return null;
  return k;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

/* ---------------- Cloudflare Access check ---------------- */
export async function checkAccess(request, env) {
  if (env.DEV_NO_AUTH === 'true') return { ok: true, email: 'local-dev' };
  const team = (env.ACCESS_TEAM_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!team || !env.ACCESS_AUD) {
    return { ok: false, status: 503, error: 'Cloud storage is locked until Cloudflare Access is set up (ACCESS_TEAM_DOMAIN and ACCESS_AUD). See the README.' };
  }
  const token = request.headers.get('cf-access-jwt-assertion') || readCookie(request, 'CF_Authorization');
  if (!token) return { ok: false, status: 401, error: 'Not signed in through Cloudflare Access.' };
  try {
    const payload = await verifyAccessJwt(token, team, env.ACCESS_AUD);
    if (env.ALLOWED_EMAILS) {
      const allowed = env.ALLOWED_EMAILS.toLowerCase().split(/[\s,]+/).filter(Boolean);
      if (!allowed.includes(String(payload.email || '').toLowerCase())) return { ok: false, status: 403, error: 'This account is not allowed.' };
    }
    return { ok: true, email: payload.email };
  } catch (e) {
    return { ok: false, status: 403, error: 'Access token rejected: ' + e.message };
  }
}

let keyCache = { team: null, keys: null, at: 0 };
async function accessKeys(team, force) {
  if (!force && keyCache.team === team && keyCache.keys && Date.now() - keyCache.at < 3600_000) return keyCache.keys;
  const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error('could not load Access signing keys');
  const keys = (await r.json()).keys || [];
  keyCache = { team, keys, at: Date.now() };
  return keys;
}

export async function verifyAccessJwt(token, team, aud) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed token');
  const [h, p, s] = parts;
  const header = JSON.parse(b64urlToText(h));
  const payload = JSON.parse(b64urlToText(p));
  if (header.alg !== 'RS256') throw new Error('unexpected algorithm');
  let jwk = (await accessKeys(team)).find(k => k.kid === header.kid);
  if (!jwk) jwk = (await accessKeys(team, true)).find(k => k.kid === header.kid);
  if (!jwk) throw new Error('unknown signing key');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!valid) throw new Error('bad signature');
  const now = Date.now() / 1000;
  if (typeof payload.exp !== 'number' || payload.exp < now) throw new Error('expired');
  if (payload.nbf && payload.nbf > now + 60) throw new Error('not yet valid');
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) throw new Error('wrong audience');
  if (payload.iss && payload.iss !== `https://${team}`) throw new Error('wrong issuer');
  return payload;
}

function b64urlToBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
function b64urlToText(s) { return new TextDecoder().decode(b64urlToBytes(s)); }
function readCookie(request, name) {
  const c = request.headers.get('cookie') || '';
  for (const part of c.split(/;\s*/)) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1)); }
  return null;
}
