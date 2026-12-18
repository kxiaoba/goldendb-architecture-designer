/* Local implementation review. No deployment, authenticity claim or approval. */
(function(root){
'use strict';
const node=typeof module==='object'&&module.exports;
const canonical=(root.GoldenDBDnMatching||(node?require('./dn-capacity-matching.js'):null)).canonical;
const hashBytes=(root.GoldenDBDrspEvidenceFiles||(node?require('./drsp-evidence-files.js'):null)).hashBytes;
const parse=(root.GoldenDBStrictJsonSource||(node?require('./strict-json-source.js'):null)).parse;
const preflight=root.GoldenDBImplementationPreflight||(node?require('./implementation-preflight.js'):null);
const recovery=root.GoldenDBBusinessRecoveryEvidence||(node?require('./business-recovery-evidence.js'):null);
const PILOT='goldendb-implementation-criteria-v2', STRUCTURED='goldendb-implementation-evidence-v3', PILOT_FREEZE='goldendb-implementation-freeze-v3';
const FREEZE='goldendb-implementation-freeze-v2', EVIDENCE='goldendb-implementation-evidence-v2', CRITERIA='goldendb-implementation-criteria-v1';
const MAX_MANIFEST=512*1024,MAX_BYTES=32*1024*1024,MAX_FREEZE=16*1024*1024,MAX_FILES=24;
const baseDocuments={
 'build-support':'目标完整构建、许可证和部署支持',
 'asset-network':'实物资产、机房／机柜、网络及复制配置',
 'capacity':'正常及降级容量压测（含接管容量）',
 'cutover':'割接、回退和最晚决策时刻',
 'recovery-targets':'业主批准的逐场景恢复目标'
};
const pilotDocuments={'synthetic-benchmark':'BenchBase 隔离压测结果摘要','synthetic-benchmark-raw':'BenchBase 原始结果归档'};
const scenarios={
 'host-loss':'单宿主机失效',
 'site-a-loss':'本地生产中心失效',
 'site-b-loss':'同城生产中心失效',
 'network-partition':'网络分区、隔离与恢复',
 'backup-restore':'备份恢复',
 'remote-takeover':'异地接管',
 'remote-failback':'异地回切',
 'rollback-before-write':'首次目标写入前回退',
 'rollback-after-write':'首次目标写入后回退'
};
const encode=v=>new TextEncoder().encode(v);
const copy=v=>JSON.parse(canonical(v));
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v,limit=240)=>typeof v==='string'&&v.length>0&&v.length<=limit&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const filename=v=>text(v,200)&&!/[\\/:]/.test(v)&&!['.','..'].includes(v);
const time=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v.replace(/(?<!\.\d{3})Z$/,'.000Z')?Date.parse(v):NaN;
const secs=(v,minimum=0)=>Number.isSafeInteger(v)&&v>=minimum&&v<=31536000;
const evidenceFields=['id','fileName','sha256','source','owner','observedAt','validUntil'];
const scenarioFields=['id','rpoObservedSeconds','rtoObservedSeconds','businessVerified','transactionsReconciled'];
const scenarioKeys=(mode,scope)=>Object.keys(scenarios).filter(id=>(mode==='twoSiteThreeDc'||!id.startsWith('remote-'))&&(scope==='replacement'||!id.startsWith('rollback-')));
function criteriaTemplate(topology,scope,pilot=false){
 if(!['local2az','twoSiteThreeDc'].includes(topology)||!['new','replacement'].includes(scope))throw Error('先选择支持的组网与实施用途。');
 return {schema:pilot?PILOT:CRITERIA,...(pilot?{pilot:{deployment:null,buildSupportRef:null,buildSupportSha256:null}}:{}),topology,scope,changeId:null,approvalRecord:null,approvalSha256:null,requireSameCenterDnRebuild:null,
   targets:scenarioKeys(topology,scope).map(id=>({id,rpoTargetSeconds:null,rtoTargetSeconds:null,...(pilot?{method:recovery.methodTemplate()}:{})}))};
}
function criteriaFor(topology,scope,input){
 const pilot=input?.schema===PILOT;
 const expected=criteriaTemplate(topology,scope,pilot);
 if(!exact(input,Object.keys(expected))||input.schema!==expected.schema||input.topology!==topology||input.scope!==scope||
    !text(input.changeId)||!text(input.approvalRecord)||!hex(input.approvalSha256)||typeof input.requireSameCenterDnRebuild!=='boolean'||
    !Array.isArray(input.targets)||input.targets.length!==expected.targets.length)
   throw Error('请按当前组网和用途填写变更单、批准记录、批准原件 SHA-256、DN 重建要求及全部目标。');
 if(pilot&&(!exact(input.pilot,Object.keys(expected.pilot))||input.pilot.deployment!=='physical-v6-rowstore'||
    !text(input.pilot.buildSupportRef)||!hex(input.pilot.buildSupportSha256)))throw Error('填入物理行存试点声明、厂商支持来源及原件 SHA-256。');
 const rows=new Map();
 for(const row of input.targets){
  if(!exact(row,['id','rpoTargetSeconds','rtoTargetSeconds',...(pilot?['method']:[])])||rows.has(row.id)||!expected.targets.some(x=>x.id===row.id)||
    !secs(row.rpoTargetSeconds)||!secs(row.rtoTargetSeconds,1)||(pilot&&(!recovery.validMethod(row.method)||row.method.confirmationWindowSeconds<=row.rpoTargetSeconds)))throw Error('恢复目标须逐场景填写有效 RPO/RTO 秒数及批准测量方法，无重复或多余场景。');
  rows.set(row.id,row);
 }
 return {...copy(input),targets:expected.targets.map(row=>copy(rows.get(row.id)))};
}
const fingerprint=async payload=>{
 const bytes=encode(canonical(payload));if(bytes.length>MAX_FREEZE)throw Error('冻结资料超过16 MiB工具保护。');
 return hashBytes(bytes);
};
function eligibility(data){
 if(data?.environment!=='production')return '仅支持生产候选，POC 不能生成实施评审冻结。';
 if(!['local2az','twoSiteThreeDc'].includes(data.mode))return '本入口仅覆盖 V6 同城双中心、两地三中心；此场景继续专项评审。';
 if(data.product?.productId!=='goldendb-v6'||!text(data.product.targetVersion))return '请选择完整 V6 目标构建。';
 return null;
}
async function freeze({context,hosts,material,production,scope,criteria,redlines=0,rebuild=null}){
 if(!['new','replacement'].includes(scope))throw Error('冻结前请确认实施用途；扩容请进入独立评审。');
 const snap=context?.snapshot,reason=eligibility(snap);if(reason)throw Error(reason);
 if(!['business','reverse'].includes(context.entry)||!Array.isArray(hosts)||!hosts.length||!Array.isArray(context.components)||!Array.isArray(context.hostZones)||
   !Number.isSafeInteger(redlines)||redlines<0||!['passed','blocked','unknown'].includes(context.structuralStatus)||
   !['未评估','阻断','待独立核验'].includes(production?.status)||typeof production.materialsComplete!=='boolean'||
   !exact(rebuild,['gaps','unknown'])||![rebuild.gaps,rebuild.unknown].every(v=>Number.isSafeInteger(v)&&v>=0))
   throw Error('当前规划、容量诊断或生产门禁不完整。');
 const zones=new Map(context.hostZones.map(x=>[x.id,x.zone]));
 const ids=new Set(hosts.map(h=>h.id)),members=new Set(context.components.map(c=>c.id));
 if(ids.size!==hosts.length||zones.size!==context.hostZones.length||zones.size!==ids.size||members.size!==context.components.length||
   hosts.some(h=>!text(h.id,2048)||!zones.has(h.id))||context.components.some(c=>!ids.has(c.hostId)||c.zone!==zones.get(c.hostId)))
   throw Error('冻结主机与实例目录不一致。');
 const acceptance=criteriaFor(snap.mode,scope,criteria);
 const pilot=acceptance.schema===PILOT;
 const payload=copy({...(pilot?{preflight:preflight.build({context,hosts,material,production,criteria:acceptance,scope,rebuild})}:{}),entry:context.entry,scope,criteria:acceptance,topology:snap.mode,product:snap.product,design:snap,
  hosts:hosts.map(h=>({id:h.id,zone:zones.get(h.id),spec:h.spec??null})),components:context.components,
  replicaGroups:context.replicaGroups??[],material:material??null,foundation:{
   structuralStatus:context.structuralStatus,productionStatus:production.status,
   materialsComplete:production.materialsComplete,redlines,rebuild}});
 return {schema:pilot?PILOT_FREEZE:FREEZE,sha256:await fingerprint(payload),payload,canDeploy:false};
}
function template(frozen){
 const scope=frozen?.payload?.scope;
 if(!['new','replacement'].includes(scope))throw Error('请选择新建或数据库替换；扩容请进入独立评审。');
 const ids=scenarioKeys(frozen.payload.topology,scope);
 const row=id=>Object.fromEntries(evidenceFields.map(k=>[k,k==='id'?id:null]));
 const pilot=frozen.schema===PILOT_FREEZE;
 return {schema:pilot?STRUCTURED:EVIDENCE,freezeSha256:frozen.sha256,scope,records:[...Object.keys(baseDocuments),...(pilot?Object.keys(pilotDocuments):[]),...ids].map(row),
  measurements:pilot?ids.map(id=>({id,runId:null})):ids.map(id=>Object.fromEntries(scenarioFields.map(k=>[k,k==='id'?id:null])))};
}
function read(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length>MAX_MANIFEST)throw Error('证据索引须为 UTF-8 JSON，且不超过512 KiB。');
 // Strict parser rejects duplicate keys and reports original precision; numbers here must round-trip.
 const convert=v=>{
  const strict=root.GoldenDBStrictJsonSource||(node?require('./strict-json-source.js'):null);
  if(strict.isNumber(v)){const n=Number(v.raw);if(!Number.isSafeInteger(n)||strict.decimal(v.raw)!==strict.decimal(String(n)))throw Error('证据秒数必须是无损安全整数。');return n;}
  if(Array.isArray(v))return v.map(convert);
  if(object(v))return Object.fromEntries(Object.entries(v).map(([k,val])=>[k,convert(val)]));
  return v;
 };
 return convert(parse(bytes).data);
}
async function review(frozen,input,files=[],now=new Date().toISOString()){
 const out={checkedAt:now,freezeSha256:frozen?.sha256??null,status:'待补材料',canDeploy:false,authenticated:false,issues:[],records:[],measurements:[]};
 const issue=(severity,id,message)=>out.issues.push({severity,id,message});
 const block=(id,m)=>issue('error',id,m),missing=(id,m)=>issue('missing',id,m);
 const finish=()=>{out.status=out.issues.some(v=>v.severity==='error')?'阻断':out.issues.length?'待补材料':'资料齐备，待独立签审';return out;};
 const pilot=frozen?.schema===PILOT_FREEZE;
 if(!exact(frozen,['schema','sha256','payload','canDeploy'])||(!pilot&&frozen.schema!==FREEZE)||frozen.canDeploy!==false||!hex(frozen.sha256)||
   !object(frozen.payload?.foundation)||eligibility(frozen.payload?.design)||frozen.sha256!==await fingerprint(frozen.payload)){
  block('freeze','冻结快照不完整或摘要不匹配。');return finish();
 }
 let acceptance;
 try{acceptance=criteriaFor(frozen.payload.topology,frozen.payload.scope,frozen.payload.criteria);}
 catch(e){block('criteria',e.message);return finish();}
 if(pilot!==(acceptance.schema===PILOT)||pilot&&!exact(frozen.payload.preflight,
  ['schema','scope','product','changeId','pilot','faultDomains','assets','components','scenarios','rebuild','issues','fieldChecks','staticStatus','implementationReady','canDeploy'])){
  block('preflight','冻结版本和试点预检不匹配。');return finish();
 }
 if(pilot)for(const row of frozen.payload.preflight.issues){
  (row.severity==='error'?block:missing)(row.id,row.message);
 }
 const at=time(now),foundation=frozen.payload.foundation;
 if(!Number.isFinite(at)){block('clock','核对时间无效。');return finish();}
 if(foundation.structuralStatus==='blocked'||foundation.productionStatus==='阻断'||foundation.redlines>0)block('planning','原方案有结构或生产校验红线。');
 else if(foundation.structuralStatus!=='passed'||foundation.productionStatus!=='待独立核验'||!foundation.materialsComplete)missing('planning','先完成原生产校验材料；结构通过不能代替生产验证。');
 if(input==null){missing('index','导入与当前冻结对应的证据索引及原文件。');return finish();}
 if(!exact(input,['schema','freezeSha256','scope','records','measurements'])||
    input.schema!==(pilot?STRUCTURED:EVIDENCE)||input.freezeSha256!==frozen.sha256){
  block('binding','证据索引字段或冻结摘要不匹配；不得用旧索引、外部批准标记覆盖。');return finish();
 }
 if(input.scope!==frozen.payload.scope){block('scope','索引用途须与冻结用途一致；扩容走独立评审。');return finish();}
 if(acceptance.requireSameCenterDnRebuild){
  if(foundation.rebuild.gaps)block('rebuild','同中心 DN 单机重建有落位缺口，不满足已冻结要求。');
  if(foundation.rebuild.unknown)missing('rebuild','存在未评估的同中心重建场景。');
 }
 out.changeId=acceptance.changeId;out.approvalRecord=acceptance.approvalRecord;
 out.scope=acceptance.scope;out.requireSameCenterDnRebuild=acceptance.requireSameCenterDnRebuild;
 const mode=frozen.payload.topology,scenarioIds=scenarioKeys(mode,input.scope), docIds=[...Object.keys(baseDocuments),...(pilot?Object.keys(pilotDocuments):[]),...scenarioIds];
 function index(rows,ids,fields,label){
  const map=new Map();
  if(!Array.isArray(rows)||rows.length>MAX_FILES){block(label,'索引目录不合法。');return map;}
  for(const row of rows){
   if(!exact(row,fields)||!ids.includes(row.id)||map.has(row.id)){block(label,'存在未知、重复或结构错误的记录。');continue;}
   map.set(row.id,row);
  }
  return map;
 }
 const records=index(input.records,docIds,evidenceFields,'records'),measurements=index(input.measurements,scenarioIds,pilot?['id','runId']:scenarioFields,'measurements');
 const fileMap=new Map(),seen=new Set();let accumulated=0;
 if(!Array.isArray(files)||files.length>MAX_FILES){block('files','最多选择24个原件。');return finish();}
 for(const file of files){
  if(!filename(file?.name)||!(file.bytes instanceof Uint8Array)||!file.bytes.length||seen.has(file.name.toLowerCase())){
   block('files','原文件名重复、不合法或字节为空。');return finish();
  }
  seen.add(file.name.toLowerCase());accumulated+=file.bytes.length;
  if(accumulated>MAX_BYTES){block('files','原文件合计超过32 MiB工具保护。');return finish();}
  fileMap.set(file.name,file.bytes);
 }
 const digestCache=new Map(),verified=new Map();
 for(const id of docIds){
  const label=baseDocuments[id]||pilotDocuments[id]||scenarios[id],row=records.get(id),line={id,label,status:'待补'};
  out.records.push(line);
  if(!row||evidenceFields.slice(1).some(k=>row[k]==null)){missing(id,'补充 '+label+' 的原件及索引信息。');continue;}
  if(id==='recovery-targets'&&row.sha256!==acceptance.approvalSha256){
   line.status='阻断';block(id,'目标批准原件摘要与冻结登记不一致。');continue;
  }
  if(pilot&&id==='build-support'&&row.sha256!==acceptance.pilot.buildSupportSha256){
   line.status='阻断';block(id,'厂商构建支持原件与批准标准登记摘要不符。');continue;
  }
  const observed=time(row.observedAt),expiry=time(row.validUntil);
  if(!filename(row.fileName)||!hex(row.sha256)||!text(row.source,1000)||!text(row.owner)||
     !Number.isFinite(observed)||!Number.isFinite(expiry)||observed>at||expiry<=at||expiry<=observed){
   line.status='阻断';block(id,label+' 的文件、元数据或有效期不符合要求。');continue;
  }
  const bytes=fileMap.get(row.fileName);
  if(!bytes){missing(id,'未选择 '+label+' 对应的原件。');continue;}
  try{
   if(!digestCache.has(row.fileName))digestCache.set(row.fileName,await hashBytes(bytes));
   if(digestCache.get(row.fileName)!==row.sha256){line.status='阻断';block(id,label+' 的原件实算摘要不匹配。');continue;}
  }catch{missing(id,'环境无法实算原件摘要，不能判为匹配。');continue;}
  verified.set(id,{bytes,observed,hash:row.sha256});
  Object.assign(line,{status:'字节匹配',fileName:row.fileName,sha256:row.sha256,source:row.source,owner:row.owner,observedAt:row.observedAt,validUntil:row.validUntil});
 }
 if(pilot&&verified.has('synthetic-benchmark')&&verified.has('synthetic-benchmark-raw')){
  try{out.benchmark=recovery.benchmark(frozen,read(verified.get('synthetic-benchmark').bytes),verified.get('synthetic-benchmark-raw').hash);}
  catch{out.benchmark=null;}
  if(!out.benchmark)block('synthetic-benchmark','BenchBase 摘要不完整或未绑定本冻结、构建及已核对的原始结果归档。');
 }
 for(const id of scenarioIds){
  const m=measurements.get(id),target=acceptance.targets.find(row=>row.id===id),label=scenarios[id],line={id,label,status:'待补'};
  out.measurements.push(line);
  if(pilot){
   const original=verified.get(id);
   if(!m||!text(m.runId,160)||!original){missing(id,label+' 缺同次运行编号或已核对摘要的结构化演练原件。');continue;}
   let evidence;try{evidence=read(original.bytes);}catch{missing(id,label+' 原件不能按结构化演练契约读取，须补资料或独立人工复核。');continue;}
   if(evidence.runId!==m.runId){line.status='阻断';block(id,label+' 运行编号不一致。');continue;}
   const checked=recovery.evaluate(frozen,target,evidence,Math.min(at,original.observed));
   line.status=checked.status;
   if(checked.status==='阻断')block(id,label+'：'+checked.message);
   else if(checked.status==='待核验')missing(id,label+'：'+checked.message);
   if(checked.rpo!=null)line.rpo=[checked.rpo,target.rpoTargetSeconds];
   if(checked.rto!=null)line.rto=[checked.rto,target.rtoTargetSeconds];
   if(checked.lossAgeLowerBoundSeconds!=null)line.lossAgeLowerBoundSeconds=checked.lossAgeLowerBoundSeconds;
   if(checked.matchedPostingRequests!=null)line.matchedPostingRequests=checked.matchedPostingRequests;
   if(checked.matchedRegisterRequests!=null)line.matchedRegisterRequests=checked.matchedRegisterRequests;
   if(checked.runId)line.runId=checked.runId;
   continue;
  }
  if(!m||scenarioFields.slice(1).some(k=>m[k]==null)){missing(id,label+' 缺目标、实测或业务核对结果。');continue;}
  if(!secs(m.rpoObservedSeconds)||!secs(m.rtoObservedSeconds)||
     m.businessVerified!==true||m.transactionsReconciled!==true||
     m.rpoObservedSeconds>target.rpoTargetSeconds||m.rtoObservedSeconds>target.rtoTargetSeconds){
   line.status='阻断';block(id,label+' 的业务核对未确认、秒数口径非法或实测超目标。');continue;
  }
  line.status='声明达到目标';line.rpo=[m.rpoObservedSeconds,target.rpoTargetSeconds];line.rto=[m.rtoObservedSeconds,target.rtoTargetSeconds];
 }
 return finish();
}
function measurementText(row){
 const parts=[];
 if(row.rpo)parts.push('RPO '+row.rpo.join(' / ')+' 秒（实测 / 冻结目标）');
 if(row.matchedPostingRequests!=null)parts.push('外部入账摘录相符 '+row.matchedPostingRequests+' 笔请求');
 if(row.matchedRegisterRequests!=null)parts.push('应用与协调器摘录相符 '+row.matchedRegisterRequests+' 笔');
 if(row.lossAgeLowerBoundSeconds!=null)parts.push('已确认损失年龄下限 '+row.lossAgeLowerBoundSeconds+' 秒');
 if(row.rto)parts.push('RTO '+row.rto.join(' / ')+' 秒（实测 / 冻结目标）');
 return [row.label+'：'+row.status,...parts].join('；');
}
const api={measurementText,FREEZE,EVIDENCE,PILOT,PILOT_FREEZE,STRUCTURED,recoveryTemplate:recovery?.template,benchmarkTemplate:recovery?.benchmarkTemplate,MAX_MANIFEST,MAX_BYTES,MAX_FILES,eligibility,criteriaTemplate,criteriaFor,freeze,template,read,review};
root.GoldenDBProjectReleaseReview=api;if(node)module.exports=api;
})(globalThis);
