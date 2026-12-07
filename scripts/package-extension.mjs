import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const extensionDir = path.join(rootDir, 'apps', 'extension');
const distDir = path.join(extensionDir, 'dist');
const releasesDir = path.join(extensionDir, 'releases');
const zipPath = path.join(releasesDir, 'next-opportunity-extension.zip');
const webDownloadsDir = path.join(rootDir, 'apps', 'web', 'public', 'downloads');
const webZipPath = path.join(webDownloadsDir, 'next-opportunity-extension.zip');
const webMetaPath = path.join(webDownloadsDir, 'extension-meta.json');

/**
 * Computes Chromium's 32-character Extension ID from the base64 SPKI public key in manifest.json.
 */
function computeExtensionId(manifestKey) {
  const der = Buffer.from(manifestKey, 'base64');
  const hex = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...hex].map((ch) => String.fromCharCode(97 + Number.parseInt(ch, 16))).join('');
}

function parseCliFlag(argv, name) {
  const prefix = `--${name}=`;
  const flag = argv.find((arg) => arg.startsWith(prefix));
  if (!flag) return undefined;
  return flag.slice(prefix.length).trim();
}

function isLoopbackHost(hostname) {
  const normalized = hostname.toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

function validateTargetUrl(rawUrl, label, allowLocalhost) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid ${label}: "${rawUrl}" is not a valid URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid ${label}: protocol must be http:// or https://.`);
  }
  if (!allowLocalhost) {
    if (isLoopbackHost(parsed.hostname)) {
      throw new Error(
        `Refusing to package release extension with localhost ${label} ("${rawUrl}"). Pass --allow-localhost for local builds.`,
      );
    }
    if (parsed.protocol !== 'https:') {
      throw new Error(
        `Refusing to package release extension with non-HTTPS ${label} ("${rawUrl}"). Pass --allow-localhost only for local testing.`,
      );
    }
  }
  return {
    normalized: rawUrl.replace(/\/+$/, ''),
    origin: parsed.origin,
  };
}

function main() {
  const argv = process.argv.slice(2);
  const allowLocalhost = argv.includes('--allow-localhost');
  const rawApiUrl =
    parseCliFlag(argv, 'api-url') ||
    process.env.VITE_API_URL ||
    (allowLocalhost ? 'http://localhost:3000' : '');

  if (!rawApiUrl) {
    throw new Error(
      'VITE_API_URL (or --api-url=https://...) is required to package the extension. Pass --allow-localhost for local http://localhost:3000 builds.',
    );
  }

  const apiTarget = validateTargetUrl(rawApiUrl, 'VITE_API_URL', allowLocalhost);

  const rawWebUrl =
    parseCliFlag(argv, 'web-url') ||
    process.env.VITE_WEB_URL ||
    process.env.FRONTEND_URL ||
    (allowLocalhost ? 'http://localhost:5173' : '');

  const webTarget = rawWebUrl
    ? validateTargetUrl(rawWebUrl, 'VITE_WEB_URL', allowLocalhost)
    : null;

  const buildEnv = {
    ...process.env,
    VITE_API_URL: apiTarget.normalized,
    ...(webTarget ? { VITE_WEB_URL: webTarget.normalized } : {}),
    // Never embed private server extension API keys inside a repo-distributed extension zip
    VITE_EXTENSION_API_KEY: '',
  };

  console.log(
    `Building shared types and extension bundle (API=${apiTarget.normalized}${webTarget ? `, WEB=${webTarget.normalized}` : ''})...`,
  );
  execFileSync('pnpm', ['--filter', '@next-opportunity/shared-types', 'build'], {
    cwd: rootDir,
    env: buildEnv,
    stdio: 'inherit',
  });
  execFileSync('pnpm', ['--filter', '@next-opportunity/extension', 'build'], {
    cwd: rootDir,
    env: buildEnv,
    stdio: 'inherit',
  });

  const requiredFiles = ['manifest.json', 'background.js', 'content.js', 'sidepanel.html'];
  for (const relPath of requiredFiles) {
    const fullPath = path.join(distDir, relPath);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Missing required built extension artifact: ${fullPath}`);
    }
  }

  const assetsDir = path.join(distDir, 'assets');
  if (!fs.existsSync(assetsDir) || fs.readdirSync(assetsDir).length === 0) {
    throw new Error(`Missing built extension assets directory: ${assetsDir}`);
  }

  const distManifestPath = path.join(distDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(distManifestPath, 'utf8'));
  manifest.host_permissions = [`${apiTarget.origin}/*`];
  if (webTarget) {
    manifest.externally_connectable = {
      matches: [`${webTarget.origin}/*`],
    };
  } else if (!allowLocalhost) {
    delete manifest.externally_connectable;
  }
  fs.writeFileSync(distManifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  const extensionId = manifest.key ? computeExtensionId(manifest.key) : null;

  fs.mkdirSync(releasesDir, { recursive: true });
  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
  }

  execFileSync('zip', ['-r', '-X', zipPath, '.'], {
    cwd: distDir,
    stdio: 'inherit',
  });

  const stats = fs.statSync(zipPath);

  fs.mkdirSync(webDownloadsDir, { recursive: true });
  fs.copyFileSync(zipPath, webZipPath);
  const metaPayload = {
    version: manifest.version || '1.0.0',
    extensionId: extensionId || null,
    apiOrigin: apiTarget.origin,
    webOrigin: webTarget?.origin || null,
    sizeBytes: stats.size,
    builtAt: new Date().toISOString(),
  };
  fs.writeFileSync(webMetaPath, JSON.stringify(metaPayload, null, 2) + '\n', 'utf8');

  console.log('');
  console.log(`Packaged extension zip: ${path.relative(rootDir, zipPath)} (${stats.size} bytes)`);
  console.log(`Synced web download zip: ${path.relative(rootDir, webZipPath)}`);
  console.log(`Wrote extension metadata: ${path.relative(rootDir, webMetaPath)}`);
  console.log(`Scoped host_permissions: ${manifest.host_permissions.join(', ')}`);
  if (extensionId) {
    console.log(`Pinned Chrome Extension ID: ${extensionId}`);
  }
}

main();
