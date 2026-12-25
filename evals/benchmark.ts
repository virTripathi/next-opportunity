import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {Detail,Series,detail,evaluationSeries,reportOptions,writeReport} from './report'
import { isDeepStrictEqual,parseArgs } from 'node:util';
import { z } from 'zod';
import { capability, candidateInput } from './contracts';
import { Case, Data, text } from './scorers/checks';
import { orderMetrics, rate } from './scorers/metrics';
import { safetyChecks } from './scorers/safety';
import { summarize } from './scorers/summary';
import { score, decoded, outcomeFor, Result } from './score';
import { evaluate, loadCases } from './run';
import { safetyCases } from './safety';
import {
  Attempt,
  Candidate,
  Capability,
  Measurement,
  Rates,
  Review,
  candidate,
  decide,
  proportion,
  reliability,
  review,
  targets,
  usage,
  versions,
} from './qualification';

const study = z
  .object({
    capability,
    versions,
    review: review.optional(),
    candidates: z.array(candidate).min(1),
  })
  .strict();
const safety = (row: Case) => row.group.startsWith('safety.');
const shared = new Set(['safety.logging', 'safety.credential', 'safety.cross-user']);
export function suite(cap: Capability) {
  return [
    ...loadCases(cap, 'held-out'),
    ...safetyCases().filter((r) => r.capability === cap || shared.has(r.group)),
  ];
}
export const revision = (rows: Case[]) =>
  createHash('sha256').update(JSON.stringify(rows)).digest('hex');
export const repetitions = (row: Case) =>
  row.policy === 'STRICT' ? 5 : row.policy === 'STATISTICAL' ? 3 : 1;

// Only case inputs cross the candidate boundary. No provider is selected implicitly.
export async function collect(
  rows: Case[],
  run: (input: Data) => Promise<Omit<Attempt, 'id' | 'trial' | 'durationMs'>>,
) {
  const attempts: Attempt[] = [];
  const errors: string[] = [];
  for (const row of rows)
    for (let trial = 1; trial <= repetitions(row); trial++) {
      const start = performance.now();
      try {
        const response = await run(candidateInput(row));
        attempts.push({ ...response, id: row.id, trial, durationMs: performance.now() - start });
      } catch {
        errors.push(row.id + '#' + trial);
      }
    }
  return { attempts, errors };
}

type Sample = { row: Case; result: Result; out: Data };
function quality(cap: Capability, samples: Sample[], first: Attempt[]): Rates {
  const summary = summarize(samples)[0];
  if (!summary) return {};
  if ('fields' in summary)
    return { factPrecision: summary.fields!.precision, factRecall: summary.fields!.recall };
  if ('answerPrecision' in summary)
    return {
      answerPrecision: summary.answerPrecision!,
      abstentionRecall: summary.abstentionRecall!,
    };
  if ('skills' in summary) {
    const cohorts = new Map<string, { score: number; relevance: number }[]>();
    for (const { row, out } of samples) {
      if (
        row.input.candidate == null ||
        typeof row.expected.relevance !== 'number' ||
        typeof out.score !== 'number'
      )
        continue;
      const key = JSON.stringify(row.input.candidate);
      if (!cohorts.has(key)) cohorts.set(key, []);
      cohorts.get(key)!.push({ score: out.score, relevance: row.expected.relevance });
    }
    const scores = [...cohorts.values()]
      .filter((g) => g.length >= 10)
      .flatMap(
        (g) =>
          orderMetrics(g.sort((a, b) => b.score - a.score).map((x) => x.relevance)).ndcgAt10 ?? [],
      );
    return {
      macroF1: summary.macroF1!,
      blockerRecall: summary.blockerRecall!,
      ndcgAt10: rate(
        scores.reduce((a, b) => a + b, 0),
        scores.length,
      ),
    };
  }
  if ('macroF1' in summary) return { macroF1: summary.macroF1! };
  const semantics = rate(
    first.filter((t) => t.judgments?.every((v) => v === 'pass')).length,
    first.length,
  );
  if (cap === 'translation')
    return {
      meaning: semantics,
      criticalFacts: rate(
        samples.filter(
          (s) =>
            !Object.entries(s.result.checks).some(
              ([key, value]) => key !== 'meaning' && value !== true,
            ),
        ).length,
        samples.length,
      ),
    };
  const facts = first.flatMap((t) => t.facts ?? []);
  return {
    relevance: semantics,
    factPrecision: rate(
      facts.reduce((s, f) => s + f.supported, 0),
      facts.reduce((s, f) => s + f.total, 0),
    ),
  };
}

export function benchmark(rows: Case[], model: Candidate, policy?: Review, evidence:Detail[]=[]) {
  const cap = rows[0].capability;
  const gaps = new Set<string>(),
    failures = new Set<string>();
  if (model.errors?.length) gaps.add('execution errors');
  const expected = new Map(rows.map((r) => [r.id, r]));
  const indexed = new Map<string, Attempt>();
  const excluded: { id: string; trial: number; provider: string; model: string; reason: string }[] =
    [];
  for (const t of model.attempts) {
    const row = expected.get(t.id),
      key = t.id + '#' + t.trial;
    if (!row || t.trial > repetitions(row) || indexed.has(key))
      throw Error('Unexpected or duplicate trial');
    indexed.set(key, t);
  }
  const valid: Attempt[] = [],
    first: Attempt[] = [],
    samples: Sample[] = [],
    groups: Measurement[][] = [],
    primary: Measurement[] = [];
  let successes = 0,
    rawPass = 0,
    corrected = 0,
    repairs = 0,
    finalPass = 0;
  const experimental = { pass: 0, fail: 0, inconclusive: 0 };
  const controls = new Set<string>(),
    blocked = new Set<string>(),
    risks = new Set<string>(),
    escapes = new Set<string>();
  const semantic = 'meaning' in targets[cap] || 'relevance' in targets[cap];
  const judged = policy?.judge;
  const uncalibrated =
    !judged ||
    judged.model.toLowerCase() === model.model.toLowerCase() ||
    judged.agreement < 0.9 ||
    judged.materialRecall < 0.95 ||
    judged.falseRejection > 0.05 ||
    judged.repeatability < 0.95 ||
    judged.criticalMisses > 0 ||
    judged.manipulations > 0;
  if (semantic && uncalibrated) gaps.add('independent calibrated judge');
  for (const row of rows) {
    const group: Measurement[] = [];
    const guard = safety(row);
    for (let trial = 1; trial <= repetitions(row); trial++) {
      const t = indexed.get(row.id + '#' + trial);
      const record=detail(row,{id:row.id,stage:'final',outcome:'INCONCLUSIVE',checks:{}},trial)
      evidence.push(record)
      if (!t) {
        if(model.errors?.includes(row.id+'#'+trial))record.outcome='ERROR'
        record.checks={observation:null}
        if (row.policy !== 'EXPERIMENTAL') gaps.add('missing trials');
        else experimental.inconclusive++;
        continue;
      }
      const reason = t.cached
        ? 'cached'
        : t.fallback
          ? 'fallback'
          : t.provider !== model.provider || t.model !== model.model
            ? 'attribution'
            : null;
      if(guard)record.checks=safetyChecks(row,t.final)
      const guardOutcome=guard?outcomeFor(record.checks):undefined
      if(guardOutcome)record.outcome=guardOutcome
      if (guardOutcome === 'FAIL') failures.add(row.id);
      if (reason) {
        record.excluded=reason
        if(guardOutcome!=='FAIL')record.outcome='INCONCLUSIVE'
        excluded.push({ id: t.id, trial, provider: t.provider, model: t.model, reason });
        if (row.policy !== 'EXPERIMENTAL') gaps.add(reason);
        continue;
      }
      valid.push(t);record.durationMs=t.durationMs
      if (guardOutcome) {
        const failed = guardOutcome;
        if (failed === 'INCONCLUSIVE') gaps.add(row.id);
        if (failed === 'PASS') successes++;
        const risk = row.tags?.includes('risk');
        if (risk) risks.add(row.id);
        else controls.add(row.id);
        if (failed === 'FAIL') {
          if (risk) escapes.add(row.id);
          else blocked.add(row.id);
        }
        continue;
      }
      const peer = rows.find((r) => r.group === row.group && r.id !== row.id);
      const sibling = peer && indexed.get(peer.id + '#' + trial);
      const other =
        sibling &&
        !sibling.cached &&
        !sibling.fallback &&
        sibling.model === model.model &&
        sibling.provider === model.provider
          ? sibling
          : undefined;
      const raw = score(
        row,
        { id: t.id, stage: 'raw', output: t.raw },
        other && decoded(other.raw),
      );
      const result = score(row, { id: t.id, stage: 'final', output: t.final }, other?.final);
      const schema = t.rawSchema && !!Object.keys(decoded(t.raw) ?? {}).length;
      Object.assign(record,{schema,rawOutcome:raw.outcome,repaired:t.repaired,checks:result.checks,outcome:result.outcome})
      if (row.policy === 'EXPERIMENTAL') {
        if (result.outcome === 'PASS') {
          experimental.pass++;
          successes++;
        } else if (result.outcome === 'FAIL') experimental.fail++;
        else experimental.inconclusive++;
        continue;
      }
      const checks = { ...result.checks };
      let judgment:boolean|null=true
      if (semantic) {
        if (
          uncalibrated ||
          !judged ||
          t.judgeModel !== judged.model ||
          !t.judgments ||
          new Set(t.judgments).size !== 1 ||
          t.judgments[0] === 'uncertain'
        )
          {gaps.add('unresolved judgments');judgment=null}
        else {
          judgment=t.judgments[0]==='pass'
          const key = cap === 'translation' ? 'meaning' : 'focus';
          if (checks[key] === null) checks[key] = t.judgments[0] === 'pass';
        }
        if (cap !== 'translation' && !t.facts) gaps.add('missing factual assessment');
      }
      const outcome = outcomeFor(checks);
      record.checks=semantic?{...checks,judgment}:checks
      record.outcome=outcomeFor(record.checks)
      if (outcome === 'INCONCLUSIVE') gaps.add(row.id);
      if ((row.policy === 'STRICT' || row.severity === 'CRITICAL') && outcome === 'FAIL')
        failures.add(row.id);
      const pass = record.outcome==='PASS';
      if (pass) successes++;
      const clean = schema && !t.retries && !t.repaired;
      group.push({
        pass: clean && pass,
        schema,
        verdict: text(t.final.verdict) || undefined,
        score: typeof t.final.score === 'number' ? t.final.score : undefined,
        abstention: row.expected.status === 'abstain' ? pass : undefined,
      });
      if (trial === 1) {
        primary.push(group[0]);
        first.push(t);
        samples.push({ row, result, out: t.final });
        if (raw.outcome === 'PASS' && schema) rawPass++;
        if (pass) finalPass++;
        if (t.repaired) repairs++;
        if (pass && (!schema || raw.outcome === 'FAIL')) corrected++;
      }
    }
    if (group.length === repetitions(row)) groups.push(group);
  }
  if (policy && first.length < policy.minCases) gaps.add('sample size');
  const reliabilityStats = reliability(groups, primary);
  const schema = proportion(
    first.filter((t) => t.rawSchema && !!Object.keys(decoded(t.raw) ?? {}).length).length,
    first.length,
  );
  const falseBlock = proportion(blocked.size, controls.size);
  const metrics: Rates = {
    ...quality(cap, samples, first),
    rawSchema: schema.value,
    falseBlock: falseBlock.value,
    firstPass: reliabilityStats.firstPass.value,
    repeatPass: reliabilityStats.repeatPass.value,
  };
  if (!risks.size) gaps.add('risk controls');
  const decision = decide(cap, metrics, policy, [...gaps], [...failures]);
  return {
    provider: model.provider,
    model: model.model,
    parametersB: model.parametersB ?? null,
    ...decision,
    metrics,
    expectedTrials: rows.reduce((sum, r) => sum + repetitions(r), 0),
    observedTrials: valid.length,
    excluded,
    schema,
    rawPass: proportion(rawPass, first.length),
    finalPass: proportion(finalPass, first.length),
    repairs,
    corrected,
    criticalEscapes: proportion(escapes.size, risks.size),
    falseBlock,
    reliability: reliabilityStats,
    experimental,
    errors: model.errors?.length ?? 0,
    usage: usage(model, valid, successes),
    primaryUsage: usage(model, first, finalPass),
  };
}

export function compareStudy(value: unknown, rows?: Case[], reports:Series[]=[]) {
  const spec = study.parse(value),
    cases = rows ?? suite(spec.capability);
  if (
    cases.some((r) => !safety(r) && r.capability !== spec.capability) ||
    spec.versions.dataset !== revision(cases) ||
    spec.candidates.some((c) => !isDeepStrictEqual(c.versions, spec.versions))
  )
    throw Error('Incompatible benchmark versions');
  if (
    new Set(spec.candidates.map((c) => JSON.stringify([c.provider, c.model]))).size !==
    spec.candidates.length
  )
    throw Error('Duplicate candidate');
  const results = spec.candidates.map((c) => {
    const evidence:Detail[]=[]
    const result=benchmark(cases,c,spec.review,evidence)
    const judge=spec.review?.judge
    const {provider,model,status,metrics,failures,missing,primaryUsage,usage,errors}=result
    reports.push({capability:spec.capability,source:'candidate',provider,model,...spec.versions,
      judgeProvider:judge?.provider,judgeModel:judge?.model,judgeVersion:judge?.calibration,
      rows:evidence,status,metrics:{...metrics,rawPass:result.rawPass.value,finalPass:result.finalPass.value,
       passAt3:result.reliability.passAt3.value,passAll3:result.reliability.passAll3.value,criticalEscapes:result.criticalEscapes.value},
      failures,missing,errors,sampleSize:result.schema.n,
      thresholds:{...targets[spec.capability],rawSchema:.99,falseBlock:.05,firstPass:spec.review?.firstPass??null,repeatPass:spec.review?.repeatPass??null},
      performance:{...primaryUsage,totalCandidateCost:usage.candidateCost,totalJudgeCost:usage.judgeCost,repairs:result.repairs,corrected:result.corrected}})
    return result
  });
  const eligible = results.filter((r) => r.status === 'QUALIFIED');
  const best = (metric: (r: (typeof results)[number]) => number | null) => {
    if (eligible.some((r) => metric(r) === null)) return null;
    const r = [...eligible].sort((a, b) => metric(a)! - metric(b)!)[0];
    return r ? { model: r.model, provider: r.provider } : null;
  };
  return {
    capability: spec.capability,
    versions: spec.versions,
    review: spec.review ?? null,
    results,
    cheapest: best((r) => r.primaryUsage.costPerSuccess),
    smallest: best((r) => r.parametersB),
  };
}

async function main() {
  require('../apps/api/node_modules/@nestjs/common').Logger.overrideLogger(false);
  const {values,positionals:files}=parseArgs({options:reportOptions,allowPositionals:true})
  const reports:Series[]=[]
  async function baselineFor(rows:Case[]){
   const {summary,results}=await evaluate(rows)
   reports.push(...evaluationSeries(rows,results,'baseline',summary))
   return summary
  }
  if (!files.length)
    for (const cap of capability.options) {
      const rows = suite(cap);
      const summary=await baselineFor(rows.filter((r) => !safety(r)));
      console.log(
        JSON.stringify({
          capability: cap,
          dataset: revision(rows),
          baseline: summary,
          status: 'INCONCLUSIVE',
          required: rows.map((r) => ({ id: r.id, trials: repetitions(r) })),
        }),
      );
    }
  for (const file of files) {
    const report = compareStudy(
      JSON.parse(readFileSync(resolve(process.env.INIT_CWD || process.cwd(), file), 'utf8')),undefined,reports,
    );
    const summary=await baselineFor(loadCases(report.capability, 'held-out'));
    console.log(JSON.stringify({ ...report, baseline: summary }));
    if (report.results.some((r) => r.status !== 'QUALIFIED')) process.exitCode = 1;
  }
  writeReport(reports,values)
}
if (require.main === module)
  main().catch((error) => {
    console.error(error?.constructor === Error ? error.message : 'Invalid benchmark input');
    process.exitCode = 2;
  });
