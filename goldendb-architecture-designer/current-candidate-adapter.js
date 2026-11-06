/* Adapter for existing layout snapshots; all instances stay locked to their current host. */
(function(root){'use strict';
const mapType={cn:'CN',dn:'DN',gtm:'GTM',management:'MGR'};
function facts(data){
 const hosts=getPlanServers(data),sizing=data.reverse?data:data.serverSizing,reduction=data.resourceReduction;
 const issues=[...getPlanRoleIdentityIssues(data),...getDnPlacementIssues(data)],unknown=[];
 const total=data.totalCn+data.dnInstances+data.gtmNodes+data.managementNodes;
 if(hosts.length>256||total>256)return {issues,unknown:['候选超过256主机/实例的当前适配预算，保留未评估'],contract:null,instanceCount:total,hasDn:data.dnInstances>0,primary:[]};
 const gtms=new Map(getGtmRolePlacements(data).map(g=>[g.label,g])),instances=[];
 const sourceLimit=(key)=>key==='cn'?sizing.maxCnPerServer:key==='dn'?sizing.maxDnPerServer:data.componentSpecs?.[key]?.maxInstances;
 const limit=(n,label)=>{if(!Number.isInteger(n)||n<1){unknown.push(label+'密度上限未明确');return 0;}return Math.min(n,256);};
 const hostRows=hosts.map(h=>{
  let capacity={cpu:null,memoryGb:null,diskTb:null};
  if(h.spec){try{const r=getUsableServerResources(h.spec,data.reverse?data.reserveRatio:data.serverSizing.reserveRatio);capacity={cpu:r.cpu,memoryGb:r.memory,diskTb:r.disk};}catch(e){if(!(e instanceof PlanningInputError))throw e;unknown.push(h.id+'可用资源未明确：'+e.message);}}
  else unknown.push(h.id+'缺少主机规格');
  const maxByType={CN:0,DN:0,GTM:0,MGR:0};
  for(const key of h.componentKeys||[]){const ty=mapType[key];if(ty)maxByType[ty]=key==='management'?1:limit(sourceLimit(key),h.id+' '+ty);}
  if(!Array.isArray(h.componentKeys)||!h.componentKeys.length)unknown.push(h.id+'允许组件类型未明确');
  if(reduction.allowGtmGroupColocation===false&&h.roles.filter(isGtmRole).length>1)issues.push(h.id+'禁止不同GTM组共宿，当前有多个GTM实例');
  h.roles.forEach((role,index)=>{
   const dn=parseDnPlacementRole(role),cn=parseCnTenant(role),g=gtms.get(role),type=dn?'DN':cn?'CN':g?'GTM':role==='管理节点'?'MGR':'UNKNOWN';
   const demand=getRoleResourceDemand(role,data.tenantPlans,data);
   instances.push({id:JSON.stringify([h.id,role==='管理节点'?'MGR'+index:role.replace(/-Slave$/,'-Slave1')]),type,tenantId:dn?.tenant??cn??g?.tenantName??null,groupId:dn?'G'+dn.group:g?g.groupKey:type==='MGR'?'SYSTEM':null,zone:String(h.azIndex),pool:h.tenantPool,
    demand:{cpu:demand.unknown?null:demand.cpu,memoryGb:demand.unknown?null:demand.memory,diskTb:demand.unknown||demand.diskUnknown?null:demand.disk},allowedHostIds:[h.id]});
  });
  return {id:h.id,zone:String(h.azIndex),pool:h.tenantPool,capacity,maxComponents:256,maxByType};
 });
 if(reduction.productionMaximumRedline)issues.push('当前工具生产策略禁止全组件混布');
 const sets=[...new Map(hosts.map(h=>{const types=(h.componentKeys||[]).map(k=>mapType[k]).filter(Boolean).sort();return [JSON.stringify(types),types]})).values()].filter(s=>s.length);
 const cnLimit=limit(reduction.maxTenantCnPerServer,'同租户CN'),dnLimit=limit(reduction.maxTenantDnPerServer,'同租户DN');
 const contract={schema:'goldendb-structural-candidates-v1',environment:data.environment,candidateSetComplete:true,hosts:hostRows,policy:{tenantIsolation:{CN:reduction.cnTenantPlacement,DN:reduction.dnTenantPlacement},maxPerTenant:{CN:cnLimit||1,DN:dnLimit||1,GTM:256,MGR:1},allowedTypeSets:sets},candidates:[{id:'current-layout',instances,expectedCounts:{CN:data.totalCn,DN:data.dnInstances,GTM:data.gtmNodes,MGR:data.managementNodes}}]};
 return {contract,issues,unknown,instanceCount:total,hasDn:data.dnInstances>0,primary:getDnPrimaryDistribution(data)};
}
function structural(data,options){return GoldenDBCurrentCandidateReview.structural(facts(data),options);}
root.GoldenDBCurrentCandidateAdapter={facts,structural};
})(globalThis);
