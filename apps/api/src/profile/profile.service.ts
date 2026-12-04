import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { CandidateProfile, CandidateExperience } from '@next-opportunity/shared-types';
import { PrismaService } from '../storage/prisma.service';
import { CreateExperienceDto, UpdateExperienceDto, UpsertProfileDto } from './dto/profile.dto';

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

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
    const data = {
      name: dto.name,
      headline: dto.headline,
      bio: dto.bio,
      openToRelocation: dto.openToRelocation,
      relocationLocations: JSON.stringify(dto.relocationLocations),
      needsVisaSponsorship: dto.needsVisaSponsorship,
      citizenship: dto.citizenship,
      targetWorkTypes: JSON.stringify(dto.targetWorkTypes),
      targetWorkModes: JSON.stringify(dto.targetWorkModes),
      targetSeniority: JSON.stringify(dto.targetSeniority),
      targetLocations: JSON.stringify(dto.targetLocations),
      targetTitles: JSON.stringify(dto.targetTitles),
      skills: JSON.stringify(dto.skills),
      excludedCompanies: JSON.stringify(dto.excludedCompanies),
      excludedKeywords: JSON.stringify(dto.excludedKeywords),
      currentCompensation: dto.currentCompensation ?? null,
      targetCompensation: dto.targetCompensation ?? null,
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
        ...data,
      },
      update: data,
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
