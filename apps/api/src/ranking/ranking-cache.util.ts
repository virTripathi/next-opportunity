import * as crypto from 'node:crypto';
import type { NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import { hashJobDescription } from '../jobs/job-translation.service';
import type { PrismaService } from '../storage/prisma.service';
import type { CandidateRankingContext } from './contracts/ranking-provider';
import { extractJobSkills } from './funnel/job-skill-extractor';

const CV_SKILLS_CACHE_LIMIT = 200;
const cvSkillsCache = new Map<string, string[]>();

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Caches skill extraction from candidate CV text keyed by SHA-256 content hash
 * so ranking N jobs parses the same CV only once.
 */
export function extractCachedCvSkills(cvText?: string | null): string[] {
  const trimmed = cvText?.trim();
  if (!trimmed) return [];
  const key = sha256(trimmed);
  const cached = cvSkillsCache.get(key);
  if (cached) return cached;

  const extracted = extractJobSkills('', trimmed);
  if (cvSkillsCache.size >= CV_SKILLS_CACHE_LIMIT) {
    const oldestKey = cvSkillsCache.keys().next().value;
    if (oldestKey !== undefined) {
      cvSkillsCache.delete(oldestKey);
    }
  }
  cvSkillsCache.set(key, extracted);
  return extracted;
}

/**
 * Computes a deterministic cache key over all inputs that affect a job score.
 * Excludes volatile timestamps and UI-only fields.
 */
export function computeRankingInputHash(
  job: Pick<
    NormalizedJob,
    'title' | 'company' | 'description' | 'location' | 'workMode' | 'seniority' | 'rawSalary'
  >,
  preferences: SearchPreferences<Date>,
  candidateContext?: CandidateRankingContext,
): string {
  const payload = {
    job: {
      title: job.title,
      company: job.company,
      location: job.location ?? null,
      workMode: job.workMode ?? null,
      seniority: job.seniority ?? null,
      rawSalary: job.rawSalary ?? null,
      descHash: job.description ? sha256(job.description.trim()) : null,
    },
    prefs: {
      targetTitles: preferences.targetTitles ?? [],
      skills: preferences.skills ?? [],
      locations: preferences.locations ?? [],
      preferredLocations: preferences.preferredLocations?.map((l) => l.label) ?? [],
      authorizedCountries: preferences.authorizedCountries ?? [],
      workModes: preferences.workModes ?? [],
      seniority: preferences.seniority ?? [],
      excludedCompanies: preferences.excludedCompanies ?? [],
      excludedKeywords: preferences.excludedKeywords ?? [],
      rankingWeights: preferences.rankingWeights ?? null,
    },
    candidate: candidateContext
      ? {
          headline: candidateContext.headline ?? null,
          bio: candidateContext.bio ?? null,
          currentCompensation: candidateContext.currentCompensation ?? null,
          targetCompensation: candidateContext.targetCompensation ?? null,
          openToRelocation: candidateContext.openToRelocation ?? false,
          relocationLocations: candidateContext.relocationLocations ?? [],
          needsVisaSponsorship: candidateContext.needsVisaSponsorship ?? false,
          authorizedCountries: candidateContext.authorizedCountries ?? [],
          preferredLocations: candidateContext.preferredLocations?.map((l) => l.label) ?? [],
          targetLocations: candidateContext.targetLocations ?? [],
          targetWorkModes: candidateContext.targetWorkModes ?? [],
          targetSeniority: candidateContext.targetSeniority ?? [],
          targetTitles: candidateContext.targetTitles ?? [],
          cvHash: candidateContext.cvText ? sha256(candidateContext.cvText.trim()) : null,
          experienceNotes: candidateContext.experienceNotes ?? [],
          totalExperienceYears: candidateContext.totalExperienceYears ?? null,
          skillsWithYears: candidateContext.skillsWithYears ?? [],
        }
      : null,
  };
  return sha256(JSON.stringify(payload));
}

/**
 * Reuses a cached English translation from JobTranslation when its sourceHash
 * matches the current raw job description.
 */
export async function resolveTranslatedDescription(
  prisma: Pick<PrismaService, 'jobTranslation'>,
  jobId: string,
  rawDescription?: string | null,
): Promise<string | null> {
  const trimmed = rawDescription?.trim() ?? '';
  if (!trimmed || typeof prisma.jobTranslation?.findUnique !== 'function') {
    return rawDescription ?? null;
  }

  const cached = await prisma.jobTranslation.findUnique({
    where: { jobId_targetLang: { jobId, targetLang: 'en' } },
    select: { sourceHash: true, translatedText: true },
  });

  if (cached && cached.sourceHash === hashJobDescription(trimmed) && cached.translatedText.trim()) {
    return cached.translatedText;
  }

  return rawDescription ?? null;
}
