import { z } from 'zod';
import { HttpUrlSchema } from './api';

export const BYOK_PROVIDERS = ['gemini', 'openai', 'anthropic', 'ollama'] as const;
export const ByokProviderSchema = z.enum(BYOK_PROVIDERS);
export type ByokProvider = z.infer<typeof ByokProviderSchema>;

export const ByokVaultModeSchema = z.enum(['device', 'passphrase']);
export type ByokVaultMode = z.infer<typeof ByokVaultModeSchema>;

export interface ByokModelOption {
  id: string;
  label: string;
  recommended?: boolean;
}

export interface ByokProviderInfo {
  provider: ByokProvider;
  label: string;
  keyConsoleUrl: string;
  guideVideoUrl?: string;
  requiresApiKey: boolean;
  models: readonly ByokModelOption[];
}

export const DEFAULT_BYOK_MODELS: Record<ByokProvider, string> = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  ollama: 'llama3.2',
};

export const BYOK_PROVIDER_CATALOG: Record<ByokProvider, ByokProviderInfo> = {
  gemini: {
    provider: 'gemini',
    label: 'Google Gemini',
    keyConsoleUrl: 'https://aistudio.google.com/app/apikey',
    guideVideoUrl: undefined,
    requiresApiKey: true,
    models: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', recommended: true },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    ],
  },
  openai: {
    provider: 'openai',
    label: 'OpenAI',
    keyConsoleUrl: 'https://platform.openai.com/api-keys',
    guideVideoUrl: undefined,
    requiresApiKey: true,
    models: [
      { id: 'gpt-4o-mini', label: 'GPT-4o mini', recommended: true },
      { id: 'gpt-4o', label: 'GPT-4o' },
    ],
  },
  anthropic: {
    provider: 'anthropic',
    label: 'Anthropic',
    keyConsoleUrl: 'https://console.anthropic.com/settings/keys',
    guideVideoUrl: undefined,
    requiresApiKey: true,
    models: [
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', recommended: true },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet' },
    ],
  },
  ollama: {
    provider: 'ollama',
    label: 'Ollama (Local)',
    keyConsoleUrl: 'https://ollama.com/download',
    guideVideoUrl: undefined,
    requiresApiKey: false,
    models: [
      { id: 'llama3.2', label: 'Llama 3.2', recommended: true },
      { id: 'qwen2.5:14b', label: 'Qwen 2.5 14B' },
    ],
  },
};

export const BYOK_HEADER_NAME = 'x-byok-credentials' as const;

export const BYOK_ERROR_CODE = {
  KEY_REQUIRED: 'BYOK_KEY_REQUIRED',
  KEY_INVALID: 'BYOK_KEY_INVALID',
  QUOTA_EXCEEDED: 'BYOK_QUOTA_EXCEEDED',
} as const;
export type ByokErrorCode = (typeof BYOK_ERROR_CODE)[keyof typeof BYOK_ERROR_CODE];

export const BACKGROUND_RANKING_CALL_LIMIT = 50;
export const BACKGROUND_RANKING_HIGH_MATCH_LIMIT = 5;
export const BACKGROUND_RANKING_HIGH_MATCH_SCORE = 0.8;
export const BACKGROUND_OUTREACH_CALL_LIMIT = 50;

export const ByokCredentialsSchema = z
  .object({
    provider: ByokProviderSchema,
    apiKey: z.string().trim().max(512).default(''),
    model: z.string().trim().min(1).max(120).optional(),
    baseUrl: HttpUrlSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.provider !== 'ollama' && data.apiKey.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['apiKey'],
        message: `An API key is required for provider "${data.provider}"`,
      });
    }
    if (data.provider !== 'ollama' && data.baseUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseUrl'],
        message: `Custom baseUrl is only supported for local "ollama" provider, not "${data.provider}"`,
      });
    }
  });

export type ByokCredentials = z.infer<typeof ByokCredentialsSchema>;

export const EncryptedByokVaultSchema = z.object({
  version: z.literal(1),
  algorithm: z.literal('AES-GCM'),
  kdf: z.literal('PBKDF2-SHA256'),
  iterations: z.number().int().min(100_000).max(2_000_000),
  salt: z.string().min(1),
  iv: z.string().min(1),
  ciphertext: z.string().min(1),
  providerHint: ByokProviderSchema.optional(),
  modelHint: z.string().max(120).optional(),
  updatedAt: z.string().datetime(),
});

export type EncryptedByokVault = z.infer<typeof EncryptedByokVaultSchema>;

export const DeviceByokCipherRecordSchema = z.object({
  version: z.literal(2),
  mode: z.literal('device'),
  algorithm: z.literal('AES-GCM'),
  iv: z.string().min(1),
  ciphertext: z.string().min(1),
  providerHint: ByokProviderSchema.optional(),
  modelHint: z.string().max(120).optional(),
  updatedAt: z.string().datetime(),
});

export type DeviceByokCipherRecord = z.infer<typeof DeviceByokCipherRecordSchema>;

export const ByokVerifyResponseSchema = z.object({
  valid: z.boolean(),
  provider: ByokProviderSchema,
  model: z.string().min(1),
});

export type ByokVerifyResponse = z.infer<typeof ByokVerifyResponseSchema>;

export const BackgroundQuotaStatusSchema = z.object({
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rankingCallsUsed: z.number().int().nonnegative(),
  rankingCallsLimit: z.number().int().positive(),
  rankingHighMatchCount: z.number().int().nonnegative(),
  rankingHighMatchLimit: z.number().int().positive(),
  outreachCallsUsed: z.number().int().nonnegative(),
  outreachCallsLimit: z.number().int().positive(),
});

export type BackgroundQuotaStatus = z.infer<typeof BackgroundQuotaStatusSchema>;
