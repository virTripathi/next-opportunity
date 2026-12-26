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

const GENERIC_TITLE_TOKENS = new Set([
  'engineer',
  'engineering',
  'developer',
  'development',
  'software',
  'senior',
  'junior',
  'lead',
  'staff',
  'principal',
  'mid',
  'level',
  'associate',
  'remote',
  'hybrid',
  'onsite',
  'full',
  'time',
  'specialist',
  'consultant',
]);

const COMPANY_AGE_PREFIX = /\b(?:founded|established|over|more\s+than|nearly|last|past)\b/i;
const COMPANY_AGE_SUFFIX =
  /^\s*(?:-\s*)?(?:old|in\s+business|of\s+history|company|organization|organisation|history|track\s+record)\b/i;

/**
 * DeterministicScorerService — evaluates candidate-job fit using pure mathematical scoring
 * based on user-configured ranking weights (Experience, Skills, Title, Work Mode, Compensation).
 *
 * Guarantees:
 * - 100% reproducible and deterministic output
 * - Zero external AI network calls
 * - Unknown dimensions (unstated salary, unstated years, unknown work mode) are excluded and
 *   remaining weights are renormalized instead of inflating scores with neutral 1.0 defaults.
 */
@Injectable()
export class DeterministicScorerService {
  private readonly logger = new Logger(DeterministicScorerService.name);

  evaluate(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): DeterministicEvaluationResult {
    const baseWeights = this.normalizeAllWeights(
      preferences.rankingWeights ?? DEFAULT_RANKING_WEIGHTS,
    );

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

    const rawDimensions: Record<keyof RankingWeights, number | null> = {
      experience: experienceScore,
      skills: skillsScore,
      title: titleScore,
      workMode: workModeScore,
      compensation: compensationScore,
    };

    const unknownDimensions: Array<keyof RankingWeights> = [];
    let knownWeightSum = 0;
    for (const key of Object.keys(rawDimensions) as Array<keyof RankingWeights>) {
      if (rawDimensions[key] === null) {
        unknownDimensions.push(key);
      } else {
        knownWeightSum += baseWeights[key];
      }
    }

    const appliedWeights: RankingWeights = {
      experience: 0,
      skills: 0,
      title: 0,
      workMode: 0,
      compensation: 0,
    };

    let finalScoreRaw = 0;
    if (knownWeightSum > 0) {
      for (const key of Object.keys(rawDimensions) as Array<keyof RankingWeights>) {
        const val = rawDimensions[key];
        if (val !== null) {
          const w = baseWeights[key] / knownWeightSum;
          appliedWeights[key] = Number(w.toFixed(4));
          finalScoreRaw += w * val;
        }
      }
    }

    // Prevent unrelated jobs with zero/generic-only overlap from inheriting high scores
    const isUnrelatedMismatch =
      (skillsScore === 0 && titleScore <= 0.15) ||
      (titleScore <= 0.15 && workModeScore === 0 && (skillsScore ?? 0) < 0.6);
    const cappedScoreRaw =
      skillsScore === 0 && titleScore === 0
        ? Math.min(finalScoreRaw, 0.35)
        : isUnrelatedMismatch
          ? Math.min(finalScoreRaw, 0.45)
          : finalScoreRaw;

    // Apply penalty-only feasibility deductions (never inflate scores for location/sponsor match)
    const locationPenalty = candidateContext?.feasibility?.locationPenalty ?? 0;
    const sponsorshipPenalty = candidateContext?.feasibility?.sponsorshipPenalty ?? 0;
    const adjustedScoreRaw = Math.max(0.0, cappedScoreRaw - locationPenalty - sponsorshipPenalty);

    const finalScore = Math.min(1.0, Math.max(0.0, Number(adjustedScoreRaw.toFixed(4))));

    const roundOrNull = (val: number | null) => (val === null ? null : Number(val.toFixed(3)));
    const breakdown: RankingScoreBreakdown = {
      experienceScore: roundOrNull(experienceScore),
      skillsScore: roundOrNull(skillsScore),
      titleScore: roundOrNull(titleScore),
      workModeScore: roundOrNull(workModeScore),
      compensationScore: roundOrNull(compensationScore),
      ...(unknownDimensions.length > 0 ? { unknownDimensions } : {}),
      ...(locationPenalty > 0 ? { locationPenalty: Number(locationPenalty.toFixed(3)) } : {}),
      ...(sponsorshipPenalty > 0
        ? { sponsorshipPenalty: Number(sponsorshipPenalty.toFixed(3)) }
        : {}),
      appliedWeights,
    };

    const totalSkillCount = matchedSkills.length + missingSkills.length;
    const skillsSummary =
      totalSkillCount > 0
        ? `${matchedSkills.length}/${totalSkillCount} job skills matched`
        : `${matchedSkills.length}/${effectiveSkills.length} found`;

    const explanationParts: string[] = [
      experienceScore === null
        ? `Experience: not stated (${experienceReason})`
        : `Experience: ${(experienceScore * 100).toFixed(0)}% (${experienceReason}) [weight: ${(appliedWeights.experience * 100).toFixed(0)}%]`,
      `Skills: ${skillsSummary} (${((skillsScore ?? 0) * 100).toFixed(0)}%) [weight: ${(appliedWeights.skills * 100).toFixed(0)}%]`,
      `Title: ${(titleScore * 100).toFixed(0)}% [weight: ${(appliedWeights.title * 100).toFixed(0)}%]`,
    ];

    if (workModeScore !== null) {
      explanationParts.push(
        `Work Mode: ${(workModeScore * 100).toFixed(0)}% [weight: ${(appliedWeights.workMode * 100).toFixed(0)}%]`,
      );
    } else {
      explanationParts.push('Work Mode: not stated');
    }

    if (compensationScore !== null) {
      explanationParts.push(
        `Compensation: ${(compensationScore * 100).toFixed(0)}% [weight: ${(appliedWeights.compensation * 100).toFixed(0)}%]`,
      );
    }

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
   * Extracts required years of experience while ignoring company age or team tenure mentions.
   */
  extractRequiredYears(job: NormalizedJob): { minYears: number; maxYears?: number } | null {
    const text = `${job.title} ${job.description ?? ''}`;

    const isCompanyOrTeamAge = (matchIndex: number, matchText: string): boolean => {
      if (/\bexperience\b/i.test(matchText)) return false;
      const before = text.slice(Math.max(0, matchIndex - 32), matchIndex);
      const after = text.slice(matchIndex + matchText.length, matchIndex + matchText.length + 32);
      if (COMPANY_AGE_SUFFIX.test(after)) return true;
      if (/\b(?:company|team|startup|firm|agency|business)\s+(?:with|of|has)\s*$/i.test(before)) {
        return true;
      }
      if (
        COMPANY_AGE_PREFIX.test(before) &&
        !/\b(?:require|minimum|at\s+least|have)\b/i.test(before)
      ) {
        return true;
      }
      return false;
    };

    const rangeRegex = /(\d{1,2})\s*(?:to|-|–)\s*(\d{1,2})\s*\+?\s*years?/gi;
    let rangeMatch: RegExpExecArray | null;
    while ((rangeMatch = rangeRegex.exec(text)) !== null) {
      if (isCompanyOrTeamAge(rangeMatch.index, rangeMatch[0])) continue;
      const minYears = parseInt(rangeMatch[1], 10);
      const maxYears = parseInt(rangeMatch[2], 10);
      if (!isNaN(minYears) && !isNaN(maxYears) && minYears <= 25 && maxYears >= minYears) {
        return { minYears, maxYears };
      }
    }

    const patterns = [
      /(?:at least|minimum of|min\.?|minimum)\s*(\d{1,2})\s*\+?\s*years?(?:\s+of)?(?:\s+\w+){0,3}\s+experience/gi,
      /(\d{1,2})\s*\+\s*years?(?:\s+of)?(?:\s+\w+){0,3}\s+experience/gi,
      /(\d{1,2})\s*years?\s*(?:of\s*)?(?:relevant|commercial|professional|software|engineering|industry|hands-on|production|working)\s*experience/gi,
      /(?:at least|minimum of|min\.?|minimum)\s*(\d{1,2})\s*\+?\s*years?/gi,
      /(\d{1,2})\s*\+\s*years?/gi,
    ];

    for (const pattern of patterns) {
      let minMatch: RegExpExecArray | null;
      while ((minMatch = pattern.exec(text)) !== null) {
        if (isCompanyOrTeamAge(minMatch.index, minMatch[0])) continue;
        const minYears = parseInt(minMatch[1], 10);
        if (!isNaN(minYears) && minYears > 0 && minYears <= 25) {
          return { minYears, maxYears: minYears + 3 };
        }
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
  resolveCandidateYears(context?: CandidateRankingContext): number | null {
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

    return null;
  }

  /**
   * Proportional experience score: returns null when unstated so weight renormalizes honestly.
   */
  scoreExperience(
    candidateYears: number | null,
    required: { minYears: number; maxYears?: number } | null,
  ): { score: number | null; reason: string } {
    if (!required || required.minYears <= 0) {
      return { score: null, reason: 'No minimum years requirement specified' };
    }
    if (candidateYears === null) {
      return { score: null, reason: 'Candidate years unspecified' };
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

    const tokenize = (value: string) =>
      value
        .replace(/full[\s-]stack/g, 'fullstack')
        .split(/\W+/)
        .filter((w) => w.length > 2);

    const jobTokens = new Set(tokenize(cleanJobTitle));
    let maxOverlap = 0;

    for (const target of cleanTargets) {
      const targetTokens = tokenize(target);
      if (targetTokens.length === 0) continue;
      const domainTargetTokens = targetTokens.filter((t) => !GENERIC_TITLE_TOKENS.has(t));
      if (domainTargetTokens.length > 0) {
        const domainMatches = domainTargetTokens.filter((t) => jobTokens.has(t)).length;
        if (domainMatches === 0) {
          // Sharing only generic nouns like "Engineer" should not produce a 0.50 title score.
          const genericMatches = targetTokens.filter((t) => jobTokens.has(t)).length;
          if (genericMatches > 0) {
            maxOverlap = Math.max(maxOverlap, 0.15);
          }
          continue;
        }
        const ratio = domainMatches / domainTargetTokens.length;
        maxOverlap = Math.max(maxOverlap, ratio);
      } else {
        const matchingCount = targetTokens.filter((t) => jobTokens.has(t)).length;
        maxOverlap = Math.max(maxOverlap, matchingCount / targetTokens.length);
      }
    }

    return Number(maxOverlap.toFixed(3));
  }

  scoreWorkMode(
    jobWorkMode: string | null | undefined,
    preferredModes: (string | null)[],
  ): number | null {
    const cleanPreferred = preferredModes.filter(Boolean) as string[];
    if (cleanPreferred.length === 0 || cleanPreferred.includes('any')) {
      return null;
    }

    if (!jobWorkMode) {
      return null;
    }

    return cleanPreferred.includes(jobWorkMode.toLowerCase()) ? 1.0 : 0.0;
  }

  scoreCompensation(rawSalary?: string | null, targetComp?: string | null): number | null {
    if (!rawSalary || !targetComp) {
      return null;
    }

    const jobParsed = parseCompensationSummary(rawSalary);
    const targetParsed = parseCompensationSummary(targetComp);

    const rawJobNum = jobParsed.max ?? jobParsed.min;
    const rawTargetNum = targetParsed.min ?? targetParsed.max;

    if (!rawJobNum || !rawTargetNum) {
      return null;
    }

    // Leave cross-currency PPP/FX conversion to the LLM evaluation stage
    if (
      jobParsed.currency &&
      targetParsed.currency &&
      jobParsed.currency !== targetParsed.currency
    ) {
      return null;
    }

    const annualize = (amount: number, period?: string): number => {
      if (period === 'monthly') return amount * 12;
      if (period === 'hourly') return amount * 2080;
      return amount;
    };

    const jobNum = annualize(rawJobNum, jobParsed.period);
    const targetNum = annualize(rawTargetNum, targetParsed.period);

    if (jobNum >= targetNum) {
      return 1.0;
    }

    return Number(Math.max(0.2, jobNum / targetNum).toFixed(3));
  }

  private normalizeAllWeights(raw: RankingWeights): RankingWeights {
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
