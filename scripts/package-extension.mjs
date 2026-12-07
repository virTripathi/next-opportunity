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
const webDownloadsDir = path.join(rootDir, 'apps', 'web', 'public', 'downloads');
const validTargets = new Set(['local', 'cloud', 'all']);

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
        `Refusing to package release extension with localhost ${label} ("${rawUrl}"). Pass --target=local or --allow-localhost for local builds.`,
      );
    }
    if (parsed.protocol !== 'https:') {
      throw new Error(
        `Refusing to package release extension with non-HTTPS ${label} ("${rawUrl}"). Pass --target=local or --allow-localhost only for local testing.`,
      );
    }
  }
  return {
    normalized: rawUrl.replace(/\/+$/, ''),
    origin: parsed.origin,
    hostname: parsed.hostname,
  };
}

function removeLegacySingleArtifacts() {
  const legacyPaths = [
    path.join(releasesDir, 'next-opportunity-extension.zip'),
    path.join(webDownloadsDir, 'next-opportunity-extension.zip'),
    path.join(webDownloadsDir, 'extension-meta.json'),
  ];
  for (const filePath of legacyPaths) {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
}

function resolveVariants(argv) {
  const rawTarget = parseCliFlag(argv, 'target');
  const allowLocalhostFlag = argv.includes('--allow-localhost');

  if (rawTarget && !validTargets.has(rawTarget)) {
    throw new Error(`Invalid --target="${rawTarget}". Expected one of: local, cloud, all.`);
  }

  const target = rawTarget || (allowLocalhostFlag ? 'local' : 'cloud');
  if (allowLocalhostFlag && target !== 'local') {
    throw new Error(
      `--allow-localhost cannot be combined with --target=${target}. Use --target=local instead.`,
    );
  }

  const variants = target === 'all' ? ['local', 'cloud'] : [target];
  return { target, variants };
}

function resolveVariantUrls(variant, argv, isCombinedAll) {
  const isLocal = variant === 'local';

  const rawApiUrl = isLocal
    ? isCombinedAll
      ? parseCliFlag(argv, 'local-api-url') || 'http://localhost:3000'
      : parseCliFlag(argv, 'api-url') || process.env.VITE_API_URL || 'http://localhost:3000'
    : parseCliFlag(argv, 'api-url') || process.env.VITE_API_URL || '';

  if (!rawApiUrl) {
    throw new Error(
      'VITE_API_URL (or --api-url=https://...) is required to package the cloud extension. Pass --target=local for localhost builds.',
    );
  }

  const apiTarget = validateTargetUrl(rawApiUrl, 'VITE_API_URL', isLocal);

  const rawWebUrl = isLocal
    ? isCombinedAll
      ? parseCliFlag(argv, 'local-web-url') || 'http://localhost:5173'
      : parseCliFlag(argv, 'web-url') ||
        process.env.VITE_WEB_URL ||
        process.env.FRONTEND_URL ||
        'http://localhost:5173'
    : parseCliFlag(argv, 'web-url') || process.env.VITE_WEB_URL || process.env.FRONTEND_URL || '';

  const webTarget = rawWebUrl ? validateTargetUrl(rawWebUrl, 'VITE_WEB_URL', isLocal) : null;

  return { apiTarget, webTarget };
}

function packageVariant(variant, { apiTarget, webTarget }) {
  const isLocal = variant === 'local';
  const buildEnv = {
    ...process.env,
    VITE_API_URL: apiTarget.normalized,
    ...(webTarget ? { VITE_WEB_URL: webTarget.normalized } : {}),
    // Never embed private server extension API keys inside a repo-distributed extension zip
    VITE_EXTENSION_API_KEY: '',
  };

  console.log(
    `\nBuilding [${variant}] extension bundle (API=${apiTarget.normalized}${webTarget ? `, WEB=${webTarget.normalized}` : ''})...`,
  );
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

  manifest.host_permissions =
    isLocal && isLoopbackHost(apiTarget.hostname)
      ? ['http://localhost/*', 'http://127.0.0.1/*']
      : [`${apiTarget.origin}/*`];

  if (webTarget) {
    manifest.externally_connectable =
      isLocal && isLoopbackHost(webTarget.hostname)
        ? { matches: ['http://localhost/*', 'http://127.0.0.1/*'] }
        : { matches: [`${webTarget.origin}/*`] };
  } else {
    delete manifest.externally_connectable;
  }
  fs.writeFileSync(distManifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  const extensionId = manifest.key ? computeExtensionId(manifest.key) : null;
  const archiveName = `next-opportunity-extension-${variant}.zip`;
  const releaseZipPath = path.join(releasesDir, archiveName);
  const webZipPath = path.join(webDownloadsDir, archiveName);
  const webMetaPath = path.join(webDownloadsDir, `extension-meta-${variant}.json`);

  fs.mkdirSync(releasesDir, { recursive: true });
  if (fs.existsSync(releaseZipPath)) {
    fs.unlinkSync(releaseZipPath);
  }

  execFileSync('zip', ['-r', '-X', releaseZipPath, '.'], {
    cwd: distDir,
    stdio: 'inherit',
  });

  const stats = fs.statSync(releaseZipPath);

  fs.mkdirSync(webDownloadsDir, { recursive: true });
  fs.copyFileSync(releaseZipPath, webZipPath);
  const metaPayload = {
    variant,
    version: manifest.version || '1.0.0',
    extensionId: extensionId || null,
    apiOrigin: apiTarget.origin,
    webOrigin: webTarget?.origin || null,
    fileName: archiveName,
    sizeBytes: stats.size,
    builtAt: new Date().toISOString(),
  };
  fs.writeFileSync(webMetaPath, JSON.stringify(metaPayload, null, 2) + '\n', 'utf8');

  console.log('');
  console.log(
    `Packaged [${variant}] zip: ${path.relative(rootDir, releaseZipPath)} (${stats.size} bytes)`,
  );
  console.log(`Synced web download zip: ${path.relative(rootDir, webZipPath)}`);
  console.log(`Wrote extension metadata: ${path.relative(rootDir, webMetaPath)}`);
  console.log(`Scoped host_permissions: ${manifest.host_permissions.join(', ')}`);
  if (manifest.externally_connectable?.matches) {
    console.log(
      `Scoped externally_connectable: ${manifest.externally_connectable.matches.join(', ')}`,
    );
  }
  if (extensionId) {
    console.log(`Pinned Chrome Extension ID: ${extensionId}`);
  }
}

function main() {
  const argv = process.argv.slice(2);
  const { target, variants } = resolveVariants(argv);
  const isCombinedAll = target === 'all';

  // Validate all targets upfront before executing builds
  const plans = variants.map((variant) => ({
    variant,
    urls: resolveVariantUrls(variant, argv, isCombinedAll),
  }));

  console.log('Building @next-opportunity/shared-types...');
  execFileSync('pnpm', ['--filter', '@next-opportunity/shared-types', 'build'], {
    cwd: rootDir,
    stdio: 'inherit',
  });

  removeLegacySingleArtifacts();
  for (const plan of plans) {
    packageVariant(plan.variant, plan.urls);
  }
}

main();
