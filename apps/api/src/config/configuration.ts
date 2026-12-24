import { z } from 'zod';

const RankingProviderSchema = z.enum(['baseline', 'gemini', 'ollama']);
const LlmHarnessSchema = z.enum(['custom']);

const BooleanEnvSchema = (defaultValue: boolean) =>
  z
    .preprocess((val) => {
      if (typeof val === 'string') {
        const lower = val.trim().toLowerCase();
        if (lower === 'false' || lower === '0') return false;
        if (lower === 'true' || lower === '1') return true;
      }
      return val;
    }, z.boolean())
    .default(defaultValue);

/**
 * Environment variable schema. Validated at application startup via @nestjs/config.
 * Fails fast with descriptive errors if required variables are missing or invalid.
 */
export const AppConfigSchema = z
  .object({
    // Application
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    HOST: z.string().ip().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(['error', 'warn', 'log', 'debug', 'verbose']).default('log'),
    LOG_FILE_PATH: z.string().default('logs/app.log.json'),
    ENCRYPTION_KEY: z.string().default('local-dev-fallback-key-32chars-min!'),
    EXTENSION_API_KEY: z.string().default('dev-extension-key-32chars-min-security!'),
    HOSTED_BETA: BooleanEnvSchema(false),
    APP_EDITION: z.enum(['community', 'pro']).default('community'),

    // Authentication (JWT & Security)
    JWT_SECRET: z.string().default('dev-jwt-secret-min-32-chars-long-security-key!'),
    JWT_ACCESS_EXPIRATION: z.string().default('15m'),
    REFRESH_TOKEN_EXPIRATION_DAYS: z.coerce.number().int().min(1).max(90).default(30),

    // CORS & Frontend origin
    GMAIL_TEST_REMINDERS_ENABLED: BooleanEnvSchema(false),
    GMAIL_REMINDER_CRON_SECRET: z.string().trim().optional(),
    EMAIL_FROM: z.string().trim().optional(),
    RESEND_WEBHOOK_SECRET: z.string().trim().optional(),
    BREVO_WEBHOOK_SECRET: z.string().trim().optional(),
    RESEND_API_KEY: z.string().trim().optional(),
    BREVO_API_KEY: z.string().trim().optional(),
    OPENAI_FALLBACK_ENABLED: BooleanEnvSchema(false),
    OPENAI_API_KEY: z.string().trim().optional(),
    OPENAI_FALLBACK_MODEL: z.string().trim().default('gpt-6-luna'),
    OPENAI_FALLBACK_DAILY_LIMIT: z.coerce.number().int().positive().default(50),
    FRONTEND_URL: z.string().optional(),
    CORS_ORIGINS: z
      .string()
      .optional()
      .transform((val) =>
        val
          ? val
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
      ),

    // Storage & Google Drive
    DEFAULT_STORAGE_PROVIDER: z.enum(['google_drive', 'local']).default('google_drive'),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_REDIRECT_URI: z.string().default('http://127.0.0.1:3000/documents/google/callback'),

    // Database (PostgreSQL / Supabase)
    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required')
      .refine(
        (val) => val.startsWith('postgresql://') || val.startsWith('postgres://'),
        'DATABASE_URL must be a PostgreSQL connection string (postgresql:// or postgres://)',
      ),
    DIRECT_URL: z
      .string()
      .optional()
      .refine(
        (val) => !val || val.startsWith('postgresql://') || val.startsWith('postgres://'),
        'DIRECT_URL must be a PostgreSQL connection string (postgresql:// or postgres://)',
      ),

    // Job sources
    ENABLED_JOB_SOURCES: z
      .string()
      .default('arbeitnow,remotive,hn-who-is-hiring,greenhouse,lever,ashby')
      .transform((val) =>
        val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    MAX_CONCURRENT_SOURCES: z.coerce.number().int().min(1).max(20).default(3),
    SOURCE_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
    SOURCE_MAX_RESPONSE_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .max(50 * 1024 * 1024)
      .default(5 * 1024 * 1024),

    // Ranking provider & harness
    RANKING_PROVIDER: RankingProviderSchema.default('baseline'),
    LLM_HARNESS: LlmHarnessSchema.default('custom'),
    RANKING_FALLBACK_TO_BASELINE: BooleanEnvSchema(false),
    LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(180000),

    // Ranking Funnel Weights & Thresholds (Stage 2 Coarse Matcher)
    RANKING_WEIGHT_SKILLS: z.coerce.number().min(0).max(1).default(0.45),
    RANKING_WEIGHT_TITLE: z.coerce.number().min(0).max(1).default(0.3),
    RANKING_WEIGHT_SENIORITY: z.coerce.number().min(0).max(1).default(0.15),
    RANKING_WEIGHT_WORK_MODE: z.coerce.number().min(0).max(1).default(0.1),
    RANKING_COARSE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.35),
    RANKING_MAX_LLM_CANDIDATES: z.coerce.number().int().min(1).max(100).default(15),

    // Background ranking queue & worker
    QUEUE_DRIVER: z.enum(['internal']).default('internal'),
    RANKING_WORKER_ENABLED: BooleanEnvSchema(true),
    RANKING_WORKER_INTERVAL_MS: z.coerce.number().int().min(1000).default(60000),
    RANKING_WORKER_BATCH_SIZE: z.coerce.number().int().min(1).max(50).default(5),
    RANKING_MAX_RETRIES: z.coerce.number().int().min(0).max(10).default(3),

    // Gemini
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),

    // Ollama (local)
    OLLAMA_BASE_URL: z.string().default('http://127.0.0.1:11434'),
    OLLAMA_MODEL: z.string().default('llama3.2'),

    // Slack Integration (optional)
    SLACK_WEBHOOK_URL: z.string().optional(),

    // Next Opportunity Switch Automation Integration (optional)
    SWITCH_API_KEY: z.string().min(16).optional(),

    // Comma-separated Chrome Extension IDs permitted for CORS (optional in dev; enforced in prod if set)
    EXTENSION_ALLOWED_IDS: z
      .string()
      .default('')
      .transform((val) =>
        val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),

    // Two-Job Outreach Pipeline Scheduling
    OUTREACH_JOBS_ENABLED: BooleanEnvSchema(true),
    OUTREACH_MORNING_HOUR: z.coerce.number().int().min(0).max(23).default(8),
    OUTREACH_MORNING_MINUTE: z.coerce.number().int().min(0).max(59).default(0),
    OUTREACH_EVENING_HOUR: z.coerce.number().int().min(0).max(23).default(17),
    OUTREACH_EVENING_MINUTE: z.coerce.number().int().min(0).max(59).default(0),
    OUTREACH_TIMEZONE: z
      .string()
      .default(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
      .transform((val) => {
        const normalized = val.trim();
        if (normalized.toUpperCase() === 'IST') {
          return 'Asia/Kolkata';
        }
        return normalized;
      }),
    OUTREACH_DAILY_BATCH_LIMIT: z.coerce.number().int().min(1).max(50).default(15),

    // Normalized Location Directory & Free Sponsor Register Sync
    LOCATIONS_AUTO_SEED: BooleanEnvSchema(true),
    SPONSOR_SYNC_ENABLED: BooleanEnvSchema(false),
    SPONSOR_SYNC_HOUR: z.coerce.number().int().min(0).max(23).default(3),
    SPONSOR_SYNC_TIMEZONE: z.string().default('UTC'),

    // API Documentation (Swagger UI & OpenAPI JSON)
    ENABLE_SWAGGER_DOCS: z
      .preprocess((val) => {
        if (typeof val === 'string') {
          const lower = val.trim().toLowerCase();
          if (lower === 'false' || lower === '0') return false;
          if (lower === 'true' || lower === '1') return true;
        }
        return val;
      }, z.boolean())
      .optional(),
    DOCS_ACCESS_KEY: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.string().min(16).optional(),
    ),
  })
  .superRefine((data, ctx) => {
    const requireSetting = (key: keyof typeof data, valid: unknown) => {
      if (!valid)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: key + ' is missing or invalid for the enabled integration',
        });
    };
    if (data.GMAIL_TEST_REMINDERS_ENABLED) {
      requireSetting(
        'RESEND_WEBHOOK_SECRET',
        /^whsec_[A-Za-z0-9+/]{22,}={0,2}$/.test(data.RESEND_WEBHOOK_SECRET ?? ''),
      );
      requireSetting(
        'BREVO_WEBHOOK_SECRET',
        (data.BREVO_WEBHOOK_SECRET?.length ?? 0) >= 32 &&
          data.BREVO_WEBHOOK_SECRET !== data.GMAIL_REMINDER_CRON_SECRET,
      );
      requireSetting(
        'GMAIL_REMINDER_CRON_SECRET',
        (data.GMAIL_REMINDER_CRON_SECRET?.length ?? 0) >= 32,
      );
    }
    if (data.HOSTED_BETA) requireSetting('APP_EDITION', data.APP_EDITION === 'pro');
    if (data.GMAIL_TEST_REMINDERS_ENABLED || data.HOSTED_BETA) {
      requireSetting('RESEND_API_KEY', data.RESEND_API_KEY);
      requireSetting('BREVO_API_KEY', data.BREVO_API_KEY);
      requireSetting('EMAIL_FROM', z.string().email().safeParse(data.EMAIL_FROM).success);
      const origin = data.FRONTEND_URL;
      requireSetting(
        'FRONTEND_URL',
        origin &&
          URL.canParse(origin) &&
          new URL(origin).origin === origin &&
          (origin.startsWith('https://') ||
            (data.NODE_ENV !== 'production' && origin.startsWith('http://'))),
      );
    }
    if (data.OPENAI_FALLBACK_ENABLED) {
      requireSetting('RANKING_PROVIDER', data.RANKING_PROVIDER === 'gemini');
      requireSetting('OPENAI_API_KEY', data.OPENAI_API_KEY);
      requireSetting('OPENAI_FALLBACK_MODEL', /^gpt-[a-z0-9.-]+$/.test(data.OPENAI_FALLBACK_MODEL));
    }
    if (data.RANKING_PROVIDER === 'gemini' && !data.GEMINI_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GEMINI_API_KEY'],
        message: 'GEMINI_API_KEY is required when RANKING_PROVIDER is "gemini"',
      });
    }

    if (data.NODE_ENV === 'production') {
      const DEFAULT_JWT = 'dev-jwt-secret-min-32-chars-long-security-key!';
      const DEFAULT_ENC = 'local-dev-fallback-key-32chars-min!';
      const DEFAULT_EXT = 'dev-extension-key-32chars-min-security!';

      if (!data.JWT_SECRET || data.JWT_SECRET === DEFAULT_JWT || data.JWT_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_SECRET'],
          message:
            'JWT_SECRET must be explicitly set with a unique 32+ character secret in production (do not use dev default)',
        });
      }

      if (
        !data.ENCRYPTION_KEY ||
        data.ENCRYPTION_KEY === DEFAULT_ENC ||
        data.ENCRYPTION_KEY.length < 32
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ENCRYPTION_KEY'],
          message:
            'ENCRYPTION_KEY must be explicitly set with a unique 32+ character key in production (do not use dev default)',
        });
      }

      if (
        !data.EXTENSION_API_KEY ||
        data.EXTENSION_API_KEY === DEFAULT_EXT ||
        data.EXTENSION_API_KEY.length < 32
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['EXTENSION_API_KEY'],
          message:
            'EXTENSION_API_KEY must be explicitly set with a unique 32+ character key in production (do not use dev default)',
        });
      }

      if (data.ENABLE_SWAGGER_DOCS === true && !data.DOCS_ACCESS_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DOCS_ACCESS_KEY'],
          message:
            'DOCS_ACCESS_KEY (min 16 characters) is required when ENABLE_SWAGGER_DOCS is true in production',
        });
      }
    }
  })
  .transform((data) => ({
    ...data,
    DIRECT_URL: data.DIRECT_URL || data.DATABASE_URL,
    ENABLE_SWAGGER_DOCS: data.ENABLE_SWAGGER_DOCS ?? data.NODE_ENV === 'development',
  }));

export type AppConfig = z.infer<typeof AppConfigSchema>;

/**
 * Factory function consumed by @nestjs/config ConfigModule.
 * Returns the validated, typed configuration object.
 */
export function configuration(): AppConfig {
  const result = AppConfigSchema.safeParse(process.env);

  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `  [${i.path.join('.')}] ${i.message}`)
      .join('\n');
    throw new Error(`Configuration validation failed:\n${formatted}`);
  }

  return result.data;
}
