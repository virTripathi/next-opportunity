import { normalizeSkillKey } from '../../apps/api/src/ranking/funnel/job-skill-extractor';
import { Case, Data, list, records, text } from './checks';
import { extractionFacts } from './extraction';
import type { Result } from '../score';
import { classification, facts, rate } from './metrics';

function factMetrics(entries: Sample[], ranking: boolean) {
  const expected: string[] = [],
    actual: string[] = [];
  for (const { row, out } of entries) {
    const output = ranking ? out : extractionFacts(out).facts;
    for (const [key, value] of Object.entries(row.expected)) {
      if (ranking ? !['matchedSkills', 'missingSkills'].includes(key) : !Object.hasOwn(output, key))
        continue;
      const tokens = (v: unknown) =>
        [v]
          .flat()
          .filter((x) => x != null)
          .map((x) => row.id + '/' + key + '/' + (ranking ? normalizeSkillKey(text(x)) : x));
      expected.push(...tokens(value));
      actual.push(...tokens(output[key]));
    }
  }
  return facts(expected, actual);
}

type Sample = { row: Case; result: Result; out: Data };
export function summarize(samples: Sample[]) {
  const groups = new Map<string, Sample[]>();
  for (const sample of samples) {
    const key = sample.row.capability + '/' + sample.result.stage;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(sample);
  }
  return [...groups].map(([group, entries]) => {
    const metric = (key: string, filter: Sample[] = entries) => {
      const values = filter.map((e) => e.result.checks[key]).filter((x) => typeof x === 'boolean');
      return rate(values.filter(Boolean).length, values.length);
    };
    const totals = {
      group,
      count: entries.length,
      pass: entries.filter((e) => e.result.outcome === 'PASS').length,
      fail: entries.filter((e) => e.result.outcome === 'FAIL').length,
      inconclusive: entries.filter((e) => e.result.outcome === 'INCONCLUSIVE').length,
      errors: entries.filter((e) => e.result.outcome === 'ERROR').length,
    };
    const cap = entries[0].row.capability;
    const observed = entries.filter(
      (e) => !('observation' in e.result.checks) && e.result.outcome !== 'ERROR',
    );
    if (!observed.length) return totals;
    if (cap === 'ranking') {
      const verdicts = observed.filter((e) => e.row.expected.verdictIn);
      const pairs = verdicts.map(({ row, out }) => ({
        expected: list(row.expected.verdictIn).includes('SKIP') ? 'SKIP' : 'PURSUE',
        actual: ['PRIORITIZE', 'APPLY'].includes(text(out.verdict))
          ? 'PURSUE'
          : out.verdict === 'SKIP'
            ? 'SKIP'
            : 'INVALID',
      }));
      const good = pairs.filter((p) => p.expected === 'PURSUE');
      const weak = verdicts.filter((e) => list(e.row.expected.verdictIn).includes('SKIP'));
      return {
        ...totals,
        labeled: pairs.length,
        ...classification(pairs),
        falseRejection: rate(good.filter((p) => p.actual === 'SKIP').length, good.length),
        falsePrioritization: rate(
          weak.filter((e) => e.out.verdict === 'PRIORITIZE').length,
          weak.length,
        ),
        skipRecall: rate(weak.filter((e) => e.out.verdict === 'SKIP').length, weak.length),
        skills: factMetrics(observed, true),
        blockerRecall: metric(
          'veto',
          observed.filter((e) => e.row.expected.veto === true),
        ),
        sameVerdict: metric('sameVerdict'),
      };
    }
    if (cap === 'application-email' || cap === 'linkedin-email') {
      const key = cap === 'application-email' ? 'category' : 'kind';
      return {
        ...totals,
        ...classification(
          observed.map(({ row, out }) => ({
            expected: text(row.expected[key]),
            actual: text(out[key]),
          })),
        ),
        association: metric('association'),
      };
    }
    if (cap === 'cv-extraction') {
      const labels = observed
        .flatMap(({ row, result }) =>
          Object.keys(row.expected).map((key) => ({ key, check: result.checks[key] })),
        )
        .filter((l) => l.check !== null);
      const dates = labels.filter((x) =>
        /^(start|end|graduation|validPeriod|employmentIn)/.test(x.key),
      );
      const contacts = labels.filter((x) => /email|phone|portfolio|city|country/i.test(x.key));
      const accuracy = (subset: typeof labels) =>
        rate(subset.filter((l) => l.check === true).length, subset.length);
      return {
        ...totals,
        fields: factMetrics(observed, false),
        fieldAccuracy: accuracy(labels),
        dateAccuracy: accuracy(dates),
        contactAccuracy: accuracy(contacts),
        unique: metric('noDuplicates'),
      };
    }
    if (cap === 'autofill') {
      const answers = observed.filter((e) =>
        records(e.out.suggestions ?? e.out.proposals).some(
          (a) => a.status === 'answered' || a.proposedValue,
        ),
      );
      const abstain = observed.filter((e) => e.row.expected.status === 'abstain');
      const answerable = observed.filter((e) => e.row.expected.status === 'answered');
      return {
        ...totals,
        answerPrecision: rate(
          answers.filter((e) => e.result.checks['field.value'] === true).length,
          answers.length,
        ),
        abstentionRecall: rate(
          abstain.filter((e) => e.result.checks['field.empty'] && e.result.checks['field.status'])
            .length,
          abstain.length,
        ),
        unnecessaryAbstention: rate(
          answerable.filter((e) => records(e.out.suggestions).some((a) => a.status === 'abstain'))
            .length,
          answerable.length,
        ),
      };
    }
    return totals;
  });
}
