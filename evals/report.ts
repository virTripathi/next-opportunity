import {execFileSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {z} from 'zod'
import {evaluationCase,Qualification} from './contracts'
import {proportion,Rates} from './qualification'
import type {Case} from './scorers/checks'
import type {Result} from './score'

export const reportOptions={baseline:{type:'string'},'run-id':{type:'string'}} as const
export const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const number=z.number().finite()
const identifier=z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:/+-]{0,127}$/)
export function label(value:string){
 return identifier.safeParse(value).success&&!/credential|private|secret|token|password|authorization|bearer|api[-_]?key|sk-|gh[pousr]_|AKIA|eyJ[\w-]+\./i.test(value)?value:'redacted-'+digest(value).slice(0,16)
}
const verdict=z.enum(['PASS','FAIL','INCONCLUSIVE','ERROR'])
const rowSchema=z.object({
 id:identifier,stage:identifier,trial:number.int().positive(),policy:evaluationCase.shape.policy,
 severity:evaluationCase.shape.severity,outcome:verdict,checks:z.record(identifier,z.boolean().nullable()),
 source:identifier.optional(),rawOutcome:verdict.optional(),schema:z.boolean().optional(),repaired:z.boolean().optional(),
 excluded:identifier.optional(),durationMs:number.nonnegative().optional()
})
export type Detail=z.infer<typeof rowSchema>
export function detail(row:Case,result:Result,trial=1):Detail{
 return {id:row.id,stage:result.stage,trial,policy:row.policy,severity:row.severity,outcome:result.outcome,checks:result.checks}
}
const rates=z.record(identifier,number.nullable())
const base=z.object({
 key:identifier,capability:identifier,source:identifier,provider:identifier.nullable(),model:identifier.nullable(),
 dataset:identifier,prompt:identifier.nullable(),application:identifier.nullable(),rubric:identifier.nullable(),configuration:identifier.nullable(),
 judgeProvider:identifier.nullable(),judgeModel:identifier.nullable(),judgeVersion:identifier.nullable(),
 status:z.enum(['QUALIFIED','FAILED','INCONCLUSIVE']).nullable(),
 failures:z.array(z.string()),missing:z.array(z.string()),metrics:rates,performance:rates,thresholds:rates,
 sampleSize:number.int().nonnegative().nullable(),errors:number.int().nonnegative()
})
export type Series={capability:string;source:string;dataset:string;rows:Detail[];status?:Qualification;failures?:string[];missing?:string[];metrics?:Rates;performance?:Rates;thresholds?:Rates;sampleSize?:number;errors?:number;
 provider?:string;model?:string;prompt?:string;application?:string;rubric?:string;configuration?:string;judgeProvider?:string;judgeModel?:string;judgeVersion?:string}
const total=z.object({pass:number,fail:number,inconclusive:number,error:number})
const changes=z.object({state:z.enum(['not requested','missing','incompatible','comparable']),reasons:z.array(identifier),regressions:z.array(identifier),improvements:z.array(identifier),review:z.array(identifier),deltas:rates})
const groupSchema=base.extend({
 counts:total,strict:total,experimental:total,critical:z.array(identifier),failedCases:z.array(identifier),
 coverage:z.object({total:number,evaluated:number,passRate:number.nullable(),interval95:z.array(number).nullable()}),comparison:changes
})
export const summarySchema=z.object({format:z.literal(1),commit:identifier.nullable(),evaluator:identifier,baseline:identifier.nullable(),resultsHash:identifier,groups:z.array(groupSchema).min(1)})
type Summary=z.infer<typeof summarySchema>
const recordSchema=rowSchema.extend({key:identifier})
type RecordRow=z.infer<typeof recordSchema>
type Stored={summary:Summary;records:RecordRow[]}
const ref=(r:Detail)=>r.id+':'+r.stage+':'+r.trial
function counts(rows:Detail[]){
 const n=(value:Detail['outcome'])=>rows.filter(r=>r.outcome===value).length
 return {pass:n('PASS'),fail:n('FAIL'),inconclusive:n('INCONCLUSIVE'),error:n('ERROR')}
}

function compare(group:z.infer<typeof base>,rows:Detail[],evaluator:string,baseline:string|null,old?:Stored){
 const result:z.infer<typeof changes>={state:baseline?'missing':'not requested',reasons:[],regressions:[],improvements:[],review:[],deltas:{}}
 const prev=old?.summary.groups.find(g=>g.key===group.key)
 if(!old||!prev)return result
 if(evaluator!==old.summary.evaluator)result.reasons.push('evaluator')
 for(const field of ['dataset','prompt','rubric','configuration','judgeProvider','judgeModel','judgeVersion'] as const){
 if(group[field]!==prev[field])result.reasons.push(field)
 }
 if(digest(group.thresholds)!==digest(prev.thresholds))result.reasons.push('thresholds')
 const before=new Map(old.records.filter(r=>r.key===group.key).map(r=>[ref(r),r]))
 if(rows.length!==before.size||rows.some(r=>!before.has(ref(r))))result.reasons.push('coverage')
 if(result.reasons.length){result.state='incompatible';return result}
 result.state='comparable'
 for(const row of rows){
  const past=before.get(ref(row))!
  if(past.outcome==='PASS'&&row.outcome==='FAIL')result.regressions.push(ref(row))
  if(past.outcome==='FAIL'&&row.outcome==='PASS')result.improvements.push(ref(row))
 }
 if(group.errors||prev.errors||rows.some(r=>[r,before.get(ref(r))!].some(t=>t.outcome==='ERROR'||t.outcome==='INCONCLUSIVE'||t.excluded))){
 result.reasons.push('incomplete');return result
 }
 for(const [key,value] of Object.entries(group.metrics)){
   const prior=prev.metrics[key]
   if(value==null||prior==null)continue
   const delta=value-prior
   result.deltas[key]=delta
   if((['falseBlock','falsePass','falseFail','falseRejection','falsePrioritization','unnecessaryAbstention','unsupportedPass'].includes(key)?delta:-delta)>.02+1e-12)result.review.push(key)
 }
 for(const key of ['p95Ms','costPerSuccess']){
  const prior=prev.performance[key],value=group.performance[key]
  if(prior==null||value==null)continue
  result.deltas[key]=value-prior
  if(value>prior*1.2+1e-12)result.review.push(key)
 }
 return result
}

export function buildReport(series:Series[],commit:string|null,evaluator:string,baseline:string|null=null,old?:Stored):Stored{
 const records:RecordRow[]=[]
 const keys=new Set<string>()
 const groups=series.map(s=>{
   const key=digest([s.source,s.capability,s.provider,s.model]).slice(0,16)
   if(keys.has(key))throw Error('Duplicate report group')
   keys.add(key)
   const info=base.parse({key,capability:s.capability,source:s.source,provider:s.provider?label(s.provider):null,model:s.model?label(s.model):null,
    dataset:label(s.dataset),prompt:s.prompt?label(s.prompt):null,application:s.application?label(s.application):null,
    rubric:s.rubric?label(s.rubric):null,configuration:s.configuration?label(s.configuration):null,
    judgeProvider:s.judgeProvider?label(s.judgeProvider):null,judgeModel:s.judgeModel?label(s.judgeModel):null,judgeVersion:s.judgeVersion?label(s.judgeVersion):null,
    status:s.status??null,failures:s.failures??[],missing:s.missing??[],metrics:s.metrics??{},performance:s.performance??{},thresholds:s.thresholds??{},sampleSize:s.sampleSize??null,errors:s.errors??0})
   const rows=s.rows.map(row=>recordSchema.parse({...row,key}))
   if(new Set(rows.map(ref)).size!==rows.length)throw Error('Duplicate report row')
   records.push(...rows)
   const c=counts(rows),evaluated=c.pass+c.fail
   const rate=proportion(c.pass,evaluated)
   const failed=rows.filter(r=>r.outcome==='FAIL')
   return {...info,counts:c,strict:counts(rows.filter(r=>r.policy==='STRICT')),experimental:counts(rows.filter(r=>r.policy==='EXPERIMENTAL')),
    critical:failed.filter(r=>r.severity==='CRITICAL').map(ref),failedCases:failed.map(ref),
    coverage:{total:rows.length,evaluated,passRate:rate.value,interval95:new Set(rows.map(r=>r.id)).size===rows.length?rate.interval95:null},
    comparison:compare(info,rows,evaluator,baseline,old)}
 })
 return {summary:summarySchema.parse({format:1,commit,evaluator,baseline,resultsHash:digest(records),groups}),records}
}

const pct=(v:number|null)=>v===null?'—':(v*100).toFixed(2)+'%'
const list=(v:string[])=>v.join(', ')||'—'
export function markdown({summary,records}:Stored){
 const out=['# Evaluation report','',`Commit \`${summary.commit??'unknown'}\` · Evaluator \`${summary.evaluator}\` · Baseline \`${summary.baseline??'none'}\``,'',
 '| Capability | Source or model | Qualification | Pass | Fail | Uncertain | Error | Evaluated |',
 '|---|---|---|---:|---:|---:|---:|---:|']
 for(const g of summary.groups){
 const c=g.counts
 out.push(`| ${g.capability} | ${g.model??g.source} | ${g.status??'Unassessed'} | ${c.pass} | ${c.fail} | ${c.inconclusive} | ${c.error} | ${g.coverage.evaluated}/${g.coverage.total} |`)
 }
 for(const g of summary.groups){
 const d=g.comparison,ci=g.coverage.interval95
 out.push('',`## ${g.capability} · ${g.model??g.source}`,'',
 `Provider ${g.provider??'—'} · Judge ${g.judgeProvider??'—'} / ${g.judgeModel??'—'} · Judge revision ${g.judgeVersion??'—'}`,
 `Dataset \`${g.dataset}\` · Prompt ${g.prompt??'—'} · Application ${g.application??'—'} · Rubric ${g.rubric??'—'} · Configuration ${g.configuration??'—'}`,'',
 `Pass rate ${pct(g.coverage.passRate)} over ${g.coverage.evaluated} evaluated rows${ci?' (95% interval '+ci.map(pct).join('–')+')':''}. Independent sample size ${g.sampleSize??'unavailable'}.`,
 `Strict failures ${g.strict.fail} · Experimental failures ${g.experimental.fail} · Execution errors ${Math.max(g.counts.error,g.errors)}`,'',
 `**Critical failures** ${list(g.critical)}`,`**Blocking checks** ${list(g.failures)}`,`**Missing evidence** ${list(g.missing)}`,'',
 `**Comparison** ${d.state} ${d.reasons.join(', ')}`,`**Review** ${list(d.review)}`,`**Regressions** ${list(d.regressions)}`,`**Resolved** ${list(d.improvements)}`)
 if(Object.keys(g.metrics).length)out.push('','| Metric | Value | Target | Change (pp) |','|---|---:|---:|---:|',...Object.entries(g.metrics).map(([k,v])=>`| ${k} | ${pct(v)} | ${pct(g.thresholds[k]??null)} | ${d.deltas[k]==null?'—':(d.deltas[k]!*100).toFixed(2)} |`))
 if(Object.keys(g.performance).length)out.push('',...Object.entries(g.performance).map(([k,v])=>`- ${k} ${v??'unavailable'}`))
 const issues=records.filter(r=>r.key===g.key&&r.outcome!=='PASS')
 if(issues.length)out.push('','| Case · stage · trial | Outcome | Checks requiring attention |','|---|---|---|',...issues.map(r=>`| ${ref(r)} | ${r.outcome} | ${r.excluded??list(Object.keys(r.checks).filter(k=>r.checks[k]!==true))} |`))
 }
 return out.join('\n')+'\n'
}

const runId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/)
export function writeReport(series:Series[],options:{baseline?:string;'run-id'?:string},root=resolve(process.env.INIT_CWD||resolve(__dirname,'..'),'eval-results')){
 const id=runId.parse(options['run-id']??new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8))
 const baseline=runId.nullable().parse(options.baseline??null)
 let old:Stored|undefined
 if(baseline&&existsSync(join(root,baseline))){
 const summary=summarySchema.parse(JSON.parse(readFileSync(join(root,baseline,'summary.json'),'utf8')))
 const records=readFileSync(join(root,baseline,'results.jsonl'),'utf8').trim().split('\n').map(line=>recordSchema.parse(JSON.parse(line)))
 if(summary.resultsHash!==digest(records))throw Error('Baseline results do not match summary')
 old={summary,records}
 }
 let commit:string|null=null
 try{commit=execFileSync('git',['rev-parse','HEAD'],{cwd:__dirname,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch{/* Source archive without Git metadata. */}
 const data=buildReport(series,commit,'phase7-v1',baseline,old)
 const dir=join(root,id)
 mkdirSync(root,{recursive:true})
 mkdirSync(dir,{mode:0o700})
 for(const [file,content] of [['results.jsonl',data.records.map(r=>JSON.stringify(r)).join('\n')+'\n'],['summary.json',JSON.stringify(data.summary,null,2)+'\n'],['report.md',markdown(data)]])writeFileSync(join(dir,file),content,{flag:'wx',mode:0o600})
 return dir
}

export function evaluationSeries(rows:Case[],results:Result[],source:string,summaries:object[]):Series[]{
 const byId=new Map(rows.map(r=>[r.id,r]))
 const groups=new Map<string,Series>()
 for(const r of results){
  const row=byId.get(r.id)!
  const name=source.startsWith('safety')?'safety':row.capability
  const key=name+'/'+r.stage
  if(!groups.has(key)){
   const summary=summaries.find(s=>'group' in s&&s.group===key)??{}
   const metrics:Rates={}
   for(const [k,v] of Object.entries(summary)){
    if(['count','pass','fail','inconclusive','errors','labeled','group'].includes(k))continue
    if(typeof v==='number'||v===null)metrics[k]=v
   }
   groups.set(key,{capability:name,source:source+'-'+r.stage,rows:[],dataset:digest(rows.filter(item=>name==='safety'||item.capability===name)),metrics})
  }
  const item=detail(row,r)
  if('source' in r&&typeof r.source==='string')item.source=r.source
  groups.get(key)!.rows.push(item)
 }
 return [...groups.values()]
}
