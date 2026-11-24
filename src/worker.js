// Ear Trainer: serves the app (static assets) and a small private API for the
// audio library.
//
// Storage (pick one in wrangler.jsonc):
//   AUDIO_KV  Workers KV namespace, included in the free Workers plan (no card). 1 GB total.
//   AUDIO     R2 bucket (10 GB free, but turning R2 on asks for a card).
//
// Sign-in (the API refuses everything until one is set up):
//   APP_PASSWORD                     a secret you set in the dashboard (free, no card)
//   ACCESS_TEAM_DOMAIN + ACCESS_AUD  Cloudflare Access (Zero Trust asks for a card)

const MAX_MANIFEST = 20 * 1024 * 1024;
const KV_PART = 5 * 1024 * 1024;         // KV values can be up to 25 MiB; small parts keep range reads light
const KV_LIMIT = 1024 * 1024 * 1024;     // free plan KV storage
const R2_PART = 50 * 1024 * 1024;        // Workers cap request bodies at 100 MB
const SESSION_DAYS = 180;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const path = url.pathname.slice('/api/'.length);

    if (path === 'login' && request.method === 'POST') return login(request, env);
    if (path === 'logout' && request.method === 'POST') return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json', 'set-cookie': sessionCookie('', 0) } });

    const auth = await checkAccess(request, env);
    if (!auth.ok) return json({ error: auth.error, login: !!auth.login }, auth.status);

    try {
      const store = storageFor(env);
      if (!store) return json({ error: 'No storage is configured. Add a KV namespace (AUDIO_KV) or an R2 bucket (AUDIO) in wrangler.jsonc.' }, 503);
      return await handleApi(request, store, url, path, auth);
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 500);
    }
  },
};

async function handleApi(request, store, url, path, auth) {
  const m = request.method;
  const info = { 'x-auth': auth.mode || '', 'x-storage': store.kind, 'x-part-size': String(store.partSize), 'x-storage-limit': String(store.limit || 0) };

  if (path === 'health') return json({ ok: true, user: auth.email || null, storage: store.kind, partSize: store.partSize, limit: store.limit }, 200, info);

  if (path === 'library') {
    if (m === 'GET') {
      const text = await store.getText('library.json');
      return new Response(text || JSON.stringify({ version: 1, items: [] }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...info } });
    }
    if (m === 'PUT') {
      const text = await request.text();
      if (text.length > MAX_MANIFEST) return json({ error: 'Library file too large' }, 413);
      // A light check only: parsing a big library would eat the free plan's 10 ms CPU budget
      if (!/^\s*\{/.test(text) || !/"items"\s*:\s*\[/.test(text) || !/\}\s*$/.test(text)) return json({ error: 'Expected { "items": [...] }' }, 400);
      await store.putText('library.json', text);
      return json({ ok: true }, 200, info);
    }
    return json({ error: 'Method not allowed' }, 405);
  }

  if (path.startsWith('audio/')) {
    // URL is /api/audio/<key>, and every key itself starts with "audio/"
    const key = safeKey(decodeURIComponent(path.slice('audio/'.length)));
    if (!key) return json({ error: 'Bad key' }, 400);
    if (m === 'GET' || m === 'HEAD') return store.serve(request, key);
    if (m === 'PUT') {
      const len = +(request.headers.get('content-length') || 0);
      if (len > store.partSize) return json({ error: `Send files over ${store.partSize} bytes in parts` }, 413);
      await store.put(key, request.body, request.headers.get('content-type'));
      return json({ ok: true, key });
    }
    if (m === 'DELETE') { await store.del(key); return json({ ok: true }); }
    return json({ error: 'Method not allowed' }, 405);
  }

  if (path.startsWith('mpu/')) {
    const key = safeKey(url.searchParams.get('key') || '');
    if (!key) return json({ error: 'Bad key' }, 400);
    const action = path.slice(4);
    if (action === 'create' && m === 'POST') return json(await store.mpuCreate(key, request.headers.get('x-content-type')));
    const uploadId = url.searchParams.get('uploadId');
    if (!uploadId) return json({ error: 'Missing uploadId' }, 400);
    if (action === 'part' && m === 'PUT') {
      const n = parseInt(url.searchParams.get('part') || '', 10);
      if (!(n >= 1 && n <= 10000)) return json({ error: 'Bad part number' }, 400);
      return json(await store.mpuPart(key, uploadId, n, request.body));
    }
    if (action === 'complete' && m === 'POST') {
      const { parts } = await request.json();
      return json(await store.mpuComplete(key, uploadId, parts));
    }
    if (action === 'abort' && m === 'DELETE') { await store.mpuAbort(key, uploadId); return json({ ok: true }); }
    return json({ error: 'Not found' }, 404);
  }

  return json({ error: 'Not found' }, 404);
}

/* ---------------- storage backends ---------------- */
function storageFor(env) {
  if (env.AUDIO_KV) return kvStore(env.AUDIO_KV);
  if (env.AUDIO) return r2Store(env.AUDIO);
  return null;
}

function mimeFor(key) {
  const ext = (key.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
  return { wav: 'audio/wav', wave: 'audio/wav', aif: 'audio/aiff', aiff: 'audio/aiff', flac: 'audio/flac', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', opus: 'audio/ogg' }[ext.toLowerCase()] || 'application/octet-stream';
}

// Parse a single "bytes=" range against a known size. Returns null for no/invalid range.
function parseRange(header, size) {
  const mm = /^bytes=(\d*)-(\d*)$/.exec((header || '').trim());
  if (!mm || (mm[1] === '' && mm[2] === '')) return null;
  let start, end;
  if (mm[1] === '') { const n = Math.min(+mm[2], size); start = size - n; end = size - 1; }
  else { start = +mm[1]; end = mm[2] === '' ? size - 1 : Math.min(+mm[2], size - 1); }
  if (start > end || start >= size) return { unsatisfiable: true };
  return { start, end };
}

const audioHeaders = (key, extra = {}) => new Headers({
  'content-type': mimeFor(key), 'accept-ranges': 'bytes',
  // keys are unique per upload, so the browser may keep them; "private" keeps them out of shared caches
  'cache-control': 'private, max-age=31536000, immutable', ...extra,
});

function kvStore(kv) {
  const metaKey = (k) => 'm:' + k, chunkKey = (k, i) => `c:${k}:${i}`;
  const getChunk = (k, i) => kv.get(chunkKey(k, i), { type: 'arrayBuffer', cacheTtl: 86400 });
  async function readSpan(key, meta, start, end) {
    const i0 = Math.floor(start / meta.partSize), i1 = Math.floor(end / meta.partSize);
    const bufs = await Promise.all(Array.from({ length: i1 - i0 + 1 }, (_, j) => getChunk(key, i0 + j)));
    if (bufs.some(b => !b)) throw new Error('Part of this file is missing from storage');
    const out = new Uint8Array(end - start + 1);
    let pos = 0;
    for (let j = 0; j < bufs.length; j++) {
      const base = (i0 + j) * meta.partSize, b = new Uint8Array(bufs[j]);
      const s = Math.max(start - base, 0), e = Math.min(end - base + 1, b.length);
      out.set(b.subarray(s, e), pos); pos += e - s;
    }
    return out;
  }
  async function deleteChunks(key, count) {
    for (let i = 0; i < count; i += 20) await Promise.all(Array.from({ length: Math.min(20, count - i) }, (_, j) => kv.delete(chunkKey(key, i + j))));
  }
  return {
    kind: 'kv', partSize: KV_PART, limit: KV_LIMIT,
    getText: (k) => kv.get(k, { type: 'text' }),
    putText: (k, t) => kv.put(k, t),
    async serve(request, key) {
      const meta = await kv.get(metaKey(key), { type: 'json', cacheTtl: 3600 });
      if (!meta) return json({ error: 'Not found' }, 404);
      const r = parseRange(request.headers.get('range'), meta.size);
      if (r && r.unsatisfiable) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${meta.size}` } });
      if (r) {
        const body = request.method === 'HEAD' ? null : await readSpan(key, meta, r.start, r.end);
        return new Response(body, { status: 206, headers: audioHeaders(key, { 'content-range': `bytes ${r.start}-${r.end}/${meta.size}`, 'content-length': String(r.end - r.start + 1) }) });
      }
      const headers = audioHeaders(key, { 'content-length': String(meta.size) });
      if (request.method === 'HEAD') return new Response(null, { headers });
      const n = meta.parts;
      let i = 0;
      const stream = new ReadableStream({
        async pull(ctl) {
          if (i >= n) { ctl.close(); return; }
          const b = await getChunk(key, i++);
          if (!b) { ctl.error(new Error('missing part')); return; }
          ctl.enqueue(new Uint8Array(b));
        },
      });
      return new Response(stream, { headers });
    },
    async put(key, body) {
      const buf = await new Response(body).arrayBuffer();
      if (buf.byteLength > KV_PART) throw new Error('Too large for a single request');
      await kv.put(chunkKey(key, 0), buf);
      await kv.put(metaKey(key), JSON.stringify({ size: buf.byteLength, partSize: KV_PART, parts: 1 }));
    },
    async del(key) {
      const meta = await kv.get(metaKey(key), { type: 'json' });
      await deleteChunks(key, meta ? meta.parts : 1);
      await kv.delete(metaKey(key));
    },
    async mpuCreate(key) { return { key, uploadId: crypto.randomUUID() }; },
    async mpuPart(key, uploadId, n, body) {
      const buf = await new Response(body).arrayBuffer();
      if (buf.byteLength > KV_PART) throw new Error(`Parts must be at most ${KV_PART} bytes`);
      await kv.put(chunkKey(key, n - 1), buf);
      // the "etag" carries the part's size so complete() can check the layout
      return { partNumber: n, etag: `kv-${buf.byteLength}` };
    },
    async mpuComplete(key, uploadId, parts) {
      const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
      const sizes = sorted.map(p => parseInt(String(p.etag).replace(/^kv-/, ''), 10));
      if (sorted.some((p, i) => p.partNumber !== i + 1) || sizes.some((s, i) => !(s > 0) || (i < sizes.length - 1 && s !== KV_PART))) throw new Error('Parts are missing or the wrong size');
      const size = sizes.reduce((a, b) => a + b, 0);
      await kv.put(metaKey(key), JSON.stringify({ size, partSize: KV_PART, parts: sorted.length }));
      return { ok: true, key, size };
    },
    async mpuAbort(key) {
      // remove whatever parts made it in
      const list = await kv.list({ prefix: `c:${key}:` });
      await Promise.all(list.keys.map(k => kv.delete(k.name)));
    },
  };
}

function r2Store(bucket) {
  return {
    kind: 'r2', partSize: R2_PART, limit: 0,
    async getText(k) { const o = await bucket.get(k); return o ? o.text() : null; },
    async putText(k, t) {
      const prev = await bucket.get(k);
      if (prev) await bucket.put(k.replace(/\.json$/, '.prev.json'), await prev.text(), { httpMetadata: { contentType: 'application/json' } });
      await bucket.put(k, t, { httpMetadata: { contentType: 'application/json' } });
    },
    async serve(request, key) {
      const obj = await bucket.get(key, { range: request.headers, onlyIf: request.headers });
      if (!obj) return json({ error: 'Not found' }, 404);
      const headers = audioHeaders(key);
      obj.writeHttpMetadata(headers);
      headers.set('etag', obj.httpEtag);
      if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers });
      let status = 200;
      if (obj.range && request.headers.has('range')) {
        let offset, length;
        if ('suffix' in obj.range && obj.range.suffix != null) { length = Math.min(obj.range.suffix, obj.size); offset = obj.size - length; }
        else { offset = obj.range.offset || 0; length = obj.range.length != null ? obj.range.length : obj.size - offset; }
        headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
        headers.set('content-length', String(length));
        status = 206;
      } else headers.set('content-length', String(obj.size));
      return new Response(request.method === 'HEAD' ? null : obj.body, { status, headers });
    },
    async put(key, body, ct) { await bucket.put(key, body, { httpMetadata: { contentType: ct || mimeFor(key) } }); },
    async del(key) { await bucket.delete(key); },
    async mpuCreate(key, ct) { const up = await bucket.createMultipartUpload(key, { httpMetadata: { contentType: ct || mimeFor(key) } }); return { key: up.key, uploadId: up.uploadId }; },
    async mpuPart(key, uploadId, n, body) { const p = await bucket.resumeMultipartUpload(key, uploadId).uploadPart(n, body); return { partNumber: p.partNumber, etag: p.etag }; },
    async mpuComplete(key, uploadId, parts) { const o = await bucket.resumeMultipartUpload(key, uploadId).complete(parts); return { ok: true, key: o.key, size: o.size }; },
    async mpuAbort(key, uploadId) { await bucket.resumeMultipartUpload(key, uploadId).abort(); },
  };
}

function safeKey(k) {
  if (!k.startsWith('audio/') || k.includes('..') || k.length > 400 || /[\u0000-\u001f]/.test(k)) return null;
  return k;
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
}

/* ---------------- sign-in ---------------- */
export async function checkAccess(request, env) {
  if (env.DEV_NO_AUTH === 'true') return { ok: true, email: 'local-dev', mode: 'dev' };
  const team = (env.ACCESS_TEAM_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (team && env.ACCESS_AUD) return checkCloudflareAccess(request, env, team);
  if (env.APP_PASSWORD) {
    if (env.APP_PASSWORD.length < 12) return { ok: false, status: 503, error: 'APP_PASSWORD must be at least 12 characters. Cloud storage stays locked until it is.' };
    const ok = await validSession(readCookie(request, 'et_session'), env.APP_PASSWORD);
    return ok ? { ok: true, email: null, mode: 'password' } : { ok: false, status: 401, login: true, error: 'Sign in with your password.' };
  }
  return { ok: false, status: 503, error: 'Cloud storage is locked until you set a password (APP_PASSWORD secret) or Cloudflare Access. See the README.' };
}

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)));
}
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
async function validSession(cookie, secret) {
  if (!cookie) return false;
  const [exp, sig] = cookie.split('.');
  if (!exp || !sig || !(+exp > Date.now() / 1000)) return false;
  try { return sameBytes(await hmac(secret, 'et1.' + exp), b64urlToBytes(sig)); } catch { return false; }
}
function sessionCookie(value, maxAge) {
  return `et_session=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}
async function login(request, env) {
  if (!env.APP_PASSWORD || env.APP_PASSWORD.length < 12) return json({ error: 'Password sign-in is not set up on this site.' }, 503);
  let pw = '';
  try { pw = String((await request.json()).password || ''); } catch { }
  // compare digests so the time taken doesn't depend on where the strings differ
  const ok = sameBytes(await hmac('et-login', pw), await hmac('et-login', env.APP_PASSWORD));
  if (!ok) { await new Promise(r => setTimeout(r, 800)); return json({ error: 'Wrong password' }, 401); }
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const sig = bytesToB64url(await hmac(env.APP_PASSWORD, 'et1.' + exp));
  return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json', 'set-cookie': sessionCookie(`${exp}.${sig}`, SESSION_DAYS * 86400) } });
}

async function checkCloudflareAccess(request, env, team) {
  const token = request.headers.get('cf-access-jwt-assertion') || readCookie(request, 'CF_Authorization');
  if (!token) return { ok: false, status: 401, error: 'Not signed in through Cloudflare Access.' };
  try {
    const payload = await verifyAccessJwt(token, team, env.ACCESS_AUD);
    if (env.ALLOWED_EMAILS) {
      const allowed = env.ALLOWED_EMAILS.toLowerCase().split(/[\s,]+/).filter(Boolean);
      if (!allowed.includes(String(payload.email || '').toLowerCase())) return { ok: false, status: 403, error: 'This account is not allowed.' };
    }
    return { ok: true, email: payload.email, mode: 'access' };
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
function bytesToB64url(bytes) {
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlToText(s) { return new TextDecoder().decode(b64urlToBytes(s)); }
function readCookie(request, name) {
  const c = request.headers.get('cookie') || '';
  for (const part of c.split(/;\s*/)) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1)); }
  return null;
}
