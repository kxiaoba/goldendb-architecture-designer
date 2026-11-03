/* Exact, declared current-design DN applicability. Never a production certificate or solver. */
(function(root){'use strict';
const inventoryApi=root.GoldenDBInventoryCapacity||(typeof module==='object'&&module.exports?require('./inventory-capacity.js'):null);
const profiles=root.GoldenDBCapacityProfiles||(typeof module==='object'&&module.exports?require('./capacity-profiles.js'):null),localApi=root.GoldenDBDnLocalWorkload||(typeof module==='object'&&module.exports?require('./dn-local-workload.js'):null);
const SCHEMA='goldendb-dn-matching-v1',FACTS=['cpuModel','numa','virtualization','osBuild','storageStack','networkStack','dbParameters','cohostWorkload'],object=x=>!!x&&typeof x==='object'&&!Array.isArray(x),text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2048,token=x=>text(x)&&x.length<=160,dense=x=>Array.isArray(x)&&Object.keys(x).length===x.length&&Object.keys(x).every((k,i)=>k===String(i)),number=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
function canonical(x){if(x===null||typeof x==='string'||typeof x==='boolean')return JSON.stringify(x);if(number(x)||typeof x==='number'&&Number.isFinite(x))return JSON.stringify(x);if(dense(x))return '['+x.map(canonical).join(',')+']';if(object(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';throw Error('invalid finite JSON');}
const copy=x=>JSON.parse(canonical(x)),near=(a,b)=>number(a)&&number(b)&&Math.abs(a-b)<=Math.max(Math.abs(b)*1e-9,Number.EPSILON*16*Math.max(Math.abs(a),Math.abs(b)));
function binding(context,material){return {entry:context?.entry??null,design:{id:material?.design?.id??null,revision:material?.design?.revision??null,environmentId:material?.design?.environmentId??null,productId:material?.design?.productId??null,targetVersion:material?.design?.targetVersion??null},snapshot:context?.snapshot??null,performanceInstances:context?.performanceInstances??null};}
function template(context,material){
 const tenants=Array.isArray(context?.snapshot?.tenantPlans)?context.snapshot.tenantPlans.filter(t=>t?.dnLocalWorkload):[],components=Array.isArray(context?.components)?context.components:[],used=new Set(),requests=[];
 for(const t of tenants)for(let group=1;group<=t.shardCount&&group<=5000;group++){
  const primary=components.filter(c=>c.type==='DN'&&c.tenantId===t.tenantId&&c.group===t.tenantId+'-DN-G'+group&&c.role==='M');
  if(primary.length===1)used.add(primary[0].hostId);
  requests.push({id:t.tenantId+'-G'+group+'-normal',tenantId:t.tenantId,group,instanceId:primary.length===1?primary[0].id:null,profileId:null,scenario:'normal',serviceRole:'primary',unavailableHostIds:[],constraints:{dataValue:Array.isArray(t.dnGroupDataTb)?t.dnGroupDataTb[group-1]??null:null,dataUnit:'TB',concurrency:null,maxP99Ms:null,maxErrorRatio:null,minDurationSeconds:null}});
 }
 const records=(Array.isArray(material?.capacityProfiles?.records)?material.capacityProfiles.records:[]).filter(r=>r?.component==='dn').map(r=>{const c=components.find(c=>c.id===r.measurement?.instanceId);if(c)used.add(c.hostId);return {profileId:r.id,partitionModelId:null,serviceRole:null};});
 return {schema:SCHEMA,binding:copy(binding(context,material)),hosts:[...used].map(hostId=>({hostId,inventory:copy((Array.isArray(material?.infrastructure?.hosts)?material.infrastructure.hosts:[]).find(h=>h?.id===hostId)??null),facts:Object.fromEntries(FACTS.map(k=>[k,null])),evidenceIds:[]})),records,requests};
}
function evaluate(input,context,material,support){
 const issues=[],rows=[],matches=[],add=(severity,code,path,message)=>issues.push({severity,code,path,message});
 const finish=()=>({schema:SCHEMA,status:issues.some(i=>i.severity==='error')?'阻断':'未评估',issues,rows,matches:issues.some(i=>i.severity==='error')?[]:matches,authenticated:false,appliedToSizing:false,canDeploy:false});
 if(input==null)return finish();
 const fields=(x,keys,p)=>{if(x==null){add('unknown','match-missing',p,'缺少对象');return false;}if(!object(x)){add('error','match-type',p,'须为对象');return false;}for(const k of Object.keys(x))if(!keys.includes(k))add('error','match-field',p+'.'+k,'未知字段，不接受自填verified/approved或能力值');return true;};
 const need=(v,p)=>{if(v==null||v===''){add('unknown','match-missing',p,'缺少明确值');return false;}if(!text(v)){add('error','match-text',p,'文本类型或长度无效');return false;}return true;};
 const list=(x,p,max)=>{if(!dense(x)||x.length>max){add('error','match-list',p,'清单不完整、类型无效或超出交互预算');return false;}return true;};
 const numeric=(v,p,{positive=false,integer=false,max=Number.MAX_VALUE}={})=>{if(v==null){add('unknown','match-number',p,'缺少数值约束');return false;}if(!number(v)||(positive&&v<=0)||(integer&&!Number.isSafeInteger(v))||v>max){add('error','match-number',p,'数值类型或范围无效');return false;}return true;};
 try{if(new TextEncoder().encode(canonical(input)).length>4*1024*1024)throw Error('size');canonical(binding(context,material));}catch{add('error','match-json','$','须为不超过4MiB的完整有限JSON，当前绑定也须有效');return finish();}
 if(!fields(input,['schema','binding','hosts','records','requests'],'$'))return finish();
 if(input.schema!==SCHEMA)add('error','match-schema','$','匹配格式版本不支持');
 if(input.binding==null)add('unknown','match-binding','binding','缺少当前设计绑定');else if(canonical(input.binding)!==canonical(binding(context,material)))add('error','match-binding','binding','设计/版本/环境/负载/实例资源已改变，须重新评估匹配');
 const headerIssues=issues.length;
 if(!profiles||!localApi||!inventoryApi){add('unknown','match-module','$','匹配依赖模块未加载');return finish();}
 if(!list(input.hosts,'hosts',5000)||!list(input.records,'records',100)||!list(input.requests,'requests',2000))return finish();
 const tenants=Array.isArray(context?.snapshot?.tenantPlans)?context.snapshot.tenantPlans.filter(t=>t?.dnLocalWorkload):[];
 if(tenants.some(t=>!token(t.tenantId)||!Number.isSafeInteger(t.shardCount)||t.shardCount<1||t.shardCount>5000)){add('unknown','match-budget','$','租户身份/Group规模不在当前适配预算，不能部分覆盖当全集');return finish();}
 if(!tenants.length)add('unknown','match-context','$','当前入口没有DN本地工作量，不能从数量或旧TPS生成匹配');
 const components=Array.isArray(context?.components)?context.components:[],resources=Array.isArray(context?.performanceInstances)?context.performanceInstances:[],inventory=Array.isArray(material?.infrastructure?.hosts)?material.infrastructure.hosts:[],evidence=Array.isArray(material?.evidence)?material.evidence:[];
 if(components.length>20000||resources.length>20000){add('unknown','match-budget','$','当前实例目录超过匹配交互预算');return finish();}
 const profileReport=profiles.evaluate(material?.capacityProfiles,context,material,support),rawRecords=Array.isArray(material?.capacityProfiles?.records)?material.capacityProfiles.records:[],rates=new Map(profileReport.rates.map(r=>[r.id,r]));
 const indexes=new WeakMap();const unique=(list,key,id)=>{let keys=indexes.get(list);if(!keys){keys=new Map();indexes.set(list,keys);}if(!keys.has(key)){const map=new Map();for(const item of list){const id=item?.[key];map.set(id,map.has(id)?null:item);}keys.set(key,map);}return keys.get(key).get(id)??null;};
 const byHost=new Map();for(const c of components){if(!byHost.has(c.hostId))byHost.set(c.hostId,[]);byHost.get(c.hostId).push(c);}
 const hostMap=new Map(),recordMap=new Map(),ids=new Set(),selections=new Set(),normalCovered=new Set(),footprints=new Map();
 for(const h of input.hosts){const p='host '+(token(h?.hostId)?h.hostId:'?'),start=issues.length;if(h==null){add('error','match-type',p,'宿主机清单不能包含null对象');continue;}if(!fields(h,['hostId','inventory','facts','evidenceIds'],p))continue;
  if(!token(h.hostId)||hostMap.has(h.hostId)){add('error','match-host-id',p,'宿主机ID无效或重复');continue;}
  const actual=unique(inventory,'id',h.hostId);if(!actual)add('error','match-host-reference',p,'当前库存不存在唯一宿主机');else if(h.inventory==null)add('unknown','match-host-inventory',p,'缺少绑定的实际库存');else if(canonical(h.inventory)!==canonical(actual))add('error','match-host-inventory',p,'平台声明绑定的库存已不符');
  if(fields(h.facts,FACTS,p+'.facts'))for(const k of FACTS)need(h.facts[k],p+'.'+k);
  if(list(h.evidenceIds,p+'.evidenceIds',20)){
   if(!h.evidenceIds.length)add('unknown','match-host-evidence',p,'平台声明缺少inventory类别证据');
   if(new Set(h.evidenceIds).size!==h.evidenceIds.length)add('error','match-host-evidence',p,'平台证据引用重复');
   for(const id of h.evidenceIds){const e=unique(evidence,'id',id);if(!token(id)||!e||e.category!=='inventory'||e.targetVersion!==material?.design?.targetVersion)add('error','match-host-evidence',p,'平台证据不存在、不唯一、类别或版本不符');else if(['fail','unsupported'].includes(e.result))add('error','match-host-evidence',p,'平台证据有失败/不支持结论');else if(e.result!=='pass')add('unknown','match-host-evidence',p,'平台证据结果未知');}
  }
  const local=issues.slice(start);hostMap.set(h.hostId,{h,actual,ready:!local.length});
 }
 for(const r of input.records){const p='record '+(token(r?.profileId)?r.profileId:'?');if(r==null){add('error','match-type',p,'记录清单不能包含null对象');continue;}if(!fields(r,['profileId','partitionModelId','serviceRole'],p))continue;if(!token(r.profileId)||recordMap.has(r.profileId)){add('error','match-record-id',p,'记录ID无效或重复');continue;}recordMap.set(r.profileId,r);need(r.partitionModelId,p+'.partitionModelId');if(r.serviceRole==null)add('unknown','match-role',p,'缺少测量服务角色');else if(!['primary','promoted-primary'].includes(r.serviceRole))add('error','match-role',p,'仅接受主服务或显式假设提升主服务');if(!unique(rawRecords,'id',r.profileId))add('error','match-record-reference',p,'压测记录不存在或不唯一');}
 function resource(component){const v=unique(resources,'instanceId',component?.id);return v&&v.known===true&&v.diskKnown===true&&Number.isSafeInteger(v.cpuPhysicalCores)&&v.cpuPhysicalCores>0&&number(v.memoryGb)&&v.memoryGb>0&&number(v.diskTb)?v:null;}
 function footprint(hostId){if(footprints.has(hostId))return footprints.get(hostId);const cs=byHost.get(hostId)||[];const shape=[];for(const c of cs){const r=resource(c);if(!r){footprints.set(hostId,null);return null;}shape.push({type:c.type,role:c.type==='DN'?(c.role==='M'?'M':'S'):c.type,cpuPhysicalCores:r.cpuPhysicalCores,memoryGb:r.memoryGb,diskTb:r.diskTb});}const value=cs.length?shape.map(canonical).sort().join('|'):null;footprints.set(hostId,value);return value;}
 const demands=inventory.map(h=>{const cs=byHost.get(h.id)||[],rs=cs.map(resource),complete=rs.length>0&&rs.every(Boolean);return {id:h.id,cpuPhysicalCores:complete?rs.reduce((n,r)=>n+r.cpuPhysicalCores,0):null,memoryValue:complete?rs.reduce((n,r)=>n+r.memoryGb,0):null,diskValue:complete?rs.reduce((n,r)=>n+r.diskTb,0):null,diskKnown:complete};});
 const budgetRows=inventoryApi.evaluate(inventory,{demands},{cpu:'physicalCores',memory:'GB',disk:'TB',source:'当前逐实例原生物理核/GB/TB账本，不转换未知字段'}).rows;
 for(const request of input.requests){const start=issues.length,p='request '+(token(request?.id)?request.id:'?');let safeRate=null,target=null,hotFloor=null;
  if(request==null){add('error','match-type',p,'请求清单不能包含null对象');continue;}
  if(!fields(request,['id','tenantId','group','instanceId','profileId','scenario','serviceRole','unavailableHostIds','constraints'],p))continue;
  if(!token(request.id)||ids.has(request.id))add('error','match-request-id',p,'请求ID无效或重复');ids.add(request.id);
  const t=unique(tenants,'tenantId',request.tenantId),g=request.group;
  if(!t||!Number.isSafeInteger(g)||g<1||g>t.shardCount){add('error','match-group',p,'当前本地模型不存在该唯一租户/Group');continue;}
  const derived=localApi.evaluate(t.dnLocalWorkload.declaration,{groupCount:t.shardCount,businessDbTps:t.plannedTxnTps});
  if(!derived.loads||canonical(derived.loads)!==canonical(t.dnLocalWorkload.loads)||derived.unit!==t.dnLocalWorkload.unit)add('error','match-local-integrity',p,'本地声明与当前归一结果不一致');else{target=derived.loads[g-1];hotFloor=derived.declaration.hotKeyAssessment==='listed'?Math.max(0,...derived.declaration.hotKeys.filter(h=>h.group===g).map(h=>h.rate)):null;}
  const c=unique(components,'id',request.instanceId);if(!c||c.type!=='DN'||c.tenantId!==t.tenantId||c.group!==t.tenantId+'-DN-G'+g)add('error','match-target',p,'目标实例不是当前租户/Group的唯一DN');
  if(!['normal','host-loss','site-loss'].includes(request.scenario))add('error','match-scenario',p,'当前匹配仅支持明确正常/单机/中心场景，城市域仍未建模');
  const lost=request.unavailableHostIds;
  if(list(lost,p+'.unavailableHostIds',5000)){
   if(lost.some(h=>!token(h)||!unique(inventory,'id',h))||new Set(lost).size!==lost.length)add('error','match-loss',p,'失效主机不存在、不唯一或重复');
   if(request.scenario==='normal'&&lost.length||request.scenario==='host-loss'&&lost.length!==1||request.scenario==='site-loss'&&!lost.length)add('error','match-loss',p,'失效清单与场景矛盾');
   if(c&&lost.includes(c.hostId))add('error','match-target-lost',p,'目标实例位于声明失效主机');
   if(lost.every(token)){const key=canonical([t.tenantId,g,request.scenario,[...lost].sort()]);if(selections.has(key))add('error','match-ambiguous',p,'同Group同故障集合有多个选择，不能隐式择优');selections.add(key);}
  }
  const service=request.serviceRole;
  if(!['primary','promoted-primary'].includes(service)||request.scenario==='normal'&&service!=='primary'||request.scenario!=='normal'&&service!=='promoted-primary'||c&&(service==='primary'&&c.role!=='M'||service==='promoted-primary'&&c.role==='M'))add('error','match-service-role',p,'服务角色与场景/当前角色不符；故障提升仅为显式假设，不模拟选主');
  const selected=unique(rawRecords,'id',request.profileId),meta=recordMap.get(request.profileId);
  if(request.profileId==null)add('unknown','match-selection',p,'请选择明确DN压测记录ID，不自动选首项或最大值');else if(!selected||!meta)add('error','match-selection',p,'选择记录或适用性元数据不存在/不唯一');
  if(selected){
   if(selected.component!=='dn'||selected.scope!=='single-instance')add('error','match-measurement-scope',p,'不能将CN/整体配置能力当成单DN能力');
   const measured=unique(components,'id',selected.measurement?.instanceId),a=measured&&hostMap.get(measured.hostId),b=c&&hostMap.get(c.hostId),ar=measured&&resource(measured),br=c&&resource(c);
   if(!measured||measured.type!=='DN')add('error','match-source-instance',p,'测量DN实例不在当前唯一目录');
   if(!a?.ready||!b?.ready)add('unknown','match-platform',p,'测量或目标平台/库存/证据缺项');
   else {const ai=copy(a.actual),bi=copy(b.actual);delete ai.id;delete bi.id;if(canonical(ai)!==canonical(bi)||canonical(a.h.facts)!==canonical(b.h.facts))add('error','match-platform',p,'CPU/NUMA/虚拟化/OS/存储/网络/参数或混跑平台声明不一致，不跨平台外推');}
   for(const hostId of new Set([measured?.hostId,c?.hostId].filter(Boolean))){const budget=unique(budgetRows,'hostId',hostId);if(budget?.status==='阻断')add('error','match-host-budget',p,'测量或目标宿主机当前已知资源预算不足，不能用匹配掩盖不可部署');else if(budget?.status!=='必要容量通过')add('unknown','match-host-budget',p,'测量或目标宿主机资源预算未评估');}
   if(!ar||!br)add('unknown','match-resource',p,'缺少完整单实例资源/数据需求，不能按平均主机额度替代');
   else if(canonical([ar.cpuPhysicalCores,ar.memoryGb,ar.diskTb])!==canonical([br.cpuPhysicalCores,br.memoryGb,br.diskTb]))add('error','match-resource',p,'实例CPU/内存/数据规格不同，禁止按核数线性外推');
   const fa=measured&&footprint(measured.hostId),fb=c&&footprint(c.hostId);if(fa==null||fb==null)add('unknown','match-cohosting',p,'宿主机完整实例组合/配额未评估');else if(fa!==fb)add('error','match-cohosting',p,'宿主机组件/主从/资源组合不同，不能忽略共宿影响');
   if(selected.rate?.unit!==derived.unit)add('error','match-unit',p,'本地事务/SQL/自定义单位与压测不一致；不回填旧TPS或隐式转换');
   if(!text(selected.workload?.sqlModelId)||!text(meta?.partitionModelId))add('unknown','match-model',p,'缺少SQL或分片键/映射版本');else if(selected.workload.sqlModelId!==derived.sqlModelId||meta.partitionModelId!==derived.partitionModelId)add('error','match-model',p,'SQL或分片键/映射版本不一致');
   if(!text(meta?.serviceRole))add('unknown','match-source-role',p,'缺少测量服务角色');else if(measured&&(meta.serviceRole==='primary'&&measured.role!=='M'||meta.serviceRole==='promoted-primary'&&measured.role==='M'))add('error','match-source-role',p,'测量服务角色与当前实例角色不符');
   if(meta?.serviceRole!=null&&meta.serviceRole!==service||selected.scenario!==request.scenario||!dense(selected.measurement?.unavailableHostIds)||!selected.measurement.unavailableHostIds.every(token)||!dense(lost)||!lost.every(token)||canonical([...selected.measurement.unavailableHostIds].sort())!==canonical([...lost].sort()))add('error','match-failure-scope',p,'服务角色或故障集合不匹配；正常压测不能替代故障容量');
   const q=request.constraints;
   if(fields(q,['dataValue','dataUnit','concurrency','maxP99Ms','maxErrorRatio','minDurationSeconds'],p+'.constraints')){
    const dataOk=numeric(q.dataValue,p+'.dataValue'),concurrency=numeric(q.concurrency,p+'.concurrency',{positive:true,integer:true}),p99=numeric(q.maxP99Ms,p+'.maxP99Ms',{positive:true}),errors=numeric(q.maxErrorRatio,p+'.maxErrorRatio',{max:1}),duration=numeric(q.minDurationSeconds,p+'.minDurationSeconds',{positive:true});
    if(q.dataUnit!=='TB')add('error','match-data-unit',p,'当前业务模型原生TB；本匹配不隐式转换TiB/GB等数据口径');
    if(!Array.isArray(t.dnGroupDataTb))add('unknown','match-group-data',p,'缺少逐Group规划数据；不拿均匀容量假设当匹配数据');
    else if(dataOk&&(!near(q.dataValue,t.dnGroupDataTb[g-1])||!near(q.dataValue,selected.workload?.dataValue)||q.dataUnit!==selected.workload?.dataUnit))add('error','match-data',p,'目标/实际Group/压测数据规模或单位不一致，不假定数据越小一定更快');
    if(dataOk&&br&&q.dataUnit==='TB'&&!near(q.dataValue,br.diskTb))add('error','match-data-ledger',p,'目标数据与当前实例逐Group数据账本不一致');
    if(ar&&selected.workload?.dataUnit==='TB'&&number(selected.workload.dataValue)&&!near(selected.workload.dataValue,ar.diskTb))add('error','match-data-ledger',p,'压测数据与测量实例逐Group数据账本不一致');
    if(concurrency&&q.concurrency!==selected.workload?.concurrency)add('error','match-concurrency',p,'并发不在同一实测点，不假设单调性');
    if(p99&&number(selected.observed?.p99Ms)&&selected.observed.p99Ms>q.maxP99Ms)add('error','match-latency',p,'实测P99未达到所声明目标');
    if(errors&&number(selected.observed?.errorRatio)&&selected.observed.errorRatio>q.maxErrorRatio)add('error','match-errors',p,'实测错误率未达到所声明目标');
    if(duration&&number(selected.workload?.durationSeconds)&&selected.workload.durationSeconds<q.minDurationSeconds)add('error','match-duration',p,'实测持续时间短于目标');
   }
   const rate=rates.get(request.profileId);if(profileReport.status!=='声明档案完整待核验'||!rate)add('unknown','match-profile',p,'整份压测档案/支持声明存在缺口或阻断，不使用局部通过值');else{safeRate=rate.safeRate;if(number(target)&&safeRate<target)add('error','match-throughput',p,'同口径声明安全吞吐不足；增加副本或Group不能自动稀释当前目标');}
  }else if(fields(request.constraints,['dataValue','dataUnit','concurrency','maxP99Ms','maxErrorRatio','minDurationSeconds'],p+'.constraints')){const q=request.constraints;numeric(q.dataValue,p+'.dataValue');numeric(q.concurrency,p+'.concurrency',{positive:true,integer:true});numeric(q.maxP99Ms,p+'.maxP99Ms',{positive:true});numeric(q.maxErrorRatio,p+'.maxErrorRatio',{max:1});numeric(q.minDurationSeconds,p+'.minDurationSeconds',{positive:true});if(q.dataUnit!=='TB')add('error','match-data-unit',p,'当前业务模型原生TB，不隐式换算');}
  const local=issues.slice(start),headerBad=headerIssues>0,complete=!headerBad&&!local.length;
  if(complete){matches.push({requestId:request.id,profileId:request.profileId,tenantId:t.tenantId,group:g,scenario:request.scenario,target,safeRate,hotKeyFloor:hotFloor,unit:derived.unit,authenticated:false,appliedToSizing:false});if(request.scenario==='normal')normalCovered.add(t.tenantId+'/'+g);}
  rows.push({category:'dn-capacity-match',label:'DN候选匹配 / '+(token(request.id)?request.id:'?'),status:local.some(i=>i.severity==='error')?'不适用/必要条件不足':complete?'声明必要条件满足，未认证':'未评估',detail:`${t.tenantId}/G${g}；${request.scenario==='normal'?'正常':'故障假设'}；${complete?'目标 '+target+' / 声明安全能力 '+safeRate+' '+derived.unit:'未提供可用匹配结论'}；单键逻辑下界 ${hotFloor??'未列出/未评估'}；不叠加副本吞吐、不按核数外推；来源/联合瓶颈/选主/RPO/RTO仍未验证`,safeRate:complete?safeRate:null,authenticated:false,appliedToSizing:false});
 }
 let required=0;for(const t of tenants)for(let g=1;g<=t.shardCount&&g<=5000;g++){required++;if(!normalCovered.has(t.tenantId+'/'+g))add('unknown','match-coverage',t.tenantId+'/G'+g,'缺少该Group正常场景的明确有效选择');}
 add('unknown','match-production-boundary','$','声明匹配仅为当前设计必要条件；并未认证证据、联合容量、完整故障覆盖或生产准入');
 return {...finish(),coverage:{normalMatched:normalCovered.size,normalRequired:required}};
}
const api={SCHEMA,FACTS,canonical,binding,template,evaluate};root.GoldenDBDnMatching=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
