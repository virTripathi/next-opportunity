export type AppEdition = 'community' | 'pro' | 'enterprise';

export interface FeatureFlags {
  multiTenant: boolean;
  cloudSync: boolean;
  telegramBot: boolean;
  browserExtensionCompanion: boolean;
  automatedApplication: boolean;
  frontierLlmModels: boolean;
  customLlmHarness: boolean;
}

export interface LicenseStatus {
  tier: AppEdition;
  status: 'active' | 'trial' | 'expired' | 'unlicensed';
  expiresAt: string | null;
  features: string[];
}

export interface SystemBootstrapStatus {
  edition: AppEdition;
  version: string;
  isFirstTimeSetup: boolean;
  userCount: number;
  features: FeatureFlags;
  license: LicenseStatus;
  enabledConnectors: string[];
  activeLlmProvider: string;
}
