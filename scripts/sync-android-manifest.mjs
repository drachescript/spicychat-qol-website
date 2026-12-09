import { readFile, writeFile } from 'node:fs/promises';
import { loadVerifiedManifest } from './android-release-integrity.mjs';

async function writeJsonIfChanged(path, value) {
  const next = JSON.stringify(value, null, 2) + '\n';
  let previous = '';
  try { previous = await readFile(path, 'utf8'); } catch {}
  if (previous === next) return false;
  await writeFile(path, next, 'utf8');
  console.log('updated ' + path);
  return true;
}

// Nothing is written until the release identity and monotonic version checks pass.
const previous = JSON.parse(await readFile('android/manifest.json', 'utf8'));
const manifest = await loadVerifiedManifest(previous, { token: process.env.GITHUB_TOKEN });
const configPath = 'data/site-config.json';
const config = JSON.parse(await readFile(configPath, 'utf8'));
config.androidVersionFallback = manifest.versionName;
config.androidReleaseUrl = manifest.releaseUrl;
config.androidApkUrl = manifest.apkUrl;
await writeJsonIfChanged('android/manifest.json', manifest);
await writeJsonIfChanged('android/update.json', manifest);
await writeJsonIfChanged(configPath, config);
console.log('Android manifest sync complete: ' + manifest.versionName + '+' + manifest.versionCode);
