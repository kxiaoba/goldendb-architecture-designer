const api=require('../gtm-fault-window.js'),ledger=require('../gtm-window-ledger.js');
const {makeJoint,run:jointRun}=require('./cn-joint-fixture.cjs');
function fixture(){
 const m=makeJoint();m.context.hostIds=m.material.topology.hosts.map(h=>h.id);const group={id:'T1-GTM',binding:'synthetic-binding',complete:true,tenants:['T1'],instances:['G1','G2'],streams:[{tenantId:'T1',workload:'online'}]};
 const input=ledger.template(group);Object.assign(input,{operationModelId:'OPS-1',operations:[{id:'allocate',definition:'allocation attempt'},{id:'release',definition:'release attempt'}]});
 Object.assign(input.run,{id:'NORMAL-ROLE',start:'2026-10-01T00:00:00.000Z',seconds:60,serviceInstanceId:'G1',serviceRole:'primary',roleSource:'Synthetic normal role',roleStable:true});
 Object.assign(input.streams[0],{source:'Synthetic normal stream',values:[{operationId:'allocate',rates:[9,18]},{operationId:'release',rates:[3,6]}]});
 input.background={state:'none',source:'Synthetic background scope',values:null};
 const f=api.template(group);Object.assign(f,{caseId:'F-HOST',run:{...m.input.cases[0].jointServices.run},unavailableHostIds:['H1'],seconds:300,faultAt:'2026-10-01T23:59:00.000Z',faultSource:'Synthetic fault injection event log',beforeRole:{instanceId:'G1',at:'2026-10-01T23:59:00.000Z',source:'Synthetic pre-fault role log',evidenceIds:['HA'],stableUntilFault:true},cohortSource:'Synthetic fixed GTID list, snapshot before injection'});
 Object.assign(f.service,{instanceId:'G1',role:'primary',roleSource:'Synthetic continued primary capture',roleStable:true,isolation:null});
 Object.assign(f.streams[0],{streamId:'["T1","online"]',source:'Synthetic fault stream',activity:['running','running'],values:[{operationId:'allocate',rates:[225,225]},{operationId:'release',rates:[75,75]}]});
 f.background={state:'none',source:'Synthetic full counting scope',values:null};input.faultReview=f;
 const r=jointRun(m),parent={errorCount:r.issues.filter(i=>i.severity==='error').length,cnFailoverReport:r};
 return {...m,group,window:input,parent};
}
const profiles=require('../capacity-profiles.js'),envelope=require('../cn-execution-envelope.js'),routing=require('../cn-failover-routing.js');
const {attachEnvironment}=require('./cn-environment-fixture.cjs'),{usable}=require('./cn-failover-fixture.cjs');
function scope(groupId,tenantIds){return {groupId,tenantIds,dataset:{modelId:'DATASET-1',definition:'Explicit full test dataset, not GTM state size',source:'Synthetic dataset manifest'},state:{modelId:'STATE-1',definition:'Maximum active GTIDs in the declared fault window',activeGtids:200,source:'Synthetic GTM state samples'}};}
function review(m){const p=profiles.evaluate(m.material.capacityProfiles,m.context,m.material,m.support),r=routing.evaluate(m.input,m.context,m.material,usable(m),'2026-11-11T00:00:00Z',[],p.rates);return {errorCount:[...p.issues,...r.issues].filter(i=>i.severity==='error').length,rows:p.rows,cnFailoverReport:r};}
function refresh(m){
 m.material.cnEnvelope.binding=structuredClone(envelope.binding(m.context,m.material));m.input.binding=structuredClone(envelope.binding(m.context,m.material));m.material.capacityProfiles.configuration=structuredClone(profiles.configuration(m.context,m.material));
 m.material=attachEnvironment(m.material,m.context);m.input=m.material.cnEnvelope.failover;
 const p=profiles.evaluate(m.material.capacityProfiles,m.context,m.material,m.support),r=routing.evaluate(m.input,m.context,m.material,usable(m),'2026-11-11T00:00:00Z',[],p.rates);
 m.parent={errorCount:[...p.issues,...r.issues].filter(i=>i.severity==='error').length,rows:p.rows,cnFailoverReport:r};return m;
}
function make(){const m=fixture();m.context.snapshot.gtmBinding={kind:'dedicated'};m.context.snapshot.tenantPlans[0].isDistributed=true;
 const s=m.input.cases[0].jointServices.services.find(s=>s.type==='GTM'),r=m.material.capacityProfiles.records.find(r=>r.id===s.profileId);
 s.gtmTargetBasis='planned-success-rate';s.gtmScope=scope(m.group.id,m.group.tenants);s.gtmBackground={rate:0,source:'Synthetic no-background scope'};s.mixModelId='OPS-1';r.workload.sqlModelId='OPS-1';
 r.rate={unit:'gtm-op/s',basis:'raw',value:400,factor:.75};r.measurement.gtmFault={serviceRole:'primary',roleStable:true,roleSource:'Synthetic fault primary capture',operationModelId:'OPS-1',operations:[{id:'allocate',definition:'allocation attempt',rate:300},{id:'release',definition:'release attempt',rate:100}],countSource:'Synthetic full measurement count',scope:structuredClone(s.gtmScope)};
 return refresh(m);}
function makeShared(){const m=make();m.context.snapshot.gtmBinding.kind='shared';m.context.snapshot.tenantPlans.push({tenantId:'T2',isDistributed:true,futureDataTb:2,dnGroupDataTb:[2],shardCount:1});
 m.group.id='GTM-SYS';m.group.tenants.push('T2');m.group.streams.push({tenantId:'T2',workload:'online'});m.window.groupId='GTM-SYS';
 m.window.streams.push({tenantId:'T2',workload:'online',source:'Synthetic normal T2',values:[{operationId:'allocate',rates:[3,6]},{operationId:'release',rates:[1,2]}]});
 for(const x of m.context.components.filter(c=>c.type==='GTM')){x.group='GTM-SYS';x.tenantId=null;}
 const f=m.window.faultReview;f.streams.push({tenantId:'T2',workload:'online',streamId:'["T2","online"]',source:'Synthetic fault T2',activity:['running','running'],values:[{operationId:'allocate',rates:[75,75]},{operationId:'release',rates:[25,25]}]});
 const pool={id:'C',tenantId:'T2',workloadKey:'online',az:'1',memberIds:['C5','C6'],complete:true,required:true,unit:'db-tps',targetRate:50,dataTb:2,window:null};m.context.cnPools.push(pool);
 const baseQ=m.material.cnEnvelope.requests.find(q=>q.caseId==='F-HOST'),baseP=m.material.cnEnvelope.points.find(p=>p.id===baseQ.pointId),baseR=m.material.capacityProfiles.records.find(r=>r.id===baseP.profileId);
 const r=structuredClone(baseR);r.id='T2-FAULT-CN';r.workload.dataValue=2;m.material.capacityProfiles.records.push(r);
 const point={...structuredClone(baseP),id:'T2-FAULT-POINT',profileId:r.id,poolId:'C',activeCnIds:['C5','C6']};m.material.cnEnvelope.points.push(point);
 const q={...structuredClone(baseQ),id:'T2-FAULT-Q',poolId:'C',pointId:point.id,constraints:{...baseQ.constraints,dataValue:2}};m.material.cnEnvelope.requests.push(q);
 const c=m.input.cases[0];c.requestIds.push(q.id);c.routes.push({streamId:'["T2","online"]',fromPoolId:'C',toPoolId:'C',fraction:1});c.onlineRecovery.push({poolId:'C',backlogWork:0,deadlineSeconds:10,evidenceIds:['CAP']});
 m.input.streams.push({id:'["T2","online"]',sqlModelId:'SQL-v1',normalShares:[{poolId:'C',fraction:1}]});
 c.jointServices.sources.push({streamId:'["T2","online"]',rate:50,unit:'db-tps'});
 for(const s of c.jointServices.services){s.contributions.push({streamId:'["T2","online"]',workPerSource:s.type==='GTM'?2:0});if(s.type==='GTM'){s.group='GTM-SYS';s.gtmTargetBasis='planned-success-rate';s.gtmScope=scope('GTM-SYS',['T1','T2']);s.constraints.dataValue=5;const r=m.material.capacityProfiles.records.find(r=>r.id===s.profileId);r.workload.dataValue=5;r.rate={unit:'gtm-op/s',basis:'raw',value:800,factor:.5};r.measurement.gtmFault.scope=structuredClone(s.gtmScope);r.measurement.gtmFault.operations.forEach(op=>op.rate*=2);}}
 c.dependencyServices.find(s=>s.type==='GTM').group='GTM-SYS';
 m.context.components.push({id:'D3',type:'DN',tenantId:'T2',group:'T2-DN-G1',role:'M',hostId:'H5'},{id:'D4',type:'DN',tenantId:'T2',group:'T2-DN-G1',role:'S',hostId:'H6'});
 m.context.performanceInstances.push(...['D3','D4'].map(id=>({instanceId:id,cpuPhysicalCores:8,memoryGb:32,diskTb:2,diskKnown:true,known:true})));
 m.material.infrastructure.hosts.forEach(h=>h.cpuPhysicalCores=64);
 const dn=structuredClone(c.jointServices.services.find(s=>s.type==='DN'));Object.assign(dn,{group:'T2-DN-G1',instanceId:'D3',role:'primary',profileId:'T2-DN-PROFILE',constraints:{...dn.constraints,dataValue:2},contributions:[{streamId:'["T1","online"]',workPerSource:0},{streamId:'["T2","online"]',workPerSource:1}]});
 const dnr=structuredClone(m.material.capacityProfiles.records.find(r=>r.id===c.jointServices.services.find(s=>s.type==='DN').profileId));dnr.id=dn.profileId;dnr.measurement.instanceId='D3';dnr.workload.dataValue=2;m.material.capacityProfiles.records.push(dnr);c.jointServices.services.push(dn);c.dependencyServices.push({type:'DN',group:dn.group,instanceId:'D3',role:'primary',dnRequestId:null,evidenceIds:['HA']});
 return refresh(m);
}
module.exports={make,makeShared,refresh,review,scope};
