import { Injectable, Logger } from '@nestjs/common';
import { SponsorAdapterRegistry } from './sponsor-adapter.registry';
import { SponsorsRepository } from './sponsors.repository';
import { parseAuSponsorCsv } from './adapters/au-abf-sanctions.adapter';
import type { SponsorEntityStatus } from './contracts/sponsor-source-adapter';

export interface SponsorSyncResultItem {
  sourceId: string;
  countryIso2: string;
  status: 'completed' | 'failed';
  recordsProcessed: number;
  errorMessage?: string;
}

@Injectable()
export class SponsorSyncService {
  private readonly logger = new Logger(SponsorSyncService.name);

  constructor(
    private readonly registry: SponsorAdapterRegistry,
    private readonly sponsorsRepo: SponsorsRepository,
  ) {}

  async syncAll(sourceIds?: string[]): Promise<SponsorSyncResultItem[]> {
    const adapters = this.registry.getBySourceIds(sourceIds);
    const results: SponsorSyncResultItem[] = [];

    for (const adapter of adapters) {
      const runId = await this.sponsorsRepo.startSyncRun(adapter.sourceId, adapter.countryIso2);
      try {
        this.logger.log(
          `Syncing sponsor register "${adapter.sourceId}" (${adapter.countryIso2})...`,
        );
        const records = await adapter.fetchSponsors();
        const count = await this.sponsorsRepo.replaceSourceSponsors(
          adapter.sourceId,
          adapter.countryIso2,
          records,
        );
        await this.sponsorsRepo.finishSyncRun(runId, 'completed', count, null);
        this.logger.log(`Synced ${count} records from "${adapter.sourceId}"`);
        results.push({
          sourceId: adapter.sourceId,
          countryIso2: adapter.countryIso2,
          status: 'completed',
          recordsProcessed: count,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        await this.sponsorsRepo.finishSyncRun(runId, 'failed', 0, message);
        this.logger.error(`Failed syncing "${adapter.sourceId}": ${message}`);
        results.push({
          sourceId: adapter.sourceId,
          countryIso2: adapter.countryIso2,
          status: 'failed',
          recordsProcessed: 0,
          errorMessage: message,
        });
      }
    }

    return results;
  }

  async importAustralianCsv(
    csvText: string,
    status: SponsorEntityStatus = 'historical',
    sourceId = 'au_home_affairs_foi',
  ): Promise<number> {
    const records = parseAuSponsorCsv(csvText, sourceId, status);
    if (records.length === 0) {
      throw new Error('Australian sponsor CSV contained 0 valid rows');
    }
    return this.sponsorsRepo.replaceSourceSponsors(sourceId, 'AU', records);
  }
}
