import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { latestUrl, sourceRepo, releaseSnapshot, verifiedManifest, loadVerifiedManifest, readGitHub } from './android-release-integrity.mjs';

const hash = 'a'.repeat(64), oldHash = 'b'.repeat(64);
function fixture(changes = {}) {
  const tag = 'v0.1.74', file = 'SpicyChat-QOL-Android-' + tag + '.apk';
  const base = sourceRepo + '/releases/download/' + tag + '/';
  const upstream = { packageName: 'uk.drache.spicychatqol', versionName: '0.1.74', versionCode: 152,
    tag, apkFile: file, apkUrl: base + file, releaseUrl: sourceRepo + '/releases/tag/' + tag, sha256: hash, ...changes };
  const bytes = Buffer.from(JSON.stringify(upstream));
  const release = { id: 123, draft: false, prerelease: false, tag_name: tag, html_url: sourceRepo + '/releases/tag/' + tag,
    published_at: '2026-12-09T01:31:58Z', assets: [
      { id: 1, name: file, state: 'uploaded', size: 60745287, digest: 'sha256:' + hash, browser_download_url: base + file },
      { id: 2, name: 'update.json', state: 'uploaded', size: bytes.length, digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'), browser_download_url: base + 'update.json' }
    ] };
  return { release, bytes, previous: { versionCode: 151, versionName: '0.1.73', tag: 'v0.1.73', sha256: oldHash } };
}
const make = (f, previous = f.previous) => verifiedManifest(releaseSnapshot(f.release), f.bytes, previous);
test('new release and exact repeat', () => {
  const f = fixture(), m = make(f);
  assert.equal(m.versionCode, 152);
  assert.equal(m.sha256, hash);
  assert.deepEqual(make(f, m), m);
});
test('same visible version with higher code', () => {
  const f = fixture();
  assert.equal(make(f, { ...f.previous, tag: 'v0.1.74', versionName: '0.1.74' }).versionCode, 152);
});
test('rotated APK is ignored', () => {
  const f = fixture();
  f.release.assets.unshift({ ...f.release.assets[0], id: 99, name: 'SpicyChat-QOL-Android-v0.1.74_old.apk' });
  assert.equal(make(f).sha256, hash);
});
for (const [name, mutate] of [
  ['missing update.json', f => f.release.assets.pop()],
  ['missing canonical APK', f => f.release.assets.shift()],
  ['duplicate APK', f => f.release.assets.push(f.release.assets[0])],
  ['pending asset', f => f.release.assets[0].state = 'starter'],
  ['missing digest', f => delete f.release.assets[0].digest],
  ['draft', f => f.release.draft = true],
  ['prerelease', f => f.release.prerelease = true],
  ['tampered bytes', f => f.bytes[0] = 0],
  ['wrong asset URL', f => f.release.assets[0].browser_download_url = 'https://example.com/apk']
]) test('rejects ' + name, () => { const f = fixture(); mutate(f); assert.throws(() => make(f)); });
for (const changes of [
  { versionName: '0.1.73' }, { versionCode: 150 }, { versionCode: '152' },
  { tag: 'v0.1.73' }, { sha256: oldHash }, { apkFile: 'other.apk' },
  { packageName: 'other.package' }, { available: false }, { releaseUrl: 'https://example.com' }
]) test('rejects inconsistent metadata ' + JSON.stringify(changes), () => assert.throws(() => make(fixture(changes))));
test('same code with changed identity is rejected', () => {
  const f = fixture();
  assert.throws(() => make(f, { ...f.previous, versionCode: 152, versionName: '0.1.74', tag: 'v0.1.74' }), /unchanged/);
});
test('changed release between snapshots is rejected', async () => {
  const f = fixture(); let calls = 0;
  const read = async url => {
    if (url !== latestUrl) return f.bytes;
    if (++calls === 2) f.release.assets[0].id = 99;
    return Buffer.from(JSON.stringify(f.release));
  };
  await assert.rejects(loadVerifiedManifest(f.previous, { token: 'test', read }), /changed during/);
});
test('two API snapshots and one public metadata download', async () => {
  const f = fixture(), seen = [];
  const read = async (url, options) => {
    seen.push(options.token);
    return url === latestUrl ? Buffer.from(JSON.stringify(f.release)) : f.bytes;
  };
  assert.equal((await loadVerifiedManifest(f.previous, { token: 'test', read })).sha256, hash);
  assert.deepEqual(seen, ['test', undefined, 'test']);
});
function mock(responses, overrides = {}) {
  let time = 1_000_000, calls = 0;
  const waits = [], options = [];
  const opts = { token: 'test', now: () => time,
    sleep: async ms => { waits.push(ms); time += ms; }, log: () => {},
    fetchImpl: async (url, opts) => {
      options.push(opts);
      const result = responses[calls++];
      if (result instanceof Error) throw result;
      return result;
    }, ...overrides };
  return { run: (url = latestUrl) => readGitHub(url, opts), waits, options, calls: () => calls };
}
test('authenticated API, no redirect, retry 5xx', async () => {
  const m = mock([new Response('error', { status: 503 }), new Response('ok')]);
  assert.equal((await m.run()).toString(), 'ok');
  assert.equal(m.options[0].headers.Authorization, 'Bearer test');
  assert.equal(m.options[0].redirect, 'error');
  assert.deepEqual(m.waits, [1000]);
});
test('Retry-After and primary rate-limit reset', async () => {
  const m = mock([
    new Response('limit', { status: 429, headers: { 'Retry-After': '3' } }),
    new Response('limit', { status: 403, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '1010' } }),
    new Response('ok')]);
  assert.equal((await m.run()).toString(), 'ok');
  assert.deepEqual(m.waits, [3000, 8000]);
});
test('secondary rate limit waits 60s', async () => {
  const m = mock([new Response('secondary rate limit', { status: 403 }), new Response('ok')]);
  assert.equal((await m.run()).toString(), 'ok');
  assert.deepEqual(m.waits, [60000]);
});
for (const status of [401, 403, 404]) test('permanent HTTP ' + status, async () => {
  const m = mock([new Response('denied', { status })]);
  await assert.rejects(m.run(), /Permanent/);
  assert.equal(m.calls(), 1);
});
test('network timeout recovery', async () => {
  const m = mock([new Error('timeout'), new Response('ok')]);
  assert.equal((await m.run()).toString(), 'ok');
});
test('exhausted retry time budget', async () => {
  const m = mock([new Response('limited', { status: 429, headers: { 'Retry-After': '120' } })]);
  await assert.rejects(m.run(), /budget exhausted/);
  assert.deepEqual(m.waits, []);
});
test('exhausted attempt budget', async () => {
  const m = mock(Array.from({ length: 4 }, () => new Response('error', { status: 500 })));
  await assert.rejects(m.run(), /budget exhausted/);
  assert.equal(m.calls(), 4);
});
test('missing API token; public asset never receives token', async () => {
  const missing = mock([], { token: '' });
  await assert.rejects(missing.run(), /GITHUB_TOKEN/);
  assert.equal(missing.calls(), 0);
  const m = mock([new Response('ok')]);
  await m.run(sourceRepo + '/releases/download/v0.1.74/update.json');
  assert.equal(m.options[0].headers.Authorization, undefined);
  assert.equal(m.options[0].redirect, 'follow');
});
test('response size bounded', async () => {
  const m = mock([new Response('large')], { limit: 2 });
  await assert.rejects(m.run(), /size limit/);
  assert.equal(m.calls(), 1);
});
