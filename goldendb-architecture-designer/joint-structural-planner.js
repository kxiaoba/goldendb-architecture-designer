/* Finite structural candidates only. No inferred throughput, vendor certification or auto-apply. */
(function(root){'use strict';
const TYPES=['CN','DN','GTM','MGR'],DIMS=['cpu','memoryGb','diskTb'],LIMITS=Object.freeze({hosts:256,instances:256,candidates:32,nodes:100000,checks:1000000}),SCALE=1000000n;
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x),id=x=>typeof x==='string'&&x.trim().length>0&&x===x.trim()&&x.length<=200;
function quantity(x){if(x==null)return null;if(typeof x!=='number'||!Number.isFinite(x)||x<0||x>1e9)throw Error('资源须为0至10^9的有限非负数');const s=x.toFixed(6);if(Number(s)!==x)return null;const [a,b]=s.split('.');return BigInt(a)*SCALE+BigInt(b);}
function solve(input,options={}){
 let nodes=0,checks=0;const diagnostics=[],base={scope:'finite-structural-candidates',optimal:false,performanceStatus:'not-evaluated',authenticated:false,appliedToSizing:false,canDeploy:false,limitations:['No throughput or product/version approval','No leader balance or replica/quorum completeness proof','Host IDs are declared identities; physical aliases and real fault domains not authenticated','No network, runtime, failure or recovery validation']};
 const done=(status,detail,witness=null)=>({...base,status,detail,candidateId:witness?.id??null,assignments:witness?.assignments??[],nodes,checks,diagnostics});
 const fields=(v,keys)=>{if(!obj(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error('对象结构或字段未支持');};
 const list=(v,n)=>{if(!Array.isArray(v)||v.length>n||Object.keys(v).length!==v.length)throw Error('清单缺失、稀疏或超过交互上限');};
 const vector=v=>{fields(v,DIMS);return Object.fromEntries(DIMS.map(k=>[k,quantity(v[k])]));};
 const unique=(rows)=>{const seen=new Set();for(const r of rows){if(!id(r.id)||seen.has(r.id))throw Error('ID缺失或重复');seen.add(r.id);}};
 let hosts,candidates,policy,maxNodes,maxChecks;
 try{
  fields(options,['maxNodes','maxChecks']);maxNodes=options.maxNodes??20000;maxChecks=options.maxChecks??200000;
  if(!Number.isInteger(maxNodes)||maxNodes<0||maxNodes>LIMITS.nodes||!Number.isInteger(maxChecks)||maxChecks<0||maxChecks>LIMITS.checks)throw Error('搜索预算非法');
  fields(input,['schema','environment','candidateSetComplete','hosts','candidates','policy']);
  if(input.schema!=='goldendb-structural-candidates-v1'||!['production','poc'].includes(input.environment)||typeof input.candidateSetComplete!=='boolean')throw Error('候选契约版本、环境或完整性未明确');
  list(input.hosts,LIMITS.hosts);list(input.candidates,LIMITS.candidates);if(!input.candidates.length)throw Error('候选集合不能为空');unique(input.hosts);unique(input.candidates);
  policy=input.policy;fields(policy,['tenantIsolation','maxPerTenant','allowedTypeSets']);fields(policy.tenantIsolation,['CN','DN']);fields(policy.maxPerTenant,TYPES);list(policy.allowedTypeSets,16);
  if(!['shared','isolated'].includes(policy.tenantIsolation.CN)||!['shared','isolated'].includes(policy.tenantIsolation.DN)||!policy.allowedTypeSets.length)throw Error('租户隔离和组件组合须明确');
  for(const k of TYPES)if(!Number.isInteger(policy.maxPerTenant[k])||policy.maxPerTenant[k]<1||policy.maxPerTenant[k]>LIMITS.instances)throw Error('同租户密度非法');
  for(const set of policy.allowedTypeSets)if(!Array.isArray(set)||!set.length||set.length>TYPES.length||set.some(k=>!TYPES.includes(k))||new Set(set).size!==set.length)throw Error('组件组合非法');
  hosts=input.hosts.map(h=>{fields(h,['id','zone','pool','capacity','maxComponents','maxByType']);if(!id(h.zone)||!id(h.pool)||!Number.isInteger(h.maxComponents)||h.maxComponents<1||h.maxComponents>LIMITS.instances)throw Error('主机故障域/池/总密度非法');fields(h.maxByType,TYPES);for(const k of TYPES)if(!Number.isInteger(h.maxByType[k])||h.maxByType[k]<0||h.maxByType[k]>LIMITS.instances)throw Error('组件密度非法');return {...h,capacity:vector(h.capacity)};});
  const hostIds=new Set(hosts.map(h=>h.id));
  candidates=input.candidates.map(c=>{fields(c,['id','instances','expectedCounts']);list(c.instances,LIMITS.instances);if(!c.instances.length)throw Error('实例清单不能为空');unique(c.instances);fields(c.expectedCounts,TYPES);for(const k of TYPES)if(!Number.isInteger(c.expectedCounts[k])||c.expectedCounts[k]<0||c.expectedCounts[k]!==c.instances.filter(i=>i.type===k).length)throw Error('实例清单与声明数量不一致');
   const instances=c.instances.map(i=>{fields(i,['id','type','tenantId','groupId','zone','pool','demand','allowedHostIds']);if(!TYPES.includes(i.type)||!id(i.zone)||!id(i.pool)||(['CN','DN'].includes(i.type)?!id(i.tenantId):!(i.tenantId===null||id(i.tenantId)))||(['DN','GTM','MGR'].includes(i.type)?!id(i.groupId):!(i.groupId===null||id(i.groupId))))throw Error('实例类型/租户/组/故障域/池非法');list(i.allowedHostIds,LIMITS.hosts);if(new Set(i.allowedHostIds).size!==i.allowedHostIds.length||i.allowedHostIds.some(h=>!hostIds.has(h)))throw Error('允许主机引用非法');const demand=vector(i.demand);if(demand.cpu===0n||demand.memoryGb===0n)throw Error('运行实例的CPU/内存需求不能为0');return {...i,demand};});return {id:c.id,instances};});
 }catch(e){return done('invalid-input',e.message);}
 const hasUnknown=v=>Object.values(v).some(x=>x===null);
 let incomplete=false;
 for(const c of candidates){
  if(hosts.some(h=>hasUnknown(h.capacity))||c.instances.some(i=>hasUnknown(i.demand))){incomplete=true;diagnostics.push({candidateId:c.id,status:'not-evaluated',reason:'资源未知或精度超过6位小数；不按0参与预算'});continue;}
  const states=hosts.map(h=>({host:h,used:Object.fromEntries(DIMS.map(k=>[k,0n])),instances:[]}));let exhausted=false;
  const fits=(s,i)=>{
   if(exhausted)return false;
   if(checks>=maxChecks){exhausted=true;return false;}checks++;
   const h=s.host;if(h.zone!==i.zone||h.pool!==i.pool||!i.allowedHostIds.includes(h.id)||s.instances.length>=h.maxComponents||s.instances.filter(j=>j.type===i.type).length>=h.maxByType[i.type])return false;
   if(DIMS.some(k=>s.used[k]+i.demand[k]>h.capacity[k]))return false;
   const same=s.instances.filter(j=>j.type===i.type),sameTenant=same.filter(j=>j.tenantId===i.tenantId);
   const tenantLimit=input.environment==='production'&&i.type==='CN'?Math.min(1,policy.maxPerTenant.CN):policy.maxPerTenant[i.type];
   if(sameTenant.length>=tenantLimit||(i.type==='MGR'&&same.length))return false;
   if(['DN','GTM'].includes(i.type)&&same.some(j=>j.tenantId===i.tenantId&&j.groupId===i.groupId))return false;
   if(['CN','DN'].includes(i.type)&&policy.tenantIsolation[i.type]==='isolated'&&same.some(j=>j.tenantId!==i.tenantId))return false;
   const types=[...new Set([...s.instances.map(j=>j.type),i.type])];if(input.environment==='production'&&types.length===4)return false;return policy.allowedTypeSets.some(set=>types.every(k=>set.includes(k)));
  };
  const domains=new Map();
  for(const i of c.instances){const allowed=new Set(i.allowedHostIds),targets=[];for(const s of states){if(checks>=maxChecks){exhausted=true;break;}checks++;if(allowed.has(s.host.id)&&s.host.zone===i.zone&&s.host.pool===i.pool&&s.host.maxByType[i.type]>0)targets.push(s);}domains.set(i,targets);if(exhausted)break;}
  if(exhausted)return done('not-evaluated','静态候选检查预算耗尽，未执行完整求解');
  const put=(s,i,sign)=>{for(const k of DIMS)s.used[k]+=BigInt(sign)*i.demand[k];if(sign===1)s.instances.push(i);else s.instances.pop();};
  function search(left){
   if(!left.length)return true;
   if(nodes>=maxNodes){exhausted=true;return false;}
   let best=null,targets=[];
   for(const i of left){const hs=domains.get(i).filter(s=>fits(s,i));if(exhausted)return false;if(!hs.length)return false;if(best===null||hs.length<targets.length){best=i;targets=hs;}}
   for(const s of targets){if(nodes>=maxNodes){exhausted=true;return false;}nodes++;put(s,best,1);if(search(left.filter(i=>i!==best)))return true;put(s,best,-1);if(exhausted)return false;}
   return false;
  }
  if(search(c.instances)){
   const assignments=states.flatMap(s=>s.instances.map(i=>({instanceId:i.id,hostId:s.host.id})));if(assignments.length!==c.instances.length||new Set(assignments.map(a=>a.instanceId)).size!==c.instances.length)return done('not-evaluated','最终实例完整性复核失败');
   return done('structural-feasible','仅此完整候选在声明资源/约束下有落位见证；未求全局最优，性能、版本、故障/恢复能力仍未评估',{id:c.id,assignments});
  }
  if(exhausted){diagnostics.push({candidateId:c.id,status:'not-evaluated',reason:'搜索预算用尽，撤销部分试排'});return done('not-evaluated','搜索预算耗尽，不判定不可行或输出部分见证');}
  diagnostics.push({candidateId:c.id,status:'infeasible-within-input',reason:'已穷尽此候选的声明主机与硬约束'});
 }
 return incomplete||!input.candidateSetComplete?done('not-evaluated','候选或资源不完整，不能据局部失败判全局不可行'):done('infeasible-within-input','仅所提供完整有限候选集不可行；不推断所有规格/数量/架构不可行');
}
const api={solve,LIMITS};root.GoldenDBJointStructuralPlanner=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
