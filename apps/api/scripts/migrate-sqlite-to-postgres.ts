import * as fs from 'node:fs';
import * as path from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';

// Node 24 built-in SQLite module (loaded dynamically so @types/node@22 typecheck stays clean)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (
    filename: string,
    options?: { readOnly?: boolean },
  ) => {
    prepare(sql: string): { all(...params: unknown[]): Record<string, unknown>[] };
    close(): void;
  };
};

interface TableEntry {
  table: string;
  delegate: keyof PrismaClient;
}

const TABLE_ORDER: TableEntry[] = [
  { table: 'User', delegate: 'user' },
  { table: 'RefreshToken', delegate: 'refreshToken' },
  { table: 'AuthSession', delegate: 'authSession' },
  { table: 'UserProfile', delegate: 'userProfile' },
  { table: 'UserStorageAccount', delegate: 'userStorageAccount' },
  { table: 'UserDocument', delegate: 'userDocument' },
  { table: 'UserExperience', delegate: 'userExperience' },
  { table: 'SearchPreferences', delegate: 'searchPreferences' },
  { table: 'Job', delegate: 'job' },
  { table: 'SearchRun', delegate: 'searchRun' },
  { table: 'SourceRunResult', delegate: 'sourceRunResult' },
  { table: 'JobScore', delegate: 'jobScore' },
  { table: 'JobFeedback', delegate: 'jobFeedback' },
  { table: 'MissedJobReport', delegate: 'missedJobReport' },
  { table: 'JobApplication', delegate: 'jobApplication' },
  { table: 'OutreachCampaign', delegate: 'outreachCampaign' },
  { table: 'OutreachTarget', delegate: 'outreachTarget' },
  { table: 'NetworkConnection', delegate: 'networkConnection' },
  { table: 'GmailProcessedMessage', delegate: 'gmailProcessedMessage' },
  { table: 'GmailSyncState', delegate: 'gmailSyncState' },
];

interface ModelFieldMeta {
  scalarFields: Set<string>;
  booleans: Set<string>;
  dates: Set<string>;
}

function buildFieldMetaMap(): Map<string, ModelFieldMeta> {
  const map = new Map<string, ModelFieldMeta>();
  for (const model of Prisma.dmmf.datamodel.models) {
    const scalarFields = new Set<string>();
    const booleans = new Set<string>();
    const dates = new Set<string>();
    for (const field of model.fields) {
      if (field.kind !== 'scalar') continue;
      scalarFields.add(field.name);
      if (field.type === 'Boolean') booleans.add(field.name);
      if (field.type === 'DateTime') dates.add(field.name);
    }
    map.set(model.name, { scalarFields, booleans, dates });
  }
  return map;
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return Number(value) !== 0;
  if (typeof value === 'string') return value === 'true' || value === '1';
  return Boolean(value);
}

function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value;
  if (typeof value === 'bigint') return new Date(Number(value));
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'string') {
    const asNumber = Number(value);
    const parsed =
      Number.isFinite(asNumber) && /^\d+$/.test(value) ? new Date(asNumber) : new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid SQLite date value: ${value}`);
    }
    return parsed;
  }
  throw new Error(`Unsupported date type ${typeof value}`);
}

function normalizeRow(row: Record<string, unknown>, meta: ModelFieldMeta): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const [key, rawValue] of Object.entries(row)) {
    if (!meta.scalarFields.has(key)) continue;
    if (meta.booleans.has(key)) {
      out[key] = rawValue === null || rawValue === undefined ? false : toBool(rawValue);
    } else if (meta.dates.has(key)) {
      out[key] = toDate(rawValue);
    } else if (typeof rawValue === 'bigint') {
      out[key] = Number(rawValue);
    } else {
      out[key] = rawValue;
    }
  }

  return out;
}

function parseArgs(argv: string[]): { sqlitePath: string; dryRun: boolean } {
  let sqlitePath = path.resolve(__dirname, '../prisma/data/next-opportunity.db');
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--sqlite' && argv[i + 1]) {
      sqlitePath = path.resolve(argv[++i]);
    }
  }

  return { sqlitePath, dryRun };
}

async function main() {
  const { sqlitePath, dryRun } = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`SQLite database not found at: ${sqlitePath}`);
  }

  if (!dryRun) {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl || (!dbUrl.startsWith('postgresql://') && !dbUrl.startsWith('postgres://'))) {
      throw new Error(
        'DATABASE_URL must point to your target PostgreSQL database (postgresql:// or postgres://)',
      );
    }
  }

  console.log(`Reading SQLite source: ${sqlitePath}${dryRun ? ' (DRY RUN)' : ''}`);
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  const prisma = dryRun ? null : new PrismaClient();
  const fieldMetaMap = buildFieldMetaMap();
  const BATCH_SIZE = 250;

  try {
    const existingTables = new Set(
      sqlite
        .prepare(`SELECT name FROM sqlite_master WHERE type='table'`)
        .all()
        .map((r) => String(r.name)),
    );

    for (const entry of TABLE_ORDER) {
      if (!existingTables.has(entry.table)) {
        console.log(`- ${entry.table}: skipped (not in SQLite)`);
        continue;
      }

      const meta = fieldMetaMap.get(entry.table);
      if (!meta) {
        console.warn(`- ${entry.table}: skipped (missing Prisma model metadata)`);
        continue;
      }

      const rawRows = sqlite.prepare(`SELECT * FROM "${entry.table}"`).all();
      const rows = rawRows.map((row) => normalizeRow(row, meta));
      console.log(`- ${entry.table}: ${rows.length} row(s)`);

      if (dryRun || rows.length === 0 || !prisma) {
        continue;
      }

      const delegate = prisma[entry.delegate] as unknown as {
        createMany(args: {
          data: Record<string, unknown>[];
          skipDuplicates: boolean;
        }): Promise<{ count: number }>;
      };

      let inserted = 0;
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const chunk = rows.slice(i, i + BATCH_SIZE);
        const res = await delegate.createMany({ data: chunk, skipDuplicates: true });
        inserted += res.count;
      }
      console.log(`  -> inserted ${inserted} new row(s)`);
    }

    if (existingTables.has('_JobToSourceRunResult')) {
      const links = sqlite.prepare(`SELECT "A", "B" FROM "_JobToSourceRunResult"`).all();
      console.log(`- _JobToSourceRunResult: ${links.length} link(s)`);
      if (!dryRun && prisma && links.length > 0) {
        for (const link of links) {
          await prisma.$executeRawUnsafe(
            `INSERT INTO "_JobToSourceRunResult" ("A", "B") VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            String(link.A),
            String(link.B),
          );
        }
      }
    }

    console.log(dryRun ? '\nDry run succeeded.' : '\nSQLite -> PostgreSQL migration complete.');
    console.log(
      'Note: If your ENCRYPTION_KEY changed from local dev, reconnect Google Drive/Gmail in the UI.',
    );
  } finally {
    sqlite.close();
    if (prisma) {
      await prisma.$disconnect();
    }
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
