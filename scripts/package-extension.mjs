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

/**
 * Computes Chromium's 32-character Extension ID from the base64 SPKI public key in manifest.json.
 */
function computeExtensionId(manifestKey) {
  const der = Buffer.from(manifestKey, 'base64');
  const hex = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...hex].map((ch) => String.fromCharCode(97 + Number.parseInt(ch, 16))).join('');
}

function parseCliApiUrl(argv) {
  const flag = argv.find((arg) => arg.startsWith('--api-url='));
  if (!flag) return undefined;
  return flag.slice('--api-url='.length).trim();
}

function main() {
  const cliApiUrl = parseCliApiUrl(process.argv.slice(2));
  const apiUrl = (cliApiUrl || process.env.VITE_API_URL || 'http://localhost:3000').replace(
    /\/+$/,
    '',
  );

  const buildEnv = {
    ...process.env,
    VITE_API_URL: apiUrl,
    // Never embed private server extension API keys inside a repo-distributed extension zip
    VITE_EXTENSION_API_KEY: '',
  };

  console.log(`Building shared types and extension bundle (DEFAULT_API_URL=${apiUrl})...`);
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

  const requiredFiles = [
    'manifest.json',
    'background.js',
    'content.js',
    'sidepanel.html',
    'popup.html',
  ];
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

  const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.json'), 'utf8'));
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
  console.log('');
  console.log(`Packaged extension zip: ${path.relative(rootDir, zipPath)} (${stats.size} bytes)`);
  if (extensionId) {
    console.log(`Pinned Chrome Extension ID: ${extensionId}`);
  }
}

main();
