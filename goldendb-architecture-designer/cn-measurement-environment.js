/* Declarative run inventory and concurrent-load coverage; never evidence authentication. */
(function(root){'use strict';
const profiles=root.GoldenDBCapacityProfiles||(typeof module==='object'&&module.exports?require('./capacity-profiles.js'):null),json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
const LIMITS=Object.freeze({runs:100,states:50000,bytes:4*1024*1024}),obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x),text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2048,token=x=>text(x)&&x.length<=160,list=x=>Array.isArray(x)&&Object.keys(x).length===x.length,unique=x=>list(x)&&x.every(token)&&new Set(x).size===x.length,one=(xs,k,id)=>{const hit=xs.filter(x=>x&&x[k]===id);return hit.length===1?hit[0]:null;},same=(a,b)=>json.canonical(a)===json.canonical(b),set=(a,b)=>unique(a)&&unique(b)&&a.length===b.length&&a.every(x=>b.includes(x)),key=r=>JSON.stringify([r?.id,r?.start,r?.end]);
function configuration(context,material){return {capacity:profiles.configuration(context,material),resources:context?.performanceInstances??null,productId:material?.design?.productId??null,targetVersion:material?.design?.targetVersion??null};}
function template(context,material){const runs=new Map();for(const p of material?.cnEnvelope?.points||[])if(obj(p?.run)&&!runs.has(key(p.run)))runs.set(key(p.run),{run:{...p.run},configuration:JSON.parse(json.canonical(configuration(context,material))),keptInstanceIds:(context?.components||[]).map(c=>c.id),activePointIds:null,idleCnIds:null,unavailableHostIds:null,backgroundLoads:null,evidenceIds:[]});return [...runs.values()];}
function instant(s){if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s))return NaN;const n=Date.parse(s);return Number.isFinite(n)&&new Date(n).toISOString()===(s.length===20?s.slice(0,-1)+'.000Z':s)?n:NaN;}
function evaluate(input,context,material,now=new Date().toISOString()){
 const issues=[],runs=[],add=(severity,code,path,message)=>issues.push({severity,code,path,message});
 const finish=()=>({status:issues.some(x=>x.severity==='error')?'阻断':runs.length&&runs.every(x=>x.complete)?'声明运行环境完整，未认证':'未评估',issues,runs,authenticated:false,canDeploy:false});
 if(input==null||list(input)&&!input.length){add('unknown','cn-env-missing','environmentRuns','缺少测量环境清单：补充活动/空闲CN、保留实例、失败主机、后台任务及共同测量证据；不默认无后台负载。');return finish();}
 if(!profiles||!json){add('unknown','cn-env-module','environmentRuns','测量环境检查依赖未加载');return finish();}
 const points=material?.cnEnvelope?.points,records=material?.capacityProfiles?.records,components=context?.components,hosts=material?.topology?.hosts,evidence=material?.evidence;
 try{if(!list(input)||input.length>LIMITS.runs||new TextEncoder().encode(json.canonical(input)).length>LIMITS.bytes||input.reduce((n,r)=>n+(r?.keptInstanceIds?.length||0)+(r?.idleCnIds?.length||0),0)>LIMITS.states)throw Error('budget');json.canonical(configuration(context,material));}catch{add('error','cn-env-json','environmentRuns','须为有限完整JSON且不超过100轮、50000状态项或4MiB交互预算；不接受部分结果。');return finish();}
 if(![points,records,components,hosts,evidence].every(list)||!components.length||!unique(components.map(c=>c?.id))||!unique(hosts.map(h=>h?.id))){add('unknown','cn-env-context','environmentRuns','当前实例、主机或能力目录缺失/不唯一；先补齐设计和材料。');return finish();}
 const kept=components.map(c=>c.id),cn=components.filter(c=>c.type==='CN'),seen=new Set();
 const fields=(x,allowed,p)=>{if(!obj(x)){add('error','cn-env-type',p,'须为对象');return false;}for(const k of Object.keys(x))if(!allowed.includes(k))add('error','cn-env-field',p+'.'+k,'未知字段，不能手填已通过或认证状态');return true;};
 for(const m of input){const start=issues.length,p='environmentRuns['+runs.length+']';
  if(!fields(m,['run','configuration','keptInstanceIds','activePointIds','idleCnIds','unavailableHostIds','backgroundLoads','evidenceIds'],p))continue;
  if(!fields(m.run,['id','start','end'],p+'.run')||!['id','start','end'].every(k=>text(m.run?.[k])))add('error','cn-env-run',p,'测量起止与运行ID须完整，不能仅凭名称认定同次测量');
  const a=instant(m.run?.start),z=instant(m.run?.end),current=instant(now);if(![a,z,current].every(Number.isFinite)||z<=a||z>current)add('error','cn-env-time',p,'测量区间须为真实UTC日期、正长度且不晚于检查时间');
  const runKey=key(m.run),group=points.filter(x=>key(x?.run)===runKey);
  if(seen.has(runKey)||!group.length)add('error','cn-env-run',p,'运行重复或没有精确匹配起止/ID的测量点');seen.add(runKey);
  if(m.configuration==null)add('unknown','cn-env-configuration',p,'缺少测量时配置快照，不把当前模板当实际采集结果');
  else if(!same(m.configuration,configuration(context,material)))add('error','cn-env-configuration',p,'测量配置与当前产品/版本/布局/资源/库存/网络不一致，不能改绑定借用能力');
  if(m.keptInstanceIds==null)add('unknown','cn-env-kept',p,'须列出测量时保留配置的全部实例，不能按活动CN减少库存');
  else if(!set(m.keptInstanceIds,kept))add('error','cn-env-kept',p,'保留实例必须与当前全部CN/DN/GTM/管理实例精确一致');
  const active=m.activePointIds,idle=m.idleCnIds,lost=m.unavailableHostIds;
  for(const [v,k]of [[active,'activePointIds'],[idle,'idleCnIds'],[lost,'unavailableHostIds']])if(v==null)add('unknown','cn-env-state',p+'.'+k,'须显式填写状态清单，空清单表示明确声明无此类对象');else if(!unique(v))add('error','cn-env-state',p+'.'+k,'清单须为不重复的实例/测量点/主机ID');
  const selected=unique(active)?active.map(id=>one(points,'id',id)):[],activeIds=[],poolIds=new Set();
  if(unique(active)){
   if(!active.length||!set(active,group.map(x=>x.id)))add('error','cn-env-active',p,'活动点必须精确覆盖同次起止/ID的所有测量点，不能省略同时运行的池');
   for(const point of selected){if(!point||key(point.run)!==runKey||!unique(point.activeCnIds)){add('error','cn-env-active',p,'活动点不存在、运行不符或实例清单非法');continue;}
    const record=one(records,'id',point.profileId);
    if(!record||!set(record.measurement?.unavailableHostIds,lost))add('error','cn-env-loss',p,'同次测量点的失败主机集合必须一致');
    if(poolIds.has(point.poolId))add('error','cn-env-pool',p,'同次运行不能同时使用同池两个数量点');poolIds.add(point.poolId);
    if(group.some(x=>x.caseId!==point.caseId||x.platformModelId!==point.platformModelId||x.sharedModelId!==point.sharedModelId))add('error','cn-env-model',p,'同次运行的情景/平台/共享模型相互矛盾');
    activeIds.push(...point.activeCnIds);
   }
   if(!unique(activeIds)||activeIds.some(id=>!cn.some(c=>c.id===id)))add('error','cn-env-active',p,'活动CN重复或不属于当前CN实例目录');
  }
  if(unique(lost)&&lost.some(id=>!hosts.some(h=>h.id===id)))add('error','cn-env-loss',p,'失效主机不属于当前配置');
  if(unique(active)&&unique(idle)&&unique(lost)){
   const alive=cn.filter(c=>!lost.includes(c.hostId)).map(c=>c.id);
   if(!set([...activeIds,...idle],alive)||idle.some(id=>activeIds.includes(id)))add('error','cn-env-partition',p,'所有存活CN须且只能声明为测量活动或空闲；失效CN不能出现在两类中');
  }
  const proof=m.evidenceIds;
  if(proof==null||list(proof)&&!proof.length)add('unknown','cn-env-evidence',p,'缺少测量配置/共同运行证据引用');
  else if(!unique(proof)||proof.some(id=>!one(evidence,'id',id)))add('error','cn-env-evidence',p,'测量环境证据引用不存在、不唯一或重复');
  else {
   if(!proof.some(id=>one(evidence,'id',id)?.category==='inventory'))add('unknown','cn-env-inventory-proof',p,'须引用测量配置/保留实例的库存类证据，不能只写运行名称');
   const shared=selected.map(x=>one(records,'id',x?.profileId)?.evidenceIds||[]);
   if(!proof.some(id=>one(evidence,'id',id)?.category==='capacity'&&shared.length&&shared.every(ids=>ids.includes(id))))add('unknown','cn-env-joint-proof',p,'同次运行各测量点须共同引用至少一项容量证据，并在环境证据中列明');
   if(proof.some(id=>one(evidence,'id',id)?.result!=='pass'))add('unknown','cn-env-evidence-result',p,'引用的测量环境证据尚未声明完成，不能使用环境正向结论');
  }
  if(m.backgroundLoads==null)add('unknown','cn-env-background',p,'须明确后台任务清单；无其他负载也要显式空清单，不能默认没有备份/CDC/维护');
  else if(!list(m.backgroundLoads)||m.backgroundLoads.length>100)add('error','cn-env-background',p,'后台任务须为不超过100条完整清单');
  else {const names=new Set();for(const load of m.backgroundLoads){if(!fields(load,['id','modelId','targetInstanceIds','evidenceIds'],p+'.backgroundLoads'))continue;
   if(!token(load.id)||names.has(load.id)||!text(load.modelId))add('error','cn-env-background',p,'后台负载ID须唯一且有可核对工作模型');names.add(load.id);
   if(!unique(load.targetInstanceIds)||!load.targetInstanceIds.length||load.targetInstanceIds.some(id=>{const c=one(components,'id',id);return !c||unique(lost)&&lost.includes(c.hostId)||unique(idle)&&idle.includes(id);}))add('error','cn-env-background',p,'后台负载目标须属于当前存活实例且不能同时声明为空闲CN');
   if(!unique(load.evidenceIds)||!load.evidenceIds.length||!load.evidenceIds.some(id=>(unique(proof)&&proof.includes(id))&&one(evidence,'id',id)?.category==='capacity')||load.evidenceIds.some(id=>!(unique(proof)&&proof.includes(id))))add('unknown','cn-env-background-proof',p,'后台负载须引用本次环境中的容量证据，不能凭名称推定负载已覆盖');
  }}
  const local=issues.slice(start),complete=!local.length;
  runs.push({runKey,run:m.run,keptCount:unique(m.keptInstanceIds)?m.keptInstanceIds.length:null,activeCnCount:unique(activeIds)?activeIds.length:null,idleCnCount:unique(idle)?idle.length:null,lostHostIds:unique(lost)?[...lost]:null,backgroundCount:list(m.backgroundLoads)?m.backgroundLoads.length:null,pointIds:unique(active)?[...active]:[],poolIds:[...poolIds],complete,status:local.some(x=>x.severity==='error')?'阻断':complete?'声明运行环境完整，未认证':'未评估',detail:local.map(x=>x.message).join('；')||'活动/空闲/失效与保留配置声明一致；共同证据引用未认证，未验证真实负载、HA或恢复。',authenticated:false,canDeploy:false});
 }
 if(issues.some(x=>x.severity==='error'))for(const r of runs){r.complete=false;r.status='阻断';}
 return finish();
}
const api={LIMITS,configuration,template,evaluate};root.GoldenDBCnMeasurementEnvironment=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
