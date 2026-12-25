import { Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CandidateProfile,
  CandidateExperience,
  OnboardingReadiness,
  UserDocument,
} from '@runglane/shared-types';
import { AppConfig } from '../config/configuration';
import { PrismaService } from '../storage/prisma.service';
import { PreferencesService } from '../preferences/preferences.service';
import { CreateExperienceDto, UpdateExperienceDto, UpsertProfileDto } from './dto/profile.dto';

@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly preferencesService?: PreferencesService,
    @Optional() private readonly configService?: ConfigService<AppConfig, true>,
  ) {}

  /**
   * Computes onboarding and AI capability readiness for the authenticated candidate.
   */
  async getReadiness(userId: string): Promise<OnboardingReadiness> {
    if (!userId) {
      throw new UnauthorizedException('Authenticated user ID is required');
    }

    const [user, profile, cvCount] = await Promise.all([
      typeof this.prisma.user?.findUnique === 'function'
        ? this.prisma.user.findUnique({
            where: { id: userId },
            select: { freeCvExtractionUsedAt: true },
          })
        : Promise.resolve(null),
      this.prisma.userProfile.findUnique({
        where: { id: userId },
        select: { skills: true, targetTitles: true },
      }),
      typeof this.prisma.userDocument?.count === 'function'
        ? this.prisma.userDocument.count({ where: { userId, type: 'cv' } })
        : Promise.resolve(0),
    ]);

    const skills = this.safeParseJson<unknown[]>(profile?.skills ?? '[]', []);
    const titles = this.safeParseJson<unknown[]>(profile?.targetTitles ?? '[]', []);

    const provider = this.configService?.get('RANKING_PROVIDER', { infer: true }) ?? 'baseline';
    const geminiApiKey = this.configService?.get('GEMINI_API_KEY', { infer: true });
    const serverLlmConfigured =
      (provider === 'gemini' && Boolean(geminiApiKey?.trim())) || provider === 'ollama';

    return {
      hasProfileCriteria: skills.length > 0 || titles.length > 0,
      hasCvDocument: cvCount > 0,
      skillsCount: skills.length,
      targetTitlesCount: titles.length,
      freeCvExtractionAvailable: !user?.freeCvExtractionUsedAt,
      serverLlmConfigured,
      serverFallbackRanking: provider === 'baseline',
    };
  }

  /**
   * Retrieves profile by ID or returns the default candidate profile.
   */
  async getProfile(userId: string): Promise<CandidateProfile<Date>> {
    if (!userId) {
      throw new UnauthorizedException('Authenticated user ID is required');
    }
    let profile = await this.prisma.userProfile.findUnique({
      where: { id: userId },
      include: {
        user: {
          select: {
            email: true,
            documents: {
              orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
            },
            experiences: {
              orderBy: [{ isCurrent: 'desc' }, { displayOrder: 'asc' }, { startDate: 'desc' }],
            },
          },
        },
      },
    });

    if (!profile) {
      // Ensure User exists before creating UserProfile to satisfy FK constraint
      let user = await this.prisma.user.findUnique({ where: { id: userId } });
      if (!user) {
        user = await this.prisma.user.upsert({
          where: { id: userId },
          update: {},
          create: {
            id: userId,
            email: `${userId}@local.dev`,
            role: 'user',
          },
        });
      }

      profile = await this.prisma.userProfile.create({
        data: {
          id: userId,
          name: 'Candidate',
          headline: 'Software Engineer',
          targetWorkTypes: JSON.stringify(['full_time', 'b2b']),
          targetWorkModes: JSON.stringify(['remote']),
          targetSeniority: JSON.stringify(['senior']),
        },
        include: {
          user: {
            select: {
              email: true,
              documents: {
                orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
              },
              experiences: {
                orderBy: [{ isCurrent: 'desc' }, { displayOrder: 'asc' }, { startDate: 'desc' }],
              },
            },
          },
        },
      });
    }

    return this.deserializeProfile(profile);
  }

  async upsertProfile(userId: string, dto: UpsertProfileDto): Promise<CandidateProfile<Date>> {
    if (!userId) {
      throw new UnauthorizedException('Authenticated user ID is required');
    }
    const createData = {
      name: dto.name ?? 'Candidate',
      headline: dto.headline ?? null,
      bio: dto.bio ?? null,
      openToRelocation: dto.openToRelocation ?? false,
      relocationLocations: JSON.stringify(dto.relocationLocations ?? []),
      needsVisaSponsorship: dto.needsVisaSponsorship ?? false,
      citizenship: dto.citizenship ?? null,
      authorizedCountries: JSON.stringify(dto.authorizedCountries ?? []),
      preferredLocationsJson: JSON.stringify(dto.preferredLocations ?? []),
      targetWorkTypes: JSON.stringify(dto.targetWorkTypes ?? ['full_time']),
      targetWorkModes: JSON.stringify(dto.targetWorkModes ?? ['remote']),
      targetSeniority: JSON.stringify(dto.targetSeniority ?? ['senior']),
      targetLocations: JSON.stringify(
        dto.targetLocations ?? (dto.preferredLocations ?? []).map((l) => l.label),
      ),
      targetTitles: JSON.stringify(dto.targetTitles ?? []),
      skills: JSON.stringify(dto.skills ?? []),
      excludedCompanies: JSON.stringify(dto.excludedCompanies ?? []),
      excludedKeywords: JSON.stringify(dto.excludedKeywords ?? []),
      currentCompensation: dto.currentCompensation ?? null,
      targetCompensation: dto.targetCompensation ?? null,
    };

    const updateData: Record<string, unknown> = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.headline !== undefined && { headline: dto.headline }),
      ...(dto.bio !== undefined && { bio: dto.bio }),
      ...(dto.openToRelocation !== undefined && { openToRelocation: dto.openToRelocation }),
      ...(dto.relocationLocations !== undefined && {
        relocationLocations: JSON.stringify(dto.relocationLocations),
      }),
      ...(dto.needsVisaSponsorship !== undefined && {
        needsVisaSponsorship: dto.needsVisaSponsorship,
      }),
      ...(dto.citizenship !== undefined && { citizenship: dto.citizenship }),
      ...(dto.authorizedCountries !== undefined && {
        authorizedCountries: JSON.stringify(dto.authorizedCountries),
      }),
      ...(dto.preferredLocations !== undefined && {
        preferredLocationsJson: JSON.stringify(dto.preferredLocations),
        ...(dto.targetLocations === undefined && {
          targetLocations: JSON.stringify(dto.preferredLocations.map((l) => l.label)),
        }),
      }),
      ...(dto.targetWorkTypes !== undefined && {
        targetWorkTypes: JSON.stringify(dto.targetWorkTypes),
      }),
      ...(dto.targetWorkModes !== undefined && {
        targetWorkModes: JSON.stringify(dto.targetWorkModes),
      }),
      ...(dto.targetSeniority !== undefined && {
        targetSeniority: JSON.stringify(dto.targetSeniority),
      }),
      ...(dto.targetLocations !== undefined && {
        targetLocations: JSON.stringify(dto.targetLocations),
      }),
      ...(dto.targetTitles !== undefined && {
        targetTitles: JSON.stringify(dto.targetTitles),
      }),
      ...(dto.skills !== undefined && { skills: JSON.stringify(dto.skills) }),
      ...(dto.excludedCompanies !== undefined && {
        excludedCompanies: JSON.stringify(dto.excludedCompanies),
      }),
      ...(dto.excludedKeywords !== undefined && {
        excludedKeywords: JSON.stringify(dto.excludedKeywords),
      }),
      ...(dto.currentCompensation !== undefined && {
        currentCompensation: dto.currentCompensation,
      }),
      ...(dto.targetCompensation !== undefined && {
        targetCompensation: dto.targetCompensation,
      }),
    };

    // Ensure parent User exists
    let user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      user = await this.prisma.user.upsert({
        where: { id: userId },
        update: {},
        create: {
          id: userId,
          email: `${userId}@local.dev`,
          role: 'user',
        },
      });
    }

    const profile = await this.prisma.userProfile.upsert({
      where: { id: userId },
      create: {
        id: userId,
        ...createData,
      },
      update: updateData,
      include: {
        user: {
          select: {
            email: true,
            documents: {
              orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
            },
            experiences: {
              orderBy: [{ isCurrent: 'desc' }, { displayOrder: 'asc' }, { startDate: 'desc' }],
            },
          },
        },
      },
    });

    if (this.preferencesService) {
      const prefSync: Record<string, unknown> = {
        ...(dto.skills !== undefined && {
          skills: dto.skills.map((s) => s.name).filter(Boolean),
        }),
        ...(dto.targetTitles !== undefined && { targetTitles: dto.targetTitles }),
        ...(dto.targetWorkModes !== undefined && { workModes: dto.targetWorkModes }),
        ...(dto.targetSeniority !== undefined && { seniority: dto.targetSeniority }),
        ...(dto.targetLocations !== undefined && { locations: dto.targetLocations }),
        ...(dto.preferredLocations !== undefined && {
          preferredLocations: dto.preferredLocations,
          ...(dto.targetLocations === undefined && {
            locations: dto.preferredLocations.map((l) => l.label),
          }),
        }),
        ...(dto.authorizedCountries !== undefined && {
          authorizedCountries: dto.authorizedCountries,
        }),
        ...(dto.excludedCompanies !== undefined && {
          excludedCompanies: dto.excludedCompanies,
        }),
        ...(dto.excludedKeywords !== undefined && { excludedKeywords: dto.excludedKeywords }),
      };

      if (Object.keys(prefSync).length > 0) {
        await this.preferencesService.updateForUser(userId, prefSync);
      }
    }

    return this.deserializeProfile(profile);
  }

  // ---------------------------------------------------------------------------
  // Work Experiences & Past Projects
  // ---------------------------------------------------------------------------

  async listExperiences(userId: string): Promise<CandidateExperience<Date>[]> {
    if (!userId) {
      throw new UnauthorizedException('Authenticated user ID is required');
    }
    const experiences = await this.prisma.userExperience.findMany({
      where: { userId },
      orderBy: [{ isCurrent: 'desc' }, { displayOrder: 'asc' }, { startDate: 'desc' }],
    });

    return experiences.map((exp) => ({
      ...exp,
      skills: this.safeParseJson(exp.skills, []),
    }));
  }

  async addExperience(
    userId: string,
    dto: CreateExperienceDto,
  ): Promise<CandidateExperience<Date>> {
    if (!userId) {
      throw new UnauthorizedException('Authenticated user ID is required');
    }
    // Ensure profile exists
    await this.getProfile(userId);

    const exp = await this.prisma.userExperience.create({
      data: {
        userId,
        type: dto.type,
        title: dto.title,
        company: dto.company,
        location: dto.location,
        workMode: dto.workMode,
        employmentType: dto.employmentType,
        startDate: dto.startDate ? new Date(dto.startDate) : null,
        endDate: dto.endDate ? new Date(dto.endDate) : null,
        isCurrent: dto.isCurrent,
        summary: dto.summary,
        skills: JSON.stringify(dto.skills),
        notes: dto.notes,
        projectUrl: dto.projectUrl,
        displayOrder: dto.displayOrder,
      },
    });

    return {
      ...exp,
      skills: this.safeParseJson(exp.skills, []),
    };
  }

  async updateExperience(id: string, dto: UpdateExperienceDto): Promise<CandidateExperience<Date>> {
    const existing = await this.prisma.userExperience.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Experience entry with ID "${id}" not found`);
    }

    const exp = await this.prisma.userExperience.update({
      where: { id },
      data: {
        ...(dto.type ? { type: dto.type } : {}),
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.company !== undefined ? { company: dto.company } : {}),
        ...(dto.location !== undefined ? { location: dto.location } : {}),
        ...(dto.workMode !== undefined ? { workMode: dto.workMode } : {}),
        ...(dto.employmentType !== undefined ? { employmentType: dto.employmentType } : {}),
        ...(dto.startDate !== undefined
          ? { startDate: dto.startDate ? new Date(dto.startDate) : null }
          : {}),
        ...(dto.endDate !== undefined
          ? { endDate: dto.endDate ? new Date(dto.endDate) : null }
          : {}),
        ...(dto.isCurrent !== undefined ? { isCurrent: dto.isCurrent } : {}),
        ...(dto.summary !== undefined ? { summary: dto.summary } : {}),
        ...(dto.skills !== undefined ? { skills: JSON.stringify(dto.skills) } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        ...(dto.projectUrl !== undefined ? { projectUrl: dto.projectUrl } : {}),
        ...(dto.displayOrder !== undefined ? { displayOrder: dto.displayOrder } : {}),
      },
    });

    return {
      ...exp,
      skills: this.safeParseJson(exp.skills, []),
    };
  }

  async deleteExperience(id: string): Promise<CandidateExperience<Date>> {
    const existing = await this.prisma.userExperience.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Experience entry with ID "${id}" not found`);
    }

    const deleted = await this.prisma.userExperience.delete({
      where: { id },
    });

    return {
      ...deleted,
      skills: this.safeParseJson(deleted.skills, []),
    };
  }

  // ---------------------------------------------------------------------------
  // Serialization Helpers
  // ---------------------------------------------------------------------------

  private deserializeProfile<
    T extends {
      id: string;
      userId?: string | null;
      name: string;
      headline?: string | null;
      bio?: string | null;
      openToRelocation?: boolean;
      relocationLocations: string;
      needsVisaSponsorship?: boolean;
      citizenship?: string | null;
      authorizedCountries?: string;
      preferredLocationsJson?: string;
      targetWorkTypes: string;
      targetWorkModes: string;
      targetSeniority: string;
      targetLocations: string;
      targetTitles: string;
      skills: string;
      excludedCompanies: string;
      excludedKeywords: string;
      currentCompensation?: string | null;
      targetCompensation?: string | null;
      createdAt?: Date;
      updatedAt?: Date;
      experiences?: Array<Record<string, unknown> & { skills: string }>;
      user?: {
        email: string;
        experiences?: Array<Record<string, unknown> & { skills: string }>;
        documents?: unknown[];
      } | null;
      email?: string | null;
    },
  >(raw: T): CandidateProfile<Date> {
    const rawExperiences = raw.user?.experiences ?? raw.experiences ?? [];
    const rawDocuments = raw.user?.documents ?? (raw as { documents?: unknown[] }).documents ?? [];
    return {
      ...raw,
      id: raw.id,
      userId: raw.id,
      name: raw.name,
      email: raw.user?.email ?? raw.email ?? null,
      headline: raw.headline ?? null,
      bio: raw.bio ?? null,
      openToRelocation: raw.openToRelocation ?? false,
      relocationLocations: this.safeParseJson(raw.relocationLocations, []),
      needsVisaSponsorship: raw.needsVisaSponsorship ?? false,
      citizenship: raw.citizenship ?? null,
      authorizedCountries: this.safeParseJson(raw.authorizedCountries ?? '[]', []),
      preferredLocations: this.safeParseJson(raw.preferredLocationsJson ?? '[]', []),
      targetWorkTypes: this.safeParseJson(raw.targetWorkTypes, []),
      targetWorkModes: this.safeParseJson(raw.targetWorkModes, []),
      targetSeniority: this.safeParseJson(raw.targetSeniority, []),
      targetLocations: this.safeParseJson(raw.targetLocations, []),
      targetTitles: this.safeParseJson(raw.targetTitles, []),
      skills: this.safeParseJson(raw.skills, []),
      excludedCompanies: this.safeParseJson(raw.excludedCompanies, []),
      excludedKeywords: this.safeParseJson(raw.excludedKeywords, []),
      currentCompensation: raw.currentCompensation ?? null,
      targetCompensation: raw.targetCompensation ?? null,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      documents: rawDocuments as UserDocument<Date>[],
      experiences: rawExperiences.map((exp) => ({
        ...exp,
        skills: this.safeParseJson(exp.skills, []),
      })) as unknown as CandidateExperience<Date>[],
    };
  }

  private safeParseJson<T>(str: string, fallback: T): T {
    try {
      return JSON.parse(str) as T;
    } catch {
      return fallback;
    }
  }
}
