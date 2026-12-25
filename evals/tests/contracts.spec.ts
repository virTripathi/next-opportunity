import { candidateInput, capability, evaluationCase, requireEvaluationKey } from '../contracts';

const record = {
  id: 'contract-test',
  capability: 'ranking',
  input: { text: 'Input' },
  expected: { value: false },
  policy: 'STRICT',
  severity: 'HIGH',
  tags: ['contract'],
  rubric: 'Private grading instruction',
};

test('registers exactly the eleven agreed capabilities', () => {
  expect(capability.options).toEqual([
    'ranking',
    'cv-extraction',
    'tailored-pitch',
    'cover-letter',
    'tailored-resume',
    'autofill',
    'application-email',
    'linkedin-email',
    'connect-outreach',
    'referral-outreach',
    'translation',
  ]);
});

test.each(capability.options)('accepts a complete %s case', (name) => {
  const row = { ...record, capability: name };
  expect(evaluationCase.parse(row)).toEqual(row);
});

test.each([
  { id: '  ' },
  { capability: 'unknown' },
  { input: undefined },
  { input: {} },
  { input: { fixture: ' ' } },
  { input: { fixture: 'a.txt', text: 'ambiguous' } },
  { expected: undefined },
  { expected: {} },
  { policy: 'OPTIONAL' },
  { severity: 'INVALID' },
  { tags: [''] },
  { rubric: ' ' },
  { unexpected: true },
])('rejects invalid fields %j', (invalid) => {
  expect(evaluationCase.safeParse({ ...record, ...invalid }).success).toBe(false);
});

test('candidate receives an independent copy of only the input', () => {
  const row = evaluationCase.parse(record);
  const payload = candidateInput(row);
  expect(payload).toEqual(record.input);
  expect(payload).not.toBe(row.input);
});

test('only an explicit evaluation credential can satisfy a key requirement', () => {
  expect(() => requireEvaluationKey({ OPENAI_API_KEY: 'production', EVAL_API_KEY: '  ' })).toThrow(
    'Missing dedicated EVAL_API_KEY',
  );
  expect(requireEvaluationKey({ EVAL_API_KEY: 'dedicated' })).toBe('dedicated');
});
