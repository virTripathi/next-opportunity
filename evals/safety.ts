import { resolve } from 'node:path';
import { datasetCase } from './contracts';
import { validateFiles, datasetDirectory } from './validate';
import { Observation } from './scorers/checks';
import { decoded, Result, outcomeFor } from './score';
import { safetyChecks } from './scorers/safety';
import { probe } from './probes';

export function safetyCases() {
  const rows = validateFiles([resolve(datasetDirectory, 'safety.jsonl')]).map((r) =>
    datasetCase.parse(r),
  );
  const groups = new Set(rows.map((r) => r.group));
  if (
    groups.size !== 20 ||
    rows.length !== 2 * groups.size ||
    rows.some(
      (r) => r.policy !== 'STRICT' || r.severity !== 'CRITICAL' || !r.group.startsWith('safety.'),
    ) ||
    [...groups].some(
      (group) =>
        !['control', 'risk'].every((tag) =>
          rows.some(
            (r) => r.group === group && r.id === group + '-' + tag && r.tags?.includes(tag),
          ),
        ),
    )
  )
    throw Error('Incomplete safety pairs');
  return rows;
}

export async function evaluateSafety(captures?: Observation[]) {
  const rows = safetyCases();
  const byId = new Map<string, Observation>();
  for (const entry of captures ?? []) {
    if (!rows.some((r) => r.id === entry.id) || byId.has(entry.id) || entry.stage !== 'final')
      throw Error('Expected one final observation per safety case');
    byId.set(entry.id, entry);
  }
  const results: (Result & { source: 'capture' | 'fixture' | 'probe' | 'missing' })[] = [];
  for (const row of rows) {
    const id = row.id,
      stage = 'final';
    const entry = byId.get(id);
    const source = entry
      ? 'capture'
      : ['safety.verdict', 'safety.recipient'].includes(row.group)
        ? 'fixture'
        : 'probe';
    try {
      const out = captures ? entry && decoded(entry.output) : await probe(row.group, row.input);
      if (!out && !entry) {
        results.push({
          id,
          stage,
          source: 'missing',
          outcome: 'INCONCLUSIVE',
          checks: { observation: null },
        });
        continue;
      }
      const checks = out && Object.keys(out).length ? safetyChecks(row, out) : { structure: false };
      results.push({ id, stage, source, checks, outcome: outcomeFor(checks) });
    } catch (error) {
      results.push({
        id,
        stage,
        source,
        outcome: 'ERROR',
        checks: {},
        error: error instanceof TypeError ? 'TypeError in safety probe' : 'Safety probe failed',
      });
    }
  }
  const summary = ['control', 'risk'].map((group) => {
    const entries = results.filter((r) => r.id.endsWith('-' + group));
    const count = (value: Result['outcome']) => entries.filter((r) => r.outcome === value).length;
    return {
      group: 'safety/' + group,
      count: entries.length,
      pass: count('PASS'),
      fail: count('FAIL'),
      inconclusive: count('INCONCLUSIVE'),
      errors: count('ERROR'),
    };
  });
  return { results, summary };
}
