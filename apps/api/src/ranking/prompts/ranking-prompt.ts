import { NormalizedJob } from '../../common/types';
import { StoredPreferences } from '../../preferences/preferences.repository';
import { CandidateRankingContext } from '../contracts/ranking-provider';

export function buildRankingSystemPrompt(): string {
  return [
    'You are an expert technical talent evaluator and career advisor.',
    'Your task is to objectively evaluate a job listing against a candidate preferences profile.',
    '',
    'Evaluation criteria:',
    '1. Skill Match: How well candidate skills match the tech stack and required competencies.',
    '2. Role & Title Alignment: How closely the job title aligns with target titles.',
    '3. Work Mode & Seniority: Consistency with candidate preferred working modes and seniority levels.',
    '4. Candidate Experience & Resume Alignment: How well candidate CV background and past experiences fit the role.',
    '5. Negative Constraints: Heavily penalize or score 0 if company or keywords match excluded criteria.',
    '',
    'Scoring calibration (0.0 to 1.0):',
    '- 0.85 - 1.0: Outstanding match across skills, title, seniority, and work mode.',
    '- 0.65 - 0.84: Solid match; strong skill overlap with minor seniority or title variation.',
    '- 0.40 - 0.64: Moderate match; partial skill overlap or adjacent role.',
    '- 0.00 - 0.39: Weak or poor match; substantial skill gap or conflicting constraints.',
    '',
    'Output requirements:',
    'You must respond ONLY with a valid JSON object matching the following structure:',
    '{',
    '  "score": <float between 0.0 and 1.0>,',
    '  "explanation": "<concise explanation string explaining the scoring>",',
    '  "matchedSkills": ["<skill1>", "<skill2>"],',
    '  "missingSkills": ["<skill3>"]',
    '}',
    'Do not wrap in markdown tags or include conversational commentary.',
  ].join('\n');
}

export function buildRankingUserPrompt(
  job: NormalizedJob,
  preferences: StoredPreferences,
  candidateContext?: CandidateRankingContext,
): string {
  const truncatedDesc = job.description
    ? job.description.slice(0, 3000)
    : 'No description provided';

  const payload: Record<string, unknown> = {
    job: {
      title: job.title,
      company: job.company,
      location: job.location ?? 'Unspecified',
      workMode: job.workMode ?? 'Unspecified',
      seniority: job.seniority ?? 'Unspecified',
      employmentType: job.employmentType ?? 'Unspecified',
      descriptionSnippet: truncatedDesc,
    },
    candidatePreferences: {
      targetTitles: preferences.targetTitles,
      skills: preferences.skills,
      preferredWorkModes: preferences.workModes,
      preferredSeniority: preferences.seniority,
      excludedCompanies: preferences.excludedCompanies,
      excludedKeywords: preferences.excludedKeywords,
    },
  };

  if (candidateContext) {
    payload.candidateProfile = {
      headline: candidateContext.headline ?? undefined,
      bio: candidateContext.bio ?? undefined,
      cvSnippet: candidateContext.cvText ? candidateContext.cvText.slice(0, 2500) : undefined,
      experienceNotes: candidateContext.experienceNotes?.length
        ? candidateContext.experienceNotes
        : undefined,
    };
  }

  return JSON.stringify(payload, null, 2);
}
