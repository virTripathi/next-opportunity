import { Injectable } from '@nestjs/common';
import { SponsorSourceAdapter } from './contracts/sponsor-source-adapter';

@Injectable()
export class SponsorAdapterRegistry {
  private readonly adapters = new Map<string, SponsorSourceAdapter>();

  register(adapter: SponsorSourceAdapter): void {
    this.adapters.set(adapter.sourceId, adapter);
  }

  getAll(): SponsorSourceAdapter[] {
    return Array.from(this.adapters.values());
  }

  getBySourceIds(sourceIds?: string[]): SponsorSourceAdapter[] {
    if (!sourceIds || sourceIds.length === 0) {
      return this.getAll();
    }
    return sourceIds
      .map((id) => this.adapters.get(id))
      .filter((a): a is SponsorSourceAdapter => Boolean(a));
  }
}
