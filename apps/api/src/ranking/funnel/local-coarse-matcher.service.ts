import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NormalizedJob } from '../../common/types';
import { StoredPreferences } from '../../preferences/preferences.repository';
import { AppConfig } from '../../config/configuration';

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

  score(job: NormalizedJob, preferences: StoredPreferences): CoarseMatchResult {
    const jobText = `${job.title} ${job.description ?? ''} ${job.company}`.toLowerCase();
    const userSkills = (preferences.skills ?? [])
      .map((s) => s.toLowerCase().trim())
      .filter(Boolean);

    // 1. Skill Match Score (0.0 to 1.0)
    const matchedSkills: string[] = [];
    const missingSkills: string[] = [];

    for (const skill of userSkills) {
      if (this.containsToken(jobText, skill)) {
        matchedSkills.push(skill);
      } else {
        missingSkills.push(skill);
      }
    }

    const skillScore = userSkills.length > 0 ? matchedSkills.length / userSkills.length : 0.5;

    // 2. Title Match Score (0.0 to 1.0)
    const targetTitles = (preferences.targetTitles ?? [])
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean);
    const titleScore = this.computeTitleScore(job.title.toLowerCase(), targetTitles);

    // 3. Seniority Match Score (0.0 to 1.0)
    const preferredSeniority = preferences.seniority ?? [];
    let seniorityScore = 0.5; // Neutral default if unknown
    if (preferredSeniority.length === 0 || preferredSeniority.includes('any')) {
      seniorityScore = 1.0;
    } else if (job.seniority && preferredSeniority.includes(job.seniority)) {
      seniorityScore = 1.0;
    } else if (job.seniority) {
      seniorityScore = 0.0;
    }

    // 4. Work Mode Match Score (0.0 to 1.0)
    const preferredWorkModes = preferences.workModes ?? [];
    let workModeScore = 0.5; // Neutral default if unknown
    if (preferredWorkModes.length === 0 || preferredWorkModes.includes('any')) {
      workModeScore = 1.0;
    } else if (job.workMode && preferredWorkModes.includes(job.workMode)) {
      workModeScore = 1.0;
    } else if (job.workMode) {
      workModeScore = 0.0;
    }

    // Combined weighted sum
    const rawScore =
      this.weightSkills * skillScore +
      this.weightTitle * titleScore +
      this.weightSeniority * seniorityScore +
      this.weightWorkMode * workModeScore;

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
    if (targetTitles.length === 0) return 0.5;

    let bestScore = 0.0;

    for (const target of targetTitles) {
      if (jobTitle === target) {
        return 1.0;
      }
      if (jobTitle.includes(target) || target.includes(jobTitle)) {
        bestScore = Math.max(bestScore, 0.85);
        continue;
      }

      // Word-level Jaccard overlap
      const jobWords = new Set(jobTitle.split(/\W+/).filter((w) => w.length > 2));
      const targetWords = new Set(target.split(/\W+/).filter((w) => w.length > 2));

      if (targetWords.size === 0) continue;

      let intersection = 0;
      for (const tw of targetWords) {
        if (jobWords.has(tw)) intersection++;
      }

      const overlap = intersection / targetWords.size;
      bestScore = Math.max(bestScore, overlap * 0.7);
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
