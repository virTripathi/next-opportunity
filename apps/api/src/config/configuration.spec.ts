import { configuration, AppConfigSchema } from '../config/configuration';

describe('Configuration', () => {
  const validEnv = {
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: '3000',
    LOG_LEVEL: 'log',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/next_opportunity',
    ENABLED_JOB_SOURCES: 'arbeitnow',
    MAX_CONCURRENT_SOURCES: '3',
    SOURCE_REQUEST_TIMEOUT_MS: '15000',
    SOURCE_MAX_RESPONSE_BYTES: '5242880',
    RANKING_PROVIDER: 'baseline',
  };

  it('requires Pro and mail settings for hosted beta', () => {
    const hosted = { ...validEnv, HOSTED_BETA: 'true', APP_EDITION: 'pro' };
    expect(AppConfigSchema.safeParse(hosted).success).toBe(false);
    const configured = {
      ...hosted,
      FRONTEND_URL: 'https://example.test',
      EMAIL_FROM: 'auth@example.test',
      BREVO_API_KEY: 'brevo',
      RESEND_API_KEY: 'resend',
    };
    expect(AppConfigSchema.parse(configured).HOSTED_BETA).toBe(true);
    expect(AppConfigSchema.safeParse({ ...configured, APP_EDITION: 'community' }).success).toBe(
      false,
    );
  });

  it('keeps integrations off by default and fails closed without credentials', () => {
    const result = AppConfigSchema.parse(validEnv);
    expect(result.OPENAI_FALLBACK_ENABLED).toBe(false);
    expect(result.GMAIL_TEST_REMINDERS_ENABLED).toBe(false);
    for (const key of ['OPENAI_FALLBACK_ENABLED', 'GMAIL_TEST_REMINDERS_ENABLED']) {
      expect(AppConfigSchema.safeParse({ ...validEnv, [key]: 'true' }).success).toBe(false);
      expect(AppConfigSchema.safeParse({ ...validEnv, [key]: 'false' }).success).toBe(true);
    }
  });
  describe('AppConfigSchema', () => {
    it('should parse valid environment variables', () => {
      const result = AppConfigSchema.safeParse(validEnv);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.PORT).toBe(3000);
        expect(result.data.NODE_ENV).toBe('development');
        expect(result.data.ENABLED_JOB_SOURCES).toEqual(['arbeitnow']);
        expect(result.data.RANKING_PROVIDER).toBe('baseline');
      }
    });

    it('should apply defaults for missing optional fields', () => {
      const minimalEnv = { DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/test' };
      const result = AppConfigSchema.safeParse(minimalEnv);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.HOST).toBe('127.0.0.1');
        expect(result.data.PORT).toBe(3000);
        expect(result.data.NODE_ENV).toBe('development');
        expect(result.data.RANKING_PROVIDER).toBe('baseline');
      }
    });

    it('should reject missing DATABASE_URL', () => {
      const { DATABASE_URL: _, ...rest } = validEnv;
      const result = AppConfigSchema.safeParse(rest);
      expect(result.success).toBe(false);
      if (!result.success) {
        const paths = result.error.issues.map((i) => i.path.join('.'));
        expect(paths).toContain('DATABASE_URL');
      }
    });

    it('should reject non-postgresql DATABASE_URL', () => {
      const result = AppConfigSchema.safeParse({
        ...validEnv,
        DATABASE_URL: 'file:./data/test.db',
      });
      expect(result.success).toBe(false);
    });

    it('should accept postgres:// DATABASE_URL and default DIRECT_URL when omitted', () => {
      const result = AppConfigSchema.safeParse({
        ...validEnv,
        DATABASE_URL: 'postgres://user:pass@pooler.supabase.com:6543/postgres?pgbouncer=true',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.DIRECT_URL).toBe(
          'postgres://user:pass@pooler.supabase.com:6543/postgres?pgbouncer=true',
        );
      }

      const explicitDirect = AppConfigSchema.safeParse({
        ...validEnv,
        DATABASE_URL: 'postgres://user:pass@pooler.supabase.com:6543/postgres?pgbouncer=true',
        DIRECT_URL: 'postgresql://user:pass@pooler.supabase.com:5432/postgres',
      });
      expect(explicitDirect.success).toBe(true);
      if (explicitDirect.success) {
        expect(explicitDirect.data.DIRECT_URL).toBe(
          'postgresql://user:pass@pooler.supabase.com:5432/postgres',
        );
      }
    });

    it('should normalize IST outreach timezone to Asia/Kolkata', () => {
      const result = AppConfigSchema.safeParse({
        ...validEnv,
        OUTREACH_TIMEZONE: 'ist',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.OUTREACH_TIMEZONE).toBe('Asia/Kolkata');
      }
    });

    it('should parse CORS_ORIGINS comma-separated list', () => {
      const result = AppConfigSchema.safeParse({
        ...validEnv,
        CORS_ORIGINS: 'https://app.vercel.app, https://preview.vercel.app ',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.CORS_ORIGINS).toEqual([
          'https://app.vercel.app',
          'https://preview.vercel.app',
        ]);
      }
    });

    it('should reject invalid NODE_ENV', () => {
      const result = AppConfigSchema.safeParse({ ...validEnv, NODE_ENV: 'staging' });
      expect(result.success).toBe(false);
    });

    it('should reject out-of-range PORT', () => {
      const result = AppConfigSchema.safeParse({ ...validEnv, PORT: '99999' });
      expect(result.success).toBe(false);
    });

    it('should reject invalid RANKING_PROVIDER', () => {
      const result = AppConfigSchema.safeParse({
        ...validEnv,
        RANKING_PROVIDER: 'unknown-provider',
      });
      expect(result.success).toBe(false);
    });

    it('should reject unimplemented provider/driver options (openai, anthropic, vercel, redis)', () => {
      expect(AppConfigSchema.safeParse({ ...validEnv, RANKING_PROVIDER: 'openai' }).success).toBe(
        false,
      );
      expect(
        AppConfigSchema.safeParse({ ...validEnv, RANKING_PROVIDER: 'anthropic' }).success,
      ).toBe(false);
      expect(AppConfigSchema.safeParse({ ...validEnv, LLM_HARNESS: 'vercel' }).success).toBe(false);
      expect(AppConfigSchema.safeParse({ ...validEnv, QUEUE_DRIVER: 'redis' }).success).toBe(false);
    });

    it('should reject gemini RANKING_PROVIDER when GEMINI_API_KEY is missing', () => {
      const result = AppConfigSchema.safeParse({
        ...validEnv,
        RANKING_PROVIDER: 'gemini',
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('GEMINI_API_KEY');
      }
    });

    it('should accept gemini RANKING_PROVIDER when GEMINI_API_KEY is present', () => {
      const result = AppConfigSchema.safeParse({
        ...validEnv,
        RANKING_PROVIDER: 'gemini',
        GEMINI_API_KEY: 'test-api-key',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
      }
    });

    it('should accept ollama RANKING_PROVIDER with default model and url', () => {
      const result = AppConfigSchema.safeParse({
        ...validEnv,
        RANKING_PROVIDER: 'ollama',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.OLLAMA_MODEL).toBe('llama3.2');
        expect(result.data.OLLAMA_BASE_URL).toBe('http://127.0.0.1:11434');
      }
    });

    it('should reject default fallback secrets in production mode', () => {
      const prodEnvWithDefaults = {
        ...validEnv,
        NODE_ENV: 'production',
      };
      const result = AppConfigSchema.safeParse(prodEnvWithDefaults);
      expect(result.success).toBe(false);
      if (!result.success) {
        const paths = result.error.issues.map((i) => i.path.join('.'));
        expect(paths).toContain('JWT_SECRET');
        expect(paths).toContain('ENCRYPTION_KEY');
        expect(paths).toContain('EXTENSION_API_KEY');
      }
    });

    it('should accept secure custom secrets in production mode', () => {
      const prodEnvWithSecureKeys = {
        ...validEnv,
        NODE_ENV: 'production',
        JWT_SECRET: 'production-super-secret-jwt-key-minimum-32-chars-long!',
        ENCRYPTION_KEY: 'production-super-secret-aes-key-minimum-32-chars-long!',
        EXTENSION_API_KEY: 'production-super-secret-ext-key-minimum-32-chars-long!',
      };
      const result = AppConfigSchema.safeParse(prodEnvWithSecureKeys);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.ENABLE_SWAGGER_DOCS).toBe(false);
      }
    });

    it('enables Swagger docs by default only in development and requires DOCS_ACCESS_KEY if enabled in production', () => {
      const devResult = AppConfigSchema.safeParse(validEnv);
      expect(devResult.success).toBe(true);
      if (devResult.success) {
        expect(devResult.data.ENABLE_SWAGGER_DOCS).toBe(true);
      }

      const prodWithoutKey = AppConfigSchema.safeParse({
        ...validEnv,
        NODE_ENV: 'production',
        ENABLE_SWAGGER_DOCS: 'true',
        JWT_SECRET: 'production-super-secret-jwt-key-minimum-32-chars-long!',
        ENCRYPTION_KEY: 'production-super-secret-aes-key-minimum-32-chars-long!',
        EXTENSION_API_KEY: 'production-super-secret-ext-key-minimum-32-chars-long!',
      });
      expect(prodWithoutKey.success).toBe(false);

      const prodWithKey = AppConfigSchema.safeParse({
        ...validEnv,
        NODE_ENV: 'production',
        ENABLE_SWAGGER_DOCS: 'true',
        DOCS_ACCESS_KEY: 'super-secret-docs-access-key-16',
        JWT_SECRET: 'production-super-secret-jwt-key-minimum-32-chars-long!',
        ENCRYPTION_KEY: 'production-super-secret-aes-key-minimum-32-chars-long!',
        EXTENSION_API_KEY: 'production-super-secret-ext-key-minimum-32-chars-long!',
      });
      expect(prodWithKey.success).toBe(true);

      const blankKeyResult = AppConfigSchema.safeParse({
        ...validEnv,
        DOCS_ACCESS_KEY: '   ',
      });
      expect(blankKeyResult.success).toBe(true);
      if (blankKeyResult.success) {
        expect(blankKeyResult.data.DOCS_ACCESS_KEY).toBeUndefined();
      }
    });
  });

  describe('configuration()', () => {
    const originalEnv = { ...process.env };

    afterEach(() => {
      process.env = { ...originalEnv };
    });

    it('should throw with descriptive message on invalid config', () => {
      process.env = { DATABASE_URL: 'mysql://invalid' };
      expect(() => configuration()).toThrow('Configuration validation failed');
    });

    it('should return typed config object on valid env', () => {
      process.env = { ...validEnv };
      const config = configuration();
      expect(config.PORT).toBe(3000);
      expect(config.DATABASE_URL).toBe(
        'postgresql://postgres:postgres@localhost:5432/next_opportunity',
      );
    });
  });
});
