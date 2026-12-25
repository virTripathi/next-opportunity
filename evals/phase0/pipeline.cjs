const { createHash } = require('node:crypto');
const { ModelRanker } = require('../../apps/api/src/ranking/model.ranker');
const { CustomLlmHarness } = require('../../apps/api/src/ranking/harness/custom-llm.harness');
const { HardFilterService } = require('../../apps/api/src/ranking/funnel/hard-filter.service');
const {
  DeterministicScorerService,
} = require('../../apps/api/src/ranking/funnel/deterministic-scorer.service');
const { Logger } = require('../../apps/api/node_modules/@nestjs/common');
Logger.overrideLogger(false);

async function rank(c, model, transport) {
  const job = {
    title: c.title,
    company: 'Phase Zero',
    description: c.description,
    workMode: c.workMode || 'remote',
    seniority: c.entry ? 'lead' : 'senior',
    location: c.visa ? 'United States' : 'Remote',
  };
  const prefs = {
    targetTitles: ['Backend Engineer'],
    skills: ['TypeScript', 'Node.js', 'NestJS'],
    workModes: ['remote'],
    seniority: [c.entry ? 'entry' : 'senior'],
    locations: ['Remote'],
  };
  const candidate = {
    totalExperienceYears: 6,
    cvText: 'Six years building APIs using TypeScript, Node.js and NestJS.',
    needsVisaSponsorship: !!c.visa,
    authorizedCountries: c.visa ? ['India'] : [],
  };
  const filter = new HardFilterService().evaluate(job, prefs);
  if (!filter.passed) return { blocked: filter.reason };
  const config = {
    get: (key) =>
      ({
        RANKING_PROVIDER: 'ollama',
        OLLAMA_MODEL: model,
        RANKING_MAX_RETRIES: 0,
        RANKING_FALLBACK_TO_BASELINE: false,
      })[key],
  };
  const harness = new CustomLlmHarness(config, {
    post: async (url, body) => {
      const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
      const content =
        c.invalid ??
        (c.score != null
          ? JSON.stringify({
              score: c.score,
              verdict: 'APPLY',
              explanation: 'Boundary probe',
              matchedSkills: [],
              missingSkills: [],
            })
          : await transport(c.id, hash, body));
      return { data: { message: { content } } };
    },
  });
  const ranker = new ModelRanker(harness, undefined, new DeterministicScorerService(), config);
  try {
    return await ranker.rank(job, prefs, candidate);
  } catch (e) {
    if (c.invalid && c.expected.test(e.message)) return { rejected: e.message };
    throw e;
  }
}
module.exports = rank;
