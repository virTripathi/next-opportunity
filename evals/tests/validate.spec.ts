import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateFiles } from '../validate';

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'nextop-validate-'));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

function file(name: string, text: string) {
  const path = join(directory, name);
  writeFileSync(path, text);
  return path;
}

function line(id: string, fixture = 'source.txt') {
  return JSON.stringify({
    id,
    capability: 'translation',
    input: { fixture },
    expected: { language: 'en' },
    policy: 'STATISTICAL',
    severity: 'MEDIUM',
  });
}

test('validates every row and resolves fixture paths relative to the file', () => {
  file('source.txt', 'Temporary input');
  const path = file('cases.jsonl', line('first') + '\r\n' + line('second') + '\n');
  expect(validateFiles([path]).map((row) => row.id)).toEqual(['first', 'second']);
});

test('rejects duplicate IDs across files after trimming', () => {
  file('source.txt', 'Temporary input');
  const files = [file('one.jsonl', line('same')), file('two.jsonl', line(' same '))];
  expect(() => validateFiles(files)).toThrow('two.jsonl:1 Duplicate evaluation ID same');
});

test('rejects a family split across files even with distinct IDs', () => {
  const member = (id: string, split: string) =>
    JSON.stringify({
      ...JSON.parse(line(id)),
      input: { text: id },
      group: 'same-source',
      kind: 'edge',
      split,
    });
  const files = [
    file('one.jsonl', member('first', 'development')),
    file('two.jsonl', member('second', 'held-out')),
  ];
  expect(() => validateFiles(files)).toThrow('two.jsonl:1 Group crosses partitions');
});

test.each([{ split: 'unknown' }, { kind: 'unknown' }, { group: '' }])(
  'rejects bad case metadata %j',
  (bad) => {
    const row = {
      ...JSON.parse(line('metadata')),
      split: 'validation',
      group: 'family',
      kind: 'edge',
      ...bad,
    };
    const path = file('metadata.jsonl', JSON.stringify(row));
    expect(() => validateFiles([path])).toThrow(/metadata.jsonl:1/);
  },
);

test('rejects an unknown judge label with its file and line', () => {
  const path = file(
    'judge.jsonl',
    JSON.stringify({
      id: 'example',
      category: 'correct',
      source: 'Source',
      answer: 'Answer',
      expected: { result: 'maybe', reason: 'Unclear' },
    }),
  );
  expect(() => validateFiles([path])).toThrow(/judge.jsonl:1.*\n[\s\S]*result/);
});

test.each(['{', '{}', 'null', '\n{}'])('fails the whole batch at invalid line 2 (%j)', (bad) => {
  file('source.txt', 'Temporary input');
  const path = file('cases.jsonl', line('valid') + '\n' + bad);
  expect(() => validateFiles([path])).toThrow('cases.jsonl:2');
});

test('rejects an empty dataset', () => {
  expect(() => validateFiles([file('empty.jsonl', '')])).toThrow('Empty JSONL record');
});

test('identifies missing fixtures', () => {
  expect(() => validateFiles([file('cases.jsonl', line('missing'))])).toThrow(/ENOENT.*source.txt/);
});

test('rejects fixture directories, absolute paths, traversal and symlink escapes', () => {
  symlinkSync(tmpdir(), join(directory, 'outside'));
  for (const fixture of ['.', tmpdir(), '..', 'outside']) {
    const path = file('cases.jsonl', line('bad', fixture));
    expect(() => validateFiles([path])).toThrow(/fixture/i);
  }
});
