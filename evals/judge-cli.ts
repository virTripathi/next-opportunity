import { readFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  request,
  calibrationCases,
  calibrationMetrics,
  checkModels,
  evidence,
  capture,
  scoreJudges,
  Capture,
} from './judge';
import {digest,reportOptions,writeReport,Series} from './report'
import { generate } from './judge-local';

const path = (file: string) => resolve(process.env.INIT_CWD || process.cwd(), file);
function lines(file: string): unknown[] {
  return readFileSync(path(file), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      ...reportOptions,local: { type: 'boolean' },
      model: { type: 'string', multiple: true },
      replay: { type: 'string' },
      save: { type: 'string' },
      cases: { type: 'string' },
      candidate: { type: 'string' },
    },
  });
  if (!!v.local === !!v.replay || (v.save && !v.local) || !!v.cases !== !!v.candidate)
    throw Error('Choose --local or --replay FILE. Use --cases and --candidate together.');
  if (!v.model?.length) throw Error('Specify at least one --model NAME:TAG');
  const models = v.model;
  checkModels(models, v.candidate);
  const calibration = v.cases ? undefined : calibrationCases();
  const rows = calibration ?? lines(v.cases!).map((r) => evidence.parse(r));
  if (!rows.length || new Set(rows.map((r) => r.id)).size !== rows.length)
    throw Error('Invalid evidence IDs');
  const captures: Capture[] = v.replay ? lines(v.replay).map((r) => capture.parse(r)) : [];
  if (v.local) {
    const file = v.save ? openSync(path(v.save), 'wx', 0o600) : undefined;
    try {
      for await (const record of generate(rows, models, v.candidate)) {
        if (file !== undefined) writeSync(file, JSON.stringify(record) + '\n');
        captures.push(record);
      }
    } finally {
      if (file !== undefined) closeSync(file);
    }
  }
  const results = scoreJudges(rows, models, captures);
  const reports:Series[]=[]
  const dataset=digest(rows)
  for(const [index,model] of models.entries()){
    const metrics=calibration?calibrationMetrics(calibration,results,index):undefined
    reports.push({capability:calibration?'judge-calibration':'semantic-review',source:'judge-'+index,model:v.candidate,
    judgeProvider:v.local?'ollama':undefined,judgeModel:model,judgeVersion:captures.find(c=>c.model===model)?.digest,
    dataset,prompt:digest(request({source:'',answer:'',id:''})),sampleSize:metrics?.count,
    metrics:metrics?{accuracy:metrics.accuracy,macroF1:metrics.macroF1,falsePass:metrics.falsePass,falseFail:metrics.falseFail,unsupportedPass:metrics.unsupportedPass}:undefined,
    rows:results.map((result,i)=>{
      const vote=result.votes[index].result
      const check=vote===null?null:calibration?vote===calibration[i].expected.result:vote==='uncertain'?null:vote==='pass'
      return {id:calibration?result.id:digest(result.id),stage:'judge',trial:1,policy:'EXPERIMENTAL',severity:'LOW',
       outcome:check===null?'INCONCLUSIVE':check?'PASS':'FAIL',checks:{[calibration?'agreement':'supported']:check}}
    })})
  }
  writeReport(reports,v)
  for (const result of results) console.log(JSON.stringify(result));
  if (calibration) {
    for (const [i, model] of models.entries())
      console.error(
        JSON.stringify({
          model,
          digest: captures.find((c) => c.model === model)?.digest,
          ...calibrationMetrics(calibration, results, i),
        }),
      );
    if (models.length > 1)
      console.error(JSON.stringify({ panel: true, ...calibrationMetrics(calibration, results) }));
  }
  console.error(
    JSON.stringify({
      mode: calibration ? 'provisional calibration' : 'semantic review',
      count: rows.length,
      missing: results.filter((r) => r.missing).length,
      disagreements: results.filter((r) => r.disagreement).length,
    }),
  );
  if (!calibration && results.some((r) => r.result === 'fail')) process.exitCode = 1;
  else if (results.some((r) => r.missing || (!calibration && r.result === 'uncertain')))
    process.exitCode = 3;
}
main().catch((error) => {
  const code = error?.cause?.code ?? error?.code;
  console.error(
    'Judge evaluation failed',
    ['ECONNREFUSED', 'EPERM', 'EEXIST', 'ENOENT', 'EACCES'].includes(code)
      ? code
      : error?.constructor === Error
        ? error.message
        : (error?.name ?? 'Invalid data'),
  );
  process.exitCode = 2;
});
