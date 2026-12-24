/* Computes recovery against a frozen measurement contract, never certifies source truth. */
(function(root){
'use strict';
const ledger=root.GoldenDBTransactionResultLedger||(typeof module==='object'&&module.exports?require('./transaction-result-ledger.js'):null);
const SCHEMA='goldendb-business-recovery-v1';
const POSTING_SCHEMA='goldendb-business-recovery-v3';
const REGISTER_SCHEMA='goldendb-business-recovery-v2';
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&keys.length===Object.keys(v).length&&keys.every(k=>Object.hasOwn(v,k));
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const text=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const instant=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v))return NaN;
 const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===v.replace(/(?<!\.\d{3})Z$/,'.000Z')?n:NaN;
};
const methodTemplate=()=>({probeId:null,intervalSeconds:null,steadyWindows:null,minRequests:null,minGoodPerSecond:null,maxP99Ms:null,maxErrorsPermille:null,confirmationWindowSeconds:null,
 rpoMethod:'oldest-explicit-loss-age-v1',clockMethod:'single-reference-utc-v1'});
function validMethod(v){
 return exact(v,Object.keys(methodTemplate()))&&text(v.probeId,160)&&int(v.intervalSeconds,1,3600)&&int(v.steadyWindows,1,60)&&
   int(v.minRequests,1,10000000)&&int(v.minGoodPerSecond,1,10000000)&&int(v.maxP99Ms,1,3600000)&&int(v.maxErrorsPermille,0,999)&&
   int(v.confirmationWindowSeconds,1,86400)&&v.rpoMethod===methodTemplate().rpoMethod&&v.clockMethod===methodTemplate().clockMethod;
}
function template(frozen,id,withRegisters=false,withPostings=false){
 const base={schema:withPostings?POSTING_SCHEMA:withRegisters?REGISTER_SCHEMA:SCHEMA,freezeSha256:frozen.sha256,build:frozen.payload.product.targetVersion,scenarioId:id,runId:null,probeId:null,clockMethod:'single-reference-utc-v1',
 faultAt:null,endedAt:null,confirmationStart:null,confirmationCount:null,clockSource:null,appSource:null,gtmSource:null,dnSource:null,probeWindows:[],confirmed:[],observed:[]};
 if(withRegisters||withPostings){
  base.applicationRegister={sourceRef:null,runId:null,startAt:null,endAt:null,count:null,rows:[]};
  base.participantRegister={sourceRef:null,runId:null,rows:[]};
 }
 if(withPostings)base.postingRegister={sourceRef:null,runId:null,rows:[]};
 return base;
}
function probeMeasurement(input,target,start,end){
 const windows=input.probeWindows,m=target.method;
 if(!Array.isArray(windows)||!windows.length||windows.length>2048)return {pending:'探针窗口资料不完整。'};
 let n=0,qualified=null,cursor=start;
 const progress={intervalSeconds:m.intervalSeconds,required:m.steadyWindows,checked:0,
  firstQualified:null,lastFailure:null};
 const overdue=()=>qualified===null?cursor-start>=target.rtoTargetSeconds*1000:qualified-start>target.rtoTargetSeconds*1000;
 // Only the contiguous prefix can prove a missed deadline. Never stitch across a gap.
 function interrupted(index,reason,invalid=false){
  const prefix={window:index+1,reason,continuousSeconds:(cursor-start)/1000,
   firstQualifiedSeconds:qualified===null?null:(qualified-start)/1000,targetSeconds:target.rtoTargetSeconds};
  const message='第 '+prefix.window+' 个探针窗口'+reason+'。';
  if(overdue())return {progress,prefix,blocked:'连续探针记录已证明超过恢复时限。'+message};
  return invalid?{progress,prefix,blocked:message}:{progress,prefix,pending:message};
 }
 for(const [i,w] of windows.entries()){
  if(!exact(w,['startAt','endAt','attempts','successes','p99Ms'])||
     !int(w.attempts,0,10000000)||!int(w.successes,0,w.attempts)||
     !(w.successes===0?w.p99Ms===null:int(w.p99Ms,0,3600000)))return interrupted(i,'样本结构不合法',true);
  const wStart=instant(w.startAt),wEnd=instant(w.endAt);
  if(!Number.isFinite(wStart)||!Number.isFinite(wEnd)||wEnd<=wStart)return interrupted(i,'起止时间无效');
  if(wStart<cursor)return interrupted(i,i?'与前一窗口重叠或乱序':'早于故障时刻');
  if(wStart>cursor)return interrupted(i,'前存在缺段');
  if(wEnd>end)return interrupted(i,'超出演练结束时间');
  if(wEnd-wStart!==m.intervalSeconds*1000)return interrupted(i,'长度与批准间隔不符');
  cursor=wEnd;
  progress.checked=i+1;
  // Later samples still need structural validation but cannot move the first recovery point.
  if(qualified!==null)continue;
  const reasons=[];
  if(w.attempts<m.minRequests)reasons.push('请求数不足');
  if(w.successes<m.minGoodPerSecond*m.intervalSeconds)reasons.push('成功吞吐不足');
  if((w.attempts-w.successes)*1000>m.maxErrorsPermille*w.attempts)reasons.push('错误率超限');
  if(w.p99Ms!==null&&w.p99Ms>m.maxP99Ms)reasons.push('P99 超限');
  if(reasons.length){
   n=0;
   progress.lastFailure={window:i+1,reasons};
  }else if(++n===m.steadyWindows){
   qualified=cursor;
   progress.firstQualified={from:i+2-n,to:i+1};
  }
 }
 if(end-cursor>=m.intervalSeconds*1000)return interrupted(windows.length,'缺失，结束前仍有完整窗口未采样');
 const seconds=qualified===null?null:Math.ceil((qualified-start)/1000);
 if(overdue())return {progress,seconds,blocked:'应用恢复超过冻结 RTO 目标。'};
 return seconds===null?{progress,pending:'未覆盖恢复达标窗口。'}:{progress,seconds};
}
// Coverage and reconciliation must use exactly the same run. Preserve gaps in
// the required registers so a missing or foreign source can never earn credit.
function scopeRegisters(input,frozen,target){
 const scoped={...input},excluded={},issues=[],sources=[['confirmed',input.confirmed],['observed',input.observed]];
 const blank=template(frozen,target.id,input.schema!==SCHEMA,input.schema===POSTING_SCHEMA);
 for(const [key,name,label] of [['applicationRegister','application','应用确认'],['participantRegister','participants','协调器'],['postingRegister','postings','外部流水']]){
  if(!Object.hasOwn(input,key))continue;
  const source=input[key];
  if(source?.runId===input.runId){sources.push([name,source.rows]);continue;}
  const missing=source?.runId==null;
  excluded[name]=missing?'missing-run':'different-run';
  if(!missing)issues.push({blocked:label+'摘录与演练运行编号不一致。'});
  else issues.push({pending:label+'摘录缺运行编号。'});
  if(!exact(source,Object.keys(blank[key]))||!Array.isArray(source.rows))issues.push({blocked:label+'摘录格式错误。'});
  scoped[key]=blank[key];
 }
 return {scoped,excluded,issues,sources};
}
// Row numbers are one-based. Keep only the first example, never copy business keys to the report.
function requestCoverage(input,sources,excluded){
 const declared=int(input.confirmationCount,1,5000)?input.confirmationCount:null;
 const summary={declared,duplicates:{}},identities=new Map(),owners={idempotencyKey:new Map(),gtid:new Map()};
 let identityConflict=false,complete=!Object.keys(excluded).length,common=null,confirmed=null;
 if(!complete)summary.excluded=excluded;
 for(const [name,rows] of sources){
  if(!Array.isArray(rows)||rows.length>5000){complete=false;continue;}
  const ids=new Map();
  for(const [i,row] of rows.entries()){
   if(!text(row?.requestId,160))continue;
   const id=row.requestId;
   if(ids.has(id)){
    summary.duplicates[name]=(summary.duplicates[name]||0)+1;
    summary.firstDuplicate??={};
    summary.firstDuplicate[name]??=[ids.get(id),i+1];
   }else ids.set(id,i+1);
   // A missing confirmation must not hide conflicting identities in other sources.
   if(!identities.has(id))identities.set(id,{});
   const known=identities.get(id);
   for(const key of ['idempotencyKey','gtid','gtmGroup','tenantId']){
    if(!text(row[key],160))continue;
    if(known[key]!=null&&known[key]!==row[key])identityConflict=true;
    known[key]=row[key];
    const index=owners[key];
    if(index){
     if(index.has(row[key])&&index.get(row[key])!==id)identityConflict=true;
     index.set(row[key],id);
    }
   }
   const groups=name==='observed'&&Array.isArray(row.dnResults)&&row.dnResults.length<=128
    ?row.dnResults.map(d=>d?.groupId):row.dnGroups;
   if(Array.isArray(groups)&&groups.length<=128&&groups.every(g=>text(g,160))){
    const set=new Set(groups);
    if(set.size!==groups.length||known.groups&&(known.groups.size!==set.size||groups.some(g=>!known.groups.has(g))))identityConflict=true;
    known.groups=set;
   }
  }
  summary[name]=ids.size;
  if(name==='confirmed')confirmed=ids;
  else if(confirmed){
   let count=0,firstConfirmedRow;
   for(const [id,row] of confirmed)if(!ids.has(id)){count++;firstConfirmedRow??=row;}
   if(count){summary.missing??={};summary.missing[name]={count,firstConfirmedRow};}
  }
  if(common===null)common=new Set(ids.keys());
  else for(const id of common)if(!ids.has(id))common.delete(id);
 }
 if(complete)summary.common=common.size;
 const conflict=declared!==null&&identities.size>declared?'各份记录的不同请求数超过应用确认总数。':
  Object.keys(summary.duplicates).length?'同一份逐笔记录中有重复请求。':
  identityConflict?'逐笔记录中的事务身份、幂等键或参与 DN 集合冲突。':null;
 return {summary,conflict};
}
function transactionMeasurement(input,frozen,target,start){
 const from=start-target.method.confirmationWindowSeconds*1000;
 const incomplete='缺经批准窗口的完整应用确认清单、原始计数不符，或超浏览器预算。';
 if(!Array.isArray(input.confirmed)||input.confirmed.length>5000)return {pending:incomplete};
 const counted=int(input.confirmationCount,1,5000);
 const partial=counted&&input.confirmed.length!==input.confirmationCount;
 if(input.confirmed.some(x=>instant(x?.confirmedAt)<from||instant(x?.confirmedAt)>start))
  return {blocked:'应用确认时间超出冻结确认窗口。'};
 const r=ledger.compareApplication({confirmed:input.confirmed,observed:input.observed,event:input.faultAt,end:input.endedAt,
  confirmationCount:counted?input.confirmationCount:null,groups:frozen.payload.components,design:frozen.payload.design,
  registers:input.schema!==SCHEMA?{app:input.applicationRegister,participants:input.participantRegister,
   start:new Date(from).toISOString(),end:input.faultAt,runId:input.runId}:null});
 if(r.status==='阻断')return {blocked:(partial?'确认清单数量不符，已提交的逐笔记录存在冲突。':'')+r.issues[0]};
 if(!counted||partial||instant(input.confirmationStart)!==from)return {pending:incomplete};
 if(![input.gtmSource,input.dnSource].every(v=>text(v,512)))return {pending:'缺 GTM 或参与 DN 对账原件出处。'};
 if(r.status!=='已计算'){
  const lower=r.lossAgeLowerBoundSeconds;
  if(lower!=null&&lower>target.rpoTargetSeconds)return {lower,missing:r.missing,blocked:'已确认的事务损失年龄下限超过冻结 RPO 目标。'+r.issues[0]};
  return {lower,missing:r.missing,pending:r.issues[0]};
 }
 if(r.rpoSeconds>target.rpoTargetSeconds)return {seconds:r.rpoSeconds,missing:r.missing,matchedRegisterRequests:r.matchedRegisterRequests,blocked:'已确认事务损失超过冻结 RPO 目标。'};
 return {seconds:r.rpoSeconds,missing:r.missing,matchedRegisterRequests:r.matchedRegisterRequests};
}
// This optional contract covers one expected posting in one external ledger per confirmed request.
function postingMeasurement(input,start,end){
 const register=input.postingRegister;
 if(!exact(register,['sourceRef','runId','rows'])||!Array.isArray(register.rows))return {blocked:'外部流水摘录格式错误。'};
 if(register.rows.length>5000)return {pending:'外部流水摘录超过 5000 行，请保留完整原件。'};
 if(!Array.isArray(input.confirmed)||!Array.isArray(input.observed)||
    input.confirmed.length>5000||input.observed.length>5000)return {pending:'缺同批请求或恢复记录。'};
 const requests=new Map(),observations=new Map();
 for(const [rows,index] of [[input.confirmed,requests],[input.observed,observations]]){
  for(const row of rows){
   if(!text(row?.requestId,160)||index.has(row.requestId))return {blocked:'逐笔记录缺少唯一请求编号，外部流水无法配对。'};
   index.set(row.requestId,row);
  }
 }
 const partial=!int(input.confirmationCount,1,5000)||requests.size<input.confirmationCount;
 const seen=new Set(),owners=new Set();
 let pending='';
 for(const row of register.rows){
  if(!exact(row,['requestId','idempotencyKey','checkedAt','postingIds','reversedPostingIds'])||
     !text(row.requestId,160)||seen.has(row.requestId))return {blocked:'外部流水摘录有重复请求或行格式错误。'};
  const request=requests.get(row.requestId),observed=observations.get(row.requestId);
  if(!text(row.idempotencyKey,160)||(!request&&!partial)||request&&request.idempotencyKey!==row.idempotencyKey||
     observed&&observed.idempotencyKey!==row.idempotencyKey)return {blocked:'外部流水的请求或幂等键与确认清单冲突：'+row.requestId+'。'};
  const queried=instant(row.checkedAt);
  if(!Number.isFinite(queried)||queried<start||queried>end||
     observed&&queried!==instant(observed.checkedAt))return {blocked:'外部流水与恢复观察的查询时点不符：'+row.requestId+'。'};
  seen.add(row.requestId);
  for(const ids of [row.postingIds,row.reversedPostingIds]){
   if(ids!==null&&(!Array.isArray(ids)||ids.length>128||ids.some(id=>!text(id,160))||new Set(ids).size!==ids.length))
    return {blocked:'流水编号须为同一账本内去重的业务入账编号：'+row.requestId+'。'};
  }
  const posted=row.postingIds,reversed=row.reversedPostingIds;
  if(posted){
   if(posted.length>1)return {blocked:'同一请求发生多次入账，冲正不能抵消重复：'+row.requestId+'。'};
   for(const id of posted){
    if(owners.has(id))return {blocked:'多个请求引用同一笔外部入账：'+id+'。'};
    owners.add(id);
   }
   if(reversed?.some(id=>!posted.includes(id)))return {blocked:'冲正指向该请求以外的原流水：'+row.requestId+'。'};
  }
  if(posted===null||reversed===null||!observed||observed.effectCount==null){pending='缺完整的外部查询结果或对应的恢复记录。';continue;}
  if(reversed.length){pending='存在已冲正流水，须业务方核对补偿原因与最终结果。';continue;}
  if(posted.length!==observed.effectCount)return {blocked:'外部入账笔数与恢复记录冲突：'+row.requestId+'。'};
 }
 if(!text(register.sourceRef,512)||!register.runId||!int(input.confirmationCount,1,5000)||
    requests.size!==input.confirmationCount||seen.size!==requests.size)return {pending:'需补齐外部账本查询出处及每笔确认请求的查询结果。'};
 return pending?{pending}:{matched:seen.size};
}
// Shared identity is checked before incomplete source fields can mask a conflicting run.
function identityIssue(frozen,target,input,indexRunId){
 const withPostings=input?.schema===POSTING_SCHEMA;
 const withRegisters=withPostings||input?.schema===REGISTER_SCHEMA;
 if(!exact(input,Object.keys(template(frozen,target.id,withRegisters,withPostings)))||(!withRegisters&&input.schema!==SCHEMA))
  return '演练原件须为对应版本的结构化 JSON 对象。';
 if(input.freezeSha256!==frozen.sha256)return '演练原件的冻结摘要与本次冻结不一致。';
 if(input.build!==frozen.payload.product.targetVersion)return '演练原件的目标构建与冻结方案不一致。';
 if(input.scenarioId!==target.id)return '演练原件的场景编号与索引不一致。';
 if(!text(input.runId,160)||indexRunId!=null&&input.runId!==indexRunId)return '演练原件与索引的运行编号无效或不一致。';
 if(input.probeId!==target.method.probeId||input.clockMethod!==target.method.clockMethod)
  return '演练原件的探针或时钟方法与批准标准不一致。';
 return null;
}
function evaluate(frozen,target,input,at,indexRunId=input?.runId){
 const done=(status,message,extra={})=>({status,message,...extra});
 const problem=identityIssue(frozen,target,input,indexRunId);
 if(problem)return done('阻断',problem);
 const withPostings=input.schema===POSTING_SCHEMA;
 const {scoped,excluded,issues,sources}=scopeRegisters(input,frozen,target);
 const {summary,conflict}=requestCoverage(input,sources,excluded);
 const provenanceGap=indexRunId==null?'证据索引缺同次运行编号。':
  ![input.clockSource,input.appSource].every(v=>text(v,512))?'缺统一时钟或应用证据出处。':'';
 const start=instant(input.faultAt),end=instant(input.endedAt);
 const validTime=Number.isFinite(start)&&Number.isFinite(end)&&Number.isFinite(at)&&end>start&&end<=at;
 const transactions=validTime?transactionMeasurement(scoped,frozen,target,start):{};
 const postings=validTime&&withPostings?postingMeasurement(scoped,start,end):{};
 const measures=[...issues,transactions,postings];
 if(conflict&&!transactions.blocked&&!postings.blocked)measures.push({blocked:conflict});
 // Structural contradictions survive missing timestamps. Do not issue timed measurements.
 if(!validTime||provenanceGap){
  const conflicts=measures.map(m=>m.blocked).filter(Boolean);
  const message=[...conflicts,!validTime&&'运行起止或回读时钟无效。',provenanceGap].filter(Boolean).join(' ');
  return done(conflicts.length?'阻断':'待核验',message,{reconciliation:summary});
 }
 const probe=probeMeasurement(input,target,start,end);
 measures.unshift(probe);
 // V3 requires independent external evidence. An unmatched posting cannot certify zero loss.
 const reconciled=!issues.length&&!conflict&&(!withPostings||postings.matched!=null);
 const details={runId:input.runId,rto:probe.seconds??null,rpo:reconciled?transactions.seconds??null:null,reconciliation:summary};
 if(probe.prefix)details.probePrefix=probe.prefix;
 if(probe.progress)details.probeProgress=probe.progress;
 if(postings.matched!=null&&transactions.seconds!=null&&reconciled)details.matchedPostingRequests=postings.matched;
 if(transactions.missing!=null)details.missingConfirmed=transactions.missing;
 if(transactions.matchedRegisterRequests!=null)details.matchedRegisterRequests=transactions.matchedRegisterRequests;
 if(transactions.lower!=null)details.lossAgeLowerBoundSeconds=transactions.lower;
 else if(!reconciled&&transactions.seconds>0)details.lossAgeLowerBoundSeconds=transactions.seconds;
 const messages=measures.flatMap(m=>m.blocked||m.pending||[]);
 if(measures.some(m=>m.blocked))return done('阻断',messages.join(' '),details);
 if(messages.length)return done('待核验',messages.join(' '),details);
 return done('测量符合，待独立签审','原件及测量声明已重算；来源、代表性及生产签审仍需独立核验。',details);
}
const BENCH='goldendb-benchbase-pilot-v1', workModes=['normal','peak-batch','degraded','catchup'];
function benchmarkTemplate(f){
 return {schema:BENCH,freezeSha256:f.sha256,build:f.payload.product.targetVersion,environment:'isolated-synthetic',runId:null,
  benchRevision:null,driverBuild:null,configSha256:null,datasetSeed:null,terminals:null,rawBundleSha256:null,
  workloads:workModes.map(mode=>({mode,workload:null,seconds:null,successes:null,errors:null,p99Ms:null}))};
}
function benchmark(f,input,rawHash){
 const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 if(!exact(input,Object.keys(benchmarkTemplate(f)))||input.schema!==BENCH||input.freezeSha256!==f.sha256||
    input.build!==f.payload.product.targetVersion||input.environment!=='isolated-synthetic'||
    ![input.runId,input.benchRevision,input.driverBuild].every(v=>text(v,160))||!int(input.datasetSeed,0,2147483647)||
    !int(input.terminals,1,10000)||!hex(input.configSha256)||!hex(rawHash)||input.rawBundleSha256!==rawHash||
    !Array.isArray(input.workloads)||input.workloads.length!==workModes.length)return null;
 const seen=new Set(),rows=[];
 for(const w of input.workloads){
  if(!exact(w,Object.keys(benchmarkTemplate(f).workloads[0]))||!workModes.includes(w.mode)||seen.has(w.mode)||
     !['smallbank','tpcc'].includes(w.workload)||!int(w.seconds,1,86400)||!int(w.successes,1,1000000000)||
     !int(w.errors,0,1000000000)||!int(w.p99Ms,0,3600000))return null;
  seen.add(w.mode);rows.push({...w,successesPerSecond:w.successes/w.seconds});
 }
 return {runId:input.runId,rows,status:'合成负载材料字节匹配；适配、原始测量及代表性须独立复核',canDeploy:false};
}
const LOAD='goldendb-field-load-v1';
const loadLabels={normal:'正常业务','peak-batch':'峰值与跑批重叠'};
function loadTargets(){
 return Object.keys(loadLabels).map(mode=>({mode,probeId:null,startAt:null,endAt:null,intervalSeconds:null,
  minGoodPerSecond:null,maxErrorsPermille:null,maxP99Ms:null}));
}
function validLoadTargets(targets){
 return Array.isArray(targets)&&targets.length===2&&loadTargets().every(example=>{
  const t=targets.find(v=>v?.mode===example.mode);
  if(!exact(t,Object.keys(example))||!text(t.probeId,160)||!int(t.intervalSeconds,1,3600)||
     !int(t.minGoodPerSecond,1,10000000)||!int(t.maxErrorsPermille,0,999)||!int(t.maxP99Ms,1,3600000))return false;
  const count=(instant(t.endAt)-instant(t.startAt))/(1000*t.intervalSeconds);
  return int(count,1,2048);
 });
}
function loadTemplate(f){
 return {schema:LOAD,environment:'target-build',freezeSha256:f.sha256,build:f.payload.product.targetVersion,capacitySha256:null,
  workloads:f.payload.criteria.loadTargets.map(t=>({mode:t.mode,probeId:t.probeId,runId:null,sourceRef:null,
   ...(t.mode==='peak-batch'?{batchStartAt:null,batchEndAt:null}:{}),windows:[]}))};
}
function loadRow(t,w,example,observed){
 const row={mode:t.mode,label:loadLabels[t.mode],status:'待核验',expected:(instant(t.endAt)-instant(t.startAt))/(1000*t.intervalSeconds),checked:0};
 const stop=(message,status='阻断')=>({...row,status,message});
 if(!w)return stop('缺少该工况的现场记录。','待核验');
 if(!exact(w,Object.keys(example))||w.probeId!==t.probeId||!Array.isArray(w.windows)||w.windows.length>row.expected)
  return stop('探针、窗口数量或记录格式与冻结要求不符。');
 const identified=text(w.runId,160)&&text(w.sourceRef,1000);
 if(identified)row.runId=w.runId;
 const start=instant(t.startAt),end=instant(t.endAt),step=t.intervalSeconds*1000;
 let gap=identified?'':'缺少有效运行编号或采集来源。';
 row.limits={minGoodPerSecond:t.minGoodPerSecond,maxErrorsPermille:t.maxErrorsPermille,maxP99Ms:t.maxP99Ms};
 row.worst={minSuccessesPerSecond:null,maxErrorsPermille:null,maxP99Ms:null};
 if(t.mode==='peak-batch'){
  const a=instant(w.batchStartAt),b=instant(w.batchEndAt);
  // An absent endpoint cannot excuse a known contradiction at the other endpoint.
  if((w.batchStartAt!=null&&(!Number.isFinite(a)||a>start||a>observed))||
     (w.batchEndAt!=null&&(!Number.isFinite(b)||b<end||b>observed)))
   return stop('跑批时间未覆盖批准区间或晚于原件采集时间。');
  if(w.batchStartAt==null||w.batchEndAt==null)gap+='缺跑批起止时间。';
 }
 let next=0;
 for(const v of w.windows){
  if(!exact(v,['startAt','endAt','attempts','successes','p99Ms'])||!int(v.attempts,0,1000000000000)||
    !int(v.successes,0,v.attempts)||!(v.successes===0?v.p99Ms===null:int(v.p99Ms,0,3600000)))return stop('请求数、成功数、P99 或窗口结构不合法。');
  const a=instant(v.startAt),b=instant(v.endAt),i=(a-start)/step;
  if(!int(i,next,row.expected-1)||b!==a+step||b>observed)return stop('第 '+(row.checked+1)+' 条记录的窗口重复、乱序、越界或与批准采样间隔不符。');
  if(i>next&&!gap)gap='缺少第 '+(next+1)+' 个窗口。';
  next=i+1;row.checked++;
  const errors=v.attempts-v.successes;
  const worst=row.worst;
  worst.minSuccessesPerSecond=Math.min(worst.minSuccessesPerSecond??Infinity,v.successes/t.intervalSeconds);
  if(v.attempts)worst.maxErrorsPermille=Math.max(worst.maxErrorsPermille??0,errors*1000/v.attempts);
  if(v.p99Ms!=null)worst.maxP99Ms=Math.max(worst.maxP99Ms??0,v.p99Ms);
  const failures=[];
  if(v.successes<t.minGoodPerSecond*t.intervalSeconds)failures.push('成功吞吐不足');
  if(errors*1000>t.maxErrorsPermille*v.attempts)failures.push('错误率超限');
  if(v.p99Ms!=null&&v.p99Ms>t.maxP99Ms)failures.push('P99 超限');
  if(failures.length){
   row.failure={window:next,startAt:v.startAt,successes:v.successes,errors,attempts:v.attempts,p99Ms:v.p99Ms};
   return stop('第 '+next+' 个窗口'+failures.join('、')+'。');
  }
 }
 if(gap||next<row.expected)return stop(gap||'缺少第 '+(next+1)+' 个窗口。','待核验');
 return {...row,status:'测量符合，待独立签审'};
}
function fieldLoad(f,input,capacityHash,observed){
 const expected=loadTemplate(f);
 if(!exact(input,Object.keys(expected))||input.schema!==LOAD||input.environment!==expected.environment||
   input.freezeSha256!==f.sha256||input.build!==expected.build||input.capacitySha256!==capacityHash||
   !Number.isFinite(observed)||!Array.isArray(input.workloads)||input.workloads.length>2||
   input.workloads.some(w=>typeof w?.mode!=='string'||!Object.hasOwn(loadLabels,w.mode))||
   new Set(input.workloads.map(w=>w.mode)).size!==input.workloads.length)return null;
 return f.payload.criteria.loadTargets.map((t,i)=>loadRow(t,input.workloads.find(w=>w.mode===t.mode),expected.workloads[i],observed));
}
// Count exact integer milliseconds, not percentile estimates from coarse buckets.
function traceTemplate(f){
 return {...loadTemplate(f),schema:'goldendb-capacity-trace-v1',percentileMethod:'nearest-rank-success-ms-v1'};
}
function rebuildWindow(w){
 if(!exact(w,['startAt','endAt','errors','successMs'])||!int(w.errors,0,1e12)||!Array.isArray(w.successMs))return null;
 let successes=0,last=-1;
 for(const pair of w.successMs){
  if(!Array.isArray(pair)||pair.length!==2||!int(pair[0],last+1,3600000)||!int(pair[1],1,1e12))return null;
  last=pair[0];successes+=pair[1];
  if(successes+w.errors>1e12)return null;
 }
 let cumulative=0,p99Ms=null;
 for(const [ms,count] of w.successMs){
  cumulative+=count;
  if(cumulative*100>=successes*99){p99Ms=ms;break;}
 }
 return {startAt:w.startAt,endAt:w.endAt,attempts:successes+w.errors,successes,p99Ms};
}
// Both lists have already passed loadRow's time-grid and duplicate checks.
// Missing windows are located by the approved clock, never by their position in the file.
function compareLoadWindows(target,source,declared,expected){
 const start=instant(target.startAt),step=target.intervalSeconds*1000;
 const index=w=>new Map((w?.windows||[]).map(v=>[instant(v.startAt),v]));
 const samples=index(source),reports=index(declared);
 const coverage={missingTrace:[],missingSummary:[],missingBoth:[],conflicts:[]};
 const differences=[];
 let matched=0;
 for(let i=1;i<=expected;i++){
  const time=start+(i-1)*step,a=samples.get(time),b=reports.get(time);
  if(!a||!b){
   const missing=!a&&!b?coverage.missingBoth:!a?coverage.missingTrace:coverage.missingSummary;
   missing.push(i);
   continue;
  }
  const fields=['attempts','successes','p99Ms'].filter(k=>a[k]!==b[k]);
  if(!fields.length){matched++;continue;}
  coverage.conflicts.push(i);
  for(const field of fields)differences.push({index:i,field,calculated:a[field],reported:b[field]});
 }
 return {coverage,differences,matched};
}
function traceLoad(f,trace,summary,hash,observed,summaryObserved=observed){
 const contract=traceTemplate(f);
 const fail=message=>({status:'阻断',message,rows:[]});
 if(!exact(trace,Object.keys(contract))||trace.schema!==contract.schema||trace.percentileMethod!==contract.percentileMethod||
    !Array.isArray(trace.workloads)||trace.workloads.length>2)return fail('采集记录格式或 P99 算法不符。');
 const rebuilt={...trace,schema:LOAD,workloads:[]};
 delete rebuilt.percentileMethod;
 for(const w of trace.workloads){
  if(!object(w)||!Array.isArray(w.windows)||w.windows.length>2048)return fail('采集窗口格式或数量不符。');
  const windows=w.windows.map(rebuildWindow);
  const bad=windows.indexOf(null);
  if(bad!==-1)return fail('第 '+(bad+1)+' 个采集窗口的错误数或成功耗时分布不合法。');
  rebuilt.workloads.push({...w,windows});
 }
 // Apply the same frozen limits even when a conflicting summary omits a failing window.
 const declaredRows=summary===undefined?[]:fieldLoad(f,summary,hash,summaryObserved);
 if(!declaredRows)return fail('现场记录与本次冻结或容量原件不符。');
 const rows=fieldLoad(f,rebuilt,hash,observed);
 if(!rows)return fail('采集记录的冻结、构建、容量摘要、环境或工况不符。');
 for(const row of rows){
  const source=rebuilt.workloads.find(w=>w.mode===row.mode);
  const declared=summary?.workloads.find(w=>w.mode===row.mode);
  row.matched=0;
  if(row.status==='阻断')continue;
  const conflict=message=>Object.assign(row,{status:'阻断',message});
  // Never index invalid rows by start time. A duplicate would overwrite the previous sample.
  const assessed=declaredRows.find(r=>r.mode===row.mode);
  if(assessed?.status==='阻断'){
   conflict('填报窗口已阻断。'+assessed.message);continue;
  }
  const t=f.payload.criteria.loadTargets.find(t=>t.mode===row.mode);
  if(!source||!declared){
   row.coverage=compareLoadWindows(t,source,declared,row.expected).coverage;
   row.status='待核验';
   row.message=!source&&!declared?'两侧均缺少该工况。':!source?'缺少对应的采集工况。':'缺少对应的现场窗口记录。';
   continue;
  }
  const missing=[];
  for(const [key,label,max] of [['runId','运行编号',160],['sourceRef','采集出处',1000]]){
   if(!text(source[key],max))missing.push('采集侧'+label);
   if(!text(declared[key],max))missing.push('填报侧'+label);
   if(text(source[key],1000)&&text(declared[key],1000)&&source[key]!==declared[key]){
    conflict(label+'与现场窗口记录不符。');break;
   }
  }
  if(row.status==='阻断')continue;
  if(row.mode==='peak-batch'){
   for(const [key,label] of [['batchStartAt','跑批开始时间'],['batchEndAt','跑批结束时间']]){
    if(source[key]==null)missing.push('采集侧'+label);
    if(declared[key]==null)missing.push('填报侧'+label);
    if(source[key]!=null&&declared[key]!=null&&instant(source[key])!==instant(declared[key])){
     conflict(label+'与现场窗口记录不符。');break;
    }
   }
  }
  if(row.status==='阻断')continue;
  const compared=compareLoadWindows(t,source,declared,row.expected);
  row.coverage=compared.coverage;
  // Count comparable windows only. Missing provenance never hides a numerical contradiction.
  if(missing.length){
   row.status='待核验';
   row.message=missing.join('、')+'待补，暂不计入一致窗口。';
  }else row.matched=compared.matched;
  if(compared.differences.length){
   row.differences=compared.differences;
   row.difference=row.differences[0];
   const {index,field}=row.difference;
   const name={attempts:'请求数',successes:'成功数',p99Ms:'P99'}[field];
   conflict('第 '+index+' 个窗口'+name+'与采集记录不符。'+(missing.length?row.message:''));
  }else if(!missing.length&&row.matched!==row.expected){
   row.status='待核验';
   row.message='采集与填报未完整覆盖批准时段。';
  }
 }
 const status=rows.some(r=>r.status==='阻断')?'阻断':rows.some(r=>r.status==='待核验')?'待核验':'窗口一致';
 return {status,rows,message:'仅复核采集摘录与填报窗口，原件来源及完整性须独立核验。'};
}
const api={traceTemplate,traceLoad,loadTargets,validLoadTargets,loadTemplate,fieldLoad,benchmark,benchmarkTemplate,SCHEMA,methodTemplate,validMethod,template,evaluate};root.GoldenDBBusinessRecoveryEvidence=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
