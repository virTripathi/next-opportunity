import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import { AppConfig } from '../../config/configuration';
import { evaluateJobSkillFit } from './job-skill-extractor';
import { inferWorkMode } from '../../common/text-utils';

export interface CoarseMatchResult {
  coarseScore: number;
  isEligibleForLlm: boolean;
  matchedSkills: string[];
  missingSkills: string[];
  titleOverlapScore: number;
}

/**
 * LocalCoarseMatcher — Stage 2 of the Funnel.
 * Executes fast lexical/token-overlap scoring locally on CPU.
 * Zero external network calls. Zero AI API tokens consumed.
 */
@Injectable()
export class LocalCoarseMatcher {
  private readonly logger = new Logger(LocalCoarseMatcher.name);

  readonly weightSkills: number;
  readonly weightTitle: number;
  readonly weightSeniority: number;
  readonly weightWorkMode: number;
  readonly coarseThreshold: number;
  readonly maxLlmCandidates: number;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    const rawSkills = this.configService.get('RANKING_WEIGHT_SKILLS', { infer: true });
    const rawTitle = this.configService.get('RANKING_WEIGHT_TITLE', { infer: true });
    const rawSeniority = this.configService.get('RANKING_WEIGHT_SENIORITY', { infer: true });
    const rawWorkMode = this.configService.get('RANKING_WEIGHT_WORK_MODE', { infer: true });

    const sum = rawSkills + rawTitle + rawSeniority + rawWorkMode;
    const safeSum = sum > 0 ? sum : 1.0;

    // Guaranteed normalization so sum equals 1.0
    this.weightSkills = rawSkills / safeSum;
    this.weightTitle = rawTitle / safeSum;
    this.weightSeniority = rawSeniority / safeSum;
    this.weightWorkMode = rawWorkMode / safeSum;

    this.coarseThreshold = this.configService.get('RANKING_COARSE_THRESHOLD', { infer: true });
    this.maxLlmCandidates = this.configService.get('RANKING_MAX_LLM_CANDIDATES', { infer: true });

    this.logger.log(
      `LocalCoarseMatcher initialized: weights=[skills: ${this.weightSkills.toFixed(2)}, title: ${this.weightTitle.toFixed(2)}, seniority: ${this.weightSeniority.toFixed(2)}, mode: ${this.weightWorkMode.toFixed(2)}], threshold=${this.coarseThreshold}, maxCandidates=${this.maxLlmCandidates}`,
    );
  }

  score(job: NormalizedJob, preferences: SearchPreferences<Date>): CoarseMatchResult {
    const userSkills = (preferences.skills ?? []).map((s) => s.trim()).filter(Boolean);

    // 1. Skill Match Score (0.0 to 1.0) evaluated against JD requirements
    const {
      score: skillScore,
      matchedSkills,
      missingSkills,
    } = evaluateJobSkillFit(job.title, job.description, userSkills);

    // 2. Title Match Score (0.0 to 1.0)
    const targetTitles = (preferences.targetTitles ?? [])
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean);
    const titleScore = this.computeTitleScore(job.title.toLowerCase(), targetTitles);

    // 3. Seniority Match Score (excluded when unspecified so unknown fields never inflate scores)
    const preferredSeniority = preferences.seniority ?? [];
    let seniorityScore: number | null = null;
    if (preferredSeniority.length > 0 && !preferredSeniority.includes('any') && job.seniority) {
      seniorityScore = preferredSeniority.includes(job.seniority) ? 1.0 : 0.0;
    }

    // 4. Work Mode Match Score (excluded when unspecified)
    const effectiveJobWorkMode =
      job.workMode ?? inferWorkMode(job.location, job.title, undefined, job.description);
    const preferredWorkModes = preferences.workModes ?? [];
    let workModeScore: number | null = null;
    if (
      preferredWorkModes.length > 0 &&
      !preferredWorkModes.includes('any') &&
      effectiveJobWorkMode
    ) {
      workModeScore = preferredWorkModes.includes(effectiveJobWorkMode) ? 1.0 : 0.0;
    }

    // Combined weighted sum across known dimensions only
    let weightedSum = this.weightSkills * skillScore + this.weightTitle * titleScore;
    let totalWeight = this.weightSkills + this.weightTitle;
    if (seniorityScore !== null) {
      weightedSum += this.weightSeniority * seniorityScore;
      totalWeight += this.weightSeniority;
    }
    if (workModeScore !== null) {
      weightedSum += this.weightWorkMode * workModeScore;
      totalWeight += this.weightWorkMode;
    }
    const rawScore = totalWeight > 0 ? weightedSum / totalWeight : 0;

    const coarseScore = Math.min(1.0, Math.max(0.0, Number(rawScore.toFixed(4))));
    const isEligibleForLlm = coarseScore >= this.coarseThreshold;

    return {
      coarseScore,
      isEligibleForLlm,
      matchedSkills,
      missingSkills,
      titleOverlapScore: titleScore,
    };
  }

  private computeTitleScore(jobTitle: string, targetTitles: string[]): number {
    if (targetTitles.length === 0) return 0.0;

    const genericTokens = new Set([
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
    ]);
    const tokenize = (value: string) =>
      value
        .replace(/full[\s-]stack/g, 'fullstack')
        .split(/\W+/)
        .filter((w) => w.length > 2);

    let bestScore = 0.0;
    const jobWords = new Set(tokenize(jobTitle));

    for (const target of targetTitles) {
      if (jobTitle === target) {
        return 1.0;
      }
      if (jobTitle.includes(target) || target.includes(jobTitle)) {
        bestScore = Math.max(bestScore, 0.85);
        continue;
      }

      const targetWords = tokenize(target);
      if (targetWords.length === 0) continue;

      const domainWords = targetWords.filter((w) => !genericTokens.has(w));
      if (domainWords.length > 0) {
        const domainMatches = domainWords.filter((w) => jobWords.has(w)).length;
        if (domainMatches === 0) {
          const genericMatches = targetWords.filter((w) => jobWords.has(w)).length;
          if (genericMatches > 0) bestScore = Math.max(bestScore, 0.12);
          continue;
        }
        bestScore = Math.max(bestScore, (domainMatches / domainWords.length) * 0.7);
      } else {
        const intersection = targetWords.filter((w) => jobWords.has(w)).length;
        bestScore = Math.max(bestScore, (intersection / targetWords.length) * 0.7);
      }
    }

    return bestScore;
  }

  private containsToken(haystack: string, needle: string): boolean {
    if (needle.length <= 3) {
      // Short terms like "go", "c", "aws" require strict word boundaries
      const regex = new RegExp(`\\b${escapeRegExp(needle)}\\b`, 'i');
      return regex.test(haystack);
    }
    return haystack.includes(needle);
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
