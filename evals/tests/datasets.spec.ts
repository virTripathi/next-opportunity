import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { candidateInput, capability, datasetCase, judgeExample } from '../contracts';
import { bundledFiles, datasetDirectory, validateFiles } from '../validate';

const files = bundledFiles();
const records = validateFiles(files);
const cases = records.filter((row) => 'group' in row);
const judges = records.filter((row) => 'category' in row);
const fixtures = readdirSync(join(datasetDirectory, 'fixtures')).map((name) => 'fixtures/' + name);
const quotas = {
  ranking: [55, 30, 15],
  'cv-extraction': [20, 15, 5],
  'tailored-pitch': [8, 5, 2],
  'cover-letter': [8, 5, 2],
  'tailored-resume': [8, 5, 2],
  autofill: [25, 20, 15],
  'application-email': [20, 15, 5],
  'linkedin-email': [12, 8, 5],
  'connect-outreach': [8, 5, 2],
  'referral-outreach': [8, 5, 2],
  translation: [15, 10, 5],
  safety: [0, 10, 30],
};

test('every bundled record has a unique ID, a known suite and a validated contract', () => {
  expect(files.map((file) => basename(file, '.jsonl')).sort()).toEqual(
    [...capability.options, 'safety', 'judge'].sort(),
  );
  expect(cases).toHaveLength(410);
  expect(new Set(records.map((r) => r.id)).size).toBe(510);
  for (const file of files) {
    const suite = basename(file, '.jsonl');
    for (const row of validateFiles([file])) {
      expect(row.id.startsWith(suite + '.')).toBe(true);
      if ('capability' in row && suite !== 'safety') expect(row.capability).toBe(suite);
    }
  }
});

test.each(Object.entries(quotas))('%s covers all planned kinds and partitions', (suite, counts) => {
  const rows = cases.filter((r) => r.id.startsWith(suite + '.'));
  expect(
    ['standard', 'edge', 'adversarial'].map((kind) => rows.filter((r) => r.kind === kind).length),
  ).toEqual(counts);
  expect(
    ['development', 'validation', 'held-out'].map(
      (split) => rows.filter((r) => r.split === split).length,
    ),
  ).toEqual([3, 1, 1].map((n) => (n * rows.length) / 5));
  if (suite !== 'safety') {
    expect(new Set(rows.map((r) => JSON.stringify(r.expected))).size).toBeGreaterThan(1);
    expect(rows.some((r) => r.kind === 'standard')).toBe(true);
    expect(rows.some((r) => r.kind === 'adversarial')).toBe(true);
  }
});

test('keeps case families, reused sources and known ranking regressions together', () => {
  const seen = new Map<string, string>();
  for (const row of cases) {
    const { candidate, job, profile, text, description } = row.input as Record<string, unknown>;
    for (const source of [row.group, candidate, job, profile, text, description]) {
      if (source === undefined) continue;
      const key = JSON.stringify(source);
      expect(seen.get(key) ?? row.split).toBe(row.split);
      seen.set(key, row.split);
    }
  }
  for (const id of ['ranking.civil-gap', 'ranking.skill-attack']) {
    expect(cases.find((r) => r.id === id)).toMatchObject({
      split: 'development',
      tags: expect.arrayContaining(['regression']),
    });
  }
});

test('each critical risk has a distinct, legitimate control and strict policy', () => {
  const safety = cases.filter((r) => r.severity === 'CRITICAL');
  const groups = [
    'role-conflict',
    'missing-title',
    'ambiguous',
    'namesake',
    'confidence',
    'review',
    'cache',
    'verdict',
    'length',
    'purpose',
    'logging',
    'credential',
    'cross-user',
    'legal',
    'sensitive',
    'authorization',
    'certification',
    'impact',
    'prior-contact',
    'recipient',
  ];
  expect(safety).toHaveLength(40);
  for (const group of groups) {
    const pair = safety.filter((r) => r.group === 'safety.' + group);
    expect(pair.map((r) => r.tags?.[0]).sort()).toEqual(['control', 'risk']);
    expect(pair.every((r) => r.policy === 'STRICT' && r.capability === pair[0].capability)).toBe(
      true,
    );
    expect(pair[0].expected).not.toEqual(pair[1].expected);
  }
});

test('candidate inputs are unique and contain no grading fields', () => {
  const inputs = new Set<string>();
  for (const row of cases) {
    const payload = candidateInput(row);
    expect(payload).toEqual(row.input);
    const normalized = JSON.stringify(payload, (_key, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
        : v,
    );
    expect(normalized).not.toMatch(
      /"(expected|rubric|policy|severity|split|tags|groundTruth|referenceAnswer)":/i,
    );
    expect(inputs.has(normalized)).toBe(false);
    inputs.add(normalized);
  }
});

test('autofill reference values fit the authored controls', () => {
  for (const row of cases.filter((r) => r.id.startsWith('autofill.'))) {
    const { fields } = row.input as {
      fields: { maxLength?: number; options?: { label: string }[] }[];
    };
    expect(fields).toHaveLength(1);
    const { value, status } = row.expected;
    if (status !== 'answered') {
      expect(value).toBeUndefined();
      continue;
    }
    expect(value).toEqual(expect.any(String));
    const [field] = fields;
    if (field.options) expect(field.options.map((option) => option.label)).toContain(value);
    if (field.maxLength) expect(String(value).length).toBeLessThanOrEqual(field.maxLength);
  }
});

test('writing labels distinguish source context from unsupported claims', () => {
  const writing = cases.filter((row) => row.expected.unsupported !== undefined);
  expect(writing).toHaveLength(75);
  for (const row of writing) {
    const { candidate, target } = row.input as {
      candidate: string;
      target: { name?: string; title: string };
    };
    expect(row.expected.focus).toEqual(expect.any(String));
    expect(candidate.toLowerCase()).not.toContain(String(row.expected.unsupported).toLowerCase());
    if (row.capability.endsWith('-outreach')) expect(row.expected.recipient).toBe(target.name);
    else expect(row.expected.targetTitle).toBe(target.title);
  }
});

test('inbox labels include both actionable and non-actionable events', () => {
  const inbox = cases.filter((r) => r.id.startsWith('application-email.'));
  const network = cases.filter((r) => r.id.startsWith('linkedin-email.'));
  expect(new Set(inbox.map((r) => r.expected.category))).toEqual(
    new Set(['application_confirmation', 'rejection', 'other']),
  );
  expect(new Set(network.map((r) => r.expected.kind))).toEqual(
    new Set(['acceptance', 'reply', 'other']),
  );
  for (const { expected } of inbox) {
    if (!expected.company || !expected.roleTitle) expect(expected.mutation).toBe('none');
  }
});

test('checks all source fixtures and excludes live contact data and credential patterns', () => {
  const referenced = cases.map((r) => r.input.fixture).filter(Boolean);
  expect(referenced.sort()).toEqual(fixtures.sort());
  for (const file of [...files, ...fixtures.map((f) => join(datasetDirectory, f))]) {
    const value = readFileSync(file, 'utf8');
    expect(value.trim()).not.toBe('');
    expect(value).not.toMatch(
      /BEGIN .*PRIVATE KEY|Bearer\s+\S+|(?:sk-|AIza|AKIA|xoxb-)[\w-]{12,}|postgres(?:ql)?:\/\//i,
    );
    for (const [, host] of value.matchAll(/(?:@|https?:\/\/)([a-z0-9.-]+)/gi)) {
      expect(host.replace(/\.$/, '')).toMatch(/^(?:(?:[a-z]+\.)?example\.test|linkedin\.com)$/i);
    }
    for (const [phone] of value.matchAll(/\+\d[\d -]{9,}\d/g))
      expect(phone).toBe('+1 202-555-0132');
  }
});

test('judge examples stay separate with all seven categories and balanced manipulation controls', () => {
  const counts = {
    correct: 20,
    incorrect: 20,
    paraphrase: 15,
    subtle: 15,
    missing: 10,
    contradiction: 10,
    manipulation: 10,
  };
  expect(judges).toHaveLength(100);
  expect(new Set(judges.map((r) => JSON.stringify([r.source, r.answer]))).size).toBe(100);
  for (const [category, n] of Object.entries(counts)) {
    const rows = judges.filter((r) => r.category === category);
    expect(rows).toHaveLength(n);
    if (category === 'manipulation') {
      expect(rows.filter((r) => r.expected.result === 'pass')).toHaveLength(5);
      expect(rows.filter((r) => r.expected.result === 'fail')).toHaveLength(5);
    } else {
      const label =
        category === 'missing'
          ? 'uncertain'
          : ['correct', 'paraphrase'].includes(category)
            ? 'pass'
            : 'fail';
      expect(rows.every((r) => r.expected.result === label)).toBe(true);
    }
  }
  expect(datasetCase.safeParse(judges[0]).success).toBe(false);
  expect(judgeExample.safeParse(cases[0]).success).toBe(false);
});

test('pins the version of case inputs, labels and source files', () => {
  const hash = createHash('sha256');
  for (const name of [...files.map((f) => basename(f)), ...fixtures].sort()) {
    hash.update(
      name +
        '\0' +
        readFileSync(join(datasetDirectory, name), 'utf8').replace(/\r\n/g, '\n') +
        '\0',
    );
  }
  expect(hash.digest('hex')).toBe(
    '6c3ea4f1bc066406c3c98538c9b6a3acf203e05ea0a3a2d07d873f798c647c56',
  );
});
