/* V6 engineering preflight. No live access, installer or deployment authorization. */
(function(root){
'use strict';
const SCHEMA='goldendb-v6-preflight-v1';
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const list=v=>Array.isArray(v)?v:[];
const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v);
const checks={
 'versionSupport':'完整构建、许可与厂商适用性',
 'inventory':'实物资产与故障域',
 'infrastructure':'实物资产、库存及网络结构',
 'service-listener':'管理及业务端口和监听',
 'network':'跨中心路径及链路',
 'capacity':'正常与接管容量实测',
 'metro-rtt':'批准的同城 RTT 条件'
};
function build({context,hosts,material,production,criteria,scope,rebuild}){
 const snap=context.snapshot,issues=[],instances=context.components,groupHost=new Set();
 const add=(severity,id,message)=>issues.push({severity,id,message});
 const limits=new Map(hosts.map(h=>[h.id,h])),zones=new Map(context.hostZones.map(z=>[z.id,z.zone]));
 const demands=new Map((context.performanceInstances??[]).map(x=>[x.instanceId,x]));
 const capacity=new Map((context.demands??[]).map(x=>[x.id,x]));
 const projectAssets=Array.isArray(material?.infrastructure?.hosts)?material.infrastructure.hosts:[];
 const byAsset=new Map(projectAssets.filter(object).map(h=>[h.hostId??h.id,h]));
 const topology=material?.topology??{}, places=new Map(list(topology.hosts).map(h=>[h.id,h])),
       azs=new Map(list(topology.azs).map(a=>[a.id,a])), racks=new Map(list(topology.racks).map(r=>[r.id,r])),
       sites=new Map(list(topology.dcs).map(d=>[d.id,d]));
 const dcFor=id=>sites.get(azs.get(places.get(id)?.azId)?.dcId);
 const dcByZone=new Map(),zoneByDc=new Map(),physicalIds=new Set();
 for(const h of hosts){
  const z=zones.get(h.id),dc=dcFor(h.id),loc=places.get(h.id),r=racks.get(loc?.rackId);
  if(!dc||!text(dc.id)||!text(dc.region)||!text(loc?.physicalId)||!text(r?.powerDomain)||!text(r?.networkDomain)||!byAsset.has(h.id))
   {add('missing','physical-asset','宿主 '+h.id+' 缺实物 ID、城市/机房、机柜、供电/网络域或实物规格。');continue;}
  if(physicalIds.has(loc.physicalId))add('error','physical-id','一个物理宿主机不能当作多台库存。');
  physicalIds.add(loc.physicalId);
  if(dcByZone.has(z)&&dcByZone.get(z)!==dc.id||zoneByDc.has(dc.id)&&zoneByDc.get(dc.id)!==z)
   add('error','physical-site','规划逻辑中心与实物机房不是一对一。');
  dcByZone.set(z,dc.id);zoneByDc.set(dc.id,z);
 }
 if(snap.mode==='local2az'&&dcByZone.size===2&&new Set([...dcByZone.values()].map(id=>sites.get(id)?.region)).size!==1)
  add('error','metro-location','所声明的两个物理机房不在同一城市/区域口径内。');
 if(snap.mode!=='local2az'||snap.product?.productId!=='goldendb-v6'||!Array.isArray(snap.tenantPlans)||!snap.tenantPlans.length||snap.tenantPlans.some(t=>t.isDistributed!==true))
  add('missing','pilot','A/B 首期评审只覆盖 V6 分布式行存同城物理机；其他模式保留旧版诊断，不得套用试点结论。');
 if(criteria.pilot.deployment!=='physical-v6-rowstore'||!text(criteria.pilot.buildSupportRef))
  add('missing','build-support','补目标构建、许可、厂商支持范围和物理部署批准凭据。');
 if(context.structuralStatus!=='passed')add(context.structuralStatus==='blocked'?'error':'missing','structure','现有规划结构未通过。');
 if(new Set(zones.values()).size!==2)add('error','zones','该试点必须有两个逻辑生产中心，实际地理位置还须实地核验。');
 if(Array.isArray(snap.tenantPlans)&&snap.tenantPlans.some(t=>t.isDistributed)&&!instances.some(c=>c.type==='DN'))
  add('error','dn-coverage','缺少分布式租户 DN 部署。');
 for(const c of instances){
  if(!['CN','DN','GTM','MGR'].includes(c.type)||!text(c.id)||!limits.has(c.hostId)||c.zone!==zones.get(c.hostId)||!text(c.group)){
   add('error','instance','存在未知角色、错误宿主引用或故障域不一致的实例。');continue;
  }
  if(c.type==='DN'||c.type==='GTM'){
   const key=JSON.stringify([c.type,c.group,c.hostId]);
   if(groupHost.has(key))add('error','anti-affinity','副本组 '+c.group+' 有同宿主实例。');
   groupHost.add(key);
  }
 }
 if(criteria.requireSameCenterDnRebuild&&rebuild.gaps)add('error','rebuild','同中心重建缺副本落位槽位；不能直接换算为服务器台数。');
 if(criteria.requireSameCenterDnRebuild&&rebuild.unknown)add('missing','rebuild','存在未经核验的重建场景。');
 if(hosts.some(h=>!capacity.get(h.id)?.complete)||instances.some(c=>!demands.get(c.id)?.known))add('missing','capacity','部分实例需求或宿主容量未完整，不能作为独立求解输入。');
 const fieldChecks=Object.entries(checks).map(([id,label])=>{
  const matching=(Array.isArray(production.rows)?production.rows:[]).filter(r=>r.category===id||r.id===id);
  const evidence=(Array.isArray(material?.evidence)?material.evidence:[]).filter(r=>r.category===id||r.id===id);
  return {id,label,status:matching.some(r=>/阻断/.test(r.status))?'阻断':matching.length&&matching.every(r=>/待独立核验|结构一致待实测/.test(r.status))?'已有声明，待现场与原件复核':'待核验',
   sources:evidence.filter(r=>text(r.source)).map(r=>({source:r.source,sha256:r.sha256??null,collectedAt:r.collectedAt??null,validUntil:r.validUntil??null})),
   detail:matching.map(r=>r.label+'：'+r.status).slice(0,24)};
 });
 return {schema:SCHEMA,scope,product:snap.product,changeId:criteria.changeId,pilot:criteria.pilot,
  faultDomains:[...new Set(zones.values())].map(id=>({id,kind:'logical-site',dataCenterId:dcByZone.get(id)??null,region:sites.get(dcByZone.get(id))?.region??null})),
  assets:hosts.map(h=>({id:h.id,zone:zones.get(h.id),planningSpec:h.spec??null,plannedDemand:capacity.get(h.id)??null,physicalId:places.get(h.id)?.physicalId??null,rackId:places.get(h.id)?.rackId??null,inventoryDeclared:byAsset.has(h.id)})),
  components:instances.map(c=>({id:c.id,type:c.type,tenantId:c.tenantId??null,group:c.group??null,role:c.role??null,hostId:c.hostId,zone:c.zone,demand:demands.get(c.id)??null})),
  scenarios:criteria.targets,rebuild:{required:criteria.requireSameCenterDnRebuild,gapScenarios:rebuild.gaps,unknownScenarios:rebuild.unknown},issues,fieldChecks,staticStatus:issues.some(i=>i.severity==='error')?'阻断':issues.length?'待补':'静态结构符合',
  implementationReady:false,canDeploy:false};
}
const api={SCHEMA,build};root.GoldenDBImplementationPreflight=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
