/* Offline field checklist. Frozen planning facts and declared observations are reviewed independently. */
(function(root){
'use strict';
const node=typeof module==='object'&&module.exports;
const strict=root.GoldenDBStrictJsonSource||(node?require('./strict-json-source.js'):null);
const {canonical}=root.GoldenDBProductionContract||(node?require('./production-contract.js'):null);
const SCHEMA='goldendb-fixed-dn-rebuild-evidence-v1';
const SOURCE_SCHEMA='goldendb-fixed-dn-rebuild-evidence-v2';
const LIMITS=Object.freeze({...strict.LIMITS,bytes:8*1024*1024});
const emptyEvidence=()=>({environmentId:null,vendorSupportRef:null,assetInventoryRef:null,approvedExerciseRef:null});
const emptyScenario=()=>({runRef:null,failedHostAssetId:null,faultAtUtc:null,replicasRestoredAtUtc:null,
 businessRecoveredAtUtc:null,transactionReconciliationRef:null});
function emptyCopy(withSourceMapping){
 const fields={sourceReplicaId:null,targetHostAssetId:null,restoredReplicaId:null,replicationEvidenceRef:null};
 if(withSourceMapping)fields.sourcePlanReplicaId=null;
 return fields;
}
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const equal=(a,b)=>canonical(a)===canonical(b);

function template(plan,{sites,cases},withSourceMapping=false){
 return {schema:withSourceMapping?SOURCE_SCHEMA:SCHEMA,exportStatus:'不可采购草稿',plan,evidence:emptyEvidence(),sites,
  cases:cases.map(scenario=>({...scenario,observation:emptyScenario(),
   copies:scenario.copies.map(copy=>({...copy,observation:emptyCopy(withSourceMapping)}))
  }))};
}

function read(bytes){
 strict.parse(bytes,LIMITS); // Enforce bounded UTF-8 and reject duplicate keys before normal numeric decoding.
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}

function exactKeys(row,expected){
 return object(row)&&Object.keys(row).length===Object.keys(expected).length&&
  Object.keys(expected).every(key=>Object.hasOwn(row,key));
}

function utc(value){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value))return false;
 const seconds=Date.parse(value);
 return Number.isFinite(seconds)&&new Date(seconds).toISOString()===value.replace(/(?<!\.\d{3})Z$/,'.000Z');
}

// Evaluate the declared destination against surviving placements in this single-host outage.
function targetConflict(host,row,copy,incoming,limit){
 if(host.id===row.lostHost)return '目标仍是本场景的故障主机';
 if(host.site!==row.site)return '目标位于其他机房，本场景要求在原机房补齐';
 if(host.pool!=='DN共享池'&&!(host.pool==='空闲'&&host.components.length===0))return '目标不属于原机房 DN 池或空闲主机';
 if(host.components.some(c=>c.group===copy.group))return '目标已有同组幸存副本 '+copy.group;
 if(host.components.length+incoming>limit)return '原有 '+host.components.length+' 个组件，本场景又申报 '+incoming+' 个副本，超过单机上限 '+limit;
 return null;
}

const MEMBER_SCHEMA='goldendb-fixed-restored-members-v1';
const POSITION_SCHEMA='goldendb-fixed-restored-members-v2';
const {counter}=root.GoldenDBCnNetworkObservations||(node?require('./cn-network-observations.js'):null);
function emptyCheckpoint(){
 return {sourceReplicaId:null,sourceStreamEpoch:null,targetStreamEpoch:null,committedAtUtc:null,
  committedEndBytes:null,appliedThroughBytes:null,commitLogRef:null,applyLogRef:null};
}
function memberTemplate(expected,withPositions=false){
 return {schema:withPositions?POSITION_SCHEMA:MEMBER_SCHEMA,plan:expected.plan,environmentId:null,assetInventoryRef:null,
  cases:expected.cases.map(row=>({lostHost:row.lostHost,runRef:null,sourceRef:null,observedAtUtc:null,
   members:row.copies.map(copy=>{
    const member={copyId:copy.id,group:null,assetId:null,memberId:null};
    if(withPositions)member.checkpoint=emptyCheckpoint();
    return member;
   })}))};
}
function checkPosition(point,sourceId,observedAt,now){
 for(const [key,value] of Object.entries(point)){
  if(value===null)continue;
  if(key.endsWith('Bytes')){
   if(counter(value)===null)return {error:key+' 须为同一连续字节坐标系的无符号 64 位十进制文本'};
  }else if(key==='committedAtUtc'){
   if(!utc(value)||Date.parse(value)>now)return {error:'源端提交时间无效或晚于本次回读'};
  }else if(!identifier(value))return {error:key+' 须为单行记录编号'};
 }
 if(point.sourceReplicaId&&identifier(sourceId)&&point.sourceReplicaId!==sourceId)return {error:'提交边界的复制源与演练回填不符'};
 if(point.sourceStreamEpoch&&point.targetStreamEpoch&&point.sourceStreamEpoch!==point.targetStreamEpoch)return {error:'两端日志流或世代不匹配，请核对复制通道和重置记录'};
 if(point.committedAtUtc&&observedAt&&Date.parse(point.committedAtUtc)>Date.parse(observedAt))return {error:'源端提交时刻晚于目标采集时刻'};
 if(Object.values(point).includes(null)||!identifier(sourceId)||!observedAt)return {};
 const gap=counter(point.committedEndBytes)-counter(point.appliedThroughBytes);
 if(gap>0n)return {gap:String(gap)};
 return {reached:true};
}
function identifier(value){
 return typeof value==='string'&&value.length>0&&value.length<=512&&value===value.trim()&&!/[\u0000-\u001f\u007f]/.test(value);
}
// Blank cells mean the field observation is outstanding. Only frozen keys are prefilled.
function memberDirectory(file,expected,field,now){
 const withPositions=file?.schema===POSITION_SCHEMA;
 const layout=memberTemplate(expected,withPositions);
 if(!exactKeys(file,layout)||file.schema!==layout.schema||!equal(file.plan,expected.plan))throw Error('恢复成员清单格式或冻结快照不匹配。');
 let bound=true;
 for(const key of ['environmentId','assetInventoryRef']){
  if(file[key]!==null&&!identifier(file[key]))throw Error('恢复成员清单 '+key+' 须填写有效编号。');
  if(file[key]===null||field.evidence?.[key]==null)bound=false;
  else if(file[key]!==field.evidence[key])throw Error('恢复成员清单 '+key+' 与取证表不匹配。');
 }
 if(!Array.isArray(file.cases)||file.cases.length>layout.cases.length)throw Error('恢复成员清单场景目录不匹配。');
 const catalog=new Map(layout.cases.map(row=>[row.lostHost,row])),directory=new Map();
 for(const row of file.cases){
  const base=catalog.get(row?.lostHost);
  if(!base||directory.has(row.lostHost)||!exactKeys(row,base)||!Array.isArray(row.members)||row.members.length>base.members.length)
   throw Error('恢复成员清单有未知、重复或无效的故障场景。');
  if([row.runRef,row.sourceRef].some(v=>v!==null&&!identifier(v))||
     (row.observedAtUtc!==null&&(!utc(row.observedAtUtc)||Date.parse(row.observedAtUtc)>now)))
   throw Error(row.lostHost+'：演练引用、成员原件引用或采集时间无效。');
  const ids=new Set(base.members.map(m=>m.copyId)),members=new Map();
  for(const m of row.members){
   if(!ids.delete(m?.copyId)||!exactKeys(m,base.members[0])||[m.group,m.assetId,m.memberId].some(v=>v!==null&&!identifier(v)))
    throw Error(row.lostHost+'：恢复成员目录包含重复、未知或无效的副本记录。');
   if(withPositions&&!exactKeys(m.checkpoint,emptyCheckpoint()))throw Error(row.lostHost+' / '+m.copyId+'：提交边界字段与模板不符。');
   members.set(m.copyId,m);
  }
  directory.set(row.lostHost,{...row,members});
 }
 return {bound,directory,withPositions};
}
function review(input,expected,reviewedAtMs=Date.now(),inventory=null,memberFile=undefined){
 const result={status:'阻断',bound:false,declaredCases:0,expectedCases:expected.cases.length,missingEvidenceFields:0,
  issues:[],remainingCases:[],failedHostAssets:null,targetPlacements:null,observedTiming:null,canDeploy:false};
 const fail=message=>{result.issues.push(message);return result;};
 const withSourceMapping=input?.schema===SOURCE_SCHEMA;
 if(!exactKeys(input,expected)||(!withSourceMapping&&input.schema!==SCHEMA)||input.exportStatus!==expected.exportStatus){
  return fail('清单格式不匹配。请从固定台数页重新下载取证模板。');
 }
 if(!equal(input.plan,expected.plan)){
  return fail('冻结方案摘要、产品或构建不匹配。请恢复同次规划，或重新导出并确认原件适用范围。');
 }
 if(!equal(input.sites,expected.sites)||!Array.isArray(input.cases)||input.cases.length!==expected.cases.length){
  return fail('机房或故障情景清单发生变化。请保留模板中的全部场景，未演练项继续留空。');
 }
 const expectedCases=new Map(expected.cases.map(row=>[row.lostHost,row]));
 for(const row of input.cases){
  const base=expectedCases.get(row?.lostHost);
  if(!base||!exactKeys(row,base)||!Array.isArray(row.copies)||row.copies.length!==base.copies.length){
   return fail('发现重复、缺失或变更的故障宿主或副本目录。请保留原模板标识。');
  }
  const {copies,observation,...facts}=row;
  const {copies:baseCopies,observation:unused,...baseFacts}=base;
  if(!equal(facts,baseFacts))return fail(base.lostHost+'：冻结情景字段被改动。');
  const identities=new Map(baseCopies.map(copy=>[copy.id,copy]));
  for(const copy of copies){
   const frozen=identities.get(copy?.id);
   if(!frozen||!exactKeys(copy,frozen))return fail(base.lostHost+'：副本身份重复、缺失或已改动。');
   const {observation:declared,...immutable}=copy;
   const {observation:placeholder,...expectedCopy}=frozen;
   if(!equal(immutable,expectedCopy))return fail(base.lostHost+' / '+frozen.id+'：冻结副本身份或规划位置被改动。');
   identities.delete(frozen.id);
  }
  expectedCases.delete(base.lostHost);
 }
 result.bound=true;
 if(!Number.isSafeInteger(reviewedAtMs)||!Number.isFinite(new Date(reviewedAtMs).getTime()))return fail('回读时钟无效，请核对本机时间。');
 let post;
 if(memberFile!==undefined){
  try{post=memberDirectory(memberFile,expected,input,reviewedAtMs);}catch(error){result.bound=false;return fail(error.message);}
  result.restoredMembers={matched:0,pending:0,conflicts:0};
  if(post.withPositions)result.checkpoints={reached:0,behind:0,pending:0,invalid:0};
 }
 const reviewUtc=new Date(reviewedAtMs).toISOString();
 let maxBusinessMs=0,maxReplicasMs=0;
 let issueCount=0;
 function problem(message){issueCount++;if(result.issues.length<12)result.issues.push(message);}
 function missing(scope,row,fields){
  if(!exactKeys(row,fields)){problem(scope+'：填写字段与模板不一致。');return Object.keys(fields).length;}
  let count=0;
  for(const [key,value] of Object.entries(row)){
   if(value===null){count++;continue;}
   const valid=typeof value==='string'&&value.length>0&&value.length<=512&&value===value.trim()&&
    !/[\u0000-\u001f\u007f]/.test(value);
   if(!valid||(key.endsWith('Utc')&&!utc(value))){
    problem(scope+' / '+key+'：'+(key.endsWith('Utc')?'填写有效的 UTC 时间（Z 结尾）。':'填写单行记录编号或保留空值。'));
   }else if(key.endsWith('Utc')&&Date.parse(value)>reviewedAtMs){
    problem(scope+' / '+key+'：晚于本次回读时间 '+reviewUtc+'。请核对时区和设备时钟，尚未发生的观测留空。');
   }
  }
  return count;
 }
 result.missingEvidenceFields=missing('项目原件',input.evidence,emptyEvidence());
 // Callers supply only inventory bound to this snapshot and structurally checked.
 const hosts=inventory?.topology?.hosts;
 const sourced=Array.isArray(hosts)&&hosts.length>0&&new Set(hosts.map(h=>h.clusterId)).size===1&&
  typeof inventory.source==='string'&&inventory.source.length>0&&inventory.source===inventory.source.trim();
 const comparable=sourced&&input.evidence?.assetInventoryRef===inventory.source;
 const assets=comparable?new Map(hosts.map(h=>[h.id,h.physicalId])):null;
 result.failedHostAssets={state:comparable?'comparable':sourced?'reference-unmatched':'unavailable',matched:0,conflicts:0};

 const snapshot=inventory?.configuration;
 const limit=snapshot?.config?.maxComponents;
 const mappedTargets=assets&&Array.isArray(snapshot?.hosts)&&Number.isSafeInteger(limit)&&limit>0
  ?new Map(snapshot.hosts.map(host=>[assets.get(host.id),host])):null;
 // Each frozen DN appears once on its own host's outage row. Field IDs are a separate namespace.
 const sources=new Map();
 if(withSourceMapping){
  for(const scenario of expected.cases){
   for(const copy of scenario.copies)sources.set(copy.id,{group:copy.group,host:scenario.lostHost});
  }
  result.sourceMappings={matched:0,conflicts:0,missing:0};
 }
 const copyFields=emptyCopy(withSourceMapping);
 const targets=result.targetPlacements={comparable:!!mappedTargets,existing:0,conditional:0,unknown:0,conflicts:0};
 for(const row of input.cases){
  // Scenarios are independent. Count every incoming copy before assessing any target.
  const incoming=new Map();
  for(const copy of row.copies){
   const id=copy.observation?.targetHostAssetId;
   if(mappedTargets?.has(id))incoming.set(id,(incoming.get(id)||0)+1);
  }
  const previous=issueCount;
  const absent=missing(row.lostHost,row.observation,emptyScenario());
  const {faultAtUtc,replicasRestoredAtUtc,businessRecoveredAtUtc}=row.observation??{};
  const reported=row.observation?.failedHostAssetId;
  if(assets&&typeof reported==='string'&&reported.length>0){
   const mapped=assets.get(row.lostHost);
   if(reported===mapped)result.failedHostAssets.matched++;
   else{
    result.failedHostAssets.conflicts++;
    problem(row.lostHost+' / failedHostAssetId：同一资产清单登记为 '+mapped+'，回填为 '+reported+'。请核对故障记录和资产编号。');
   }
  }
  if(faultAtUtc&&utc(faultAtUtc)){
   for(const end of [replicasRestoredAtUtc,businessRecoveredAtUtc]){
    if(end&&utc(end)&&Date.parse(end)<Date.parse(faultAtUtc)){
     problem(row.lostHost+'：恢复时间早于故障起点。');break;
    }
   }
  }
  const recorded=post?.directory.get(row.lostHost);
  let canCompare=post?.bound&&recorded?.runRef&&recorded.sourceRef&&recorded.observedAtUtc&&
   row.observation?.runRef&&utc(replicasRestoredAtUtc);
  if(post?.bound&&recorded?.runRef&&row.observation?.runRef&&recorded.runRef!==row.observation.runRef){
   problem(row.lostHost+'：恢复成员清单的演练编号与取证表不匹配。');
   canCompare=false;
  }else if(canCompare&&Date.parse(recorded.observedAtUtc)<Date.parse(replicasRestoredAtUtc)){
   problem(row.lostHost+'：成员采集时间早于副本补齐时间。请核对恢复完成时的成员清单。');
   canCompare=false;
  }
  let incompleteCopies=0;
  for(const copy of row.copies){
   const before=issueCount;
   const incomplete=missing(row.lostHost+' / '+copy.id,copy.observation,copyFields);
   if(withSourceMapping){
    const key=copy.observation?.sourcePlanReplicaId;
    if(key===null)result.sourceMappings.missing++;
    else if(typeof key==='string'&&key.length>0){
     const source=sources.get(key);
     let reason;
     if(!source)reason='冻结 DN 目录中没有该编号';
     else if(source.host===row.lostHost)reason='源副本位于本场景的故障主机 '+source.host;
     else if(source.group!==copy.group)reason='源副本属于 '+source.group+'，待重建副本属于 '+copy.group;
     if(reason){
      result.sourceMappings.conflicts++;
      problem(row.lostHost+' / '+copy.id+' / sourcePlanReplicaId '+key+'：'+reason+'。请对照复制日志核实现场编号与规划编号的映射。');
     }else result.sourceMappings.matched++;
    }
   }
   const id=copy.observation?.targetHostAssetId;
   if(typeof id==='string'&&id.length>0){
    const host=mappedTargets?.get(id);
    if(!host)targets.unknown++;
    else{
     const reason=targetConflict(host,row,copy,incoming.get(id),limit);
     if(reason){
      targets.conflicts++;
      problem(row.lostHost+' / '+copy.id+' / targetHostAssetId '+id+'（'+host.id+'）：'+reason+'。请核对演练记录，如已换机或调整布局，请提供对应资产和变更记录。');
     }else if(host.pool==='空闲')targets.conditional++;
     else targets.existing++;
    }
   }
   let pending=false;
   if(post){
    const member=recorded?.members.get(copy.id),obs=copy.observation;
    const differences=[];
    if(canCompare&&member){
     for(const [label,actual,reported] of [['分片',member.group,copy.group],['目标资产',member.assetId,id],['恢复成员编号',member.memberId,obs?.restoredReplicaId]]){
      if(actual!=null&&identifier(reported)&&actual!==reported)differences.push(label+'（成员清单 '+actual+'，取证表 '+reported+'）');
     }
    }
    const memberMatched=!!(canCompare&&!differences.length&&member?.group&&member.assetId&&member.memberId&&identifier(id)&&identifier(obs?.restoredReplicaId));
    if(differences.length){
     result.restoredMembers.conflicts++;
     problem(row.lostHost+' / '+copy.id+'：'+differences.join('、')+' 不一致。请核对原件 '+recorded.sourceRef+'。');
    }else if(memberMatched)result.restoredMembers.matched++;
    else{result.restoredMembers.pending++;pending=true;}
    if(post.withPositions){
     const ready=memberMatched&&issueCount===before&&(!withSourceMapping||identifier(obs.sourcePlanReplicaId));
     const reading=ready?checkPosition(member.checkpoint,obs.sourceReplicaId,recorded.observedAtUtc,reviewedAtMs):{};
     if(reading.error||reading.gap){
      if(reading.error)result.checkpoints.invalid++;else result.checkpoints.behind++;
      problem(row.lostHost+' / '+copy.id+'：'+(reading.error||'目标连续应用位置距所选提交边界仍差 '+reading.gap+' 字节')+'。');
     }else if(reading.reached)result.checkpoints.reached++;
     else{result.checkpoints.pending++;pending=true;}
    }
   }
   if(incomplete||pending||issueCount!==before)incompleteCopies++;
  }
  if(!absent&&!incompleteCopies&&issueCount===previous){
   result.declaredCases++;
   const start=Date.parse(faultAtUtc);
   maxBusinessMs=Math.max(maxBusinessMs,Date.parse(businessRecoveredAtUtc)-start);
   maxReplicasMs=Math.max(maxReplicasMs,Date.parse(replicasRestoredAtUtc)-start);
  }else result.remainingCases.push({lostHost:row.lostHost,missingScenarioFields:absent,incompleteCopies});
 }
 if(issueCount){
  if(issueCount>result.issues.length)result.issues.push('另有 '+(issueCount-result.issues.length)+' 项填写错误。');
  return result;
 }
 if(result.declaredCases)result.observedTiming={maxBusinessMs,maxReplicasMs};
 result.status=result.missingEvidenceFields||result.remainingCases.length||!expected.plan.targetBuild
  ?'已匹配，仍有缺项':'已填写，待人工复核';
 return result;
}
// Keep declarations separate from the frozen v1/v2 exercise observations.
const RESERVE_SCHEMA='goldendb-fixed-dn-reserve-v1';
const slotKeys=['cpuSlots','memorySlots','netDiskSlots','ioSlots'];
const refKeys=['budgetRef','networkRef','licenseRef'];
function candidates(plan){
 return plan.hosts.filter(h=>['DN共享池','空闲'].includes(h.pool)&&h.components.length<plan.config.maxComponents);
}
function reserveTemplate(plan,inventory){
 const faults=root.GoldenDBFaultDomains||(node?require('./fault-domain-diagnostics.js'):null);
 const fixed=root.GoldenDBFixed||(node?require('./fixed-planner.js'):null);
 if(!fixed.checkDirectory(plan))throw Error('请先完成结构落位并复核目录。');
 if(!identifier(inventory?.source)||!inventory.configuration||!equal(inventory.configuration,plan))
  throw Error('请先导入与本次方案一致的物理映射，并填写库存来源。');
 const zones=plan.hosts.map(h=>({id:h.id,zone:String(h.site)}));
 const checked=faults.auditPhysicalTopology(inventory.topology,zones);
 if(checked.status!=='映射结构完整（声明，未认证）'||new Set(checked.hostClusters.values()).size!==1||
    checked.domains.filter(d=>d.kind==='dc').length!==2)throw Error('须逐机绑定唯一实物，并核对同一集群的两个不同机房。');
 const assets=new Map(inventory.topology.hosts.map(h=>[h.id,h]));
 const hosts=candidates(plan).map(h=>({
  hostId:h.id,physicalId:assets.get(h.id).physicalId,free:plan.config.maxComponents-h.components.length,
  available:null,cpuSlots:null,memorySlots:null,netDiskSlots:null,ioSlots:null,
  budgetRef:null,networkRef:null,licenseRef:null
 }));
 return {schema:RESERVE_SCHEMA,inventory:JSON.parse(canonical(inventory)),hosts};
}

function reserveReview(plan,inventory,input,production={}){
 const fixed=root.GoldenDBFixed||(node?require('./fixed-planner.js'):null);
 const report={evaluated:false,bound:false,canDeploy:false,businessTakeover:'未评估',issues:[],hosts:[],cases:[],powerCases:[]};
 const stop=reason=>({...report,decision:'阻断',issues:[reason]});
 if(!fixed.checkDirectory(plan))return stop('结构或目录未通过，不能评估同中心重建。');
 const declared=new Map(),slots=new Map(),possible=new Map();
 if(production.errorCount)return stop('高级校验材料存在错误，已撤下备用资格和电源情景。');
 if(input!=null){
  try{
   const template=reserveTemplate(plan,inventory);
   if(!exactKeys(input,template)||input.schema!==RESERVE_SCHEMA||!equal(input.inventory,template.inventory)||
    !Array.isArray(input.hosts)||input.hosts.length!==template.hosts.length)return stop('方案、库存或备用主机清单已变化，请重新下载。');
   const expected=new Map(template.hosts.map(h=>[h.hostId,h]));
   for(const h of input.hosts){
    const e=expected.get(h?.hostId);
    if(!e||!exactKeys(h,e)||h.physicalId!==e.physicalId||h.free!==e.free)return stop('主机重复、实物映射不符或原空位已被修改。');
    if(![true,false,null].includes(h.available)||slotKeys.some(k=>h[k]!==null&&(!Number.isSafeInteger(h[k])||h[k]<0))||
       refKeys.some(k=>h[k]!==null&&!identifier(h[k])))return stop(h.hostId+' 的可用标志、余量或来源格式不正确。');
    declared.set(h.hostId,h);expected.delete(h.hostId);
   }
   report.bound=true;
   report.inventorySource=inventory.source;
  }catch(error){return stop(error.message);}
 }
 for(const host of candidates(plan)){
  const h=declared.get(host.id),free=plan.config.maxComponents-host.components.length;
  const upper=h?.available===false?0:Math.min(free,...slotKeys.map(k=>h?.[k]??free));
  const missing=['available',...slotKeys,...refKeys].filter(k=>h?.[k]==null);
  const counted=missing.length?0:upper;
  slots.set(host.id,counted);possible.set(host.id,upper);
  const reason=h?.available===false?'已声明不可用':!upper?'至少一项资源无余量':
   missing.length?'资料待补':'按申报的最小余量计入';
  report.hosts.push({hostId:host.id,physicalId:h?.physicalId??null,site:host.site,pool:host.pool,free,counted,reason,missing,
   declaration:h?{...h}:null});
 }
 const scopes=production.sharedScopeReport,power=production.powerReport;
 const outages=[];
 if(scopes?.status!=='阻断'&&power?.status!=='阻断'){
  for(const sc of scopes?.cases||[]){
   if(!sc.byKind.power.length||sc.byKind.network.length||sc.byKind.city.length)continue;
   // Stress assumption: remove the union, including any upstream overload on a different feed.
   const shortfalls=(power?.hostRows||[]).filter(h=>h.caseId===sc.id&&h.shortfall).map(h=>h.hostId);
   outages.push({id:sc.id,complete:sc.complete,affected:[...new Set([...sc.byKind.power,...shortfalls])]});
  }
 }
 // An identical rack label is a prompt to test co-exposure, never proof of a common outage.
 if(inventory?.topology&&inventory.configuration&&equal(inventory.configuration,plan)){
  const feeds=new Map(),rackFeed=new Map(inventory.topology.racks.map(r=>[r.id,r.powerDomain]));
  for(const h of inventory.topology.hosts){
   const feed=rackFeed.get(h.rackId);
   if(!identifier(feed))continue;
   if(!feeds.has(feed))feeds.set(feed,{racks:new Set(),hosts:[]});
   const group=feeds.get(feed);group.racks.add(h.rackId);group.hosts.push(h.id);
  }
  const dn=new Set(plan.hosts.filter(h=>h.pool==='DN共享池').map(h=>h.id));
  for(const [feed,group] of feeds){
   if(group.racks.size<2||!group.hosts.some(id=>dn.has(id)))continue;
   outages.push({id:'跨机柜同名电源假设 · '+feed,complete:true,affected:group.hosts});
  }
 }
 const applied=fixed.matchDnReserve(plan,slots,outages);
 const optimistic=report.hosts.some(h=>possible.get(h.hostId)>h.counted)?fixed.matchDnReserve(plan,possible,[]):applied;
 report.evaluated=true;
 report.cases=applied.cases.map((c,i)=>({...c,unavoidableGap:optimistic.cases[i].gap}));
 report.powerCases=applied.powerCases;
 report.gaps=report.cases.filter(c=>c.unavoidableGap>0).length;
 report.pending=report.cases.filter(c=>c.gap!==0&&!(c.unavoidableGap>0)).length;
 report.decision=report.gaps?'阻断':report.pending?'待补证，不能放行':'申报位置可排，待核实';
 return report;
}

const api={template,memberTemplate,read,review,reserveTemplate,reserveReview,LIMITS};
root.GoldenDBFixedDnRebuildEvidence=api;
if(node)module.exports=api;
})(globalThis);
