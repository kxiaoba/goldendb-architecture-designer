/* Enumerate measured active subsets only. Inventory and the bound environment stay unchanged. */
(function(root){'use strict';
const environment=root.GoldenDBCnMeasurementEnvironment||(typeof module==='object'&&module.exports?require('./cn-measurement-environment.js'):null);
const envelope=root.GoldenDBCnEnvelope||(typeof module==='object'&&module.exports?require('./cn-execution-envelope.js'):null);
const LIMITS=Object.freeze({pairs:10000,rows:1000}),num=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0,positive=n=>num(n)&&n>0,near=(a,b)=>num(a)&&num(b)&&Math.abs(a-b)<=Math.max(Math.abs(b)*1e-9,16*Number.EPSILON*Math.max(a,b)),sameSet=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(v=>b.includes(v)),one=(xs,key,id)=>{const hits=xs.filter(x=>x&&x[key]===id);return hits.length===1?hits[0]:null;};
function evaluate(context,material,gate){
 const rows=[],excluded=[],issues=[],environmentRuns=[],coverageRuns=[],finish=(status='未评估')=>({schema:'goldendb-cn-measured-candidates-v1',status,rows,excluded,issues,environmentRuns,coverageRuns,authenticated:false,appliedToSizing:false,canDeploy:false,canReduceInventory:false,jointStatus:'未评估'});
 if(gate?.status==='阻断'){issues.push('上层材料或当前设计已阻断；先修正生产门禁中的问题，不提供候选能力。');return finish('阻断');}
 const pools=context?.cnPools,points=material?.cnEnvelope?.points,requests=material?.cnEnvelope?.requests,records=material?.capacityProfiles?.records,catalog=gate?.cnCountPoints,resources=context?.performanceInstances,components=context?.components;
 if(!envelope||context?.entry!=='business'||![pools,points,requests,records,catalog,resources,components].every(Array.isArray)||!catalog.length||!requests.length){issues.push('缺少当前绑定的有效CN数量点、请求或实例资源；请在生产材料中补充实测记录和CN数量/窗口声明。');return finish();}
 if(points.length>100||requests.length>500||points.length*requests.length>LIMITS.pairs){issues.push('候选比较超过本地交互预算，未生成部分候选；请拆分请求材料。');return finish();}
 const environments=environment?environment.evaluate(material.cnEnvelope.environmentRuns,context,material):null;
 environmentRuns.push(...(environments?.runs||[]));
 const boundary='只核对本池声明条件；保留全部已配置实例及原DN/GTM/共宿环境。未验证整案联合负载、完整故障容量或证据真实性，不能减少库存或直接投产。';
 for(const request of requests){
  if(request?.targetScope==='routed'){issues.push('路由范围请求 '+request.id+' 请查看故障负载转移；不作为完整池候选');continue;}
  const pool=one(pools,'id',request?.poolId),anchor=one(points,'id',request?.pointId),anchorCatalog=one(catalog,'pointId',request?.pointId);
  if(!pool||pool.complete!==true||!Array.isArray(pool.memberIds)||!pool.memberIds.length||new Set(pool.memberIds).size!==pool.memberIds.length||!anchor||!anchorCatalog||!positive(anchorCatalog.safeRate)){issues.push('请求 '+(request?.id??'?')+' 缺少完整池或已选有效基准数量点，请先补齐当前选择。');continue;}
  for(const entry of catalog.filter(x=>x?.poolId===pool.id)){
   const point=one(points,'id',entry.pointId),record=one(records,'id',entry.profileId),ids=entry.activeCnIds;
   const reject=reason=>excluded.push({requestId:request.id,pointId:entry.pointId,reason});
   if(!point||!record||point.profileId!==entry.profileId||!sameSet(ids,point.activeCnIds)||!ids.length||entry.count!==ids.length||!ids.every(id=>pool.memberIds.includes(id))||!positive(entry.safeRate)||entry.unit!==record.rate?.unit){reject('数量点或能力目录不完整/冲突；须重新核对源材料');continue;}
   if(record.scenario==='normal'&&pool.required&&ids.length<2){reject('单CN仅作测量基点，不满足当前工具正常生产CN冗余数量规则；不是GoldenDB厂商数量结论');continue;}
   if(point.caseId!==request.caseId||point.platformModelId!==anchor.platformModelId||point.sharedModelId!==anchor.sharedModelId){reject('情景、平台或共享DN/GTM模型与当前选点不同，不借用其他环境的测量');continue;}
   const shape=ids.map(id=>one(resources,'instanceId',id)),componentsHere=ids.map(id=>one(components,'id',id));
   if(shape.some(r=>!r||r.known!==true||!Number.isSafeInteger(r.cpuPhysicalCores)||r.cpuPhysicalCores<=0||!positive(r.memoryGb))||componentsHere.some(c=>!c||c.type!=='CN')||!Array.isArray(entry.specs)||entry.specs.length!==ids.length||shape.some(r=>{const s=one(entry.specs,'instanceId',r.instanceId);return !s||s.cpuPhysicalCores!==r.cpuPhysicalCores||s.memoryGb!==r.memoryGb;})){reject('被测实例身份或当前规格不完整/不一致；不推导其他机型');continue;}
   const q=request.constraints,w=record.workload,obs=record.observed,reasons=[],runKey=JSON.stringify([point.run?.id,point.run?.start,point.run?.end]),env=environments?.runs.find(x=>x.runKey===runKey&&x.pointIds.includes(point.id));
   if(!env?.complete)reasons.push(env?.detail||'缺少该次测量的活动/空闲CN、保留配置与后台负载清单；请补充测量环境模板');
   if(!q||!w||!obs||typeof q.sqlModelId!=='string'||!q.sqlModelId.trim()||q.sqlModelId!==w.sqlModelId)reasons.push('SQL/事务模型缺失或不匹配');
   if(q?.dataUnit!=='TB'||w?.dataUnit!=='TB'||!near(q?.dataValue,pool.dataTb)||!near(q?.dataValue,w?.dataValue))reasons.push('数据量/单位不匹配（不隐式换算）');
   if(!Number.isSafeInteger(q?.concurrency)||q.concurrency<=0||q.concurrency!==w?.concurrency)reasons.push('并发不在同一测量条件');
   if(!positive(q?.maxP99Ms)||!num(obs?.p99Ms)||obs.p99Ms>q.maxP99Ms||!num(q?.maxErrorRatio)||q.maxErrorRatio>1||!num(obs?.errorRatio)||obs.errorRatio>q.maxErrorRatio||!positive(q?.minDurationSeconds)||!num(w?.durationSeconds)||w.durationSeconds<q.minDurationSeconds)reasons.push('P99、错误率或测量时长不足/未知');
   const schedule=request.schedule;if(!num(schedule?.startSeconds)||!num(schedule?.endSeconds)||schedule.endSeconds<=schedule.startSeconds||!num(w?.durationSeconds)||w.durationSeconds<schedule.endSeconds-schedule.startSeconds||(pool.window&&!near(schedule.endSeconds-schedule.startSeconds,pool.window.totalSeconds)))reasons.push('调度区间缺失、未覆盖或与当前总窗口不符');
   if(!near(q?.expectedRetryRatio,point.retryRatio))reasons.push('重试模型不匹配');
   const lost=request.unavailableHostIds;
   if(!sameSet(lost,record.measurement?.unavailableHostIds)||!['normal','host-loss','site-loss'].includes(record.scenario)||(record.scenario==='normal'&&lost?.length)||(record.scenario!=='normal'&&!lost?.length)||componentsHere.some(c=>lost?.includes(c.hostId)))reasons.push('故障场景或失效主机集合不匹配');
   let window=null;
   if(pool.window){
    if(!near(q?.expectedRetryRatio,pool.window.retryRatio))reasons.push('重试与当前批任务不匹配');
    window=envelope.windowAudit(request.window,pool.window,point,entry.unit,entry.safeRate,pool.unit);
    reasons.push(...window.issues.map(i=>i.message));
   }else if(request.window!=null||entry.unit!==pool.unit||point.retryAccounting!=='success-rate'||!positive(pool.targetRate)||entry.safeRate<pool.targetRate)reasons.push('当前成功工作速率目标不足或单位/口径不匹配');
   const counts=new Map();for(const r of shape){const k=r.cpuPhysicalCores+'C/'+r.memoryGb+'GB';counts.set(k,(counts.get(k)||0)+1);}
   const matched=!reasons.length;
   rows.push({runKey,environmentStatus:env?.status??'未评估',measurementCoverageStatus:'未评估',requestId:request.id,poolId:pool.id,pointId:point.id,profileId:record.id,activeCount:ids.length,activeCnIds:[...ids],specText:[...counts].sort(([a],[b])=>a.localeCompare(b)).map(([s,n])=>n+' × '+s).join('；'),matched,status:matched?'本池声明必要条件满足，整案未评估':'必要条件不足/未评估',safeRate:matched?entry.safeRate:null,unit:matched?entry.unit:null,window:matched?window:null,detail:(reasons.length?reasons.join('；')+'。':'')+boundary,authenticated:false,appliedToSizing:false,canDeploy:false});
   if(rows.length>LIMITS.rows){rows.length=0;excluded.length=0;issues.push('候选数量超过本地交互预算，已撤销部分结果；请拆分请求材料。');return finish();}
  }
 }
 for(const row of rows){const env=environments?.runs.find(x=>x.runKey===row.runKey),required=pools.filter(p=>p.required);if(env?.complete&&required.length&&required.every(p=>rows.some(x=>x.runKey===row.runKey&&x.poolId===p.id&&x.matched)))row.measurementCoverageStatus='当前必需CN池声明覆盖，未认证';}
 for(const env of environmentRuns){if(rows.some(x=>x.runKey===env.runKey&&x.measurementCoverageStatus==='当前必需CN池声明覆盖，未认证')){const p=one(points,'id',env.pointIds[0]),record=one(records,'id',p?.profileId);coverageRuns.push({runKey:env.runKey,scenario:record?.scenario??'未评估',lostHostIds:env.lostHostIds,requiredPoolIds:pools.filter(p=>p.required).map(p=>p.id),authenticated:false,canDeploy:false});}}
 rows.sort((a,b)=>String(a.requestId).localeCompare(String(b.requestId))||a.activeCount-b.activeCount||String(a.pointId).localeCompare(String(b.pointId)));
 if(!rows.length)issues.push('没有适用的已测活动池组合；请补测同SQL、数据量、并发、平台和共享环境的数量点。');
 issues.push('活动数量候选仅描述测量覆盖点，不排序推荐、不插值、不外推；每个候选单独核对，未证明可与其他候选同时组合。');
 return finish();
}
const api={LIMITS,evaluate};root.GoldenDBCnMeasuredCandidates=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
