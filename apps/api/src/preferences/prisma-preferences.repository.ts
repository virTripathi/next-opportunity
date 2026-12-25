import { Injectable } from '@nestjs/common';
import {
  DEFAULT_RANKING_WEIGHTS,
  LocationOption,
  RankingWeights,
  SearchPreferences,
} from '@runglane/shared-types';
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
    const derivedLocations =
      dto.locations && dto.locations.length > 0
        ? dto.locations
        : (dto.preferredLocations ?? []).map((l) => l.label);

    const row = await this.prisma.searchPreferences.create({
      data: {
        userId,
        name: dto.name ?? 'default',
        targetTitles: JSON.stringify(dto.targetTitles ?? []),
        skills: JSON.stringify(dto.skills ?? []),
        locations: JSON.stringify(derivedLocations),
        preferredLocationsJson: JSON.stringify(dto.preferredLocations ?? []),
        authorizedCountries: JSON.stringify(dto.authorizedCountries ?? []),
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

    const syncedLocations =
      dto.locations !== undefined
        ? dto.locations
        : dto.preferredLocations !== undefined
          ? dto.preferredLocations.map((l) => l.label)
          : undefined;

    const row = await this.prisma.searchPreferences.update({
      where: { id },
      data: {
        ...(dto.targetTitles !== undefined && {
          targetTitles: JSON.stringify(dto.targetTitles),
        }),
        ...(dto.skills !== undefined && { skills: JSON.stringify(dto.skills) }),
        ...(syncedLocations !== undefined && { locations: JSON.stringify(syncedLocations) }),
        ...(dto.preferredLocations !== undefined && {
          preferredLocationsJson: JSON.stringify(dto.preferredLocations),
        }),
        ...(dto.authorizedCountries !== undefined && {
          authorizedCountries: JSON.stringify(dto.authorizedCountries),
        }),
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

  async findOrCreateForUser(userId: string): Promise<SearchPreferences<Date>> {
    const forUser = await this.findByUserId(userId);
    if (forUser) return forUser;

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

  async findAllUserPreferences(): Promise<SearchPreferences<Date>[]> {
    const rows = await this.prisma.searchPreferences.findMany({
      where: { userId: { not: null } },
      orderBy: { updatedAt: 'desc' },
    });
    const byUser = new Map<string, SearchPreferences<Date>>();
    for (const row of rows) {
      if (row.userId && !byUser.has(row.userId)) {
        byUser.set(row.userId, this.toSearchPreferences(row));
      }
    }
    return Array.from(byUser.values());
  }

  private toSearchPreferences(row: {
    id: string;
    userId?: string | null;
    name: string;
    targetTitles: string;
    skills: string;
    locations: string;
    preferredLocationsJson?: string | null;
    authorizedCountries?: string | null;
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
      preferredLocations: this.parseJsonTyped<LocationOption>(row.preferredLocationsJson),
      authorizedCountries: this.parseJson(row.authorizedCountries ?? '[]'),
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

  private parseJsonTyped<T>(value?: string | null): T[] {
    if (!value) return [];
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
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
