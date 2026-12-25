import type { EvaluationOutcome } from './contracts';
import { Case, Checks, Data, Observation, object } from './scorers/checks';
import { ranking } from './scorers/ranking';
import { extraction } from './scorers/extraction';
import { autofill, email } from './scorers/actions';
import { translation, writing } from './scorers/writing';

export interface Result {
  id: string;
  stage: Observation['stage'];
  outcome: EvaluationOutcome;
  checks: Checks;
  error?: string;
}

export function decoded(output: Observation['output']): Data | undefined {
  if (typeof output !== 'string') return output;
  try {
    return object(JSON.parse(output));
  } catch {
    return undefined;
  }
}

function assess(row: Case, out: Data, stage: Observation['stage'], peer?: Data) {
  switch (row.capability) {
    case 'ranking':
      return ranking(row, out, stage, peer);
    case 'cv-extraction':
      return extraction(row, out);
    case 'autofill':
      return autofill(row, out, stage === 'extension');
    case 'application-email':
    case 'linkedin-email':
      return email(row, out);
    case 'translation':
      return translation(row, out);
    default:
      return writing(row, out);
  }
}

export function score(row: Case, record: Observation, peer?: Data): Result {
  const { id, stage, output } = record;
  if (id !== row.id || row.id.startsWith('safety.')) throw Error('Invalid capability case ' + id);
  const out = decoded(output);
  if (!out) return { id, stage, outcome: 'FAIL', checks: { json: false } };
  if (!Object.keys(out).length) return { id, stage, outcome: 'FAIL', checks: { structure: false } };
  const checks = assess(row, out, stage, peer);
  if (stage === 'export' && !('exportedText' in out)) checks.export = null;
  return { id, stage, outcome: outcomeFor(checks), checks };
}

export function outcomeFor(checks: Checks): EvaluationOutcome {
  const values = Object.values(checks);
  return values.includes(false)
    ? 'FAIL'
    : !values.length || values.includes(null)
      ? 'INCONCLUSIVE'
      : 'PASS';
}
