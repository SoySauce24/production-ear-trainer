// Checks the Cloudflare Access token verification in the Worker with a locally made key pair
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const src = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
const tmp = new URL('./.worker-under-test.mjs', import.meta.url);
await writeFile(tmp, src);
const { checkAccess } = await import(tmp.href);

const team = 'example.cloudflareaccess.com', aud = 'test-aud-123';
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
globalThis.fetch = async (url) => {
  assert.equal(String(url), `https://${team}/cdn-cgi/access/certs`);
  return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'content-type': 'application/json' } });
};
const b64u = (buf) => Buffer.from(buf).toString('base64url');
async function token(payload, kid = 'k1', key = kp.privateKey) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })), p = b64u(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64u(sig)}`;
}
const now = Math.floor(Date.now() / 1000);
const good = { aud: [aud], email: 'me@example.com', exp: now + 600, iat: now, iss: `https://${team}` };
const env = { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud, ALLOWED_EMAILS: '' };
const req = (t, cookie) => new Request('https://x.workers.dev/api/library', { headers: t ? { 'cf-access-jwt-assertion': t } : cookie ? { cookie } : {} });

test('locked when Access is not configured', async () => {
  const r = await checkAccess(req(), {});
  assert.equal(r.ok, false); assert.equal(r.status, 503);
});
test('rejects a request with no token', async () => {
  const r = await checkAccess(req(), env);
  assert.equal(r.ok, false); assert.equal(r.status, 401);
});
test('accepts a valid token (header or cookie)', async () => {
  const t = await token(good);
  assert.deepEqual(await checkAccess(req(t), env), { ok: true, email: 'me@example.com', mode: 'access' });
  assert.equal((await checkAccess(req(null, `a=1; CF_Authorization=${t}`), env)).ok, true);
});
test('rejects wrong audience, expired, bad signature, and unknown key', async () => {
  assert.equal((await checkAccess(req(await token({ ...good, aud: ['other'] })), env)).ok, false);
  assert.equal((await checkAccess(req(await token({ ...good, exp: now - 10 })), env)).ok, false);
  const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
  assert.equal((await checkAccess(req(await token(good, 'k1', other.privateKey)), env)).ok, false);
  assert.equal((await checkAccess(req(await token(good, 'nope')), env)).ok, false);
  const t = await token(good); const [h, p, s] = t.split('.');
  const tampered = b64u(JSON.stringify({ ...good, email: 'evil@example.com' }));
  assert.equal((await checkAccess(req(`${h}.${tampered}.${s}`), env)).ok, false);
});
test('optional email allow-list', async () => {
  const t = await token(good);
  assert.equal((await checkAccess(req(t), { ...env, ALLOWED_EMAILS: 'someone@else.com' })).status, 403);
  assert.equal((await checkAccess(req(t), { ...env, ALLOWED_EMAILS: 'Me@Example.com, x@y.z' })).ok, true);
});
test('dev bypass only with DEV_NO_AUTH=true', async () => {
  assert.equal((await checkAccess(req(), { DEV_NO_AUTH: 'true' })).ok, true);
  assert.equal((await checkAccess(req(), { DEV_NO_AUTH: 'false' })).ok, false);
});
