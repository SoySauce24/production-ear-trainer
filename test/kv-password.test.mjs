// Password sign-in and the KV storage backend, run against in-memory fakes
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const src = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
const tmp = new URL('./.worker-under-test-2.mjs', import.meta.url);
await writeFile(tmp, src);
const worker = (await import(tmp.href)).default;

function fakeKV() {
  const m = new Map();
  return {
    m,
    async get(k, o) { const v = m.get(k); if (v === undefined) return null; const t = typeof o === 'string' ? o : o && o.type; if (t === 'arrayBuffer') return v.slice(0); if (t === 'json') return JSON.parse(new TextDecoder().decode(v)); return new TextDecoder().decode(v); },
    async put(k, v) { m.set(k, typeof v === 'string' ? new TextEncoder().encode(v).buffer : v instanceof ArrayBuffer ? v.slice(0) : new Uint8Array(await new Response(v).arrayBuffer()).buffer); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })) }; },
  };
}
const PW = 'correct horse battery';
const mkEnv = (extra = {}) => ({ APP_PASSWORD: PW, AUDIO_KV: fakeKV(), ASSETS: { fetch: () => new Response('app') }, ...extra });
const call = (env, path, init = {}) => worker.fetch(new Request('https://et.example.workers.dev/api/' + path, init), env);

async function signIn(env) {
  const r = await call(env, 'login', { method: 'POST', body: JSON.stringify({ password: PW }), headers: { 'content-type': 'application/json' } });
  assert.equal(r.status, 200);
  const c = r.headers.get('set-cookie');
  assert.match(c, /HttpOnly/); assert.match(c, /Secure/);
  return c.split(';')[0];
}

test('nothing configured: locked', async () => {
  const r = await call({ ASSETS: {}, AUDIO_KV: fakeKV() }, 'library');
  assert.equal(r.status, 503);
});
test('short password is refused', async () => {
  const r = await call(mkEnv({ APP_PASSWORD: 'short' }), 'library');
  assert.equal(r.status, 503);
});
test('needs sign-in, wrong password fails, right one works', async () => {
  const env = mkEnv();
  const r0 = await call(env, 'library');
  assert.equal(r0.status, 401); assert.equal((await r0.json()).login, true);
  const bad = await call(env, 'login', { method: 'POST', body: JSON.stringify({ password: 'nope nope nope' }) });
  assert.equal(bad.status, 401);
  const cookie = await signIn(env);
  const r1 = await call(env, 'library', { headers: { cookie } });
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('x-auth'), 'password');
  assert.equal(r1.headers.get('x-storage'), 'kv');
  assert.deepEqual(await r1.json(), { version: 1, items: [] });
});
test('tampered, expired, or old-password cookies are rejected', async () => {
  const env = mkEnv();
  const cookie = await signIn(env);
  const [name, val] = cookie.split('=');
  const [exp, sig] = val.split('.');
  assert.equal((await call(env, 'library', { headers: { cookie: `${name}=${+exp + 1}.${sig}` } })).status, 401);
  assert.equal((await call(env, 'library', { headers: { cookie: `${name}=1.${sig}` } })).status, 401);
  assert.equal((await call({ ...env, APP_PASSWORD: 'a different long password' }, 'library', { headers: { cookie } })).status, 401);
});
test('KV storage: upload in parts, range reads across parts, full read, delete', async () => {
  const env = mkEnv();
  const cookie = await signIn(env);
  const P = 5 * 1024 * 1024, size = 2 * P + 123457;
  const data = new Uint8Array(size); for (let i = 0; i < size; i++) data[i] = (i * 31 + (i >> 9)) & 255;
  const key = 'audio/sess/c-1-kick.wav', k = encodeURIComponent(key);
  const c = await (await call(env, 'mpu/create?key=' + k, { method: 'POST', headers: { cookie } })).json();
  const parts = [];
  for (let i = 0; i * P < size; i++) {
    const r = await call(env, `mpu/part?key=${k}&uploadId=${c.uploadId}&part=${i + 1}`, { method: 'PUT', headers: { cookie }, body: data.slice(i * P, Math.min(size, (i + 1) * P)) });
    assert.equal(r.status, 200); parts.push(await r.json());
  }
  const done = await call(env, `mpu/complete?key=${k}&uploadId=${c.uploadId}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ parts }) });
  assert.equal((await done.json()).size, size);
  const read = async (range) => { const r = await call(env, 'audio/' + key, { headers: { cookie, range } }); return [r.status, new Uint8Array(await r.arrayBuffer()), r.headers.get('content-range')]; };
  for (const [a, b] of [[0, 99], [P - 10, P + 10], [P - 1, 2 * P + 5], [size - 50, size - 1], [123, 123]]) {
    const [st, got, cr] = await read(`bytes=${a}-${b}`);
    assert.equal(st, 206); assert.equal(cr, `bytes ${a}-${b}/${size}`);
    assert.deepEqual(got, data.slice(a, b + 1));
  }
  const [st2, tail] = await read('bytes=-1000');
  assert.equal(st2, 206); assert.deepEqual(tail, data.slice(size - 1000));
  const [st3, open] = await read(`bytes=${size - 7}-`);
  assert.equal(st3, 206); assert.deepEqual(open, data.slice(size - 7));
  assert.equal((await read(`bytes=${size + 5}-`))[0], 416);
  const full = await call(env, 'audio/' + key, { headers: { cookie } });
  assert.equal(full.status, 200); assert.equal(full.headers.get('content-type'), 'audio/wav');
  assert.deepEqual(new Uint8Array(await full.arrayBuffer()), data);
  // wrong-size parts are refused
  const bad = await call(env, `mpu/complete?key=${k}&uploadId=x`, { method: 'POST', headers: { cookie }, body: JSON.stringify({ parts: [{ partNumber: 1, etag: 'kv-10' }, { partNumber: 2, etag: 'kv-10' }] }) });
  assert.equal(bad.status, 500);
  await call(env, 'audio/' + key, { method: 'DELETE', headers: { cookie } });
  assert.equal([...env.AUDIO_KV.m.keys()].filter(x => x.includes(key)).length, 0);
  assert.equal((await call(env, 'audio/' + key, { headers: { cookie } })).status, 404);
});
test('small single upload and library save', async () => {
  const env = mkEnv();
  const cookie = await signIn(env);
  const r = await call(env, 'audio/audio/s/x.wav', { method: 'PUT', headers: { cookie, 'content-length': '5' }, body: new Uint8Array([1, 2, 3, 4, 5]) });
  assert.equal(r.status, 200);
  const g = await call(env, 'audio/audio/s/x.wav', { headers: { cookie, range: 'bytes=1-3' } });
  assert.deepEqual([...new Uint8Array(await g.arrayBuffer())], [2, 3, 4]);
  assert.equal((await call(env, 'library', { method: 'PUT', headers: { cookie }, body: JSON.stringify({ items: [{ id: 'a' }] }) })).status, 200);
  assert.equal((await (await call(env, 'library', { headers: { cookie } })).json()).items[0].id, 'a');
  assert.equal((await call(env, 'audio/' + encodeURIComponent('audio/../x'), { headers: { cookie } })).status, 400);
  assert.equal((await call(env, 'library', { method: 'PUT', headers: { cookie }, body: 'not json' })).status, 400);
});
