import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const apiDir = path.resolve(__dirname, '..');

function readDatabaseUrlFromEnvFile() {
  const envPath = path.join(apiDir, '.env');
  if (!fs.existsSync(envPath)) return undefined;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^DATABASE_URL\s*=\s*(.+)$/);
    if (match) {
      const candidate = match[1].trim().replace(/^(['"])(.*)\1$/, '$2');
      if (candidate.startsWith('postgresql://') || candidate.startsWith('postgres://')) {
        return candidate;
      }
    }
  }
  return undefined;
}

function buildIsolatedTestDatabaseUrl() {
  const rawBase =
    process.env.TEST_DATABASE_URL ||
    process.env.DATABASE_URL ||
    readDatabaseUrlFromEnvFile() ||
    'postgresql://postgres:postgres@127.0.0.1:5433/next_opportunity';

  let parsed;
  try {
    parsed = new URL(rawBase);
  } catch {
    throw new Error(
      `Invalid PostgreSQL URL for E2E tests: "${rawBase}". Set TEST_DATABASE_URL or DATABASE_URL.`,
    );
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(
      `Refusing to run API E2E tests against non-PostgreSQL database ("${parsed.protocol}").`,
    );
  }

  const currentSchema = parsed.searchParams.get('schema');
  const explicitIsolatedTestUrl = Boolean(process.env.TEST_DATABASE_URL);
  const isolatedSchema =
    explicitIsolatedTestUrl && currentSchema && currentSchema !== 'public'
      ? currentSchema
      : 'e2e_test';

  if (isolatedSchema === 'public') {
    throw new Error(
      'Refusing to run E2E suite against PostgreSQL "public" schema; set a dedicated schema or TEST_DATABASE_URL.',
    );
  }

  parsed.searchParams.set('schema', isolatedSchema);
  return parsed.toString();
}

function main() {
  const testDbUrl = buildIsolatedTestDatabaseUrl();
  const childEnv = {
    ...process.env,
    NODE_ENV: 'test',
    RANKING_PROVIDER: 'baseline',
    DATABASE_URL: testDbUrl,
    DIRECT_URL: testDbUrl,
    RANKING_WORKER_ENABLED: 'false',
    OUTREACH_JOBS_ENABLED: 'false',
  };

  console.log(
    `Syncing Prisma schema to isolated E2E schema (${new URL(testDbUrl).searchParams.get('schema')})...`,
  );
  execFileSync('npx', ['prisma', 'db', 'push', '--skip-generate', '--accept-data-loss'], {
    cwd: apiDir,
    env: childEnv,
    stdio: 'inherit',
  });

  const extraArgs = process.argv.slice(2);
  execFileSync('npx', ['jest', '--config', './test/jest-e2e.json', '--runInBand', ...extraArgs], {
    cwd: apiDir,
    env: childEnv,
    stdio: 'inherit',
  });
}

main();
