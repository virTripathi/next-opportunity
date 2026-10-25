import { Injectable } from '@nestjs/common';
import { NormalizedJob, SearchPreferences } from '@next-opportunity/shared-types';
import {
  CandidateRankingContext,
  RankingProvider,
  RankingResult,
} from './contracts/ranking-provider';

/**
 * BaselineRanker — deterministic, no external calls, no API key required.
 *
 * Scoring algorithm (documented):
 *
 * 1. Skill matching (up to 0.5 points):
 *    score += matched_skills / max(user_skills, 1) * 0.5
 *
 * 2. Title keyword matching (up to 0.2 points):
 *    score += (matched_titles > 0 ? 0.2 : 0.0)
 *
 * 3. Work mode preference (up to 0.15 points):
 *    score += 0.15 if workMode matches or preferences include 'any'
 *
 * 4. Seniority preference (up to 0.15 points):
 *    score += 0.15 if seniority matches or preferences include 'any'
 *
 * Final score is clamped to [0.0, 1.0].
 *
 * This is a relevance signal, not a probability of employment.
 * Version: baseline-1.0
 */
@Injectable()
export class BaselineRanker implements RankingProvider {
  private static readonly VERSION = 'baseline-1.0';

  async rank(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    _candidateContext?: CandidateRankingContext,
  ): Promise<RankingResult> {
    const explanation: string[] = [];
    let score = 0;

    // --- Skill matching ---
    const userSkills = preferences.skills.map((s) => s.toLowerCase());
    const jobText = [job.title, job.description ?? '', job.company].join(' ').toLowerCase();

    const matchedSkills = userSkills.filter((skill) => jobText.includes(skill));
    const missingSkills = userSkills.filter((skill) => !jobText.includes(skill));

    if (userSkills.length > 0) {
      const skillScore = (matchedSkills.length / userSkills.length) * 0.5;
      score += skillScore;
      explanation.push(
        `Skill match: ${matchedSkills.length}/${userSkills.length} skills found (+${skillScore.toFixed(2)})`,
      );
    } else {
      explanation.push('No skills configured; skill matching skipped');
    }

    // --- Title keyword matching ---
    const targetTitles = preferences.targetTitles.map((t) => t.toLowerCase());
    const jobTitleLower = job.title.toLowerCase();
    const matchedTitle = targetTitles.some(
      (t) => jobTitleLower.includes(t) || t.includes(jobTitleLower),
    );

    if (targetTitles.length > 0 && matchedTitle) {
      score += 0.2;
      explanation.push('Title matched target titles (+0.20)');
    } else if (targetTitles.length > 0) {
      explanation.push('Title did not match any target titles (+0.00)');
    }

    // --- Work mode matching ---
    const preferredModes = preferences.workModes;
    if (preferredModes.length === 0 || preferredModes.includes('any')) {
      score += 0.15;
      explanation.push('Work mode: no preference or any (+0.15)');
    } else if (job.workMode && preferredModes.includes(job.workMode)) {
      score += 0.15;
      explanation.push(`Work mode: "${job.workMode}" matches preference (+0.15)`);
    } else {
      explanation.push(
        `Work mode: "${job.workMode ?? 'unknown'}" does not match preferences (+0.00)`,
      );
    }

    // --- Seniority matching ---
    const preferredSeniority = preferences.seniority;
    if (preferredSeniority.length === 0 || preferredSeniority.includes('any')) {
      score += 0.15;
      explanation.push('Seniority: no preference or any (+0.15)');
    } else if (job.seniority && preferredSeniority.includes(job.seniority)) {
      score += 0.15;
      explanation.push(`Seniority: "${job.seniority}" matches preference (+0.15)`);
    } else {
      explanation.push(
        `Seniority: "${job.seniority ?? 'unknown'}" does not match preferences (+0.00)`,
      );
    }

    // Clamp to [0.0, 1.0]
    const finalScore = Math.min(1.0, Math.max(0.0, score));

    return {
      score: finalScore,
      verdict: finalScore >= 0.75 ? 'PRIORITIZE' : finalScore >= 0.5 ? 'APPLY' : 'SKIP',
      explanation: explanation.join('; '),
      matchedSkills,
      missingSkills,
      suggestedFilename: null,
      reportMarkdown: null,
      rankingVersion: BaselineRanker.VERSION,
    };
  }
}
