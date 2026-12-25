import {evaluationSeries,reportOptions,writeReport} from './report';
import { evaluateSafety,safetyCases } from './safety';
import { summarize } from './scorers/summary';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { baseline } from './baseline';
import { capability, datasetCase } from './contracts';
import { validateFiles, datasetDirectory } from './validate';
import { Case, Observation, observation } from './scorers/checks';
import { decoded, Result, score } from './score';

export function loadCases(selected?: string, split = 'development'): Case[] {
  const names = selected ? [capability.parse(selected)] : capability.options;
  if (split !== 'all') datasetCase.shape.split.parse(split);
  const rows = validateFiles(names.map((n) => resolve(datasetDirectory, n + '.jsonl'))).map((r) =>
    datasetCase.parse(r),
  );
  return rows
    .filter((r) => split === 'all' || r.split === split)
    .map((r) => {
      if (typeof r.input.fixture === 'string') {
        const value = readFileSync(resolve(datasetDirectory, r.input.fixture), 'utf8').trimEnd();
        r.input =
          r.capability === 'translation'
            ? { description: value, targetLang: 'en' }
            : { text: value };
      }
      return r;
    });
}

export async function evaluate(rows: Case[], captures?: Observation[]) {
  const results: Result[] = [];
  const ids = new Set(rows.map((r) => r.id));
  const byCase = new Map<string, Observation[]>();
  for (const capture of captures ?? []) {
    if (!ids.has(capture.id)) throw Error('Unknown or unselected case ' + capture.id);
    const entries = byCase.get(capture.id) ?? [];
    if (entries.some((e) => e.stage === capture.stage))
      throw Error('Duplicate case and stage ' + capture.id);
    entries.push(capture);
    byCase.set(capture.id, entries);
  }
  if (!captures)
    for (const row of rows) {
      try {
        const entry = await baseline(row);
        if (entry) byCase.set(row.id, [entry]);
      } catch (e) {
        results.push({
          id: row.id,
          stage: 'baseline',
          outcome: 'ERROR',
          error: (e as Error).message,
          checks: {},
        });
        byCase.set(row.id, []);
      }
    }
  for (const row of rows) {
    const entries = byCase.get(row.id);
    if (!entries) {
      results.push({
        id: row.id,
        stage: 'final',
        outcome: 'INCONCLUSIVE',
        checks: { observation: null },
      });
      continue;
    }
    for (const entry of entries) {
      const sibling = rows.find((r) => r.group === row.group && r.id !== row.id);
      const peer = sibling && byCase.get(sibling.id)?.find((o) => o.stage === entry.stage);
      results.push(score(row, entry, peer && decoded(peer.output)));
    }
  }
  const summary = summarize(
    results.map((result) => {
      const entry = byCase.get(result.id)?.find((e) => e.stage === result.stage);
      return {
        result,
        row: rows.find((r) => r.id === result.id)!,
        out: entry ? (decoded(entry.output) ?? {}) : {},
      };
    }),
  );
  return { results, summary };
}

async function main() {
  require('../apps/api/node_modules/@nestjs/common').Logger.overrideLogger(false);
  const { values } = parseArgs({
    options: {
      ...reportOptions, safety: { type: 'boolean' },
      capability: { type: 'string' },
      split: { type: 'string' },
      observations: { type: 'string' },
    },
  });
  if (values.safety && (values.capability !== undefined || values.split !== undefined))
    throw Error('Run safety pairs together without filters');
  const captures = values.observations
    ? readFileSync(resolve(process.env.INIT_CWD || process.cwd(), values.observations), 'utf8')
        .trim()
        .split('\n')
        .map((line, index) => {
          try {
            return observation.parse(JSON.parse(line));
          } catch {
            throw Error('Invalid observation at line ' + (index + 1));
          }
        })
    : undefined;
  const rows=values.safety?safetyCases():loadCases(values.capability,values.split)
  const { results, summary } = values.safety
    ? await evaluateSafety(captures)
    : await evaluate(rows, captures);
  const source=values.safety?(captures?'safety-capture':'safety-probe'):(captures?'capture':'baseline')
  writeReport(evaluationSeries(rows,results,source,summary),values)
  for (const result of results) console.log(JSON.stringify(result));
  for (const group of summary) console.error(JSON.stringify(group));
  if (results.some((r) => r.outcome === 'ERROR')) process.exitCode = 2;
  else if (results.some((r) => r.outcome === 'FAIL')) process.exitCode = 1;
  else if (results.some((r) => r.outcome === 'INCONCLUSIVE')) process.exitCode = 3;
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 2;
  });
