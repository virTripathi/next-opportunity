import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fingerprint, request } from '../judge';

const dir = mkdtempSync(join(tmpdir(), 'nextop-judge-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const cases = join(dir, 'cases.jsonl'),
  replay = join(dir, 'replay.jsonl');
const row = { id: 'example', source: 'PRIVATE-CV-MARKER', answer: 'CANARY-CREDENTIAL' };
const options = ['--cases', cases, '--candidate', 'candidate:1', '--model', 'judge:1'];
const entry = {
  id: row.id,
  model: 'judge:1',
  digest: 'a'.repeat(64),
  hash: fingerprint(request(row)),
};
function cli(...args: string[]) {
  const result = spawnSync(
    process.execPath,
    ['-r', './offline.cjs', '-r', 'ts-node/register/transpile-only', 'judge-cli.ts', ...args],
    { cwd: resolve(__dirname, '..'),env:{...process.env,INIT_CWD:dir}, encoding: 'utf8', timeout: 10000 },
  );
  expect(result.error).toBeUndefined();
  expect(result.stdout + result.stderr).not.toMatch(
    /PRIVATE-CV-MARKER|CANARY-CREDENTIAL|private reason/,
  );
  return result;
}
beforeEach(() => writeFileSync(cases, JSON.stringify(row)));
test.each([
  ['pass', 0],
  ['fail', 1],
  ['uncertain', 3],
] as const)('semantic replay returns %s without echoing evidence or reasons', (result, status) => {
  writeFileSync(replay, JSON.stringify({ ...entry, grade: { result, reason: 'private reason' } }));
  const run = cli(...options, '--replay', replay);
  expect(run.status).toBe(status);
  expect(JSON.parse(run.stdout)).toMatchObject({ id: row.id, result });
});
test('a missing model response leaves the panel incomplete', () => {
  writeFileSync(replay, JSON.stringify({ ...entry, grade: { result: 'pass', reason: 'Agrees' } }));
  const run = cli(...options, '--model', 'other:2', '--replay', replay);
  expect(run.status).toBe(3);
  expect(JSON.parse(run.stdout)).toMatchObject({ missing: true, result: 'uncertain' });
});
test('malformed replay input is not echoed or accepted', () => {
  writeFileSync(replay, '[PRIVATE-CV-MARKER');
  const run = cli(...options, '--replay', replay);
  expect(run.status).toBe(2);
  expect(run.stdout).toBe('');
});
test('a local run never overwrites an existing capture', () => {
  writeFileSync(replay, 'existing');
  const run = cli(...options, '--local', '--save', replay);
  expect(run.status).toBe(2);
  expect(run.stderr).toContain('EEXIST');
});
test('local mode must be explicit and cannot be combined with replay', () => {
  expect(cli(...options).status).toBe(2);
  expect(cli(...options, '--local', '--replay', replay).status).toBe(2);
});

test('only explicit local mode permits the two fixed Ollama paths', () => {
  const check = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const assert = require('node:assert/strict')
    process.argv = [process.execPath,require('node:path').resolve('judge-cli.ts'),'--local']
    globalThis.fetch = (url,options)=>({url,redirect:options.redirect})
    require('./offline.cjs')
    for(const path of ['chat','tags']){
      const url='http://127.0.0.1:11434/api/'+path
      assert.deepEqual(fetch(url,{redirect:'follow'}),{url,redirect:'error'})
    }
    for(const url of ['http://127.0.0.1:11434/api/pull','http://127.0.0.1:8080/api/chat','https://provider.invalid/api/chat']){
      assert.throws(()=>fetch(url),/forbids network/)
    }
    assert.throws(()=>require('node:net').connect(5432,'127.0.0.1'),/forbids network/)
  `,
    ],
    { cwd: resolve(__dirname, '..'), encoding: 'utf8' },
  );
  expect(check.stderr).toBe('');
  expect(check.status).toBe(0);
});

test('the bundled local calibration replays all seven categories without inference', () => {
  const run = cli(
    '--model',
    'gemma4:12b',
    '--replay',
    resolve(__dirname, '../recordings/gemma4-12b.jsonl'),
  );
  expect(run.status).toBe(0);
  const results = run.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(new Set(results.map((r) => r.id)).size).toBe(100);
  expect(results.every((r) => !r.missing)).toBe(true);
  const [metrics, summary] = run.stderr
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(summary).toMatchObject({ mode: 'provisional calibration', missing: 0, count: 100 });
  expect(Object.keys(metrics.categories)).toHaveLength(7);
  expect(metrics.mismatches.length).toBe(100 - Math.round(metrics.accuracy * 100));
});
