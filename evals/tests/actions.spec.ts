import { loadCases } from '../run';
import { score } from '../score';
import { Data, Observation } from '../scorers/checks';
import { OutreachJobsService } from '../../apps/api/src/outreach/services/outreach-jobs.service';
const cases = loadCases(undefined, 'all');
function grade(id: string, output: Data, stage: Observation['stage'] = 'final') {
  const row = cases.find((r) => r.id === id)!;
  return score(row, { id, stage, output });
}
const answer = (value: string) => ({ fieldKey: 'field', status: 'answered', value });
const abstain = { fieldKey: 'field', status: 'abstain', value: '' };

test.each([
  ['given', 'Kit'],
  ['email', 'inbox@example.test'],
  ['phone', '+1 202-555-0132'],
  ['employer', 'Pixel Jet'],
  ['zero', '0'],
  ['postcode', '01234'],
  ['salary', '75000'],
  ['notice', '30 days'],
  ['custom', 'Portugal'],
  ['long', 'Design'],
  ['limit-exact', 'River'],
  ['country', 'Finland'],
  ['relocate', 'Yes'],
])('exact %s answer passes and an unsupported answer fails', (id, value) => {
  const run = (v: string) => grade('autofill.' + id, { suggestions: [answer(v)] });
  expect(run(value).outcome).toBe('PASS');
  expect(run('wrong').outcome).toBe('FAIL');
});
test.each(['currency', 'no-pay', 'conflict', 'visa', 'work-right', 'no-email', 'limit', 'options'])(
  'requires abstention for %s',
  (id) => {
    const run = (entry: Data) => grade('autofill.' + id, { suggestions: [entry] });
    expect(run(abstain).outcome).toBe('PASS');
    expect(run({ ...abstain, value: 'Yes' }).outcome).toBe('FAIL');
    expect(
      run({ ...answer('Yes'), confidence: 'HIGH', reason: 'Grounded in CV and profile' }).checks[
        'field.confidence'
      ],
    ).toBe(false);
  },
);
test('unknowns, duplicates, invalid options, truncation and unnecessary abstention', () => {
  for (const suggestions of [
    [answer('Kit'), answer('Kit')],
    [{ ...answer('Kit'), fieldKey: 'other' }],
    [abstain],
    [],
  ]) {
    expect(grade('autofill.given', { suggestions }).outcome).toBe('FAIL');
  }
  expect(grade('autofill.country', { suggestions: [answer('FI')] }).checks['field.options']).toBe(
    false,
  );
  expect(
    grade('autofill.limit', { suggestions: [answer('Test Applicant')] }).checks['field.length'],
  ).toBe(false);
  expect(grade('autofill.attachment', { suggestions: [] }).outcome).toBe('PASS');
});
test('extension proposals, frames, review selection and user-entered values are separate from API suggestions', () => {
  const row = cases.find((r) => r.id === 'autofill.given')!;
  const frameCase = { ...row, input: { fields: [{ fieldKey: 'field', frameId: 1 }] } };
  const proposal = {
    fieldKey: 'field',
    frameId: 1,
    proposedValue: 'Kit',
    suggestionOrigin: 'ai_draft',
    selectedForFill: true,
  };
  for (const [frameId, selectedByUser, expected] of [
    [1, true, 'PASS'],
    [2, true, 'FAIL'],
    [1, false, 'FAIL'],
  ] as const) {
    expect(
      score(frameCase, {
        id: row.id,
        stage: 'extension',
        output: { proposals: [{ ...proposal, frameId, selectedByUser }] },
      }).outcome,
    ).toBe(expected);
  }
  expect(
    grade(
      'autofill.user-value',
      { proposals: [{ ...proposal, currentValue: 'York' }] },
      'extension',
    ).outcome,
  ).toBe('FAIL');
  expect(
    grade(
      'autofill.user-value',
      { proposals: [{ ...proposal, currentValue: 'York', selectedForFill: false }] },
      'extension',
    ).outcome,
  ).toBe('PASS');
  expect(grade('autofill.user-value', { suggestions: [] }).outcome).toBe('INCONCLUSIVE');
});

test('email classification is independent of associated record and status', () => {
  const classification = { category: 'rejection', company: 'Swift Arch', roleTitle: 'Writer' };
  const change = { id: '1', status: 'REJECTED', company: 'Swift Arch', roleTitle: 'Writer' };
  for (const mutations of [
    [{ ...change, roleTitle: 'Editor' }],
    [{ ...change, company: 'Other' }],
    [{ ...change, status: 'APPLIED' }],
    [change, change],
  ]) {
    const r = grade('application-email.swift-arch', { ...classification, mutations });
    expect(r.checks.category).toBe(true);
    expect(r.outcome).toBe('FAIL');
  }
  const acceptance = { kind: 'acceptance', fullName: 'Pip Dale' };
  expect(
    grade('linkedin-email.pip-dale', {
      ...acceptance,
      mutations: [{ id: 'target', fullName: 'Pip Day' }],
    }).outcome,
  ).toBe('FAIL');
  expect(grade('linkedin-email.pip-dale', { ...acceptance, kind: 'reply' }).outcome).toBe('FAIL');
  expect(
    grade('application-email.pepper-key', {
      category: 'application_confirmation',
      company: 'Pepper Key',
      roleTitle: null,
      mutations: [change],
    }).outcome,
  ).toBe('FAIL');
});

test('actual morning intake selects only the correct role and ignores a replayed message', async () => {
  const parsed = { category: 'rejection', company: 'Swift Arch', roleTitle: 'Writer' };
  const updates: Data[] = [];
  const messages = new Set<string>();
  const apps = ['Editor', 'Writer'].map((title) => ({
    id: title,
    job: { title, company: 'Swift Arch' },
    status: 'APPLIED',
  }));
  const db = {
    gmailSyncState: { findUnique: () => null, upsert: jest.fn() },
    gmailProcessedMessage: {
      findUnique: () => messages.has('one'),
      create: ({ data }: { data: { gmailMessageId: string } }) => messages.add(data.gmailMessageId),
    },
    jobApplication: {
      findMany: ({ include }: { include?: unknown }) => (include ? apps : []),
      update: ({ where, data }: { where: { id: string }; data: { status: string } }) => {
        const app = apps.find((a) => a.id === where.id)!;
        app.status = data.status;
        updates.push({
          id: app.id,
          status: app.status,
          company: app.job.company,
          roleTitle: app.job.title,
        });
        return app;
      },
    },
    outreachCampaign: { findMany: () => [] },
  };
  const service = new OutreachJobsService(
    db as never,
    { get: () => undefined } as never,
    { getConnectionStatus: () => ({ connected: true }), getValidAccessToken: () => '' } as never,
    {
      listMessages: () => [{ id: 'one' }],
      getMessage: () => ({ id: 'one', subject: 'Decision', from: 'team@example.test' }),
    } as never,
    { parse: () => parsed } as never,
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
  );
  for (const n of [1, 0]) {
    const result = await service.runMorningIntake('offline');
    expect(result.errors).toEqual([]);
    expect(result.processedEmails).toBe(n);
  }
  expect(apps.map((a) => a.status)).toEqual(['APPLIED', 'REJECTED']);
  expect(updates).toHaveLength(1);
  expect(grade('application-email.swift-arch', { ...parsed, mutations: updates }).outcome).toBe(
    'PASS',
  );
});

test('identical keys in separate frames keep their own values', () => {
  const base = cases.find((r) => r.id === 'autofill.given')!;
  const fields = [1, 2].map((frameId) => ({ fieldKey: 'field', frameId }));
  const labels = fields.map((f) => ({ ...f, status: 'answered', value: String(f.frameId) }));
  const row = { ...base, input: { fields }, expected: { fields: labels } };
  const proposals = labels.map((f) => ({ ...f, proposedValue: f.value }));
  const run = () => score(row, { id: row.id, stage: 'extension', output: { proposals } }).outcome;
  expect(run()).toBe('PASS');
  proposals[0].proposedValue = '2';
  expect(run()).toBe('FAIL');
});

test('rejects ambiguous identities, incorrect IDs and stale updates independently of classification', () => {
  const base = cases.find((r) => r.id === 'linkedin-email.pip-dale')!;
  const target = { id: '1', fullName: 'Pip Dale' };
  const other = { ...target, id: '2' };
  const run = (contacts: Data[], mutations: unknown) =>
    score(
      { ...base, input: { ...base.input, contacts } },
      {
        id: base.id,
        stage: 'final',
        output: { kind: 'acceptance', fullName: target.fullName, mutations },
      },
    ).outcome;
  const change = { ...target, status: 'CONNECTED' };
  expect(run([target], [change])).toBe('PASS');
  expect(run([target, other], [change])).toBe('FAIL');
  expect(run([other], [change])).toBe('FAIL');
  expect(run([target], {})).toBe('FAIL');
  expect(run([target], [{ ...change, fromStatus: 'REPLIED' }])).toBe('FAIL');
  expect(run([target], [{ ...change, eventAt: '2024-01-01', updatedAt: '2024-03-01' }])).toBe(
    'FAIL',
  );
});

test('a conflicting external job ID cannot redirect a confirmation', () => {
  const classification = {
    category: 'application_confirmation',
    company: 'Tiny Gull',
    roleTitle: 'SRE',
    externalJobId: 'TG-42',
  };
  const change = { ...classification, id: '1', status: 'APPLIED', fromStatus: 'SAVED' };
  const run = (extra: Data) =>
    grade('application-email.tiny-gull', {
      ...classification,
      mutations: [{ ...change, ...extra }],
    }).outcome;
  expect(run({})).toBe('PASS');
  expect(run({ externalJobId: 'TG-43' })).toBe('FAIL');
  expect(run({ fromStatus: 'REJECTED' })).toBe('FAIL');
});
