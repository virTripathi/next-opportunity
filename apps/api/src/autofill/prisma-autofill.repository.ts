import { Injectable } from '@nestjs/common';
import { PrismaService } from '../storage/prisma.service';
import {
  AutofillProfilePersistenceInput,
  AutofillRepository,
  StoredApplicationAnswerRecord,
  StoredUserAutofillAggregate,
  UpsertApplicationAnswerPersistenceItem,
} from './autofill.repository';
import {
  CreateCertificationInput,
  CreateEducationInput,
  CreateLanguageInput,
  UpdateCertificationInput,
  UpdateEducationInput,
  UpdateLanguageInput,
} from './dto/autofill-profile.dto';

function parseOptionalDate(val?: string | null): Date | null {
  if (!val) return null;
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

@Injectable()
export class PrismaAutofillRepository extends AutofillRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findUserAggregate(userId: string): Promise<StoredUserAutofillAggregate['user']> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        profile: {
          select: {
            name: true,
            headline: true,
            bio: true,
            citizenship: true,
            openToRelocation: true,
            needsVisaSponsorship: true,
            currentCompensation: true,
            targetCompensation: true,
            targetLocations: true,
            targetTitles: true,
            targetWorkModes: true,
            targetWorkTypes: true,
            targetSeniority: true,
            skills: true,
            relocationLocations: true,
          },
        },
        preferences: {
          take: 1,
          orderBy: { updatedAt: 'desc' },
          select: {
            locations: true,
            targetTitles: true,
            skills: true,
            workModes: true,
            seniority: true,
            excludedCompanies: true,
          },
        },
        autofillProfile: true,
        educations: {
          orderBy: [{ isCurrent: 'desc' }, { displayOrder: 'asc' }, { startDate: 'desc' }],
        },
        certifications: {
          orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
        },
        languages: {
          orderBy: { createdAt: 'asc' },
        },
        experiences: {
          orderBy: [{ isCurrent: 'desc' }, { displayOrder: 'asc' }, { startDate: 'desc' }],
        },
        documents: {
          where: { type: 'cv' },
          orderBy: [{ isPrimary: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            title: true,
            targetRole: true,
            fileName: true,
            mimeType: true,
            isPrimary: true,
            extractedText: true,
            updatedAt: true,
          },
        },
        applicationAnswers: {
          take: 100,
          orderBy: [{ usageCount: 'desc' }, { updatedAt: 'desc' }],
        },
      },
    });
  }

  async upsertAutofillProfile(userId: string, data: AutofillProfilePersistenceInput) {
    return this.prisma.candidateAutofillProfile.upsert({
      where: { userId },
      create: {
        userId,
        ...data,
        eeoEncrypted: data.eeoEncrypted ?? null,
      },
      update: data,
    });
  }

  async createEducation(userId: string, data: CreateEducationInput) {
    return this.prisma.candidateEducation.create({
      data: {
        userId,
        institution: data.institution,
        degree: data.degree ?? null,
        fieldOfStudy: data.fieldOfStudy ?? null,
        gpa: data.gpa ?? null,
        startDate: parseOptionalDate(data.startDate),
        endDate: parseOptionalDate(data.endDate),
        isCurrent: data.isCurrent ?? false,
        displayOrder: data.displayOrder ?? 0,
      },
    });
  }

  async updateEducation(id: string, data: UpdateEducationInput) {
    return this.prisma.candidateEducation.update({
      where: { id },
      data: {
        ...(data.institution !== undefined ? { institution: data.institution } : {}),
        ...(data.degree !== undefined ? { degree: data.degree ?? null } : {}),
        ...(data.fieldOfStudy !== undefined ? { fieldOfStudy: data.fieldOfStudy ?? null } : {}),
        ...(data.gpa !== undefined ? { gpa: data.gpa ?? null } : {}),
        ...(data.startDate !== undefined ? { startDate: parseOptionalDate(data.startDate) } : {}),
        ...(data.endDate !== undefined ? { endDate: parseOptionalDate(data.endDate) } : {}),
        ...(data.isCurrent !== undefined ? { isCurrent: data.isCurrent } : {}),
        ...(data.displayOrder !== undefined ? { displayOrder: data.displayOrder } : {}),
      },
    });
  }

  async deleteEducation(id: string): Promise<void> {
    await this.prisma.candidateEducation.delete({ where: { id } });
  }

  async createCertification(userId: string, data: CreateCertificationInput) {
    return this.prisma.candidateCertification.create({
      data: {
        userId,
        name: data.name,
        authority: data.authority ?? null,
        credentialId: data.credentialId ?? null,
        issueDate: parseOptionalDate(data.issueDate),
        expiryDate: parseOptionalDate(data.expiryDate),
        credentialUrl: data.credentialUrl ?? null,
      },
    });
  }

  async updateCertification(id: string, data: UpdateCertificationInput) {
    return this.prisma.candidateCertification.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.authority !== undefined ? { authority: data.authority ?? null } : {}),
        ...(data.credentialId !== undefined ? { credentialId: data.credentialId ?? null } : {}),
        ...(data.issueDate !== undefined ? { issueDate: parseOptionalDate(data.issueDate) } : {}),
        ...(data.expiryDate !== undefined
          ? { expiryDate: parseOptionalDate(data.expiryDate) }
          : {}),
        ...(data.credentialUrl !== undefined ? { credentialUrl: data.credentialUrl ?? null } : {}),
      },
    });
  }

  async deleteCertification(id: string): Promise<void> {
    await this.prisma.candidateCertification.delete({ where: { id } });
  }

  async createLanguage(userId: string, data: CreateLanguageInput) {
    return this.prisma.candidateLanguage.create({
      data: {
        userId,
        language: data.language,
        proficiency: data.proficiency ?? 'fluent',
      },
    });
  }

  async updateLanguage(id: string, data: UpdateLanguageInput) {
    return this.prisma.candidateLanguage.update({
      where: { id },
      data: {
        ...(data.language !== undefined ? { language: data.language } : {}),
        ...(data.proficiency !== undefined ? { proficiency: data.proficiency } : {}),
      },
    });
  }

  async deleteLanguage(id: string): Promise<void> {
    await this.prisma.candidateLanguage.delete({ where: { id } });
  }

  async listApplicationAnswers(userId: string): Promise<StoredApplicationAnswerRecord[]> {
    return this.prisma.applicationAnswer.findMany({
      where: { userId },
      orderBy: [{ usageCount: 'desc' }, { updatedAt: 'desc' }],
      take: 100,
    });
  }

  async upsertApplicationAnswers(
    userId: string,
    items: UpsertApplicationAnswerPersistenceItem[],
  ): Promise<StoredApplicationAnswerRecord[]> {
    if (items.length === 0) return [];
    const now = new Date();
    return this.prisma.$transaction(
      items.map((item) =>
        this.prisma.applicationAnswer.upsert({
          where: {
            userId_normalizedQuestion: {
              userId,
              normalizedQuestion: item.normalizedQuestion,
            },
          },
          create: {
            userId,
            normalizedQuestion: item.normalizedQuestion,
            questionText: item.questionText,
            canonicalSlot: item.canonicalSlot ?? null,
            answerText: item.answerText,
            answerFormat: item.answerFormat,
            source: item.source,
            jobTitle: item.jobTitle ?? null,
            company: item.company ?? null,
            usageCount: 1,
            lastUsedAt: now,
          },
          update: {
            questionText: item.questionText,
            canonicalSlot: item.canonicalSlot ?? undefined,
            answerText: item.answerText,
            answerFormat: item.answerFormat,
            source: item.source,
            jobTitle: item.jobTitle ?? undefined,
            company: item.company ?? undefined,
            usageCount: { increment: 1 },
            lastUsedAt: now,
          },
        }),
      ),
    );
  }

  async deleteApplicationAnswer(id: string): Promise<void> {
    await this.prisma.applicationAnswer.delete({ where: { id } });
  }
}
