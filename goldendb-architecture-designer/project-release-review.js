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
 'rollback-after-write':'首次目标写入后回退',
 'operator-error-recovery':'误操作恢复',
 'metro-failback':'同城回切'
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
const drillProfile='t16-v1',loadProfile='t16-v2',traceProfile='t16-v3';
const fieldDocument='field-load',traceDocument='capacity-trace';
function fieldCriteriaTemplate(topology,scope,trace=true){
 const c=criteriaTemplate(topology,scope,true);
 if(topology!=='local2az')return c;
 return {...c,drillProfile:trace?traceProfile:loadProfile,loadTargets:recovery.loadTargets()};
}
function pilotIds(criteria){
 return [...Object.keys(pilotDocuments),...(criteria?.loadTargets?[fieldDocument]:[]),...(criteria?.drillProfile===traceProfile?[traceDocument]:[])];
}
const extraDrills=['operator-error-recovery','metro-failback'];
const scenarioKeys=(mode,scope,extended)=>Object.keys(scenarios).filter(id=>(extended||!extraDrills.includes(id))&&(mode==='twoSiteThreeDc'||!id.startsWith('remote-'))&&(scope==='replacement'||!id.startsWith('rollback-')));
function criteriaTemplate(topology,scope,pilot=false,extended=pilot){
 if(!['local2az','twoSiteThreeDc'].includes(topology)||!['new','replacement'].includes(scope))throw Error('先选择支持的组网与实施用途。');
 return {schema:pilot?PILOT:CRITERIA,...(pilot&&extended?{drillProfile}:{}),...(pilot?{pilot:{deployment:null,buildSupportRef:null,buildSupportSha256:null}}:{}),topology,scope,changeId:null,approvalRecord:null,approvalSha256:null,requireSameCenterDnRebuild:null,
   targets:scenarioKeys(topology,scope,pilot&&extended).map(id=>({id,rpoTargetSeconds:null,rtoTargetSeconds:null,...(pilot?{method:recovery.methodTemplate()}:{})}))};
}
function criteriaFor(topology,scope,input){
 const pilot=input?.schema===PILOT;
 const withLoad=pilot&&[loadProfile,traceProfile].includes(input.drillProfile);
 if(withLoad&&(topology!=='local2az'||!recovery.validLoadTargets(input.loadTargets)))
  throw Error('请分别填写正常业务和峰值与跑批重叠的批准 UTC 区间、探针、整窗间隔、最低成功吞吐、错误千分比及 P99 上限。');
 const expected=withLoad?fieldCriteriaTemplate(topology,scope,input.drillProfile===traceProfile):criteriaTemplate(topology,scope,pilot,input?.drillProfile===drillProfile);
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
 const ids=scenarioKeys(frozen.payload.topology,scope,[drillProfile,loadProfile,traceProfile].includes(frozen.payload.criteria?.drillProfile));
 const row=id=>Object.fromEntries(evidenceFields.map(k=>[k,k==='id'?id:null]));
 const pilot=frozen.schema===PILOT_FREEZE;
 return {schema:pilot?STRUCTURED:EVIDENCE,freezeSha256:frozen.sha256,scope,records:[...Object.keys(baseDocuments),...(pilot?pilotIds(frozen.payload.criteria):[]),...ids].map(row),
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
// These values are copied from the same design and criteria at freeze time.
// A freshly calculated digest alone cannot establish their internal agreement.
function preflightConflict(payload,acceptance){
 const p=payload.preflight;
 const design=payload.design;
 if(!object(payload.product)||!object(p.product)||canonical(design.product)!==canonical(payload.product)||
    canonical(p.product)!==canonical(payload.product))return '冻结、设计快照与实施预检的产品或目标构建不一致。';
 if(p.schema!==preflight.SCHEMA||p.scope!==payload.scope||p.changeId!==acceptance.changeId||
    design.mode!==payload.topology||!object(p.pilot)||canonical(p.pilot)!==canonical(acceptance.pilot))
  return '实施预检的版本、用途、变更单、组网或试点声明与冻结不一致。';
 if(!Array.isArray(p.scenarios)||p.scenarios.length!==acceptance.targets.length||
    !acceptance.targets.every(t=>p.scenarios.some(s=>s?.id===t.id&&canonical(s)===canonical(t))))
  return '实施预检的场景、恢复目标或测量方法与批准标准不一致。';
 if(!Array.isArray(p.issues)||p.issues.some(row=>!object(row))||p.implementationReady!==false||p.canDeploy!==false)
  return '实施预检的问题清单或放行标记无效。';
 return null;
}
// Project package completeness is scoped to its original freeze. T16 also shows gaps in older freezes.
function drillCoverage(criteria,out){
 const rows=scenarioKeys(criteria.topology,criteria.scope,true).map(id=>{
  const record=out.records.find(v=>v.id===id),measurement=out.measurements.find(v=>v.id===id);
  const status=!criteria.targets.some(t=>t.id===id)?'未纳入冻结':
   record?.status==='阻断'?'阻断':record?.status!=='字节匹配'?'待补原件':measurement?.status||'待核验';
  return {id,label:scenarios[id],status};
 });
 const measured=rows.filter(r=>r.status==='测量符合，待独立签审').length;
 return {rows,measured,hasLoadTargets:!!criteria.loadTargets,fieldChecks:['正常业务','峰值与跑批重叠'],approved:false,canDeploy:false};
}
function coverageText(coverage){
 const gaps=coverage.rows.filter(r=>r.status!=='测量符合，待独立签审').map(r=>r.label+'（'+r.status+'）');
 return 'T16 恢复演练测量符合 '+coverage.measured+'/'+coverage.rows.length+'。'+
  (gaps.length?gaps.join('、')+'。':'')+(coverage.hasLoadTargets?'现场压测单独核对。':coverage.fieldChecks.join('、')+'待现场核验。')+
  '合成压测不能替代实测，仍须独立签审。';
}
function fieldLoadText(report){
 if(!report.fieldLoad)return [];
 const f=report.fieldLoad;
 return ['现场压测：'+f.status+'。'+f.message,...f.rows.map(r=>r.label+'：'+r.status+
  '，已核对 '+r.checked+'/'+r.expected+' 个窗口。'+(r.message||'')+loadMetrics(r)),
  ...(report.capacityTrace?traceText(report.capacityTrace):[])];
}
function coverageTextForWindows(coverage){
 if(!coverage)return '';
 const parts=[];
 for(const [key,label] of [['missingTrace','仅采集侧缺少'],['missingSummary','仅填报侧缺少'],
     ['missingBoth','两侧均缺少'],['conflicts','数值不符']]){
  const ids=coverage[key];
  if(!ids?.length)continue;
  const ranges=[];
  for(let i=0;i<ids.length&&ranges.length<6;i++){
   const first=ids[i];
   while(i+1<ids.length&&ids[i+1]===ids[i]+1)i++;
   ranges.push(first===ids[i]?String(first):first+'–'+ids[i]);
   if(ranges.length===6&&i+1<ids.length)ranges.push('…');
  }
  parts.push(label+' '+ids.length+' 个窗口（序号 '+ranges.join('、')+'）');
 }
 return parts.length?parts.join('，')+'。':'';
}
function traceText(trace){
 return ['容量采集复核：'+trace.status+'。'+trace.message,...trace.rows.map(r=>
  '采集复核 · '+r.label+'：'+r.status+'，一致窗口 '+r.matched+'/'+r.expected+'。'+(r.message||'')+
  (r.difference?'采集值 '+r.difference.calculated+'，填报值 '+r.difference.reported+'。':'')+coverageTextForWindows(r.coverage))];
}
function checkTrace(frozen,verified,records){
 const source=verified.get(traceDocument),capacity=verified.get('capacity'),field=verified.get(fieldDocument);
 const result=(status,message)=>({status,message,rows:[]});
 if(records.some(r=>[traceDocument,'capacity',fieldDocument].includes(r.id)&&r.status==='阻断'))
  return result('阻断','原件摘要、登记或有效期不符。');
 if(!source||!capacity)return result('待核验','须补齐容量原件与采集摘录。');
 if(['synthetic-benchmark','synthetic-benchmark-raw'].some(id=>verified.get(id)?.hash===capacity.hash))
  return result('阻断','容量原件不能复用合成材料。');
 let trace,summary;
 try{trace=read(source.bytes);summary=field?read(field.bytes):undefined;}
 catch{return result('阻断','采集摘录和现场记录须为有效 UTF-8 JSON，分别不超过 512 KiB。');}
 return recovery.traceLoad(frozen,trace,summary,capacity.hash,Math.min(source.observed,capacity.observed),
  field?Math.min(field.observed,capacity.observed):undefined);
}
function loadMetrics(r){
 if(!r.checked)return '';
 const n=v=>v==null?'无样本':String(Number(v.toFixed(3)));
 const w=r.worst,t=r.limits;
 return '已核对窗口中，最低成功吞吐 '+n(w.minSuccessesPerSecond)+' 次/秒（要求 ≥ '+t.minGoodPerSecond+'），'+
  '最高错误率 '+n(w.maxErrorsPermille)+'‰（要求 ≤ '+t.maxErrorsPermille+'‰），最高 P99 '+n(w.maxP99Ms)+' ms（要求 ≤ '+t.maxP99Ms+' ms）。';
}
function checkFieldLoad(frozen,verified,records,block,missing){
 const result={status:'待核验',message:'须补齐容量原件和现场压测窗口记录。',rows:[],canDeploy:false};
 const reject=message=>{
  block(fieldDocument,message);return {...result,status:'阻断',message};
 };
 const capacity=verified.get('capacity'),field=verified.get(fieldDocument);
 if(records.some(r=>['capacity',fieldDocument].includes(r.id)&&r.status==='阻断'))
  return {...result,status:'阻断',message:'容量或现场压测材料未通过原件核对。'};
 if(!capacity||!field)return result;
 if(['synthetic-benchmark','synthetic-benchmark-raw'].some(id=>verified.get(id)?.hash===capacity.hash))
  return reject('容量原件不能复用 BenchBase 合成材料。');
 let input;
 try{input=read(field.bytes);}catch{return reject('现场压测窗口记录须为有效的 UTF-8 JSON，且不超过 512 KiB。');}
 const rows=recovery.fieldLoad(frozen,input,capacity.hash,Math.min(capacity.observed,field.observed));
 if(!rows)return reject('现场压测的冻结摘要、构建、容量原件摘要、环境或工况不符。');
 for(const r of rows){
  if(r.status==='阻断')block(fieldDocument,r.label+'：'+r.message);
  if(r.status==='待核验')missing(fieldDocument,r.label+'：'+r.message);
 }
 const status=rows.some(r=>r.status==='阻断')?'阻断':rows.some(r=>r.status==='待核验')?'待核验':'测量符合，待独立签审';
 return {...result,status,rows,message:'来源、跑批范围和业务代表性须独立复核。'};
}
async function review(frozen,input,files=[],now=new Date().toISOString()){
 const out={checkedAt:now,freezeSha256:frozen?.sha256??null,status:'待补材料',canDeploy:false,authenticated:false,issues:[],records:[],measurements:[]};
 const issue=(severity,id,message)=>out.issues.push({severity,id,message});
 const block=(id,m)=>issue('error',id,m),missing=(id,m)=>issue('missing',id,m);
 let coverageCriteria;
 const finish=()=>{
  if(coverageCriteria)out.drillCoverage=drillCoverage(coverageCriteria,out);
  out.status=out.issues.some(v=>v.severity==='error')?'阻断':out.issues.length?'待补材料':'资料齐备，待独立签审';return out;};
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
 if(pilot){
  const reason=preflightConflict(frozen.payload,acceptance);
  if(reason){block('preflight',reason);return finish();}
  coverageCriteria=acceptance;
  if(acceptance.loadTargets)out.capacityTrace={status:'待核验',message:acceptance.drillProfile===traceProfile?'未取得可核对的材料。':'旧冻结未要求容量采集摘录。',rows:[]};
  out.fieldLoad={status:'待核验',rows:[],canDeploy:false,message:acceptance.loadTargets?'未取得可核对的现场材料。':'旧冻结未登记压测窗口和阈值，容量文件只核对原件摘要。'};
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
 const scenarioIds=acceptance.targets.map(t=>t.id), docIds=[...Object.keys(baseDocuments),...(pilot?pilotIds(acceptance):[]),...scenarioIds];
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
  const label=id===traceDocument?'容量采集摘录':id===fieldDocument?'现场压测窗口记录':baseDocuments[id]||pilotDocuments[id]||scenarios[id],row=records.get(id),line={id,label,status:'待补'};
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
 if(acceptance.loadTargets)out.fieldLoad=checkFieldLoad(frozen,verified,out.records,block,missing);
 if(acceptance.drillProfile===traceProfile){
  const trace=out.capacityTrace=checkTrace(frozen,verified,out.records);
  if(trace.status==='阻断')block(traceDocument,trace.rows.find(r=>r.status==='阻断')?.message||trace.message);
  if(trace.status==='待核验')missing(traceDocument,trace.rows.find(r=>r.status==='待核验')?.message||trace.message);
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
   if(!original){missing(id,label+' 缺已核对摘要的结构化演练原件。');continue;}
   let evidence;try{evidence=read(original.bytes);}catch{missing(id,label+' 原件不能按结构化演练契约读取，须补资料或独立人工复核。');continue;}
   const checked=recovery.evaluate(frozen,target,evidence,Math.min(at,original.observed),m?.runId??null);
   line.status=checked.status;
   if(checked.status==='阻断')block(id,label+'：'+checked.message);
   else if(checked.status==='待核验')missing(id,label+'：'+checked.message);
   if(checked.rpo!=null)line.rpo=[checked.rpo,target.rpoTargetSeconds];
   if(checked.rto!=null)line.rto=[checked.rto,target.rtoTargetSeconds];
   if(checked.probePrefix)line.probePrefix=checked.probePrefix;
   if(checked.probeProgress)line.probeProgress=checked.probeProgress;
   if(checked.lossAgeLowerBoundSeconds!=null)line.lossAgeLowerBoundSeconds=checked.lossAgeLowerBoundSeconds;
   if(checked.reconciliation)line.reconciliation=checked.reconciliation;
   if(checked.matchedPostingRequests!=null)line.matchedPostingRequests=checked.matchedPostingRequests;
   if(checked.matchedRegisterRequests!=null)line.matchedRegisterRequests=checked.matchedRegisterRequests;
   if(checked.runId)Object.assign(line,{runId:checked.runId,build:evidence.build,originalSha256:original.hash});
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
function reconciliationText(summary){
 const parts=[],total=summary.declared??'待核';
 for(const [key,label] of [['confirmed','确认清单'],['observed','恢复记录'],['application','应用摘录'],
  ['participants','协调器摘录'],['postings','外部流水'],['common','共同请求']]){
  if(summary[key]!=null)parts.push(label+' '+summary[key]+'/'+total);
  if(summary.excluded?.[key])parts.push(label+(summary.excluded[key]==='missing-run'?'缺运行编号':'运行编号不符')+'，未计入');
  if(summary.duplicates[key]){
   const pair=summary.firstDuplicate?.[key];
   parts.push(label+'重复 '+summary.duplicates[key]+' 行'+(pair?'（首例为第 '+pair.join('、')+' 行）':''));
  }
  const gap=summary.missing?.[key];
  if(gap)parts.push(label+'缺 '+gap.count+' 笔（首例见确认清单第 '+gap.firstConfirmedRow+' 行）');
 }
 return parts.length?'按请求编号去重，'+parts.join('，'):'';
}
function measurementText(row){
 const parts=[];
 if(row.runId&&row.build)parts.push('运行 '+row.runId,'构建 '+row.build);
 if(row.rpo)parts.push('RPO '+row.rpo.join(' / ')+' 秒（实测 / 冻结目标）');
 if(row.reconciliation){
  const counts=reconciliationText(row.reconciliation);
  if(counts)parts.push(counts);
 }
 if(row.matchedPostingRequests!=null)parts.push('外部入账摘录相符 '+row.matchedPostingRequests+' 笔请求');
 if(row.matchedRegisterRequests!=null)parts.push('应用与协调器摘录相符 '+row.matchedRegisterRequests+' 笔');
 if(row.lossAgeLowerBoundSeconds!=null)parts.push('已确认损失年龄下限 '+row.lossAgeLowerBoundSeconds+' 秒');
 if(row.probePrefix){
  const p=row.probePrefix;
  parts.push('第 '+p.window+' 个探针窗口'+p.reason,'从故障起连续覆盖 '+p.continuousSeconds+' 秒，目标 '+p.targetSeconds+' 秒',
   (p.firstQualifiedSeconds==null?'连续区间内未达标':'连续区间内首次达标 '+p.firstQualifiedSeconds+' 秒')+'，不出具完整 RTO');
 }
 if(row.probeProgress){
  const {firstQualified:q,lastFailure:last,intervalSeconds,required}=row.probeProgress;
  if(last)parts.push('连续计数在第 '+last.window+' 窗重置（'+last.reasons.join('、')+'）');
  if(q)parts.push('首次连续达标为第 '+(q.from===q.to?q.from:q.from+'–'+q.to)+' 窗，每窗 '+intervalSeconds+' 秒');
  else parts.push('未取得连续 '+required+' 个达标窗口');
 }
 if(row.rto)parts.push('RTO '+row.rto.join(' / ')+' 秒（实测 / 冻结目标）');
 return [row.label+'：'+row.status,...parts].join('；');
}
const api={traceTemplate:recovery?.traceTemplate,traceProfile,fieldCriteriaTemplate,loadTemplate:recovery?.loadTemplate,fieldLoadText,coverageText,measurementText,FREEZE,EVIDENCE,PILOT,PILOT_FREEZE,STRUCTURED,recoveryTemplate:recovery?.template,benchmarkTemplate:recovery?.benchmarkTemplate,MAX_MANIFEST,MAX_BYTES,MAX_FILES,eligibility,criteriaTemplate,criteriaFor,freeze,template,read,review};
root.GoldenDBProjectReleaseReview=api;if(node)module.exports=api;
})(globalThis);
