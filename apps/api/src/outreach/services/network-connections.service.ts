import { Injectable } from '@nestjs/common';
import { NetworkConnectionRecord, OutreachPlatform } from '@next-opportunity/shared-types';
import { PrismaService } from '../../storage/prisma.service';
import { normalizeCompany } from '../../jobs/job-deduplication';

export function companiesMatch(a?: string | null, b?: string | null): boolean {
  const normA = normalizeCompany(a || '');
  const normB = normalizeCompany(b || '');
  if (!normA || !normB) return false;
  return (
    normA === normB ||
    (normA.length >= 3 && normB.includes(normA)) ||
    (normB.length >= 3 && normA.includes(normB))
  );
}

export interface UpsertNetworkConnectionInput {
  platform: OutreachPlatform;
  profileUrl: string;
  externalHandle?: string | null;
  fullName: string;
  normalizedName: string;
  headline?: string | null;
  company?: string | null;
}

@Injectable()
export class NetworkConnectionsService {
  constructor(private readonly prisma: PrismaService) {}

  async upsertFromProfile(
    userId: string,
    input: UpsertNetworkConnectionInput,
  ): Promise<NetworkConnectionRecord> {
    const normalizedCompany = input.company ? normalizeCompany(input.company) || null : null;
    const now = new Date();

    const row = await this.prisma.networkConnection.upsert({
      where: {
        userId_profileUrl: {
          userId,
          profileUrl: input.profileUrl,
        },
      },
      create: {
        userId,
        platform: input.platform,
        profileUrl: input.profileUrl,
        externalHandle: input.externalHandle ?? null,
        fullName: input.fullName.trim(),
        normalizedName: input.normalizedName,
        headline: input.headline ?? null,
        company: input.company ?? null,
        normalizedCompany,
        lastSeenAt: now,
      },
      update: {
        ...(input.externalHandle ? { externalHandle: input.externalHandle } : {}),
        fullName: input.fullName.trim(),
        normalizedName: input.normalizedName,
        ...(input.headline !== undefined && input.headline !== null
          ? { headline: input.headline }
          : {}),
        ...(input.company ? { company: input.company, normalizedCompany } : {}),
        lastSeenAt: now,
      },
    });

    return this.toRecord(row);
  }

  async listForUser(userId: string): Promise<NetworkConnectionRecord[]> {
    const rows = await this.prisma.networkConnection.findMany({
      where: { userId },
      orderBy: { lastSeenAt: 'desc' },
    });
    return rows.map((r) => this.toRecord(r));
  }

  filterMatchingCompany(
    connections: NetworkConnectionRecord[],
    company?: string | null,
  ): NetworkConnectionRecord[] {
    if (!company) return [];
    return connections.filter((c) => companiesMatch(c.company, company));
  }

  private toRecord(row: {
    id: string;
    userId: string;
    platform: string;
    profileUrl: string;
    externalHandle: string | null;
    fullName: string;
    headline: string | null;
    company: string | null;
    lastSeenAt: Date;
    createdAt: Date;
    updatedAt: Date;
  }): NetworkConnectionRecord {
    return {
      id: row.id,
      userId: row.userId,
      platform: row.platform as OutreachPlatform,
      profileUrl: row.profileUrl,
      externalHandle: row.externalHandle,
      fullName: row.fullName,
      headline: row.headline,
      company: row.company,
      lastSeenAt: row.lastSeenAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
