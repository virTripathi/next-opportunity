import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const extensionDir = path.join(rootDir, 'apps', 'extension');
const distDir = path.join(extensionDir, 'dist');
const releasesDir = path.join(extensionDir, 'releases');
const webDownloadsDir = path.join(rootDir, 'apps', 'web', 'public', 'downloads');
const validTargets = new Set(['local', 'cloud', 'all', 'auto']);

function collectFilesRecursively(baseDir, currentDir = baseDir) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  for (const entry of entries) {
    const absPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursively(baseDir, absPath));
    } else if (entry.isFile()) {
      const relPosix = path.relative(baseDir, absPath).split(path.sep).join('/');
      files.push({ absPath, relPosix });
    }
  }
  return files;
}

function toDosTimeDate(date) {
  const year = Math.max(1980, date.getUTCFullYear());
  const dosTime =
    ((date.getUTCHours() & 0x1f) << 11) |
    ((date.getUTCMinutes() & 0x3f) << 5) |
    ((date.getUTCSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getUTCMonth() + 1) & 0x0f) << 5) |
    (date.getUTCDate() & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Packages a directory into a standard PKZIP archive using Node built-in zlib so
 * container and CI builds do not depend on an external `zip` binary.
 */
function writeZipFromDirectory(sourceDir, outFile) {
  const files = collectFilesRecursively(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { absPath, relPosix } of files) {
    const raw = fs.readFileSync(absPath);
    const stat = fs.statSync(absPath);
    const { dosTime, dosDate } = toDosTimeDate(stat.mtime);
    const crc = zlib.crc32(raw) >>> 0;
    const deflated = raw.length > 0 ? zlib.deflateRawSync(raw) : raw;
    const useDeflate = raw.length > 0 && deflated.length < raw.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : raw;
    const nameBuf = Buffer.from(relPosix, 'utf8');
    const utf8Flag = 0x0800;

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(utf8Flag, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, payload);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(0x031e, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(utf8Flag, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + payload.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  fs.writeFileSync(outFile, Buffer.concat([...localParts, ...centralParts, endRecord]));
}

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
    path.join(releasesDir, 'next-opportunity-extension-local.zip'),
    path.join(releasesDir, 'next-opportunity-extension-cloud.zip'),
    path.join(releasesDir, 'nextop-extension.zip'),
    path.join(releasesDir, 'nextop-extension-local.zip'),
    path.join(releasesDir, 'nextop-extension-cloud.zip'),
    path.join(webDownloadsDir, 'next-opportunity-extension.zip'),
    path.join(webDownloadsDir, 'next-opportunity-extension-local.zip'),
    path.join(webDownloadsDir, 'next-opportunity-extension-cloud.zip'),
    path.join(webDownloadsDir, 'nextop-extension.zip'),
    path.join(webDownloadsDir, 'nextop-extension-local.zip'),
    path.join(webDownloadsDir, 'nextop-extension-cloud.zip'),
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
    throw new Error(`Invalid --target="${rawTarget}". Expected one of: local, cloud, all, auto.`);
  }

  let target = rawTarget || (allowLocalhostFlag ? 'local' : 'cloud');
  if (allowLocalhostFlag && target !== 'local') {
    throw new Error(
      `--allow-localhost cannot be combined with --target=${target}. Use --target=local instead.`,
    );
  }

  if (target === 'auto') {
    const candidateApiUrl = parseCliFlag(argv, 'api-url') || process.env.VITE_API_URL || '';
    try {
      const parsed = candidateApiUrl ? new URL(candidateApiUrl) : null;
      target =
        parsed && parsed.protocol === 'https:' && !isLoopbackHost(parsed.hostname)
          ? 'cloud'
          : 'local';
    } catch {
      target = 'local';
    }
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

  const fallbackVercelWebUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : '';

  const rawWebUrl = isLocal
    ? isCombinedAll
      ? parseCliFlag(argv, 'local-web-url') || 'http://localhost:5173'
      : parseCliFlag(argv, 'web-url') ||
        process.env.VITE_WEB_URL ||
        process.env.FRONTEND_URL ||
        'http://localhost:5173'
    : parseCliFlag(argv, 'web-url') ||
      process.env.VITE_WEB_URL ||
      process.env.FRONTEND_URL ||
      fallbackVercelWebUrl;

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
  execFileSync('pnpm', ['--filter', '@runglane/extension', 'build'], {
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
    if (isLocal && isLoopbackHost(webTarget.hostname)) {
      const localOrigins = Array.from(
        new Set([
          webTarget.origin,
          'http://localhost:5173',
          'http://127.0.0.1:5173',
          'http://localhost:5174',
          'http://127.0.0.1:5174',
        ]),
      );
      manifest.externally_connectable = {
        matches: localOrigins.map((origin) => `${origin}/*`),
      };
    } else {
      manifest.externally_connectable = { matches: [`${webTarget.origin}/*`] };
    }
  } else {
    delete manifest.externally_connectable;
  }
  fs.writeFileSync(distManifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  const extensionId = manifest.key ? computeExtensionId(manifest.key) : null;
  const archiveName = `runglane-extension-${variant}.zip`;
  const releaseZipPath = path.join(releasesDir, archiveName);
  const webZipPath = path.join(webDownloadsDir, archiveName);
  const webMetaPath = path.join(webDownloadsDir, `extension-meta-${variant}.json`);

  fs.mkdirSync(releasesDir, { recursive: true });
  if (fs.existsSync(releaseZipPath)) {
    fs.unlinkSync(releaseZipPath);
  }

  writeZipFromDirectory(distDir, releaseZipPath);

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

  console.log('Building @runglane/shared-types...');
  execFileSync('pnpm', ['--filter', '@runglane/shared-types', 'build'], {
    cwd: rootDir,
    stdio: 'inherit',
  });

  removeLegacySingleArtifacts();
  for (const plan of plans) {
    packageVariant(plan.variant, plan.urls);
  }
}

main();
