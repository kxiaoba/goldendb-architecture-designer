/* Conserved workload routing, current-design measurements only. Never simulate election or grant recovery. */
(function(root){'use strict';
const backlog=root.GoldenDBCnReplicationBacklog||(typeof module==='object'&&module.exports?require('./cn-replication-backlog.js'):null);
const peaks=root.GoldenDBCnShortPeakObservations||(typeof module==='object'&&module.exports?require('./cn-short-peak-observations.js'):null);
const queue=root.GoldenDBCnSharedQueueObservations||(typeof module==='object'&&module.exports?require('./cn-shared-queue-observations.js'):null);
const shared=root.GoldenDBCnSharedLinkObservations||(typeof module==='object'&&module.exports?require('./cn-shared-link-observations.js'):null);
const collection=root.GoldenDBCnFieldCollection||(typeof module==='object'&&module.exports?require('./cn-field-collection.js'):null);
const storage=root.GoldenDBCnStorageObservations||(typeof module==='object'&&module.exports?require('./cn-storage-observations.js'):null);
const resources=root.GoldenDBCnResourceObservations||(typeof module==='object'&&module.exports?require('./cn-resource-observations.js'):null);
const lifecycle=root.GoldenDBCnLifecycleAudit||(typeof module==='object'&&module.exports?require('./cn-lifecycle-audit.js'):null);
const joint=root.GoldenDBCnJointServices||(typeof module==='object'&&module.exports?require('./cn-joint-services.js'):null);
const recovery=root.GoldenDBCnRecoveryAudit||(typeof module==='object'&&module.exports?require('./cn-recovery-audit.js'):null);
const envelope=root.GoldenDBCnEnvelope||(typeof module==='object'&&module.exports?require('./cn-execution-envelope.js'):null),environment=root.GoldenDBCnMeasurementEnvironment||(typeof module==='object'&&module.exports?require('./cn-measurement-environment.js'):null),json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
const transactions=root.GoldenDBTransactionResultLedger||(typeof module==='object'&&module.exports?require('./transaction-result-ledger.js'):null);
const SCHEMA='goldendb-cn-failover-v1',LIMITS=Object.freeze({streams:2000,cases:100,routes:5000,bytes:4*1024*1024}),obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x),text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2048,token=x=>text(x)&&x.length<=160,num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,list=x=>Array.isArray(x)&&Object.keys(x).length===x.length,unique=x=>list(x)&&x.every(token)&&new Set(x).size===x.length,one=(xs,k,id)=>{const a=xs.filter(x=>x?.[k]===id);return a.length===1?a[0]:null;},same=(a,b)=>json.canonical(a)===json.canonical(b),set=(a,b)=>unique(a)&&unique(b)&&a.length===b.length&&a.every(x=>b.includes(x)),key=p=>JSON.stringify([p.tenantId,p.workloadKey]);
// Exact decimal millionths. Reject extra precision, never round a route into conservation.
function fraction(v){if(!num(v)||v>1)return null;const [m,e='0']=String(v).split('e'),parts=m.split('.'),digits=parts.join(''),scale=(parts[1]?.length||0)-Number(e);if(scale>6)return null;return BigInt(digits)*10n**BigInt(6-scale);}
function cohorts(context){const out=new Map();for(const p of context?.cnPools||[]){const id=key(p);if(!out.has(id))out.set(id,{id,tenantId:p.tenantId,workloadKey:p.workloadKey,pools:[]});out.get(id).pools.push(p);}return [...out.values()];}
function template(context,material){return {schema:SCHEMA,binding:JSON.parse(json.canonical(envelope.binding(context,material))),streams:cohorts(context).map(s=>({id:s.id,sqlModelId:null,normalShares:s.pools.filter(p=>p.required).map(p=>({poolId:p.id,fraction:null}))})),cases:[]};}
function evaluate(input,context,material,usable=[],now=new Date().toISOString(),dnMatches=[],validatedRates=[]){
 const issues=[],rows=[],cases=[],add=(severity,code,path,message)=>issues.push({severity,code,path,message});
 const finish=()=>{const blocked=issues.some(x=>x.severity==='error');if(blocked){for(const r of rows){r.matched=false;r.safeRate=null;r.window=null;r.status='阻断/未评估';}for(const c of cases){c.cnMatched=false;c.backlogModelStatus='未评估';resources?.withdraw(c.resourceReport,'上层阻断');lifecycle?.withdrawBatch(c.batchReport,'上层阻断');joint?.withdraw(c.jointReport,'上层阻断');transactions?.withdraw(c.transactionReport,'上层阻断');for(const x of c.recoveryRows||[]){x.modelPassed=false;x.serviceRate=null;x.spareRate=null;x.drainSeconds=null;x.status='未评估（上层阻断）';recovery.withdrawObservation(x.observation,'上层阻断');}for(const x of c.services||[]){x.localSafeRate=null;x.status='未评估（上层阻断）';recovery.withdrawObservation(x.observation,'上层阻断');}}}const failureCoverage=lifecycle?.coverage(context,material,cases,usable,blocked)??null;return {failureCoverage,schema:SCHEMA,status:blocked?'阻断':'未评估',issues:[...issues,...(failureCoverage?.issues||[])],rows,cases,authenticated:false,canDeploy:false,canRecover:false,appliedToSizing:false,fullFailureCapacityStatus:'未评估',backlogRecoveryStatus:'未评估',rpoRtoStatus:'未评估'};};
 if(input==null){add('unknown','route-missing','failover','缺少正常分流与故障路由账本；不能把每AZ完整负载相加，不能只按剩余CN数判断接管。');return finish();}
 if(!envelope||!environment||!json||!recovery||!joint||!lifecycle||!resources||!storage){add('unknown','route-module','failover','故障路由依赖模块未加载');return finish();}
 const fields=(x,allowed,p)=>{if(!obj(x)){add('error','route-type',p,'须为对象');return false;}for(const k of Object.keys(x))if(!allowed.includes(k))add('error','route-field',p+'.'+k,'未知字段，不接受自填通过、容量或丢流抵消');return true;};
 try{if(new TextEncoder().encode(json.canonical(input)).length>LIMITS.bytes)throw Error('size');json.canonical(envelope.binding(context,material));}catch{add('error','route-json','failover','须为不超过4MiB的完整有限JSON');return finish();}
 if(!fields(input,['schema','binding','streams','cases'],'failover'))return finish();if(input.schema!==SCHEMA)add('error','route-schema','failover','路由格式版本不支持');
 if(input.binding==null)add('unknown','route-binding','failover.binding','缺少当前设计绑定');else if(!same(input.binding,envelope.binding(context,material)))add('error','route-binding','failover.binding','设计/版本/负载/资源已改变，不能改绑定借用故障能力');
 const pools=context?.cnPools,components=context?.components,hosts=material?.topology?.hosts,points=material?.cnEnvelope?.points,requests=material?.cnEnvelope?.requests,records=material?.capacityProfiles?.records,evidence=material?.evidence;
 if(context?.entry!=='business'||![pools,components,hosts,points,requests,records,evidence,usable].every(list)||!pools.length||!unique(pools.map(p=>p?.id))||!unique(components.map(c=>c?.id))||!unique(hosts.map(h=>h?.id))||components.some(c=>!token(c.hostId)||!hosts.some(h=>h.id===c.hostId))){add('unknown','route-context','failover','当前CN池/实例/主机/测量目录不完整或不唯一');return finish();}
 if(!list(input.streams)||input.streams.length>LIMITS.streams||!list(input.cases)||input.cases.length>LIMITS.cases){add('error','route-budget','failover','清单非法或超出2000业务流/100情景的本地预算，不输出部分结果');return finish();}
 if(input.cases.reduce((total,c)=>total+backlog.sampleCount(c?.replicationBacklog),0)>backlog.MAX_POINTS){add('unknown','backlog-budget','failover','全部情景复制位置读数超过10000点，不输出部分结果');return finish();}
 if(input.cases.reduce((total,c)=>total+peaks.sampleCount(c?.shortPeakObservations),0)>peaks.MAX_POINTS){add('unknown','peak-budget','failover','全部情景短区间及水位读数超过10000点，不输出部分结果');return finish();}
 if(input.cases.reduce((total,c)=>total+queue.sampleCount(c?.sharedQueueObservations),0)>queue.MAX_POINTS){add('unknown','queue-obs-budget','failover','全部情景端口和队列采样超过10000点，不输出部分结果');return finish();}
 if(input.cases.reduce((total,c)=>total+shared.sampleCount(c?.sharedLinkObservations),0)>shared.MAX_POINTS){add('unknown','shared-obs-budget','failover','全部情景共享线缆计数超过10000点，不输出部分结果');return finish();}
 if(input.cases.reduce((total,c)=>total+collection.sampleCount(c?.fieldCollection),0)>collection.MAX_SAMPLES){add('unknown','field-budget','failover','全部情景 GTM 采集超过 10000 个区间，不输出部分结果');return finish();}
 if(input.cases.reduce((total,c)=>total+storage.sampleCount(c?.storageObservations),0)>storage.MAX_POINTS){add('unknown','storage-budget','failover','全部情景块设备采样超过 10000 点，未评估');return finish();}
 if(input.cases.reduce((n,c)=>n+(list(c?.resourceObservations?.networkObservations?.interfaces)?c.resourceObservations.networkObservations.interfaces.reduce((v,i)=>v+(list(i?.samples)?i.samples.length:0),0):0),0)>10000){add('unknown','net-observation-budget','failover','全部场景物理网卡计数点超过10000预算，不提供部分覆盖');return finish();}
 if(input.cases.reduce((n,c)=>n+(list(c?.resourceObservations?.replicaObservations?.members)?c.resourceObservations.replicaObservations.members.reduce((v,m)=>v+(list(m?.samples)?m.samples.length:0),0):0),0)>10000){add('unknown','replica-budget','failover','全部场景副本区间总数超过10000预算，不提供部分覆盖');return finish();}
 if(input.cases.reduce((n,c)=>n+(list(c?.resourceObservations?.metrics)?c.resourceObservations.metrics.reduce((v,m)=>v+(list(m?.samples)?m.samples.length:0),0):0),0)>10000){add('unknown','resource-budget','failover','全部场景资源观测区间总数超过10000本地预算，不提供部分结论');return finish();}
 if(input.cases.reduce((n,c)=>n+(list(c?.routes)?c.routes.length:0),0)>LIMITS.routes){add('unknown','route-budget','failover','路由总数超过5000本地预算，不提供部分覆盖结论');return finish();}
 if(input.cases.reduce((n,c)=>n+(list(c?.onlineRecovery)?c.onlineRecovery.length:0)+(list(c?.dependencyServices)?c.dependencyServices.length:0),0)>10000){add('unknown','route-budget','failover','追赶与服务项总数超过10000本地预算，不提供部分结论');return finish();}
 if(input.cases.reduce((n,c)=>n+(list(c?.onlineRecovery)?c.onlineRecovery.reduce((v,x)=>v+(list(x?.observation?.samples)?x.observation.samples.length:0),0):0),0)>10000){add('unknown','route-budget','failover','追赶样本超过10000本地预算，不提供部分观测结论');return finish();}
 if(input.cases.reduce((n,c)=>n+(list(c?.jointServices?.services)?c.jointServices.services.reduce((v,x)=>v+(list(x?.contributions)?x.contributions.length:0),0):0),0)>10000){add('unknown','route-budget','failover','联合映射超过10000项预算，不输出部分结果');return finish();}
 if(input.cases.reduce((n,c)=>n+(list(c?.batchObservations)?c.batchObservations.reduce((v,x)=>v+(list(x?.samples)?x.samples.length:0),0):0),0)>10000){add('unknown','route-budget','failover','全批观测超过10000样本预算，不输出部分结果');return finish();}
 const groups=cohorts(context),streams=new Map();
 for(const s of input.streams){const start=issues.length,p='stream '+(token(s?.id)?s.id:'?');if(!fields(s,['id','sqlModelId','normalShares'],p))continue;const group=one(groups,'id',s.id);
  if(!group||streams.has(s.id)){add('error','route-stream',p,'业务流不存在或重复，不能跨租户/联机跑批合并');continue;}
  if(!text(s.sqlModelId))add('unknown','route-sql',p,'须引用实际SQL/事务模型，故障路由不能把不同模型吞吐相加');
  const first=group.pools[0],baseline={unit:first.unit,targetRate:first.targetRate,dataTb:first.dataTb,window:first.window??null};
  if(!['db-tps','business-work/s'].includes(first.unit)||!num(first.targetRate)||first.targetRate<=0||group.pools.some(x=>!same({unit:x.unit,targetRate:x.targetRate,dataTb:x.dataTb,window:x.window??null},baseline)))add('unknown','route-baseline',p,'各池完整业务目标/单位/数据/窗口不一致，须另行定义业务总量，不能相加或平均猜测');
  const required=group.pools.filter(p=>p.required).map(p=>p.id),shares=new Map();
  if(!list(s.normalShares)||!set(s.normalShares.map(x=>x?.poolId),required))add('error','route-shares',p,'正常份额须逐一覆盖该业务流全部生产池，不隐式均分或遗漏');
  else for(const x of s.normalShares){if(!fields(x,['poolId','fraction'],p+'.normalShares'))continue;const f=fraction(x.fraction);if(x.fraction==null)add('unknown','route-fraction',p,'正常分流比例待采集，不默认50%');else if(f===null)add('error','route-fraction',p,'比例须在0到1且最多6位小数；不四舍五入制造守恒');else shares.set(x.poolId,f);}
  if(shares.size===required.length&&[...shares.values()].reduce((a,z)=>a+z,0n)!==1000000n)add('error','route-conservation',p,'正常业务份额之和必须精确等于1，不能重复计入每AZ完整目标');
  streams.set(s.id,{...group,...baseline,sqlModelId:s.sqlModelId,shares,ready:issues.length===start});
 }
 if(streams.size!==groups.length)add('unknown','route-coverage','failover.streams','须覆盖当前全部租户/工作负载业务流，不把部分业务当完整方案');
 if(context.cnFailoverStructureStatus!=='结构算式满足')add(context.cnFailoverStructureStatus==='阻断'?'error':'unknown','route-structure','failover','当前全部保留配置结构尚未确认；原始JSON同样不提供正向故障容量');
 const header=issues.slice(),env=environment.evaluate(material.cnEnvelope?.environmentRuns,context,material,now),seen=new Set();
 for(const c of input.cases){const start=issues.length,p='case '+(token(c?.id)?c.id:'?');if(!fields(c,['id','scenario','unavailableHostIds','additionalTransitionSeconds','routes','requestIds','evidenceIds','onlineRecovery','dependencyServices','jointServices','batchObservations','resourceObservations','storageObservations','networkMapping','fieldCollection','sharedLinkObservations','sharedQueueObservations','shortPeakObservations','replicationBacklog','bottleneckReview','controlledComparison','jointRecovery'],p))continue;
  if(!token(c.id)||seen.has(c.id))add('error','route-case',p,'情景ID非法或重复');seen.add(c.id);
  const lost=c.unavailableHostIds;if(!unique(lost)||!lost.length||lost.some(h=>!hosts.some(x=>x.id===h)))add('error','route-loss',p,'失效主机须为当前非空、不重复的精确清单');
  if(!['host-loss','site-loss'].includes(c.scenario)||c.scenario==='host-loss'&&lost?.length!==1)add('error','route-scenario',p,'仅支持恰好单机或完整单中心失效；城市/组合故障未建模');
  if(c.scenario==='site-loss'&&unique(lost)){
   const azs=list(material.topology?.azs)?material.topology.azs:[],dc=h=>azs.find(a=>a?.id===hosts.find(x=>x.id===h)?.azId)?.dcId,site=dc(lost[0]),all=hosts.filter(h=>dc(h.id)===site).map(h=>h.id);
   if(!token(site)||!set(lost,all))add('error','route-site',p,'中心故障须覆盖同一DC全部主机，不能用部分主机代替');
  }
  if(c.additionalTransitionSeconds==null)add('unknown','route-transition',p,'须明确原停顿之外新增的切流耗时；已含停顿不重复填写，在线积压/实际RTO仍须另验');else if(!num(c.additionalTransitionSeconds))add('error','route-transition',p,'新增切流耗时须为非负有限秒数');
  if(streams.size!==groups.length||[...streams.values()].some(s=>!s.ready)){add('unknown','route-source-ready',p,'正常分流/业务总量/SQL模型未齐备，先补源数据，再核对依赖的路由与容量');cases.push({id:c.id,scenario:c.scenario,cnMatched:false,dependencyGroups:[],dependencyStatus:'源数据未齐备，待核对',canRecover:false,rpoRtoStatus:'未评估'});continue;}
  const incoming=new Map(),outgoing=new Map(),routeKeys=new Set();
  if(!list(c.routes)||!c.routes.length)add(c.routes==null?'unknown':'error','route-routes',p,'须明确全量流向，含原有流量留在原池的路径；不能只列新增转移');
  else for(const r of c.routes){if(!fields(r,['streamId','fromPoolId','toPoolId','fraction'],p+'.routes'))continue;const s=streams.get(r.streamId),from=one(pools,'id',r.fromPoolId),to=one(pools,'id',r.toPoolId),f=fraction(r.fraction),rk=JSON.stringify([r.streamId,r.fromPoolId,r.toPoolId]);
   if(!s||!from||!to||!s.pools.some(x=>x.id===from.id)||!s.pools.some(x=>x.id===to.id)||!s.shares.has(from.id)){add('error','route-domain',p,'流向须属于同租户/同联机跑批业务流，不能跨模型借池');continue;}
   if(!s.ready){add('unknown','route-source-ready',p,'正常业务份额/总量/SQL模型尚未齐备，不能生成目标');continue;}
   if(routeKeys.has(rk))add('error','route-duplicate',p,'同一来源到目标的路径重复，不能重复计流');routeKeys.add(rk);
   if(r.fraction==null)add('unknown','route-fraction',p,'路由比例待明确，不能猜测剩余份额');else if(f===null||f===0n)add('error','route-fraction',p,'路由比例须大于0、不超过1且最多6位小数；相对于原业务总量，不是来源流量百分比');
   const alive=Array.isArray(to.memberIds)&&unique(lost)?to.memberIds.filter(id=>{const x=one(components,'id',id);return x&&!lost.includes(x.hostId);}):[];
   if(to.complete!==true)add('unknown','route-pool',p,'目标CN池身份/资源未完整，不能用部分清单当幸存池');else if(!alive.length)add('error','route-no-survivor',p,'目标池没有幸存CN，不能路由至失效中心或空池');
   if(f!=null&&f>0n){const fromKey=JSON.stringify([s.id,from.id]);outgoing.set(fromKey,(outgoing.get(fromKey)||0n)+f);incoming.set(to.id,{stream:s,fraction:(incoming.get(to.id)?.fraction||0n)+f});}
  }
  for(const s of streams.values())for(const [from,share]of s.shares){const sent=outgoing.get(JSON.stringify([s.id,from]))||0n;if(s.ready&&sent!==share)add('error','route-conservation',p,'来源 '+from+' 的路由份额不等于正常份额；禁止丢流、重复或把目标自身原负载漏算');}
  if(!unique(c.requestIds)||!c.requestIds.length)add(c.requestIds==null?'unknown':'error','route-measurements',p,'须引用每个接收池的已测CN请求，不能使用正常能力代替故障实测');
  const selected=unique(c.requestIds)?c.requestIds.map(id=>one(requests,'id',id)):[],selectedPoolIds=selected.map(x=>x?.poolId);
  if(selected.some(x=>!x)||!set(selectedPoolIds,[...incoming.keys()]))add('error','route-measurements',p,'测量请求须恰好一一覆盖所有接收池，不能遗漏或重复使用');
  const selectedPoints=selected.map(q=>one(points,'id',q?.pointId)),runKeys=selectedPoints.map(x=>JSON.stringify([x?.run?.id,x?.run?.start,x?.run?.end])),environmentRun=env.runs.find(x=>x.runKey===runKeys[0]);
  if(!environmentRun?.complete||!runKeys.length||runKeys.some(k=>k!==runKeys[0])||!set(environmentRun.pointIds,selectedPoints.map(x=>x?.id)))add('unknown','route-joint-run',p,'接收池须有同次完整故障环境与精确测量点集合，不能拼接独立运行');
  const proof=c.evidenceIds;
  if(!unique(proof)||!proof.length||proof.some(id=>!one(evidence,'id',id)))add('unknown','route-evidence',p,'须引用明确的切流配置和负载证据，不以路由表填写代替验证');
  else {for(const category of ['network','capacity'])if(!proof.some(id=>one(evidence,'id',id)?.category===category))add('unknown','route-evidence',p,'缺少本情景'+category+'类切流/负载证据');if(proof.some(id=>one(evidence,'id',id)?.result!=='pass'))add('unknown','route-evidence',p,'切流/负载证据尚未声明完成');}
  const dependencyGroups=new Map();for(const x of components.filter(x=>['DN','GTM'].includes(x.type))){const id=JSON.stringify([x.type,x.group]);if(!text(x.group)){add('unknown','route-dependencies',p,'DN/GTM组身份未知，不能评估故障后必要存活条件');continue;}if(!dependencyGroups.has(id))dependencyGroups.set(id,{type:x.type,group:x.group,total:0,survivors:0});const g=dependencyGroups.get(id);g.total++;if(unique(lost)&&!lost.includes(x.hostId))g.survivors++;}
  for(const type of ['DN','GTM'])if(![...dependencyGroups.values()].some(g=>g.type===type))add('unknown','route-dependencies',p,'缺少'+type+'组目录；不假定没有服务依赖');
  if(unique(lost)&&[...dependencyGroups.values()].some(g=>g.survivors===0))add('error','route-dependency-loss',p,'存在无幸存配置的DN/GTM组，当前完整业务接管必要条件不满足');
  const caseRows=[];
  for(const [poolId,load]of incoming){const q=selected.find(q=>q?.poolId===poolId),point=one(points,'id',q?.pointId),record=one(records,'id',point?.profileId),valid=one(usable,'requestId',q?.id),s=load.stream,local=[];
   if(!q||!point||!record||q.caseId!==c.id||point.caseId!==c.id||record.scenario!==c.scenario||!set(q.unavailableHostIds,lost)||!set(record.measurement?.unavailableHostIds,lost)||q.constraints?.sqlModelId!==s.sqlModelId)local.push('测量请求/SQL/情景/失败集合不匹配');
   if(!valid||valid.pointId!==point?.id||valid.poolId!==poolId||!num(valid.safeRate)||valid.safeRate<=0)local.push('既有数量/窗口/SLO审计未提供有效故障池能力，不能按核数或N-1补齐');
   if(unique(proof)&&record&&!proof.some(id=>record.evidenceIds?.includes(id)&&environmentRun?.pointIds?.includes(point.id)&&one(evidence,'id',id)?.category==='capacity'))local.push('路由情景与测量没有共同容量证据');
   const ratio=Number(load.fraction)/1000000,scaled=recovery.scaleRate(s.targetRate,load.fraction),scaledWork=s.window?recovery.scaleRate(s.window.nominalWork,load.fraction):null,targetRate=scaled.value>0?scaled.value:null,work=scaledWork?.value>0?scaledWork.value:null;
   if(!num(targetRate)||targetRate<=0||s.window&&(!num(work)||work<=0))local.push('目标计算溢出/下溢或无有效负载，不提供缩小为0的目标');
   let window=null;
   if(s.window&&valid&&num(c.additionalTransitionSeconds)){
    const reference={...s.window,nominalWork:work,pauseSeconds:s.window.pauseSeconds+c.additionalTransitionSeconds},u=envelope.UNITS[s.unit],attempt=point?.retryAccounting==='attempt-rate';
    window=envelope.windowAudit({basis:'total',seconds:reference.totalSeconds,pauseSeconds:reference.pauseSeconds,work,workUnit:u?.work??null,retryBasis:attempt?'inflate-work':'already-in-rate',retryRatio:attempt?reference.retryRatio:0},reference,point,record.rate.unit,valid.safeRate,s.unit);local.push(...window.issues.map(x=>x.message));
   }else if(!s.window&&valid&&recovery.atLeast(valid.safeRate,scaled.exact)!==true)local.push('故障实测安全速率不足以承担含原有流量的目标');
   const before=[...header,...issues.slice(start)],knownBad=before.some(x=>x.severity==='error'),unknown=before.some(x=>x.severity==='unknown'),matched=!knownBad&&!unknown&&!local.length;
   const insufficient=window?.issues?.some(x=>x.severity==='error')||valid&&!s.window&&recovery.atLeast(valid.safeRate,scaled.exact)!==true;
   const row={caseId:c.id,streamId:s.id,poolId,scenario:c.scenario,routedFraction:ratio,targetRate,targetRateExact:scaled.exact,numWork:work,pointId:point?.id??null,matched,status:matched?'CN声明必要条件满足，接管未评估':knownBad||insufficient?'必要条件不足':'未评估/待补证据',safeRate:matched?valid.safeRate:null,unit:matched?record.rate.unit:null,window:matched?window:null,detail:[...before.map(x=>x.message),...local,'目标=一份业务总量×接收份额；不相加每AZ完整目标。在线仅稳态速率，切流积压/恢复时限、DN/GTM联合瓶颈、选主/仲裁/RPO/RTO仍未验证。'].join('；'),canDeploy:false,canRecover:false};rows.push(row);caseRows.push(row);
  }
  const extra=recovery.auditCase(c,context,material,caseRows,dnMatches);issues.push(...extra.issues);
  const jointReport=joint.audit(c.jointServices,c,context,material,caseRows,validatedRates);issues.push(...jointReport.issues);
  const batchReport=lifecycle.auditBatch(c,context,material,caseRows);issues.push(...batchReport.issues);
  const resourceReport=resources.audit(c,context,material,jointReport);issues.push(...resourceReport.issues,...(resourceReport.replicaReport?.issues||[]),...(resourceReport.networkReport?.issues||[]),...(resourceReport.storageReport?.issues||[]),...(resourceReport.networkMappingReport?.issues||[]),...(resourceReport.fieldCollectionReport?.issues||[]),...(resourceReport.sharedLinkReport?.issues||[]),...(resourceReport.sharedQueueReport?.issues||[]),...(resourceReport.shortPeakReport?.issues||[]),...(resourceReport.replicationBacklogReport?.issues||[]),...(resourceReport.bottleneckReport?.issues||[]),...(resourceReport.controlledComparisonReport?.issues||[]));
  const transactionReport=transactions?transactions.audit(c,context,material):null;
  if(transactionReport)issues.push(...transactionReport.issues);
  else add('unknown','tx-ledger-module',p,'逐GTID对账模块未加载');
  cases.push({...extra,jointReport,batchReport,resourceReport,transactionReport,unavailableHostIds:unique(lost)?[...lost]:[],id:c.id,scenario:c.scenario,cnMatched:caseRows.length>0&&caseRows.every(r=>r.matched),dependencyGroups:[...dependencyGroups.values()],dependencyStatus:'仅必要幸存配置计数，服务角色/仲裁/容量未评估',canRecover:false,rpoRtoStatus:'未评估'});
 }
 if(!input.cases.length)add('unknown','route-cases','failover.cases','尚未列出故障路由情景及相应测量，不生成默认接管方案');
 add('unknown','route-production-boundary','failover','仅当前逻辑设计的业务守恒、CN声明容量与DN/GTM必要幸存配置；完整故障覆盖、真实切流/HA/积压恢复及生产准入未验证');
 return finish();
}
const api={SCHEMA,LIMITS,fraction,template,recoveryTemplate:(context,material)=>{if(!recovery)throw Error('追赶/服务模块未加载');return collection.templateCases(context,resources.templateCases(context,lifecycle.templateCases(context,joint.templateCases(context,recovery.templateCases(context,material)))));},evaluate};root.GoldenDBCnFailoverRouting=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
