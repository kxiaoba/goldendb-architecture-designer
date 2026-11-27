// Synthetic declarations only. These values do not describe GoldenDB product voting rules.
const membership=require('../component-membership.js'),production=require('../production-contract.js');
const {facts,fillCapabilities}=require('./capability-fixture.cjs'),{makeInfrastructure}=require('./infrastructure-fixture.cjs');
function fill(c,m){
 const model=membership.template(c,m);model.evidenceIds=['versionSupport','ha'];
 for(const p of model.policies)Object.assign(p,{source:'Synthetic build manual section '+p.type,teamRule:'Synthetic per-group membership capture',electionRule:'Synthetic rule text, not an implemented election algorithm',confirmationRule:'Synthetic confirmation point',fencingRule:'Synthetic old-primary isolation',evidenceIds:['versionSupport','ha']});
 for(const g of model.groups){g.memberSource='Synthetic current native member listing';g.observedAt='2026-10-01T01:00:00Z';g.members.forEach((v,i)=>Object.assign(v,{runtimeMemberId:g.id+'/N'+i,voter:g.type==='DN'?[0,3,4].includes(i):true,promotionEligible:g.type==='DN'?[0,3].includes(i):i===0}));g.arbitration={state:'none',source:'Synthetic complete arbiter inventory: absent',members:[]};}
 const units=c.components.filter(v=>v.type==='MGR');
 if(units.length){model.managementCatalog={source:'Synthetic version-specific full management service directory',serviceIds:['CM','INSIGHT']};
  for(const serviceId of ['CM','INSIGHT']){
   model.policies.push({id:'POLICY-'+serviceId,type:'MGR',serviceId,source:'Synthetic exact-build '+serviceId,teamRule:'Synthetic member scope',electionRule:serviceId==='CM'?'Synthetic leader procedure':'Not applicable per synthetic stateless service definition',confirmationRule:'Synthetic state confirmation or explicitly scoped N/A',fencingRule:'Synthetic process isolation',evidenceIds:['versionSupport','ha']});
   model.groups.push({id:'MGR/'+serviceId,type:'MGR',serviceId,policyId:'POLICY-'+serviceId,memberSource:'Synthetic native service inventory',observedAt:'2026-10-01T01:00:00Z',members:units.map((v,i)=>({instanceId:v.id,runtimeMemberId:serviceId+'-N'+i,voter:serviceId==='CM',promotionEligible:serviceId==='CM'})),arbitration:{state:'none',source:'Synthetic absent arbiter inventory',members:[]}});
  }
 }
 return model;
}
function make(){
 const hosts=Array.from({length:6},(_,i)=>({id:'H'+i,zone:String(i<3?0:1)})),components=[];
 hosts.forEach((h,i)=>components.push({id:'D'+i,type:'DN',tenantId:'T1',group:'T1-DN-G1',role:i?'S'+i:'M',hostId:h.id,zone:h.zone}));
 [0,3,5].forEach((h,i)=>components.push({id:'G'+i,type:'GTM',tenantId:'T1',group:'T1-GTM',role:'GTM'+i,hostId:'H'+h,zone:hosts[h].zone}));
 [1,5].forEach((h,i)=>components.push({id:'M'+i,type:'MGR',tenantId:null,group:'MGR',role:'管理节点',hostId:'H'+h,zone:hosts[h].zone}));
 const c={entry:'business',structuralStatus:'passed',hostIds:hosts.map(h=>h.id),hostZones:hosts,components,capabilityFacts:facts(),
  replicaGroups:[{id:'T1-DN-G1',type:'DN',keyKind:'role',expectedKeys:['M','S1','S2','S3','S4','S5']},{id:'T1-GTM',type:'GTM',keyKind:'role',expectedKeys:['GTM0','GTM1','GTM2']},{id:'MGR',type:'MGR',keyKind:'role',expectedKeys:['管理节点','管理节点']}],
  performanceInstances:components.map(v=>({instanceId:v.id,known:true,cpuPhysicalCores:4,memoryGb:16,diskTb:v.type==='DN'?1:0,diskKnown:true})),
  demands:hosts.map(h=>({id:h.id,cpuPhysicalCores:16,memoryValue:64,diskValue:2,diskKnown:true})),
  snapshot:{mode:'local2az',product:{key:'v6-distributed',productId:'goldendb-v6',targetVersion:'6.1.4-P2'},hosts:hosts.map(h=>({id:h.id}))}};
 const m=production.template(c);Object.assign(m.design,{id:'D2-SYNTHETIC',revision:'r1',environmentId:'isolated-synthetic'});
 m.topology={clusters:[{id:'C'}],dcs:[{id:'D0',region:'R'},{id:'D1',region:'R'}],azs:[{id:'Z0',dcId:'D0'},{id:'Z1',dcId:'D1'}],racks:[0,1].map(i=>({id:'K'+i,azId:'Z'+i,powerDomain:'P'+i,networkDomain:'N'+i})),hosts:hosts.map(h=>({id:h.id,physicalId:'SYN-'+h.id,clusterId:'C',azId:'Z'+h.zone,rackId:'K'+h.zone}))};
 m.evidence.forEach(e=>Object.assign(e,{designId:m.design.id,revision:'r1',targetVersion:m.design.targetVersion,environmentId:m.design.environmentId,source:'synthetic://'+e.id,sourceVersion:'v1',sha256:'a'.repeat(64),collectedAt:'2026-10-01T00:00:00Z',validUntil:'2099-01-01T00:00:00Z',owner:'fixture',result:'pass',limitations:'Synthetic declarations; never real product approval'}));
 m.infrastructure=makeInfrastructure(c,m.design.targetVersion);m.infrastructure.hosts.forEach(h=>Object.assign(h,{cpuPhysicalCores:64,dataUsableGiB:20000}));fillCapabilities(m,c);m.replicaMembership=fill(c,m);
 return {context:c,material:m,input:m.replicaMembership};
}
module.exports={make,fill};
