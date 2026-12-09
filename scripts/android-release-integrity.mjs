import { createHash } from 'node:crypto';

export const repo = 'drachescript/spicychat-qol-android';
export const sourceRepo = 'https://github.com/' + repo;
export const latestUrl = 'https://api.github.com/repos/' + repo + '/releases/latest';
const hashPattern = /^[0-9a-f]{64}$/;
const check = (ok, message) => { if (!ok) throw new Error(message); };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function retryDelay(response, message, attempt, now) {
  const status = response.status;
  const primary = response.headers.get('x-ratelimit-remaining') === '0';
  const secondary = /secondary rate limit|abuse detection/i.test(message);
  const after = response.headers.get('retry-after');
  if (status === 403 && !primary && !secondary && after === null) return null;
  if (![403, 408, 429, 500, 502, 503, 504].includes(status)) return null;
  let wait = 1000 * 2 ** attempt;
  if (after !== null) {
    const parsed = /^\d+(\.\d+)?$/.test(after) ? Number(after) * 1000 : Date.parse(after) - now;
    if (!Number.isFinite(parsed)) return null;
    wait = Math.max(wait, parsed);
  }
  if (primary && (status === 403 || status === 429)) {
    const reset = response.headers.get('x-ratelimit-reset');
    if (reset === null || !/^\d+$/.test(reset)) return null;
    wait = Math.max(wait, Number(reset) * 1000 - now + 1000);
  } else if ((status === 403 || status === 429) && after === null) {
    wait = Math.max(wait, 60000);
  }
  return wait;
}

async function readBounded(response, limit) {
  const reader = response.body?.getReader();
  check(reader, 'Missing GitHub response body');
  const parts = [];
  let size = 0;
  try {
    check(Number(response.headers.get('content-length')) <= limit, 'GitHub response exceeds size limit');
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      check(size <= limit, 'GitHub response exceeds size limit');
      parts.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(parts, size);
}

export async function readGitHub(url, {
  token = '', limit = 2_000_000, fetchImpl = fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = Date.now, budget = 90000, attempts = 4, log = console.warn
} = {}) {
  const parsed = new URL(url);
  const api = url === latestUrl;
  check(api || (parsed.origin === 'https://github.com' &&
    parsed.pathname.startsWith('/' + repo + '/releases/download/') &&
    !parsed.search && !parsed.hash && !parsed.username && !parsed.password), 'Unexpected GitHub URL');
  check(!api || token, 'GITHUB_TOKEN is required for release API reads');
  const headers = {
    'User-Agent': 'SpicyChat-QoL-Website-Manifest-Sync',
    Accept: api ? 'application/vnd.github+json' : 'application/json'
  };
  if (api) {
    headers.Authorization = 'Bearer ' + token;
    headers['X-GitHub-Api-Version'] = '2022-11-28';
  }
  const start = now();
  for (let attempt = 0; attempt < attempts; attempt++) {
    const left = budget - (now() - start);
    check(left > 0, 'GitHub read retry budget exhausted');
    let response, wait;
    try {
      response = await fetchImpl(url, {
        headers, redirect: api ? 'error' : 'follow',
        signal: AbortSignal.timeout(Math.max(1, Math.min(15000, left)))
      });
    } catch {
      wait = 1000 * 2 ** attempt;
    }
    if (response) {
      if (response.ok) {
        try { return await readBounded(response, limit); }
        catch (error) {
          if (/size limit|Missing GitHub/.test(error.message)) throw error;
          wait = 1000 * 2 ** attempt;
        }
      } else {
        let message = '';
        try {
          if (response.status === 403) message = (await readBounded(response, 16384)).toString('utf8');
          else await response.body?.cancel();
        } catch {}
        wait = retryDelay(response, message, attempt, now());
        check(wait !== null, 'Permanent GitHub read failure: HTTP ' + response.status);
      }
    }
    check(attempt + 1 < attempts && wait < budget - (now() - start), 'GitHub read retry budget exhausted');
    log('Transient GitHub read failure; retrying after ' + wait + ' ms');
    await sleep(wait);
  }
  throw new Error('GitHub read retry budget exhausted');
}

export function releaseSnapshot(release) {
  check(release && Number.isSafeInteger(release.id) && release.id > 0 &&
    release.draft === false && release.prerelease === false &&
    typeof release.published_at === 'string' && release.published_at, 'Not a published stable Android release');
  const tag = release.tag_name;
  check(typeof tag === 'string' && /^v\d+\.\d+\.\d+$/.test(tag), 'Invalid stable Android tag');
  const releaseUrl = sourceRepo + '/releases/tag/' + tag;
  check(release.html_url === releaseUrl && Array.isArray(release.assets), 'Invalid release URL or assets');
  function asset(name, maxSize = Number.MAX_SAFE_INTEGER) {
    const matches = release.assets.filter(a => a?.name === name);
    check(matches.length === 1, 'Missing or duplicate release asset: ' + name);
    const a = matches[0];
    const url = sourceRepo + '/releases/download/' + tag + '/' + name;
    const digest = typeof a.digest === 'string' && a.digest.startsWith('sha256:') ? a.digest.slice(7) : '';
    check(a.state === 'uploaded' && Number.isSafeInteger(a.id) && a.id > 0 &&
      Number.isSafeInteger(a.size) && a.size > 0 && a.size <= maxSize &&
      a.browser_download_url === url && hashPattern.test(digest), 'Invalid release asset: ' + name);
    return { id: a.id, name, url, digest, size: a.size };
  }
  return { id: release.id, tag, releaseUrl, publishedAt: release.published_at,
    apk: asset('SpicyChat-QOL-Android-' + tag + '.apk'), update: asset('update.json', 128 * 1024) };
}

export function verifiedManifest(snapshot, bytes, previous) {
  check(bytes.length === snapshot.update.size && hash(bytes) === snapshot.update.digest,
    'update.json bytes do not match GitHub asset identity');
  const upstream = JSON.parse(bytes.toString('utf8'));
  check(upstream && typeof upstream === 'object' && !Array.isArray(upstream), 'Invalid update.json');
  const { tag, apk, update, releaseUrl } = snapshot;
  const versionName = tag.slice(1);
  check(upstream.tag === tag && (upstream.tagName === undefined || upstream.tagName === tag) &&
    upstream.versionName === versionName && Number.isSafeInteger(upstream.versionCode) &&
    upstream.versionCode > 0 && upstream.packageName === 'uk.drache.spicychatqol' &&
    upstream.apkFile === apk.name && (upstream.apkName === undefined || upstream.apkName === apk.name) &&
    upstream.apkUrl === apk.url && upstream.sha256 === apk.digest &&
    upstream.releaseUrl === releaseUrl && upstream.available !== false, 'update.json does not match stable APK identity');
  check(Number.isSafeInteger(previous?.versionCode) && previous.versionCode > 0, 'Invalid existing manifest version code');
  check(upstream.versionCode >= previous.versionCode, 'Refusing Android manifest rollback');
  if (upstream.versionCode === previous.versionCode) {
    check(previous.sha256 === apk.digest && previous.versionName === versionName &&
      previous.tag === tag, 'Refusing changed APK identity with unchanged version code');
  }
  return {
    ...upstream, schemaVersion: Number(upstream.schemaVersion) || 2, available: true,
    app: upstream.app || 'SpicyChat QOL', packageName: 'uk.drache.spicychatqol',
    versionName, versionCode: upstream.versionCode, tag, tagName: tag,
    publishedAt: upstream.publishedAt || snapshot.publishedAt, releaseUrl,
    apkFile: apk.name, apkName: apk.name, apkUrl: apk.url, sha256: apk.digest,
    minimumAndroidSdk: Number(upstream.minimumAndroidSdk) || 24,
    updateJsonUrl: update.url, sourceRepo, metadataSource: 'github-release-update.json',
    message: 'Automatically synced from the latest public Android GitHub release.'
  };
}

export async function loadVerifiedManifest(previous, { token, read = readGitHub } = {}) {
  const snapshot = async () => releaseSnapshot(JSON.parse((await read(latestUrl, { token })).toString('utf8')));
  const first = await snapshot();
  const bytes = await read(first.update.url, { limit: 128 * 1024 });
  const manifest = verifiedManifest(first, bytes, previous);
  const final = await snapshot();
  check(JSON.stringify(first) === JSON.stringify(final), 'Stable release identity changed during synchronization');
  return manifest;
}
