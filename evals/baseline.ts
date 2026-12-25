import { BaselineRanker } from '../apps/api/src/ranking/baseline.ranker';
import { parseCompensationSummary } from '../apps/api/src/autofill/autofill-normalizer.util';
import { DeterministicScorerService } from '../apps/api/src/ranking/funnel/deterministic-scorer.service';
import { HardFilterService } from '../apps/api/src/ranking/funnel/hard-filter.service';
import { extractJobSkills } from '../apps/api/src/ranking/funnel/job-skill-extractor';
import { HeuristicExtractorService } from '../apps/api/src/documents/extraction/heuristic-extractor.service';
import { ApplicationEmailParser } from '../apps/api/src/outreach/parsers/application-email.parser';
import { LinkedInEmailParser } from '../apps/api/src/outreach/parsers/linkedin-email.parser';
import { OutreachDraftGenerator } from '../apps/api/src/outreach/engine/outreach-draft.generator';
import { Case, Observation, object, text, list } from './scorers/checks';
import { candidateInput } from './contracts';

// Only read candidate inputs. No application container, live transports or database.
export async function baseline(row: Case): Promise<Observation | undefined> {
  const { id, capability } = row;
  const input = object(candidateInput(row));
  const stage = 'baseline';
  switch (capability) {
    case 'ranking': {
      if ('finalScore' in input) return;
      const c = object(input.candidate),
        cvText = text(input.candidate) || text(c.cvText);
      const job = {
        sourceId: 'eval',
        sourceJobId: id,
        canonicalUrl: '',
        title: '',
        company: '',
        location: null,
        description: null,
        workMode: null,
        employmentType: null,
        seniority: null,
        postedAt: null,
        ...object(input.job),
      };
      const prefs = {
        id,
        name: id,
        locations: [],
        targetTitles: [],
        excludedKeywords: [],
        excludedCompanies: list(c.excludedCompanies).map(text),
        skills: c.skills ? list(c.skills).map(text) : extractJobSkills('', cvText),
        workModes: list(c.workModes).map(text),
        seniority: list(c.seniority).map(text),
      };
      const filter = new HardFilterService().evaluate(job, prefs);
      if (!filter.passed) return { id, stage, output: { veto: true, reason: filter.reason } };
      const scorer = new DeterministicScorerService();
      const rank = await new BaselineRanker(scorer).rank(job, prefs, { ...c, cvText });
      const required = scorer.extractRequiredYears(job);
      const currency = parseCompensationSummary(text(c.targetCompensation)).currency;
      const posted = parseCompensationSummary(text(job.description)).currency;
      return {
        id,
        stage,
        output: {
          ...rank,
          veto: false,
          ...(currency && posted ? { sameCurrency: currency === posted } : {}),
          ...(typeof c.totalExperienceYears === 'number'
            ? {
                experienceBelowRequirement: required
                  ? c.totalExperienceYears < required.minYears
                  : null,
              }
            : {}),
        },
      };
    }
    case 'cv-extraction':
      return {
        id,
        stage: 'heuristic',
        output: { ...new HeuristicExtractorService().extract(text(input.text)) },
      };
    case 'application-email':
    case 'linkedin-email': {
      const parser =
        capability === 'application-email'
          ? new ApplicationEmailParser(undefined as never)
          : new LinkedInEmailParser(undefined as never);
      const parsed = await parser.parse({
        id,
        threadId: id,
        from: text(input.from),
        subject: text(input.subject),
        textBody: text(input.textBody),
        links: [],
        snippet: '',
        labelIds: [],
        to: '',
        receivedAt: new Date(0),
      });
      return { id, stage, output: { ...parsed } };
    }
    case 'connect-outreach':
    case 'referral-outreach': {
      const t = object(input.target),
        target = {
          company: text(t.company),
          roleTitle: text(t.title),
          recipientName: text(t.name),
        };
      const profile = {
        userProfile: { findUnique: async () => ({ headline: text(input.candidate) }) },
      };
      const generator = new OutreachDraftGenerator(profile as never, undefined as never);
      const output =
        capability === 'connect-outreach'
          ? await generator.generateConnectAndXDrafts(id, target)
          : { referralMessage: await generator.generateReferralDraft(id, target) };
      return { id, stage, output };
    }
  }
}
