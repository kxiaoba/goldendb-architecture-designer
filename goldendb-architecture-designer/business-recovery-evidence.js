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
 const overdue=()=>qualified===null?cursor-start>=target.rtoTargetSeconds*1000:qualified-start>target.rtoTargetSeconds*1000;
 // Only the contiguous prefix can establish a missed deadline when a later window is absent.
 const gap=message=>overdue()?{blocked:'有效探针窗口已证明超过恢复时限。'+message}: {pending:message};
 for(const w of windows){
  if(!exact(w,['startAt','endAt','attempts','successes','p99Ms'])||
     !int(w.attempts,0,10000000)||!int(w.successes,0,w.attempts)||
     !(w.successes===0?w.p99Ms===null:int(w.p99Ms,0,3600000)))return {blocked:'探针样本结构不合法。'};
  const wEnd=instant(w.endAt);
  if(instant(w.startAt)!==cursor||wEnd!==cursor+m.intervalSeconds*1000||wEnd>end)
   return gap('探针窗口存在缺段、重叠或时间超界。');
  cursor=wEnd;
  const good=w.attempts>=m.minRequests&&w.successes>=m.minGoodPerSecond*m.intervalSeconds&&
    w.p99Ms!==null&&w.p99Ms<=m.maxP99Ms&&(w.attempts-w.successes)*1000<=m.maxErrorsPermille*w.attempts;
  n=good?n+1:0;if(n>=m.steadyWindows&&qualified===null)qualified=cursor;
 }
 if(end-cursor>=m.intervalSeconds*1000)return gap('结束前仍有完整窗口未采样。');
 const seconds=qualified===null?null:Math.ceil((qualified-start)/1000);
 if(overdue())return {seconds,blocked:'应用恢复超过冻结 RTO 目标。'};
 return seconds===null?{pending:'未覆盖恢复达标窗口。'}:{seconds};
}
function transactionMeasurement(input,frozen,target,start){
 const m=target.method;
 if(![input.gtmSource,input.dnSource].every(v=>text(v,512)))return {pending:'缺 GTM 或参与 DN 对账原件出处。'};
 const from=instant(input.confirmationStart);
 if(from!==start-m.confirmationWindowSeconds*1000||!int(input.confirmationCount,1,5000)||
    !Array.isArray(input.confirmed)||input.confirmed.length!==input.confirmationCount||
    input.confirmed.some(x=>!Number.isFinite(instant(x?.confirmedAt))||instant(x.confirmedAt)<from))
  return {pending:'缺经批准窗口的完整应用确认清单、原始计数不符，或超浏览器预算。'};
 const r=ledger.compareApplication({confirmed:input.confirmed,observed:input.observed,event:input.faultAt,end:input.endedAt,groups:frozen.payload.components,
  design:frozen.payload.design,registers:input.schema!==SCHEMA?{app:input.applicationRegister,participants:input.participantRegister,
   start:input.confirmationStart,end:input.faultAt,runId:input.runId}:null});
 if(r.status==='阻断')return {blocked:r.issues[0]};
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
 if(register.runId!=null&&register.runId!==input.runId)return {blocked:'外部流水查询与演练运行编号不一致。'};
 if(register.rows.length>5000)return {pending:'外部流水摘录超过 5000 行，请保留完整原件。'};
 if(!Array.isArray(input.confirmed)||!Array.isArray(input.observed)||
    input.confirmed.length>5000||input.observed.length>5000)return {pending:'缺同批请求或恢复记录。'};
 const requests=new Map(input.confirmed.map(x=>[x?.requestId,x]));
 const observations=new Map(input.observed.map(x=>[x?.requestId,x]));
 const seen=new Set(),owners=new Set();
 let pending='';
 for(const row of register.rows){
  if(!exact(row,['requestId','idempotencyKey','checkedAt','postingIds','reversedPostingIds'])||
     !text(row.requestId,160)||seen.has(row.requestId))return {blocked:'外部流水摘录有重复请求或行格式错误。'};
  const request=requests.get(row.requestId),observed=observations.get(row.requestId);
  if(!request||request.idempotencyKey!==row.idempotencyKey)return {blocked:'外部流水的请求或幂等键与确认清单冲突：'+row.requestId+'。'};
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
function evaluate(frozen,target,input,at){
 const done=(status,message,extra={})=>({status,message,...extra});
 const withPostings=input?.schema===POSTING_SCHEMA;
 const withRegisters=withPostings||input?.schema===REGISTER_SCHEMA;
 if(!exact(input,Object.keys(template(frozen,target.id,withRegisters,withPostings)))||(!withRegisters&&input.schema!==SCHEMA)||input.freezeSha256!==frozen.sha256||
    input.build!==frozen.payload.product.targetVersion||input.scenarioId!==target.id||!text(input.runId,160)||
    input.probeId!==target.method.probeId||input.clockMethod!==target.method.clockMethod)
  return done('阻断','原件必须对应本冻结、构建、场景、批准探针及同一次运行。');
 if(![input.clockSource,input.appSource].every(v=>text(v,512)))return done('待核验','缺统一时钟或应用证据出处。');
 const start=instant(input.faultAt),end=instant(input.endedAt);
 if(!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(at)||end<=start||end>at)return done('待核验','运行起止或回读时钟无效。');
 const probe=probeMeasurement(input,target,start,end),transactions=transactionMeasurement(input,frozen,target,start);
 const postings=withPostings?postingMeasurement(input,start,end):{};
 const measures=[probe,transactions,postings];
 const details={runId:input.runId,rto:probe.seconds??null,rpo:transactions.seconds??null};
 if(postings.matched!=null)details.matchedPostingRequests=postings.matched;
 if(transactions.missing!=null)details.missingConfirmed=transactions.missing;
 if(transactions.matchedRegisterRequests!=null)details.matchedRegisterRequests=transactions.matchedRegisterRequests;
 if(transactions.lower!=null)details.lossAgeLowerBoundSeconds=transactions.lower;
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
const api={benchmark,benchmarkTemplate,SCHEMA,methodTemplate,validMethod,template,evaluate};root.GoldenDBBusinessRecoveryEvidence=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
