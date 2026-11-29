import { Injectable, Logger } from '@nestjs/common';
import {
  DocumentExtractionResult,
  DocumentSeniority as Seniority,
  DocumentWorkMode as WorkMode,
  ExtractedSkill,
  ExtractionDiff,
  RawExtractedData,
} from '@next-opportunity/shared-types';

export interface CandidateContext {
  profile?: {
    headline?: string | null;
    bio?: string | null;
    skills?: Array<{ name: string; years?: number; level?: string }> | string[] | null;
    targetTitles?: string[] | null;
    targetSeniority?: string[] | null;
    targetWorkModes?: string[] | null;
  } | null;
  preferences?: {
    skills?: string[] | null;
    targetTitles?: string[] | null;
    seniority?: string[] | null;
    workModes?: string[] | null;
  } | null;
}

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  /**
   * Compares extracted document entities against active candidate profile and search preferences.
   * Produces a clean, non-destructive diff preview.
   */
  computeDiff(extracted: RawExtractedData, context: CandidateContext): ExtractionDiff {
    // 1. Reconcile Skills
    const profileSkills = this.normalizeProfileSkills(context.profile?.skills);
    const preferenceSkills = context.preferences?.skills ?? [];
    const existingSkillNamesLower = new Set<string>([
      ...profileSkills.map((s) => s.toLowerCase()),
      ...preferenceSkills.map((s) => s.toLowerCase()),
    ]);

    const skillsToAdd: ExtractedSkill[] = [];
    const skillsExisting: string[] = [];

    for (const skill of extracted.skills) {
      const lower = skill.name.toLowerCase();
      if (existingSkillNamesLower.has(lower)) {
        if (!skillsExisting.includes(skill.name)) {
          skillsExisting.push(skill.name);
        }
      } else {
        skillsToAdd.push(skill);
      }
    }

    // 2. Reconcile Target Titles
    const profileTitles = context.profile?.targetTitles ?? [];
    const preferenceTitles = context.preferences?.targetTitles ?? [];
    const existingTitlesLower = new Set<string>([
      ...profileTitles.map((t) => t.toLowerCase()),
      ...preferenceTitles.map((t) => t.toLowerCase()),
    ]);

    const titlesToAdd: string[] = [];
    const titlesExisting: string[] = [];

    for (const title of extracted.targetTitles) {
      const lower = title.toLowerCase();
      if (existingTitlesLower.has(lower)) {
        if (!titlesExisting.includes(title)) {
          titlesExisting.push(title);
        }
      } else {
        if (!titlesToAdd.includes(title)) {
          titlesToAdd.push(title);
        }
      }
    }

    // 3. Reconcile Seniority
    const profileSeniority = context.profile?.targetSeniority ?? [];
    const preferenceSeniority = context.preferences?.seniority ?? [];
    const existingSeniority = new Set<string>([
      ...profileSeniority.map((s) => s.toLowerCase()),
      ...preferenceSeniority.map((s) => s.toLowerCase()),
    ]);

    const suggestedSeniority: Seniority[] = extracted.inferredSeniority.filter(
      (s) => !existingSeniority.has(s.toLowerCase()),
    );

    // 4. Reconcile Work Modes
    const profileWorkModes = context.profile?.targetWorkModes ?? [];
    const preferenceWorkModes = context.preferences?.workModes ?? [];
    const existingWorkModes = new Set<string>([
      ...profileWorkModes.map((m) => m.toLowerCase()),
      ...preferenceWorkModes.map((m) => m.toLowerCase()),
    ]);

    const suggestedWorkModes: WorkMode[] = extracted.inferredWorkModes.filter(
      (m) => !existingWorkModes.has(m.toLowerCase()),
    );

    return {
      skillsToAdd,
      skillsExisting,
      titlesToAdd,
      titlesExisting,
      suggestedSeniority,
      suggestedWorkModes,
    };
  }

  /**
   * Combines raw extracted data and calculated diff into a final DocumentExtractionResult.
   */
  buildResult(
    extracted: RawExtractedData,
    diff: ExtractionDiff,
    metadata: {
      documentId?: string;
      documentTitle?: string;
      modelUsed: string;
    },
  ): DocumentExtractionResult {
    return {
      documentId: metadata.documentId,
      documentTitle: metadata.documentTitle,
      extractedAt: new Date().toISOString(),
      modelUsed: metadata.modelUsed,
      headline: extracted.headline,
      bioSummary: extracted.bioSummary,
      skills: extracted.skills,
      targetTitles: extracted.targetTitles,
      inferredSeniority: extracted.inferredSeniority,
      inferredWorkModes: extracted.inferredWorkModes,
      experiences: extracted.experiences,
      autofillContact: extracted.autofillContact,
      educations: extracted.educations,
      certifications: extracted.certifications,
      languages: extracted.languages,
      diff,
    };
  }

  private normalizeProfileSkills(skills?: Array<{ name: string }> | string[] | null): string[] {
    if (!skills || !Array.isArray(skills)) return [];
    return skills.map((s) => (typeof s === 'string' ? s : s.name));
  }
}
