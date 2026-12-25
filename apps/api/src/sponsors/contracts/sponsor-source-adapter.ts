import type { RegisterCoverage } from '@runglane/shared-types';

export type SponsorEntityStatus = 'active' | 'historical' | 'sanctioned';

export interface NormalizedSponsorRecord {
  countryIso2: string;
  sourceId: string;
  legalName: string;
  normalizedName: string;
  registryIdentifier: string;
  status: SponsorEntityStatus;
  routes: string[];
  city?: string | null;
  meta?: Record<string, unknown>;
}

export abstract class SponsorSourceAdapter {
  abstract readonly sourceId: string;
  abstract readonly displayName: string;
  abstract readonly countryIso2: string;
  abstract readonly coverageType:
    Exclude<RegisterCoverage, 'no_public_register' | 'unknown'> | 'sanction_register';

  abstract fetchSponsors(): Promise<NormalizedSponsorRecord[]>;
}
