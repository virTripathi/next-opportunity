import type {
  NormalizedSponsorRecord,
  SponsorEntityStatus,
} from './contracts/sponsor-source-adapter';

export interface SponsorEntityRecord {
  id: string;
  countryIso2: string;
  sourceId: string;
  legalName: string;
  normalizedName: string;
  registryIdentifier: string;
  status: SponsorEntityStatus;
  routes: string[];
  city: string | null;
}

export abstract class SponsorsRepository {
  abstract replaceSourceSponsors(
    sourceId: string,
    countryIso2: string,
    records: NormalizedSponsorRecord[],
  ): Promise<number>;

  abstract findExactMatches(
    countryIso2: string,
    normalizedName: string,
  ): Promise<SponsorEntityRecord[]>;

  abstract findPrefixMatches(
    countryIso2: string,
    prefixToken: string,
    limit?: number,
  ): Promise<SponsorEntityRecord[]>;

  abstract countCountryEntities(countryIso2: string): Promise<number>;

  abstract startSyncRun(sourceId: string, countryIso2: string): Promise<string>;
  abstract finishSyncRun(
    runId: string,
    status: 'completed' | 'failed',
    recordsProcessed: number,
    errorMessage?: string | null,
  ): Promise<void>;
}
