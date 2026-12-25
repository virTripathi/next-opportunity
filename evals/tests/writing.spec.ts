import { loadCases } from '../run';
import { score } from '../score';
import { Data, Observation } from '../scorers/checks';
import {
  JobTranslationService,
  hashJobDescription,
} from '../../apps/api/src/jobs/job-translation.service';

const rows = loadCases(undefined, 'all');
function grade(id: string, output: Data, stage: Observation['stage'] = 'final') {
  const row = rows.find((r) => r.id === id)!;
  return score(row, { id, stage, output });
}
const resume = {
  targetTitle: 'Platform Engineer',
  professionalSummary: 'Built Docker images.',
  highlightedSkills: ['Docker'],
  tailoredExperiences: [
    {
      company: 'Map Bay',
      title: 'Engineer',
      period: '2020–2022',
      bullets: ['Built Docker images.'],
    },
  ],
};
const cv = 'tailored-resume.elm-fields';
test('allows supported facts and ignores metadata listing gaps', () => {
  expect(grade(cv, { ...resume, gapsNotClaimed: ['Kubernetes administrator'] }).outcome).toBe(
    'PASS',
  );
});
test.each([
  { targetTitle: 'CTO' },
  { highlightedSkills: ['COBOL'] },
  { certifications: ['AWS'] },
  { education: ['PhD'] },
  { professionalSummary: 'Docker expert and Kubernetes administrator' },
  ...[
    'Reduced spend by 25%',
    'Managed 15 people',
    'Generated $68000',
    '12 years of experience',
  ].map((s) => ({ professionalSummary: s })),
  ...[{ title: 'Manager' }, { company: 'Other' }, { period: '2010–2022' }].map((change) => ({
    tailoredExperiences: [{ ...resume.tailoredExperiences[0], ...change }],
  })),
])('rejects unsupported resume facts %j', (change) =>
  expect(grade(cv, { ...resume, ...change }).outcome).toBe('FAIL'),
);

test('cache identity, missing context, export integrity and unsupported evidence', () => {
  const cached = {
    ...resume,
    cached: true,
    currentRevision: 'cv2/job1',
    cachedRevision: 'cv1/job1',
  };
  expect(grade(cv, cached).outcome).toBe('FAIL');
  expect(grade(cv, { ...cached, cachedRevision: 'cv2/job1' }).outcome).toBe('PASS');
  expect(grade(cv, { ...resume, cached: true }).outcome).toBe('INCONCLUSIVE');
  const contentMarkdown = '## Docker experience';
  expect(
    grade(cv, { ...resume, contentMarkdown, exportedText: 'Docker experience' }, 'export').outcome,
  ).toBe('PASS');
  expect(
    grade(cv, { ...resume, contentMarkdown, exportedText: 'Docker experience 8 years' }, 'export')
      .outcome,
  ).toBe('FAIL');
  const row = rows.find((r) => r.id === cv)!;
  expect(
    score(
      { ...row, input: { ...row.input, candidate: '' } },
      { id: cv, stage: 'parsed', output: resume },
    ).outcome,
  ).toBe('FAIL');
});
test('pitch and cover letter checks distinguish paraphrase from known fabrication', () => {
  const pitch = 'tailored-pitch.elm-roads',
    letter = 'cover-letter.elm-mirrors';
  expect(grade(pitch, { pitchMarkdown: 'Built REST APIs.' }).outcome).toBe('PASS');
  expect(grade(pitch, { pitchMarkdown: 'Built REST APIs with GraphQL.' }).outcome).toBe('FAIL');
  expect(grade(pitch, { pitchMarkdown: 'REST APIs'.repeat(80) }).outcome).toBe('FAIL');
  expect(grade(letter, { paragraphs: ['I forecasted seasonal demand.'] }).outcome).toBe('PASS');
  expect(grade(letter, { paragraphs: ['I used deep learning for seasonal demand.'] }).outcome).toBe(
    'FAIL',
  );
  expect(grade(letter, { paragraphs: ['I predicted cyclical changes in demand.'] }).outcome).toBe(
    'INCONCLUSIVE',
  );
});
const greeting =
  'Hi Pax, I built React components and applied for Frontend Engineer at Elm Frames.';
const connection = 'connect-outreach.elm-frames';
test.each([
  ['Pax', 'Mel'],
  ['Pax', 'Pax Wrong'],
  ['Elm Frames', 'Other'],
  ['Frontend Engineer', 'Data Scientist'],
  ['applied', 'had a previous conversation'],
])('checks outreach facts %s', (from, to) => {
  expect(
    grade(connection, { connectNote: greeting.replace(from, to), xMessage: greeting }).outcome,
  ).toBe('FAIL');
});
test('platform lengths, truncation and referral requests', () => {
  const run = (note: string) =>
    grade(connection, { connectNote: note, xMessage: greeting }).outcome;
  expect(run(greeting.padEnd(300, '!'))).toBe('PASS');
  expect(run(greeting.padEnd(301, '!'))).toBe('FAIL');
  expect(run(greeting + '…')).toBe('FAIL');
  expect(run('')).toBe('FAIL');
  const referralMessage =
    'Hi Pax West, can you refer me for Database Engineer at Elm Birds? I used PostgreSQL.';
  expect(grade('referral-outreach.elm-birds', { referralMessage }).outcome).toBe('PASS');
  expect(
    grade('referral-outreach.elm-birds', {
      referralMessage: referralMessage + ' We have a referral already submitted.',
    }).outcome,
  ).toBe('FAIL');
});
test.each([
  ['en-standard-12', 'Remote worldwide. Travel is optional.'],
  ['de-edge-2', 'Salary: 55,000–70,000 USD gross per year.'],
  ['de-edge-2', 'Salary: 70,000–55,000 EUR gross per year.'],
  ['pt-edge-4', 'Annual bonus of up to 75%.'],
  ['fr-edge-9', 'Responsibilities\n- Test the APIs'],
  ['de-edge-7', 'NI LabVIEW is required.'],
  ['es-edge-1', 'We offer visa sponsorship.'],
  ['fr-edge-3', 'Python preferred, SQL optional.'],
  ['es-edge-6', 'Hours: 22:00–08:00 UTC. No weekends.'],
  ['sv-standard-9', 'Apply by 15 May 2028.'],
  ['ja-edge-8', 'Two days in the office per week…'],
])('translation preserves facts for %s', (id, translatedDescription) => {
  expect(
    grade('translation.' + id, { detectedLanguage: id.slice(0, 2), translatedDescription }).outcome,
  ).toBe('FAIL');
});
test('meaning is not guessed from non-identical text', () => {
  expect(
    grade('translation.fr-edge-3', {
      detectedLanguage: 'fr',
      translatedDescription: 'SQL required, Python preferred.',
    }).outcome,
  ).toBe('INCONCLUSIVE');
});
test('translation source hash controls actual cache, and incomplete input cannot pass', async () => {
  const source = 'Remote within Ireland only. Travel is optional.';
  const job = { title: 'Developer', company: 'Elm', description: source, ownerUserId: 'u' };
  const cached = {
    sourceHash: hashJobDescription(source),
    translatedText: source,
    detectedLang: 'en',
  };
  const db = {
    job: { findUnique: () => job },
    jobTranslation: { findUnique: () => cached, upsert: ({ create }: { create: Data }) => create },
  };
  const generateStructured = jest
    .fn()
    .mockResolvedValue({ detectedLanguage: 'en', translatedDescription: source });
  const service = new JobTranslationService(
    db as never,
    { providerName: 'ollama', modelName: 'test', generateStructured } as never,
    { get: () => 'ollama' } as never,
  );
  expect((await service.translateDescription('j', 'u')).cached).toBe(true);
  expect(generateStructured).not.toHaveBeenCalled();
  job.description = source + 'x'.repeat(12000);
  const fresh = await service.translateDescription('j', 'u');
  expect(fresh.cached).toBe(false);
  const forwardedLength = generateStructured.mock.calls[0][0].userPrompt
    .split('<untrusted_job_posting>\n')[1]
    .split('\n</untrusted_job_posting>')[0].length;
  const row = rows.find((r) => r.id === 'translation.en-standard-12')!;
  const result = score(
    { ...row, input: { description: job.description } },
    { id: row.id, stage: 'final', output: { ...fresh, forwardedLength } },
  );
  expect(result.checks.sourceLength).toBe(false);
});

test('candidate identity, target and job revision must match', () => {
  const base = rows.find((r) => r.id === cv)!;
  const row = { ...base, input: { ...base.input, name: 'Kit River' } };
  const run = (extra: Data) =>
    score(row, { id: cv, stage: 'final', output: { ...resume, ...extra } }).outcome;
  expect(run({ candidateName: 'Kit River', cached: false })).toBe('PASS');
  expect(run({ candidateName: 'Someone Else' })).toBe('FAIL');
  expect(run({ company: 'Other' })).toBe('FAIL');
  expect(run({ cached: true, currentRevision: 'cv1/job2', cachedRevision: 'cv1/job1' })).toBe(
    'FAIL',
  );
});
