import { Injectable } from '@nestjs/common';
import {
  DEFAULT_RANKING_WEIGHTS,
  RankingWeights,
  SearchPreferences,
} from '@next-opportunity/shared-types';
import { PrismaService } from '../storage/prisma.service';
import { SearchPreferencesDto, UpdatePreferencesDto } from './dto/preferences.dto';
import { PreferencesRepository } from './preferences.repository';
import { NotFoundError } from '../common/errors';

/**
 * Prisma-backed implementation of PreferencesRepository.
 *
 * SQLite stores array and object fields as JSON strings; this class handles
 * serialization and deserialization at the persistence boundary.
 */
@Injectable()
export class PrismaPreferencesRepository implements PreferencesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findDefault(): Promise<SearchPreferences<Date> | null> {
    const row = await this.prisma.searchPreferences.findFirst({
      where: { name: 'default', userId: null },
      orderBy: { createdAt: 'asc' },
    });
    return row ? this.toSearchPreferences(row) : null;
  }

  async findById(id: string): Promise<SearchPreferences<Date> | null> {
    const row = await this.prisma.searchPreferences.findUnique({ where: { id } });
    return row ? this.toSearchPreferences(row) : null;
  }

  async create(dto: SearchPreferencesDto, userId?: string): Promise<SearchPreferences<Date>> {
    const row = await this.prisma.searchPreferences.create({
      data: {
        userId,
        name: dto.name ?? 'default',
        targetTitles: JSON.stringify(dto.targetTitles ?? []),
        skills: JSON.stringify(dto.skills ?? []),
        locations: JSON.stringify(dto.locations ?? []),
        workModes: JSON.stringify(dto.workModes ?? []),
        seniority: JSON.stringify(dto.seniority ?? []),
        excludedCompanies: JSON.stringify(dto.excludedCompanies ?? []),
        excludedKeywords: JSON.stringify(dto.excludedKeywords ?? []),
        rankingWeights: JSON.stringify(dto.rankingWeights ?? DEFAULT_RANKING_WEIGHTS),
      },
    });
    return this.toSearchPreferences(row);
  }

  async update(id: string, dto: UpdatePreferencesDto): Promise<SearchPreferences<Date>> {
    const existing = await this.prisma.searchPreferences.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError('SearchPreferences', id);
    }

    const row = await this.prisma.searchPreferences.update({
      where: { id },
      data: {
        ...(dto.targetTitles !== undefined && {
          targetTitles: JSON.stringify(dto.targetTitles),
        }),
        ...(dto.skills !== undefined && { skills: JSON.stringify(dto.skills) }),
        ...(dto.locations !== undefined && { locations: JSON.stringify(dto.locations) }),
        ...(dto.workModes !== undefined && { workModes: JSON.stringify(dto.workModes) }),
        ...(dto.seniority !== undefined && { seniority: JSON.stringify(dto.seniority) }),
        ...(dto.excludedCompanies !== undefined && {
          excludedCompanies: JSON.stringify(dto.excludedCompanies),
        }),
        ...(dto.excludedKeywords !== undefined && {
          excludedKeywords: JSON.stringify(dto.excludedKeywords),
        }),
        ...(dto.rankingWeights !== undefined && {
          rankingWeights: JSON.stringify(dto.rankingWeights),
        }),
      },
    });
    return this.toSearchPreferences(row);
  }

  async findOrCreateDefault(): Promise<SearchPreferences<Date>> {
    const existing = await this.findDefault();
    if (existing) return existing;
    return this.create({ name: 'default' } as SearchPreferencesDto);
  }

  async findByUserId(userId: string): Promise<SearchPreferences<Date> | null> {
    const row = await this.prisma.searchPreferences.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return row ? this.toSearchPreferences(row) : null;
  }

  async findLatestConfigured(): Promise<SearchPreferences<Date> | null> {
    const row = await this.prisma.searchPreferences.findFirst({
      where: {
        OR: [{ NOT: { skills: '[]' } }, { NOT: { targetTitles: '[]' } }],
      },
      orderBy: { updatedAt: 'desc' },
    });
    return row ? this.toSearchPreferences(row) : null;
  }

  async findOrCreateForUser(userId: string): Promise<SearchPreferences<Date>> {
    const forUser = await this.findByUserId(userId);
    if (forUser) return forUser;

    const defaultPrefs = await this.findDefault();
    if (defaultPrefs && !defaultPrefs.userId) {
      const updated = await this.prisma.searchPreferences.update({
        where: { id: defaultPrefs.id },
        data: { userId },
      });
      return this.toSearchPreferences(updated);
    }

    return this.create(
      {
        name: 'default',
        targetTitles: [],
        skills: [],
        locations: [],
        workModes: [],
        seniority: [],
        excludedCompanies: [],
        excludedKeywords: [],
        rankingWeights: DEFAULT_RANKING_WEIGHTS,
      } as SearchPreferencesDto,
      userId,
    );
  }

  private toSearchPreferences(row: {
    id: string;
    userId?: string | null;
    name: string;
    targetTitles: string;
    skills: string;
    locations: string;
    workModes: string;
    seniority: string;
    excludedCompanies: string;
    excludedKeywords: string;
    rankingWeights?: string | null;
    createdAt: Date;
    updatedAt: Date;
  }): SearchPreferences<Date> {
    return {
      id: row.id,
      userId: row.userId ?? undefined,
      name: row.name,
      targetTitles: this.parseJson(row.targetTitles),
      skills: this.parseJson(row.skills),
      locations: this.parseJson(row.locations),
      workModes: this.parseJson(row.workModes),
      seniority: this.parseJson(row.seniority),
      excludedCompanies: this.parseJson(row.excludedCompanies),
      excludedKeywords: this.parseJson(row.excludedKeywords),
      rankingWeights: this.parseWeights(row.rankingWeights),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private parseJson(value: string): string[] {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private parseWeights(value?: string | null): RankingWeights {
    if (!value) return DEFAULT_RANKING_WEIGHTS;
    try {
      const parsed = JSON.parse(value);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        typeof parsed.experience === 'number' &&
        typeof parsed.skills === 'number' &&
        typeof parsed.title === 'number' &&
        typeof parsed.workMode === 'number' &&
        typeof parsed.compensation === 'number'
      ) {
        return parsed as RankingWeights;
      }
      return DEFAULT_RANKING_WEIGHTS;
    } catch {
      return DEFAULT_RANKING_WEIGHTS;
    }
  }
}
