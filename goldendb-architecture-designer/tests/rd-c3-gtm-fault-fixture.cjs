/* Synthetic importer fixture for the current main-page design; never a deployment recipe. */
const envelope=require('../cn-execution-envelope.js'),capacity=require('../capacity-profiles.js'),routing=require('../cn-failover-routing.js');
const {attach}=require('./cn-envelope-fixture.cjs'),{attachEnvironment}=require('./cn-environment-fixture.cjs');
function attachFault(context,base,group,beforeId){
 let m=attach(base,context);
 for(const p of m.cnEnvelope.points)p.caseId='NORMAL';
 for(const q of m.cnEnvelope.requests)q.caseId='NORMAL';
 const old=context.components.find(x=>x.id===beforeId),chosen=context.components.find(x=>x.type==='GTM'&&x.group===group.id&&x.hostId!==old.hostId);
 const lost=[old.hostId],run={id:'SYNTHETIC-FAULT',start:'2026-10-02T00:00:00.000Z',end:'2026-10-02T00:10:00.000Z'};
 const original=[...m.cnEnvelope.requests],failIds=[];
 for(const q of original){
  const point=m.cnEnvelope.points.find(p=>p.id===q.pointId),record=m.capacityProfiles.records.find(r=>r.id===point.profileId);
  const r=structuredClone(record);r.id='FAULT-'+r.id;r.scenario='host-loss';r.measurement={instanceId:null,unavailableHostIds:lost,run};r.workload.durationSeconds=600;
  m.capacityProfiles.records.push(r);
  const p={...structuredClone(point),id:'FAULT-'+point.id,profileId:r.id,caseId:'F-HOST',run,activeCnIds:point.activeCnIds.filter(id=>!lost.includes(context.components.find(c=>c.id===id).hostId))};
  m.cnEnvelope.points.push(p);
  const f={...structuredClone(q),id:'FAULT-'+q.id,pointId:p.id,caseId:'F-HOST',unavailableHostIds:lost,schedule:{startSeconds:0,endSeconds:600}};
  m.cnEnvelope.requests.push(f);failIds.push(f.id);
 }
 const f=routing.template(context,m);
 for(const s of f.streams){s.sqlModelId='SQL-v1';s.normalShares=s.normalShares.map(x=>({...x,fraction:1}));}
 const services=[...new Map(context.components.filter(c=>c.type==='DN'||c.type==='GTM').map(c=>[c.type+'|'+c.group,c])).values()].map(c=>{
  const target=c.type==='GTM'?chosen:context.components.find(x=>x.type==='DN'&&x.group===c.group&&x.role==='M');
  const tenant=context.snapshot.tenantPlans.find(t=>t.tenantId===target.tenantId);
  const data=c.type==='GTM'?tenant.futureDataTb:tenant.dnGroupDataTb?.[Number(c.group.match(/-DN-G(\d+)$/)[1])-1]??tenant.futureDataTb/tenant.shardCount;
  const profile=structuredClone(m.capacityProfiles.records[0]);Object.assign(profile,{id:'JOINT-'+c.type+'-'+c.group,component:c.type==='GTM'?'gtm':'dn',scope:'single-instance',scenario:'host-loss',measurement:{instanceId:target.id,unavailableHostIds:lost,run},workload:{sqlModelId:'MIX-'+c.type,dataValue:data,dataUnit:'TB',concurrency:64,durationSeconds:600},rate:{unit:c.type==='GTM'?'gtm-op/s':'local-txn/s',basis:'safe',value:10000,factor:null}});m.capacityProfiles.records.push(profile);
  return {type:c.type,group:c.group,instanceId:target.id,role:c.type==='GTM'?'gtm-serving':'primary',profileId:profile.id,mixModelId:profile.workload.sqlModelId,partitionModelId:c.type==='DN'?'SYNTHETIC-PARTITION':null,unit:profile.rate.unit,
   constraints:{dataValue:data,dataUnit:'TB',concurrency:64,maxP99Ms:20,maxErrorRatio:.01},contributions:f.streams.map(s=>({streamId:s.id,workPerSource:c.type==='GTM'?3:1})),hotKeyRate:c.type==='DN'?0:null,
   transactionState:c.type==='GTM'?{cohortId:'SYNTHETIC-FIXED-SET',observedAt:run.end,before:7,resolvedCommit:5,resolvedRollback:2,after:0,duplicateCommitCount:0,missingCommitCount:0,evidenceIds:['ha']}:null};
 });
 const c={id:'F-HOST',scenario:'host-loss',unavailableHostIds:lost,additionalTransitionSeconds:0,
  routes:f.streams.flatMap(s=>s.normalShares.map(x=>({streamId:s.id,fromPoolId:x.poolId,toPoolId:x.poolId,fraction:x.fraction}))),
  requestIds:failIds,evidenceIds:['network','capacity','ha'],onlineRecovery:context.cnPools.map(p=>({poolId:p.id,backlogWork:0,deadlineSeconds:600,evidenceIds:['capacity']})),
  dependencyServices:services.map(s=>({type:s.type,group:s.group,instanceId:s.instanceId,role:s.role,dnRequestId:null,evidenceIds:['ha']})),
  jointServices:{run,evidenceIds:['capacity','ha'],sources:f.streams.map(s=>({streamId:s.id,unit:'db-tps',rate:context.cnPools.find(p=>s.normalShares.some(x=>x.poolId===p.id)).targetRate})),services}};
 f.cases=[c];m.cnEnvelope.failover=f;
 m.cnEnvelope.binding=structuredClone(envelope.binding(context,m));m.capacityProfiles.configuration=structuredClone(capacity.configuration(context,m));
 m=attachEnvironment(m,context);
 return {material:m,case:c,after:chosen};
}
module.exports={attachFault};
