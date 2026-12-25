import { Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_RANKING_WEIGHTS,
  NormalizedJob,
  RankingScoreBreakdown,
  RankingWeights,
  SearchPreferences,
} from '@runglane/shared-types';
import { CandidateRankingContext } from '../contracts/ranking-provider';
import { parseCompensationSummary } from '../../autofill/autofill-normalizer.util';
import { evaluateJobSkillFit } from './job-skill-extractor';
import { extractSalaryFromText, inferWorkMode } from '../../common/text-utils';

export interface DeterministicEvaluationResult {
  finalScore: number;
  breakdown: RankingScoreBreakdown;
  explanation: string;
  matchedSkills: string[];
  missingSkills: string[];
}

/**
 * DeterministicScorerService — evaluates candidate-job fit using pure mathematical scoring
 * based on user-configured ranking weights (Experience, Skills, Title, Work Mode, Compensation).
 *
 * Guarantees:
 * - 100% reproducible and deterministic output
 * - Zero external AI network calls
 * - Proportional experience scoring (e.g. 3 yrs vs 4 yrs required = 75% credit)
 * - Strict normalization of user weights summing to 1.0
 */
@Injectable()
export class DeterministicScorerService {
  private readonly logger = new Logger(DeterministicScorerService.name);

  evaluate(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): DeterministicEvaluationResult {
    const weights = this.normalizeWeights(preferences.rankingWeights ?? DEFAULT_RANKING_WEIGHTS);

    // 1. Experience Dimension Score
    const requiredYears = this.extractRequiredYears(job);
    const candidateYears = this.resolveCandidateYears(candidateContext);
    const { score: experienceScore, reason: experienceReason } = this.scoreExperience(
      candidateYears,
      requiredYears,
    );

    const effectiveSkills =
      (preferences.skills?.length ?? 0) > 0
        ? preferences.skills
        : (candidateContext?.skillsWithYears?.map((s) => s.name) ?? []);
    const effectiveTitles =
      (preferences.targetTitles?.length ?? 0) > 0
        ? preferences.targetTitles
        : (candidateContext?.targetTitles ?? []);
    const effectiveWorkModes =
      (preferences.workModes?.length ?? 0) > 0
        ? preferences.workModes
        : (candidateContext?.targetWorkModes ?? []);

    // 2. Skills Dimension Score
    const {
      score: skillsScore,
      matchedSkills,
      missingSkills,
    } = this.scoreSkills(job, effectiveSkills);

    // 3. Title / Role Match Score
    const titleScore = this.scoreTitle(job.title, effectiveTitles);

    // 4. Work Mode / Location Score
    const resolvedWorkMode =
      job.workMode ?? inferWorkMode(job.location, job.title, undefined, job.description);
    const workModeScore = this.scoreWorkMode(resolvedWorkMode, effectiveWorkModes);

    // 5. Compensation Alignment Score
    const resolvedSalary = job.rawSalary ?? extractSalaryFromText(job.description);
    const compensationScore = this.scoreCompensation(
      resolvedSalary,
      candidateContext?.targetCompensation,
    );

    // Weighted aggregation
    const finalScoreRaw =
      weights.experience * experienceScore +
      weights.skills * skillsScore +
      weights.title * titleScore +
      weights.workMode * workModeScore +
      weights.compensation * compensationScore;

    // Prevent unrelated jobs with zero skill & title overlap from inheriting high neutral defaults
    const cappedScoreRaw =
      skillsScore === 0 && titleScore === 0 ? Math.min(finalScoreRaw, 0.35) : finalScoreRaw;

    // Apply penalty-only feasibility deductions (never inflate scores for location/sponsor match)
    const locationPenalty = candidateContext?.feasibility?.locationPenalty ?? 0;
    const sponsorshipPenalty = candidateContext?.feasibility?.sponsorshipPenalty ?? 0;
    const adjustedScoreRaw = Math.max(0.0, cappedScoreRaw - locationPenalty - sponsorshipPenalty);

    const finalScore = Math.min(1.0, Math.max(0.0, Number(adjustedScoreRaw.toFixed(4))));

    const breakdown: RankingScoreBreakdown = {
      experienceScore: Number(experienceScore.toFixed(3)),
      skillsScore: Number(skillsScore.toFixed(3)),
      titleScore: Number(titleScore.toFixed(3)),
      workModeScore: Number(workModeScore.toFixed(3)),
      compensationScore: Number(compensationScore.toFixed(3)),
      ...(locationPenalty > 0 ? { locationPenalty: Number(locationPenalty.toFixed(3)) } : {}),
      ...(sponsorshipPenalty > 0
        ? { sponsorshipPenalty: Number(sponsorshipPenalty.toFixed(3)) }
        : {}),
      appliedWeights: weights,
    };

    const totalSkillCount = matchedSkills.length + missingSkills.length;
    const skillsSummary =
      totalSkillCount > 0
        ? `${matchedSkills.length}/${totalSkillCount} job skills matched`
        : `${matchedSkills.length}/${effectiveSkills.length} found`;

    const explanationParts: string[] = [
      `Experience: ${(experienceScore * 100).toFixed(0)}% (${experienceReason}) [weight: ${(weights.experience * 100).toFixed(0)}%]`,
      `Skills: ${skillsSummary} (${(skillsScore * 100).toFixed(0)}%) [weight: ${(weights.skills * 100).toFixed(0)}%]`,
      `Title: ${(titleScore * 100).toFixed(0)}% [weight: ${(weights.title * 100).toFixed(0)}%]`,
      `Work Mode: ${(workModeScore * 100).toFixed(0)}% [weight: ${(weights.workMode * 100).toFixed(0)}%]`,
    ];

    if (locationPenalty > 0 && candidateContext?.feasibility?.location?.detail) {
      explanationParts.push(
        `Location Penalty: -${Math.round(locationPenalty * 100)}% (${candidateContext.feasibility.location.detail})`,
      );
    }
    if (sponsorshipPenalty > 0 && candidateContext?.feasibility?.sponsorship?.detail) {
      explanationParts.push(
        `Sponsorship Penalty: -${Math.round(sponsorshipPenalty * 100)}% (${candidateContext.feasibility.sponsorship.detail})`,
      );
    }

    return {
      finalScore,
      breakdown,
      explanation: explanationParts.join('; '),
      matchedSkills,
      missingSkills,
    };
  }

  /**
   * Extracts required years of experience from job posting text or seniority tag.
   */
  extractRequiredYears(job: NormalizedJob): { minYears: number; maxYears?: number } | null {
    const text = `${job.title} ${job.description ?? ''}`;

    // Pattern: "4 to 6 years", "4-6 years", "4 - 6+ years"
    const rangeMatch = text.match(/(\d{1,2})\s*(?:to|-)\s*(\d{1,2})\s*\+?\s*years?/i);
    if (rangeMatch) {
      const minYears = parseInt(rangeMatch[1], 10);
      const maxYears = parseInt(rangeMatch[2], 10);
      if (!isNaN(minYears) && !isNaN(maxYears) && minYears <= 25) {
        return { minYears, maxYears };
      }
    }

    // Pattern: "5+ years", "minimum 5 years", "at least 5 years"
    const minMatch =
      text.match(/(?:at least|minimum of|min\.?|minimum)\s*(\d{1,2})\s*\+?\s*years?/i) ||
      text.match(/(\d{1,2})\s*\+\s*years?/i) ||
      text.match(
        /(\d{1,2})\s*years?\s*(?:of\s*)?(?:relevant|commercial|professional|engineering|industry)?\s*experience/i,
      );

    if (minMatch) {
      const minYears = parseInt(minMatch[1], 10);
      if (!isNaN(minYears) && minYears <= 25) {
        return { minYears, maxYears: minYears + 3 };
      }
    }

    // Fallback to seniority level tag if explicit years are absent
    if (job.seniority) {
      const sen = job.seniority.toLowerCase();
      if (sen === 'entry' || sen === 'internship') return { minYears: 0, maxYears: 2 };
      if (sen === 'mid') return { minYears: 3, maxYears: 5 };
      if (sen === 'senior') return { minYears: 5, maxYears: 8 };
      if (sen === 'lead') return { minYears: 8, maxYears: 12 };
    }

    return null;
  }

  /**
   * Resolves candidate verified total years from context, skills, or target seniority.
   */
  resolveCandidateYears(context?: CandidateRankingContext): number {
    if (typeof context?.totalExperienceYears === 'number' && context.totalExperienceYears >= 0) {
      return context.totalExperienceYears;
    }

    if (context?.skillsWithYears && context.skillsWithYears.length > 0) {
      const maxSkillYears = Math.max(...context.skillsWithYears.map((s) => s.years ?? 0), 0);
      if (maxSkillYears > 0) return maxSkillYears;
    }

    if (context?.targetSeniority && context.targetSeniority.length > 0) {
      const sen = context.targetSeniority[0].toLowerCase();
      if (sen === 'entry') return 1;
      if (sen === 'mid') return 3;
      if (sen === 'senior') return 5;
      if (sen === 'lead') return 8;
    }

    return 3; // Reasonable default if completely unspecified
  }

  /**
   * Proportional experience score:
   * S_exp = candidateYears >= requiredMin ? 1.0 : candidateYears / requiredMin
   */
  scoreExperience(
    candidateYears: number,
    required: { minYears: number; maxYears?: number } | null,
  ): { score: number; reason: string } {
    if (!required || required.minYears <= 0) {
      return { score: 1.0, reason: 'No strict minimum years requirement specified' };
    }

    if (candidateYears >= required.minYears) {
      return {
        score: 1.0,
        reason: `${candidateYears}y candidate meets required ${required.minYears}y+`,
      };
    }

    const ratio = Math.max(0.0, candidateYears / required.minYears);
    return {
      score: Number(ratio.toFixed(3)),
      reason: `${candidateYears}y candidate is ${Math.round(ratio * 100)}% of required ${required.minYears}y`,
    };
  }

  scoreSkills(
    job: NormalizedJob,
    userSkills: string[],
  ): { score: number; matchedSkills: string[]; missingSkills: string[] } {
    const cleanUserSkills = userSkills.map((s) => s.trim()).filter(Boolean);
    const { score, matchedSkills, missingSkills } = evaluateJobSkillFit(
      job.title,
      job.description,
      cleanUserSkills,
    );
    return { score, matchedSkills, missingSkills };
  }

  scoreTitle(jobTitle: string, targetTitles: string[]): number {
    const cleanJobTitle = jobTitle.toLowerCase().trim();
    const cleanTargets = targetTitles.map((t) => t.toLowerCase().trim()).filter(Boolean);

    if (cleanTargets.length === 0) {
      return 0.0;
    }

    for (const target of cleanTargets) {
      if (cleanJobTitle.includes(target) || target.includes(cleanJobTitle)) {
        return 1.0;
      }
    }

    // Token overlap check
    const jobTokens = new Set(cleanJobTitle.split(/\W+/).filter((w) => w.length > 2));
    let maxOverlap = 0;

    for (const target of cleanTargets) {
      const targetTokens = target.split(/\W+/).filter((w) => w.length > 2);
      if (targetTokens.length === 0) continue;
      const matchingCount = targetTokens.filter((t) => jobTokens.has(t)).length;
      const ratio = matchingCount / targetTokens.length;
      if (ratio > maxOverlap) maxOverlap = ratio;
    }

    return Number(maxOverlap.toFixed(3));
  }

  scoreWorkMode(jobWorkMode: string | null | undefined, preferredModes: (string | null)[]): number {
    const cleanPreferred = preferredModes.filter(Boolean) as string[];
    if (cleanPreferred.length === 0 || cleanPreferred.includes('any')) {
      return 1.0;
    }

    if (!jobWorkMode) {
      return 0.5; // Unknown work mode
    }

    return cleanPreferred.includes(jobWorkMode.toLowerCase()) ? 1.0 : 0.0;
  }

  scoreCompensation(rawSalary?: string | null, targetComp?: string | null): number {
    if (!rawSalary || !targetComp) {
      return 1.0; // Neutral when compensation is not advertised or candidate hasn't set floor
    }

    const jobParsed = parseCompensationSummary(rawSalary);
    const targetParsed = parseCompensationSummary(targetComp);

    const jobNum = jobParsed.max ?? jobParsed.min;
    const targetNum = targetParsed.min ?? targetParsed.max;

    if (!jobNum || !targetNum) {
      return 1.0;
    }

    // Leave cross-currency PPP/FX conversion to the LLM evaluation stage
    if (
      jobParsed.currency &&
      targetParsed.currency &&
      jobParsed.currency !== targetParsed.currency
    ) {
      return 1.0;
    }

    if (jobNum >= targetNum) {
      return 1.0;
    }

    return Number(Math.max(0.2, jobNum / targetNum).toFixed(3));
  }

  private normalizeWeights(raw: RankingWeights): RankingWeights {
    const sum = raw.experience + raw.skills + raw.title + raw.workMode + raw.compensation;
    const safeSum = sum > 0 ? sum : 1.0;

    return {
      experience: raw.experience / safeSum,
      skills: raw.skills / safeSum,
      title: raw.title / safeSum,
      workMode: raw.workMode / safeSum,
      compensation: raw.compensation / safeSum,
    };
  }
}
