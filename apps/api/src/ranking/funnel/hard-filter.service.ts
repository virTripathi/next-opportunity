import { Injectable, Logger } from '@nestjs/common';
import { NormalizedJob } from '../../common/types';
import { StoredPreferences } from '../../preferences/preferences.repository';

export interface HardFilterResult {
  passed: boolean;
  reason?: string;
}

/**
 * HardFilterService — Stage 1 of the Funnel.
 * Executes deterministic, zero-cost Boolean rules on CPU to drop completely
 * irrelevant or excluded jobs before any NLP or AI evaluation.
 */
@Injectable()
export class HardFilterService {
  private readonly logger = new Logger(HardFilterService.name);

  evaluate(job: NormalizedJob, preferences: StoredPreferences): HardFilterResult {
    // 1. Excluded companies check
    const excludedCompanies = preferences.excludedCompanies ?? [];
    if (excludedCompanies.length > 0) {
      const jobCompanyLower = job.company.toLowerCase().trim();
      const isExcluded = excludedCompanies.some((excluded) => {
        const cleanExcluded = excluded.toLowerCase().trim();
        return (
          jobCompanyLower === cleanExcluded ||
          jobCompanyLower.includes(cleanExcluded) ||
          cleanExcluded.includes(jobCompanyLower)
        );
      });

      if (isExcluded) {
        return {
          passed: false,
          reason: `Company "${job.company}" is in excluded companies list`,
        };
      }
    }

    // 2. Excluded keywords check
    const excludedKeywords = preferences.excludedKeywords ?? [];
    if (excludedKeywords.length > 0) {
      const searchSpace = `${job.title} ${job.description ?? ''}`.toLowerCase();
      const matchedKeyword = excludedKeywords.find((kw) => {
        const cleanKw = kw.toLowerCase().trim();
        if (!cleanKw) return false;
        // Word boundary or substring regex
        const regex = new RegExp(`\\b${escapeRegExp(cleanKw)}\\b`, 'i');
        return regex.test(searchSpace);
      });

      if (matchedKeyword) {
        return {
          passed: false,
          reason: `Job contains excluded keyword: "${matchedKeyword}"`,
        };
      }
    }

    // 3. Strict Work Mode Veto
    const workModes = preferences.workModes ?? [];
    if (workModes.length === 1 && workModes[0] === 'remote' && job.workMode === 'onsite') {
      return {
        passed: false,
        reason: 'Strict remote preference vetoes onsite position',
      };
    }

    // 4. Extreme Seniority Veto (e.g. entry level candidate vs Executive/Staff role)
    const preferredSeniority = preferences.seniority ?? [];
    if (
      preferredSeniority.length === 1 &&
      preferredSeniority[0] === 'entry' &&
      job.seniority === 'lead'
    ) {
      return {
        passed: false,
        reason: 'Entry-level preference vetoes Lead/Staff/Director position',
      };
    }

    return { passed: true };
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
