import { Injectable } from '@nestjs/common';
import { PrismaService } from '../storage/prisma.service';
import type {
  NormalizedSponsorRecord,
  SponsorEntityStatus,
} from './contracts/sponsor-source-adapter';
import { SponsorEntityRecord, SponsorsRepository } from './sponsors.repository';

@Injectable()
export class PrismaSponsorsRepository implements SponsorsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async replaceSourceSponsors(
    sourceId: string,
    countryIso2: string,
    records: NormalizedSponsorRecord[],
  ): Promise<number> {
    const deduped = new Map<string, NormalizedSponsorRecord>();
    for (const rec of records) {
      if (!rec.normalizedName) continue;
      const key = `${rec.countryIso2}:${rec.sourceId}:${rec.normalizedName}:${rec.registryIdentifier}`;
      const existing = deduped.get(key);
      if (existing) {
        const mergedRoutes = Array.from(new Set([...existing.routes, ...rec.routes]));
        existing.routes = mergedRoutes;
      } else {
        deduped.set(key, { ...rec });
      }
    }

    const rows = Array.from(deduped.values()).map((rec) => ({
      countryIso2: rec.countryIso2.toUpperCase(),
      sourceId: rec.sourceId,
      legalName: rec.legalName,
      normalizedName: rec.normalizedName,
      registryIdentifier: rec.registryIdentifier,
      status: rec.status,
      routesJson: JSON.stringify(rec.routes),
      city: rec.city ?? null,
      metaJson: JSON.stringify(rec.meta ?? {}),
      lastSeenAt: new Date(),
    }));

    await this.prisma.$transaction(
      async (tx) => {
        await tx.sponsorEntity.deleteMany({
          where: { sourceId, countryIso2: countryIso2.toUpperCase() },
        });
        const chunkSize = 2000;
        for (let i = 0; i < rows.length; i += chunkSize) {
          await tx.sponsorEntity.createMany({
            data: rows.slice(i, i + chunkSize),
            skipDuplicates: true,
          });
        }
      },
      { timeout: 120_000 },
    );

    return rows.length;
  }

  async findExactMatches(
    countryIso2: string,
    normalizedName: string,
  ): Promise<SponsorEntityRecord[]> {
    if (!normalizedName) return [];
    const rows = await this.prisma.sponsorEntity.findMany({
      where: {
        countryIso2: countryIso2.toUpperCase(),
        normalizedName,
      },
      take: 10,
    });
    return rows.map((r) => this.toRecord(r));
  }

  async findPrefixMatches(
    countryIso2: string,
    prefixToken: string,
    limit = 20,
  ): Promise<SponsorEntityRecord[]> {
    if (!prefixToken || prefixToken.length < 3) return [];
    const rows = await this.prisma.sponsorEntity.findMany({
      where: {
        countryIso2: countryIso2.toUpperCase(),
        normalizedName: { startsWith: prefixToken },
      },
      take: limit,
    });
    return rows.map((r) => this.toRecord(r));
  }

  async countCountryEntities(countryIso2: string): Promise<number> {
    return this.prisma.sponsorEntity.count({
      where: { countryIso2: countryIso2.toUpperCase() },
    });
  }

  async startSyncRun(sourceId: string, countryIso2: string): Promise<string> {
    const run = await this.prisma.sponsorSyncRun.create({
      data: {
        sourceId,
        countryIso2: countryIso2.toUpperCase(),
        status: 'running',
      },
    });
    return run.id;
  }

  async finishSyncRun(
    runId: string,
    status: 'completed' | 'failed',
    recordsProcessed: number,
    errorMessage?: string | null,
  ): Promise<void> {
    await this.prisma.sponsorSyncRun.update({
      where: { id: runId },
      data: {
        status,
        recordsProcessed,
        errorMessage: errorMessage ?? null,
        completedAt: new Date(),
      },
    });
  }

  private toRecord(row: {
    id: string;
    countryIso2: string;
    sourceId: string;
    legalName: string;
    normalizedName: string;
    registryIdentifier: string;
    status: string;
    routesJson: string;
    city: string | null;
  }): SponsorEntityRecord {
    let routes: string[] = [];
    try {
      const parsed = JSON.parse(row.routesJson);
      if (Array.isArray(parsed)) {
        routes = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      routes = [];
    }

    return {
      id: row.id,
      countryIso2: row.countryIso2,
      sourceId: row.sourceId,
      legalName: row.legalName,
      normalizedName: row.normalizedName,
      registryIdentifier: row.registryIdentifier,
      status: row.status as SponsorEntityStatus,
      routes,
      city: row.city,
    };
  }
}
