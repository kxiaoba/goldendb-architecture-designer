import fs from'node:fs';import path from'node:path';import crypto from'node:crypto';import{createRequire}from'node:module';const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const require=createRequire(import.meta.url),comparison=require('../cn-controlled-comparison.js'),{addComparisonEvidence,attachComparison}=require('./cn-controlled-comparison-fixture.cjs'),bottleneck=require('../cn-bottleneck-review.js'),{attachBottleneck}=require('./cn-bottleneck-fixture.cjs'),replicationBacklog=require('../cn-replication-backlog.js'),{attachReplicationBacklog}=require('./cn-replication-backlog-fixture.cjs'),shortPeak=require('../cn-short-peak-observations.js'),{attachShortPeak}=require('./cn-short-peak-fixture.cjs'),queueObservation=require('../cn-shared-queue-observations.js'),{attachQueueObservation}=require('./cn-shared-queue-fixture.cjs'),sharedLinks=require('../cn-shared-link-observations.js'),{addSwitchUplink,attachSharedLink}=require('./cn-shared-link-fixture.cjs'),fieldCollection=require('../cn-field-collection.js'),{attachFieldCollection}=require('./cn-field-collection-fixture.cjs'),networkMapping=require('../cn-network-mapping.js'),{attachNetworkMapping}=require('./cn-network-mapping-fixture.cjs'),{attachMapping,LUN}=require('./cn-storage-mapping-fixture.cjs'),storage=require('../cn-storage-observations.js'),{attachStorage}=require('./cn-storage-fixture.cjs'),{attachEnvironment}=require('./cn-environment-fixture.cjs'),{attach}=require('./cn-envelope-fixture.cjs'),{makeInfrastructure}=require('./infrastructure-fixture.cjs'),{fillCapabilities}=require('./capability-fixture.cjs'),{attachNetwork}=require('./cn-network-fixture.cjs'),network=require('../cn-network-observations.js'),{attachReplicas}=require('./cn-replica-fixture.cjs'),replicas=require('../cn-replica-observations.js'),resources=require('../cn-resource-observations.js'),{attachResources}=require('./cn-resource-fixture.cjs'),routing=require('../cn-failover-routing.js'),joint=require('../cn-joint-services.js'),out=process.env.REMEDIATION_TEST_OUTPUT;fs.mkdirSync(out,{recursive:true});const b=await chromium.launch({channel:'chrome',headless:true}),p=await b.newPage({viewport:{width:1600,height:1100}}),results=[],errors=[],ck=(name,pass)=>results.push({name,pass:!!pass});p.on('pageerror',e=>errors.push(e.message));const load=async m=>{await p.locator('[data-file]').setInputFiles({name:'recovery-synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(m))});await p.waitForTimeout(100);},get=()=>p.evaluate(()=>getFailoverReview(latestDesignData)),download=async name=>{
 const model=await p.evaluate(()=>({sheets:buildExcelSheets(latestDesignData),plan:latestDesignData,review:getFailoverReview(latestDesignData)}));
 const button=p.locator('#downloadExcelBtn');
 await p.waitForFunction(()=>document.getElementById('downloadExcelBtn')?.dataset.busy!=='true');
 try{
  // This click also builds the full workbook synchronously on the page.
  await button.click({timeout:45000});
  const prepared=p.locator('#preparedFullExcel');
  await prepared.waitFor({state:'visible',timeout:10000});
  const pending=p.waitForEvent('download',{timeout:15000,predicate:item=>item.suggestedFilename().endsWith('.xlsx')});
  const [file]=await Promise.all([pending,prepared.click({timeout:10000})]);
  console.log('Downloaded prepared Excel '+name);
  const failure=await file.failure();
  if(failure)throw Error(failure);
  await file.saveAs(path.join(out,name+'.xlsx'));
 }catch(error){
  throw Error('Excel '+name+' did not download: '+(await button.getAttribute('title'))+' / '+(await button.textContent()),{cause:error});
 }
 fs.writeFileSync(path.join(out,name+'-expected.json'),JSON.stringify(model,null,2));
};
// Keep synthetic identifiers short: nested evidence bindings must fit the existing 4 MiB ceiling.
async function selectPlanningFixture(page){
  await page.evaluate(()=>{
    globalThis.setSyntheticPlanningInputs=()=>{
      $('planningProduct').value='v6-distributed';$('planningBuild').value='6.2.1';
      $('onlineSizingBasis').value='converted';$('sqlPerTxn').value=20;$('sqlPerTxnSource').value='Test';
      for(const role of ['gtm','management']){
        $(role+'InstanceCores').value=4;$(role+'InstanceMemory').value=8;$(role+'InstanceSource').value='Test';
      }
    };
    setSyntheticPlanningInputs();render();
  });
}
function fill(x,context){const m=structuredClone(x);Object.assign(m.design,{id:'S',revision:'r1',targetVersion:context.snapshot.product.targetVersion,environmentId:'T'});const zones=[...new Set(context.hostZones.map(h=>h.zone))];m.topology.clusters=[{id:'C'}];m.topology.dcs=zones.map(z=>({id:'D'+z,region:'SYNTHETIC'}));m.topology.azs=zones.map(z=>({id:'Z'+z,dcId:'D'+z}));m.topology.racks=zones.map(z=>({id:'R'+z,azId:'Z'+z,powerDomain:'P'+z,networkDomain:'N'+z}));m.topology.hosts.forEach(h=>{const z=context.hostZones.find(v=>v.id===h.id).zone;Object.assign(h,{physicalId:'S'+h.id.slice('Server-'.length),clusterId:'C',azId:'Z'+z,rackId:'R'+z})});m.infrastructure=makeInfrastructure(context,m.design.targetVersion);for(const h of m.infrastructure.hosts)Object.assign(h,{cpuPhysicalCores:256,memoryGiB:4096,dataUsableGiB:100000});m.evidence.forEach(e=>Object.assign(e,{designId:m.design.id,revision:'r1',targetVersion:context.snapshot.product.targetVersion,environmentId:'T',source:'t:'+e.id,sourceVersion:'r1',sha256:'a'.repeat(64),collectedAt:'2026-01-01T00:00:00Z',validUntil:'2099-01-01T00:00:00Z',owner:'T',result:'pass',limitations:'Synthetic'}));return addComparisonEvidence(fillCapabilities(addSwitchUplink(fillCapabilities(m,context)),context));}try{
await p.goto('file://'+path.resolve('goldendb-architecture-designer/index.html')+'?inputs=all');
// Exercise the user-initiated link for all workbooks. Standard export tests cover the automatic path.
await p.evaluate(()=>{
  document.addEventListener('click',event=>{
    if(!event.isTrusted&&event.target.matches('#preparedFullExcel'))event.preventDefault();
  },true);
});
await selectPlanningFixture(p);ck('ordinary-plan-no-empty-observation-sheets',await p.evaluate(()=>!buildExcelSheets(latestDesignData).some(s=>['共享资源去重','受控对照证据','多资源同窗核对','DN复制积压核对','短区间与设备高水位','端口与出口队列','共享链路区间计数','现场采集核对','网络接口与共享链路','存储设备映射','块设备区间观测','物理网卡区间观测','DN副本采集核对','联合资源观测','恢复观测','追赶曲线','联合服务负载','未决事务核对','故障覆盖矩阵','跑批全窗口观测'].includes(s.name))));ck('helper-hidden-before-cases',await p.locator('[data-cn-recovery-template]').isHidden());
await p.evaluate(()=>{resetForm();setSyntheticPlanningInputs();$('deploymentMode').value='local2az';$('growthFactor').value='1';const t=businessTenantSpecs[0];renderWorkloadEditor(t,0);Object.assign(t,{qps:16000,workloadMode:'split',onlineSqlPerTxn:20,onlineCoreTps:50,onlineBenchmarkSource:'Test',onlineCount:4,batchCount:2,batchRateMode:'work',batchAmount:360000,batchWindow:1,batchCoreTps:100,batchCpuLimit:.7,batchGrowth:1,batchWindowCheck:true,batchEfficiency:.8,batchLostCn:0,batchPauseMinutes:5,batchRetryRatio:.1,batchBenchmarkSource:'Test',jointDnTps:1000});render();const plan=latestDesignData.tenantPlans[0];t.dnGroupDataInput=JSON.stringify(Array(plan.shardCount).fill(plan.futureDataTb/plan.shardCount));render();});
const payload=await p.evaluate(()=>{const context=getProductionContext(latestDesignData);return {context,material:GoldenDBProductionContract.template(context),plan:JSON.stringify(latestDesignData)}}),context=payload.context;let material=attach(fill(payload.material,context),context);const first=context.cnPools.find(x=>x.workloadKey==='online'&&x.az==='0'),lost=[context.components.find(c=>c.id===first.memberIds[0]).hostId],caseId='PARTIAL-HOST';
for(const pool of context.cnPools){const base=material.cnEnvelope.points.find(x=>x.poolId===pool.id),source=material.capacityProfiles.records.find(x=>x.id===base.profileId),record=structuredClone(source),point=structuredClone(base),q=structuredClone(material.cnEnvelope.requests.find(x=>x.poolId===pool.id));record.id='PART-'+source.id;record.scenario='host-loss';record.measurement.unavailableHostIds=[...lost];record.rate={basis:'safe',factor:null,unit:pool.unit,value:pool.workloadKey==='online'?(pool.az==='0'?352:528):(pool.az==='0'?70:90)};point.id='PART-'+base.id;point.profileId=record.id;point.caseId=caseId;point.run={id:'partial-joint',start:'2026-10-02T00:00:00Z',end:'2026-10-02T01:00:00Z'};point.activeCnIds=point.activeCnIds.filter(id=>!lost.includes(context.components.find(c=>c.id===id).hostId));q.id='PART-'+q.id;q.pointId=point.id;q.caseId=caseId;q.unavailableHostIds=[...lost];q.targetScope='routed';q.window=null;material.capacityProfiles.records.push(record);material.cnEnvelope.points.push(point);material.cnEnvelope.requests.push(q);}
material=attachEnvironment(material,context);material.cnEnvelope.failover=routing.template(context,material);const routes=[];for(const s of material.cnEnvelope.failover.streams){s.sqlModelId='SQL-v1';s.normalShares.forEach((x,i)=>x.fraction=i?.6:.4);for(const x of s.normalShares)routes.push({streamId:s.id,fromPoolId:x.poolId,toPoolId:x.poolId,fraction:x.fraction});}
const c={id:caseId,scenario:'host-loss',unavailableHostIds:lost,additionalTransitionSeconds:30,routes,requestIds:material.cnEnvelope.requests.filter(x=>x.caseId===caseId).map(x=>x.id),evidenceIds:material.evidence.filter(x=>['network','capacity','ha'].includes(x.category)).map(x=>x.id),onlineRecovery:context.cnPools.filter(x=>x.workloadKey==='online').map(pool=>({poolId:pool.id,backlogWork:pool.az==='0'?320:480,deadlineSeconds:10,evidenceIds:[material.evidence.find(e=>e.category==='capacity').id]})),dependencyServices:[]};const groups=new Map();for(const x of context.components.filter(x=>['DN','GTM'].includes(x.type))){const key=JSON.stringify([x.type,x.group]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(x);}for(const xs of groups.values()){const target=xs.find(x=>!lost.includes(x.hostId)&&(x.type==='GTM'||x.role==='M'));c.dependencyServices.push({type:target.type,group:target.group,instanceId:target.id,role:target.type==='DN'?'primary':'gtm-serving',dnRequestId:null,evidenceIds:[material.evidence.find(e=>e.category==='ha').id]});}material.cnEnvelope.failover.cases=[c];await load(material);let r=await get();fs.writeFileSync(path.join(out,'initial-report.json'),JSON.stringify({report:await p.evaluate(()=>getProductionReport(latestDesignData)),review:r},null,2));
ck('partial-online-and-batch-points-match',r.rows.length===4&&r.rows.every(x=>x.matched));ck('partial-capacity-below-full-target-not-rejected',r.rows.filter(x=>!x.numWork).every(x=>x.safeRate<context.cnPools.find(p=>p.id===x.poolId).targetRate));ck('backlog-uses-spare-capacity',r.cases[0]?.recoveryRows.length===2&&r.cases[0].recoveryRows.every(x=>x.modelPassed&&x.drainSeconds===10&&x.requiredRate===x.serviceRate));ck('no-RTO-or-recovery-approval',!r.canRecover&&!r.canDeploy&&r.backlogRecoveryStatus==='未评估'&&r.cases[0].backlogModelStatus.includes('实测未验证'));ck('DN-service-state-not-capacity-certification',r.cases[0].services.some(x=>x.type==='DN'&&x.localSafeRate===null)&&r.cases[0].services.find(x=>x.type==='GTM').capacityStatus.includes('未建模'));ck('scoped-requests-never-full-pool-positive-rows',await p.evaluate(()=>getProductionReport(latestDesignData).rows.filter(x=>x.category==='cn-envelope'&&x.label.includes('PART-')).every(x=>x.safeRate===null&&x.status==='测量条件待路由目标核对')));ck('scoped-request-not-general-candidate',await p.evaluate(()=>!getMeasuredCnCandidates(latestDesignData).rows.some(x=>x.requestId.startsWith('PART-'))));ck('physical-plan-unchanged',await p.evaluate(s=>JSON.stringify(latestDesignData)===s,payload.plan));ck('friendly-labels-for-new-recovery-and-service-results',r.cases[0].recoveryRows.every(x=>x.poolLabel.includes('租户1')&&!x.poolLabel.startsWith('['))&&r.cases[0].services.every(x=>!x.instanceLabel.startsWith('[')&&x.roleLabel.includes('声明')));ck('new-sheet-same-source-and-width',await p.evaluate(()=>{const rows=recoveryReviewRows(latestDesignData),c=getFailoverReview(latestDesignData).cases[0];return rows.length===c.recoveryRows.length+c.services.length&&rows.every(x=>x.length===12)}));
const without=structuredClone(material);delete without.cnEnvelope.failover.cases[0].onlineRecovery;delete without.cnEnvelope.failover.cases[0].dependencyServices;await load(without);ck('helper-visible-for-existing-case',await p.locator('[data-cn-recovery-template]').isVisible());const pending=p.waitForEvent('download');await p.locator('[data-cn-recovery-template]').click();await(await pending).saveAs(path.join(out,'recovery-template.json'));const template=JSON.parse(fs.readFileSync(path.join(out,'recovery-template.json'),'utf8'));ck('template-keeps-routing-and-measurements',JSON.stringify(template.capacityProfiles)===JSON.stringify(material.capacityProfiles)&&JSON.stringify(template.cnEnvelope.failover.cases[0].routes)===JSON.stringify(c.routes)&&JSON.stringify(template.cnEnvelope.requests)===JSON.stringify(material.cnEnvelope.requests));ck('template-never-guesses-zero-backlog-or-primary',template.cnEnvelope.failover.cases[0].onlineRecovery.every(x=>x.backlogWork===null&&x.deadlineSeconds===null)&&template.cnEnvelope.failover.cases[0].dependencyServices.every(x=>x.instanceId===null&&x.role===null&&x.dnRequestId===null)&&template.cnEnvelope.failover.cases[0].batchObservations.every(x=>x.runId===null&&x.windowStartedAt===null&&!x.samples.length));await load(template);ck('template-reimport-no-false-recovery',(await get()).cases[0].recoveryRows.every(x=>!x.modelPassed&&x.drainSeconds===null));await load(material);
await download('recovery-positive');const jsonDownload=p.waitForEvent('download');await p.locator('[data-report]').click();await(await jsonDownload).saveAs(path.join(out,'recovery-check.json'));const actual=JSON.parse(fs.readFileSync(path.join(out,'recovery-check.json'),'utf8'));ck('actual-JSON-has-conditional-model-not-approval',actual.report.cnFailoverReport.cases[0].recoveryRows.every(x=>x.modelPassed&&x.canRecover===false)&&actual.report.cnFailoverReport.canRecover===false);
const observed=structuredClone(material);const onlineTargets=r.rows.filter(x=>!x.numWork);for(const x of observed.cnEnvelope.failover.cases[0].onlineRecovery){const row=onlineTargets.find(v=>v.poolId===x.poolId),point=observed.cnEnvelope.points.find(v=>v.id===row.pointId);x.backlogWork=context.cnPools.find(v=>v.id===x.poolId).az==='0'?3:4;x.observation={runId:point.run.id,startedAt:point.run.start,unit:row.unit,workBasis:'distinct-business-work',latencyBasis:'offered-to-success',maxSampleGapSeconds:5,holdSeconds:10,jointPointIds:observed.cnEnvelope.points.filter(v=>v.caseId===caseId).map(v=>v.id),evidenceIds:[...x.evidenceIds],samples:[0,5,10,15].map(tSeconds=>({tSeconds,newWork:row.targetRate*tSeconds,completedWork:tSeconds?x.backlogWork+row.targetRate*tSeconds:0,outstandingWork:tSeconds?0:x.backlogWork,abandonedWork:0,endToEndP99Ms:tSeconds?10:null}))};}
await load(observed);r=await get();ck('observed-curve-with-continuing-load',r.cases[0].recoveryRows.every(x=>x.observation.observationMatched&&x.observation.clearBySeconds===5&&x.observation.heldSeconds===10));ck('observation-never-approves-recovery',r.cases[0].recoveryRows.every(x=>!x.observation.canRecover&&!x.observation.authenticated)&&!r.canRecover);ck('observation-view-and-curves-same-source',await p.evaluate(()=>recoveryObservationRows(latestDesignData).length===2&&recoveryCurveRows(latestDesignData).length===8));ck('observations-render-readable-labels',(await p.locator('.recovery-observation').allTextContents()).some(x=>x.includes('上界 5')&&x.includes('保持 10')));await download('observations-positive');const obsDownload=p.waitForEvent('download');await p.locator('[data-report]').click();await(await obsDownload).saveAs(path.join(out,'observations-check.json'));const obsJson=JSON.parse(fs.readFileSync(path.join(out,'observations-check.json'),'utf8'));ck('actual-JSON-observed-not-certified',obsJson.report.cnFailoverReport.cases[0].recoveryRows.every(x=>x.observation.observationMatched&&!x.observation.authenticated)&&!obsJson.report.canDeploy);
const invalidObserved=structuredClone(observed);invalidObserved.cnEnvelope.failover.cases[0].onlineRecovery[0].observation.samples[1].completedWork++;await load(invalidObserved);ck('ledger-mismatch-blocks-parent-and-positive-curve',!(await get()).rows.length&&await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='observation-conservation')));await download('observations-blocked');const badObs=p.waitForEvent('download');await p.locator('[data-report]').click();await(await badObs).saveAs(path.join(out,'observations-blocked-check.json'));const badJson=JSON.parse(fs.readFileSync(path.join(out,'observations-blocked-check.json'),'utf8'));ck('actual-JSON-ledger-error-no-positive-capacity',badJson.report.cnFailoverReport===null&&!badJson.report.canDeploy);
const lowObserved=structuredClone(observed);for(const x of lowObserved.cnEnvelope.failover.cases[0].onlineRecovery){for(const v of x.observation.samples.slice(1)){v.newWork-=100;v.completedWork-=100;}}await load(lowObserved);ck('low-new-load-keeps-model-but-not-observed-recovery',(await get()).cases[0].recoveryRows.every(x=>x.modelPassed&&!x.observation.observationMatched&&x.observation.issues.some(i=>i.code==='observation-fresh-load')));
const lateObserved=structuredClone(observed);lateObserved.cnEnvelope.failover.cases[0].onlineRecovery[0].observation.samples[1].endToEndP99Ms=9999;await load(lateObserved);ck('end-to-end-SLO-insufficient-not-a-recovery-pass',!(await get()).cases[0].recoveryRows[0].observation.observationMatched);await load(observed);
const jointMaterial=joint.templateCases(context,attachEnvironment(observed,context));const jointReady=attachEnvironment(jointMaterial,context);Object.assign(jointMaterial,jointReady);const jc=jointMaterial.cnEnvelope.failover.cases[0],jm=jc.jointServices;jm.run={...jointMaterial.cnEnvelope.points.find(x=>x.caseId===caseId).run};jm.evidenceIds=jointMaterial.evidence.filter(x=>['capacity','ha'].includes(x.category)).map(x=>x.id);const modelRows=(await get()).rows;for(const src of jm.sources){const rs=modelRows.filter(x=>x.streamId===src.streamId);src.rate=Math.min(...rs.map(x=>x.safeRate/x.routedFraction));src.unit=context.cnPools.find(x=>x.id===rs[0].poolId).unit;}
for(const [i,s]of jm.services.entries()){const target=context.components.find(x=>x.id===s.instanceId),tenant=context.snapshot.tenantPlans.find(x=>x.tenantId===target.tenantId),group=Number(target.group.match(/-DN-G(\d+)$/)?.[1]),source=jointMaterial.capacityProfiles.records.find(x=>x.scenario==='host-loss');s.profileId='MIXED-'+i;s.mixModelId='SYNTHETIC-MIX-MODEL-'+i;s.partitionModelId=s.type==='DN'?'SYNTHETIC-PARTITION':null;s.unit=s.type==='DN'?'local-txn/s':'gtm-op/s';s.constraints={dataValue:s.type==='DN'?tenant.dnGroupDataTb[group-1]:tenant.futureDataTb,dataUnit:'TB',concurrency:64,maxP99Ms:20,maxErrorRatio:.01};s.contributions.forEach(x=>{const src=jm.sources.find(y=>y.streamId===x.streamId);x.workPerSource=s.type==='GTM'?(src.unit==='db-tps'?2:.5):src.unit==='db-tps'?(group===1?.6:.4):(group===1?2:1)});s.hotKeyRate=s.type==='DN'?10:null;if(s.type==='GTM')s.transactionState={cohortId:'SYNTHETIC-GTID-COHORT',observedAt:jm.run.end,before:7,resolvedCommit:5,resolvedRollback:2,after:0,duplicateCommitCount:0,missingCommitCount:0,evidenceIds:[jointMaterial.evidence.find(x=>x.category==='ha').id]};const r=structuredClone(source);Object.assign(r,{id:s.profileId,component:s.type==='DN'?'dn':'gtm',scope:'single-instance',measurement:{instanceId:s.instanceId,unavailableHostIds:[...lost],run:{...jm.run}},workload:{sqlModelId:s.mixModelId,dataValue:s.constraints.dataValue,dataUnit:'TB',concurrency:64,durationSeconds:3600},rate:{unit:s.unit,basis:'safe',value:4000,factor:null}});jointMaterial.capacityProfiles.records.push(r);}
await load(jointMaterial);r=await get();fs.writeFileSync(path.join(out,'joint-initial-report.json'),JSON.stringify({context,material:jointMaterial,review:r,report:await p.evaluate(()=>getProductionReport(latestDesignData))},null,2));ck('joint-DN-and-GTM-profiles-integrated',r.cases[0].jointReport.jointMatched&&r.cases[0].jointReport.rows.length===3);ck('DN-mix-not-evenly-divided-CN-TPS',r.cases[0].jointReport.rows.filter(x=>x.type==='DN').some(x=>x.targetRate===828)&&r.cases[0].jointReport.rows.filter(x=>x.type==='DN').some(x=>x.targetRate===502));ck('GTM-uses-explicit-operation-model',r.cases[0].jointReport.rows.find(x=>x.type==='GTM').targetRate===1835&&r.cases[0].jointReport.rows.find(x=>x.type==='GTM').unit==='gtm-op/s');ck('GTM-fixed-cohort-is-not-consistency-certification',r.cases[0].jointReport.transactions[0].matched&&!r.cases[0].jointReport.canRecover&&!r.cases[0].jointReport.authenticated);ck('joint-rows-use-readable-instance-labels',r.cases[0].jointReport.rows.every(x=>!x.instanceLabel.startsWith('[')&&x.roleLabel.includes('声明')));ck('joint-export-source-widths',await p.evaluate(()=>jointServiceRows(latestDesignData).every(x=>x.length===9)&&jointTransactionRows(latestDesignData).every(x=>x.length===10)));await download('joint-positive');const jd=p.waitForEvent('download');await p.locator('[data-report]').click();await(await jd).saveAs(path.join(out,'joint-check.json'));
let jb=structuredClone(jointMaterial);jb.cnEnvelope.failover.cases[0].jointServices.services.find(x=>x.type==='GTM').transactionState.resolvedCommit++;await load(jb);ck('bad-GTID-ledger-withdraws-parent-and-capacity-records',!(await get()).rows.length&&await p.evaluate(()=>getProductionReport(latestDesignData).rows.filter(x=>x.category==='capacity-profile').every(x=>x.safeRate===null)));await download('joint-blocked');const bd=p.waitForEvent('download');await p.locator('[data-report]').click();await(await bd).saveAs(path.join(out,'joint-blocked-check.json'));
jb=structuredClone(jointMaterial);jb.cnEnvelope.failover.cases[0].jointServices.services.find(x=>x.type==='GTM').transactionState.duplicateCommitCount=1;await load(jb);ck('duplicate-commit-does-not-pass-joint-conditions',!(await get()).cases[0].jointReport.jointMatched);
jb=structuredClone(jointMaterial);jb.capacityProfiles.records.find(x=>x.component==='gtm').rate.unit='db-tps';await load(jb);ck('GTM-TPS-shortcut-is-blocked',!(await get()).rows.length&&await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='profile-rate-unit')));await load(jointMaterial);
r=await get();ck('coverage-enumerates-all-assets-and-DCs-not-just-one-case',r.failureCoverage.rows.length===context.hostIds.length+2&&r.failureCoverage.capacityCovered===1&&r.failureCoverage.recoveryObserved===0&&!r.failureCoverage.allModeledObservationsCovered);
const lifecycleMaterial=structuredClone(jointMaterial),lc=lifecycleMaterial.cnEnvelope.failover.cases[0];lc.batchObservations=r.rows.filter(x=>x.numWork!=null).map(row=>{const pool=context.cnPools.find(p=>p.id===row.poolId),point=lifecycleMaterial.cnEnvelope.points.find(p=>p.id===row.pointId),total=pool.window.totalSeconds;return {poolId:pool.id,runId:point.run.id,windowStartedAt:point.run.start,unit:pool.unit,maxSampleGapSeconds:total/4,evidenceIds:[lifecycleMaterial.evidence.find(e=>e.category==='capacity').id],samples:[0,1,2,3,4].map(i=>({tSeconds:total*i/4,completedWork:row.numWork*i/4,remainingWork:row.numWork-row.numWork*i/4,failedWork:0,duplicateWork:0}))}});await load(lifecycleMaterial);r=await get();ck('whole-batch-window-observations-integrated',r.cases[0].batchReport.observationsMatched&&r.cases[0].batchReport.rows.length===2&&r.cases[0].batchReport.rows.every(x=>x.completedWork===x.assignedWork&&x.remainingWork===0));ck('one-observed-failure-does-not-certify-complete-coverage',r.failureCoverage.recoveryObserved===1&&!r.failureCoverage.allModeledObservationsCovered&&r.failureCoverage.rows.filter(x=>x.recoveryMatched).length===1);ck('resource-and-consistency-stay-unassessed',r.failureCoverage.resourcesStatus==='未评估'&&r.failureCoverage.consistencyStatus==='未认证'&&!r.failureCoverage.canRecover);ck('lifecycle-Excel-uses-same-source-and-fixed-columns',await p.evaluate(()=>failureCoverageRows(latestDesignData).every(x=>x.length===8)&&batchObservationRows(latestDesignData).length===2&&batchObservationRows(latestDesignData).every(x=>x.length===7)));await download('lifecycle-positive');const ld=p.waitForEvent('download');await p.locator('[data-report]').click();await(await ld).saveAs(path.join(out,'lifecycle-check.json'));const lifeJson=JSON.parse(fs.readFileSync(path.join(out,'lifecycle-check.json'),'utf8'));ck('actual-JSON-has-batch-and-partial-catalogue-not-approval',lifeJson.report.cnFailoverReport.cases[0].batchReport.observationsMatched&&lifeJson.report.cnFailoverReport.failureCoverage.recoveryObserved===1&&!lifeJson.report.canDeploy);
let lb=structuredClone(lifecycleMaterial);lb.cnEnvelope.failover.cases[0].batchObservations[0].samples[1].completedWork++;await load(lb);ck('bad-batch-ledger-withdraws-parent-report',!(await get()).cases.length&&await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='batch-observation-ledger')));await download('lifecycle-blocked');const badLife=p.waitForEvent('download');await p.locator('[data-report]').click();await(await badLife).saveAs(path.join(out,'lifecycle-blocked-check.json'));
lb=structuredClone(lifecycleMaterial);lb.cnEnvelope.failover.cases[0].batchObservations[0].samples.pop();await load(lb);r=await get();ck('short-batch-test-does-not-cover-recovery',!r.cases[0].batchReport.observationsMatched&&r.failureCoverage.recoveryObserved===0&&r.failureCoverage.capacityCovered===1);
lb=structuredClone(lifecycleMaterial);lb.cnEnvelope.failover.cases[0].batchObservations[0].samples.at(-1).duplicateWork=1;await load(lb);ck('duplicate-batch-completion-never-counts-as-full-window-success',!(await get()).cases[0].batchReport.observationsMatched);
lb=structuredClone(lifecycleMaterial);const batchPoint=lb.cnEnvelope.points.find(p=>p.caseId===caseId&&context.cnPools.find(x=>x.id===p.poolId).workloadKey==='batch');lb.capacityProfiles.records.find(x=>x.id===batchPoint.profileId).measurement.run={...batchPoint.run,id:'OTHER'};await load(lb);ck('CN-explicit-record-run-is-bound-to-count-point',!(await get()).cases.length&&await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='cn-run-record-binding')));await load(lifecycleMaterial);

const resourceMaterial=attachResources(context,lifecycleMaterial);await load(resourceMaterial);r=await get();ck('resource-all-survivors-and-DNs-same-run',r.cases[0].resourceReport.declarationsMatched&&r.cases[0].resourceReport.rows.length===context.hostIds.filter(id=>!lost.includes(id)).length*7+c.dependencyServices.filter(x=>x.type==='DN').length*2);ck('resource-never-hardware-or-production-approval',!r.cases[0].resourceReport.resourcesValidated&&!r.cases[0].resourceReport.authenticated&&!r.canDeploy);ck('resource-view-and-export-same-source',await p.evaluate(()=>resourceObservationRows(latestDesignData).length===getFailoverReview(latestDesignData).cases[0].resourceReport.rows.length));ck('resource-summary-readable',(await p.locator('.resource-observations > summary').textContent()).includes('1 / 1个声明条件满足'));await download('resources-positive');const rd=p.waitForEvent('download');await p.locator('[data-report]').click();await(await rd).saveAs(path.join(out,'resources-check.json'));const rj=JSON.parse(fs.readFileSync(path.join(out,'resources-check.json'),'utf8'));ck('resource-actual-JSON-not-certified',rj.report.cnFailoverReport.cases[0].resourceReport.declarationsMatched&&!rj.report.cnFailoverReport.cases[0].resourceReport.resourcesValidated&&!rj.report.canDeploy);
let rb=structuredClone(resourceMaterial);rb.cnEnvelope.failover.cases[0].resourceObservations.metrics[0].samples[1].value=99;await load(rb);r=await get();ck('resource-over-limit-withdraws-all-positive-extrema',!r.cases[0].resourceReport.declarationsMatched&&r.cases[0].resourceReport.rows.every(x=>x.observed===null&&!x.matched)&&r.cases[0].resourceReport.issues.some(x=>x.code==='resource-threshold'));await download('resources-threshold');
rb=structuredClone(resourceMaterial);rb.cnEnvelope.failover.cases[0].resourceObservations.run.id='other';await load(rb);ck('resource-run-error-blocks-parent',(await get()).cases.length===0&&await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='resource-run')));await download('resources-blocked');const rbd=p.waitForEvent('download');await p.locator('[data-report]').click();await(await rbd).saveAs(path.join(out,'resources-blocked-check.json'));ck('resource-blocked-JSON-withdraws-parent',JSON.parse(fs.readFileSync(path.join(out,'resources-blocked-check.json'),'utf8')).report.cnFailoverReport===null);
await load(resourceMaterial);const rt=p.waitForEvent('download');await p.locator('[data-cn-recovery-template]').click();await(await rt).saveAs(path.join(out,'resource-preserved-template.json'));const keptResource=JSON.parse(fs.readFileSync(path.join(out,'resource-preserved-template.json'),'utf8')).cnEnvelope.failover.cases[0].resourceObservations;delete keptResource.replicaObservations;delete keptResource.networkObservations;ck('resource-template-preserves-measured-content',JSON.stringify(keptResource)===JSON.stringify(resourceMaterial.cnEnvelope.failover.cases[0].resourceObservations));


const replicaMaterial=attachReplicas(context,resourceMaterial);await load(replicaMaterial);r=await get();const replicaReport=r.cases[0].resourceReport.replicaReport;ck('replica-full-current-DN-catalogue',replicaReport.declarationsMatched&&replicaReport.rows.length===replicas.catalogue(context,replicaMaterial.cnEnvelope.failover.cases[0]).members.length);ck('replica-friendly-Excel-labels',await p.evaluate(()=>replicaObservationRows(latestDesignData).every(x=>x[1].includes('租户')&&x[2].includes('Server')&&!x[2].startsWith('['))));ck('replica-reported-not-certified',!replicaReport.collectionCertified&&!replicaReport.authenticated&&!r.canDeploy);ck('replica-source-to-Excel',await p.evaluate(()=>replicaObservationRows(latestDesignData).length===getFailoverReview(latestDesignData).cases[0].resourceReport.replicaReport.rows.length));ck('replica-readable-summary',(await p.locator('.resource-observations').textContent()).includes('DN副本明细：幸存DN副本声明与组汇总满足'));await download('replicas-positive');const rp=p.waitForEvent('download');await p.locator('[data-report]').click();await(await rp).saveAs(path.join(out,'replicas-check.json'));const rpJson=JSON.parse(fs.readFileSync(path.join(out,'replicas-check.json'),'utf8'));ck('replica-actual-JSON-scope-not-production',rpJson.report.cnFailoverReport.cases[0].resourceReport.replicaReport.declarationsMatched&&!rpJson.report.canDeploy);
let rbad=structuredClone(replicaMaterial);rbad.cnEnvelope.failover.cases[0].resourceObservations.replicaObservations.members[0].samples[0].state='unknown';await load(rbad);r=await get();ck('replica-unknown-state-no-positive-member',!r.cases[0].resourceReport.replicaReport.declarationsMatched&&r.cases[0].resourceReport.replicaReport.rows.every(x=>x.maxLagSeconds===null));ck('replica-localized-fix-suggestion',(await p.locator('.resource-observations').textContent()).includes('未证明该区间持续复制'));await download('replicas-unknown');
rbad=structuredClone(replicaMaterial);rbad.cnEnvelope.failover.cases[0].resourceObservations.replicaObservations.members[0].samples[0].lagSeconds=1.5;await load(rbad);ck('replica-max-ledger-error-blocks-parent',!(await get()).cases.length&&await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='replica-max-ledger')));await download('replicas-blocked');const rpb=p.waitForEvent('download');await p.locator('[data-report]').click();await(await rpb).saveAs(path.join(out,'replicas-blocked-check.json'));ck('replica-actual-blocked-JSON-no-capacity',JSON.parse(fs.readFileSync(path.join(out,'replicas-blocked-check.json'),'utf8')).report.cnFailoverReport===null);
await load(replicaMaterial);const rtpl=p.waitForEvent('download');await p.locator('[data-cn-recovery-template]').click();await(await rtpl).saveAs(path.join(out,'replica-preserved-template.json'));ck('replica-template-keeps-actual-details',JSON.stringify(JSON.parse(fs.readFileSync(path.join(out,'replica-preserved-template.json'),'utf8')).cnEnvelope.failover.cases[0].resourceObservations.replicaObservations)===JSON.stringify(replicaMaterial.cnEnvelope.failover.cases[0].resourceObservations.replicaObservations));


const networkMaterial=attachNetwork(context,replicaMaterial);await load(networkMaterial);r=await get();const nr=r.cases[0].resourceReport.networkReport;ck('network-physical-interface-catalogue-complete',nr.declarationsMatched&&nr.expectedInterfaces===context.hostIds.length-lost.length&&nr.rows.every(x=>x.maxTxIntervalAverageGbps===.5&&x.maxRxIntervalAverageGbps===.25));ck('network-not-instant-peak-or-shared-link-approval',!nr.instantPeakValidated&&!nr.sharedLinkValidated&&!nr.collectionCertified&&!r.canDeploy);ck('network-does-not-invalidate-existing-replica-declaration',r.cases[0].resourceReport.replicaReport.declarationsMatched);ck('network-view-excel-same-source',await p.evaluate(()=>networkObservationRows(latestDesignData).length===getFailoverReview(latestDesignData).cases[0].resourceReport.networkReport.rows.length));ck('network-readable-average-label',(await p.locator('.resource-observations').textContent()).includes('物理网卡区间均值声明满足'));await download('network-positive');const nd=p.waitForEvent('download');await p.locator('[data-report]').click();await(await nd).saveAs(path.join(out,'network-check.json'));const nj=JSON.parse(fs.readFileSync(path.join(out,'network-check.json'),'utf8'));ck('network-actual-JSON-exact-counters-not-production',nj.report.cnFailoverReport.cases[0].resourceReport.networkReport.declarationsMatched&&!nj.report.canDeploy&&typeof nj.material.cnEnvelope.failover.cases[0].resourceObservations.networkObservations.interfaces[0].samples[0].txBytes==='string');
let nb=structuredClone(networkMaterial);nb.cnEnvelope.failover.cases[0].resourceObservations.networkObservations.interfaces[0].samples[1].txBytes='0';await load(nb);r=await get();ck('counter-reset-withdraws-entire-network-declaration',!r.cases[0].resourceReport.networkReport.declarationsMatched&&r.cases[0].resourceReport.networkReport.rows.every(x=>x.maxTxIntervalAverageGbps===null&&!x.intervals.length));ck('network-localized-fix-suggestion',(await p.locator('.resource-observations').textContent()).includes('计数器回退'));await download('network-reset');
nb=structuredClone(networkMaterial);nb.cnEnvelope.failover.cases[0].resourceObservations.networkObservations.interfaces.pop();await load(nb);ck('missing-physical-interface-blocks-parent',!(await get()).cases.length&&await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='net-observation-coverage')));await download('network-blocked');const nbd=p.waitForEvent('download');await p.locator('[data-report]').click();await(await nbd).saveAs(path.join(out,'network-blocked-check.json'));ck('network-blocked-actual-JSON-no-fault-capacity',JSON.parse(fs.readFileSync(path.join(out,'network-blocked-check.json'),'utf8')).report.cnFailoverReport===null);
await load(networkMaterial);const nt=p.waitForEvent('download');await p.locator('[data-cn-recovery-template]').click();await(await nt).saveAs(path.join(out,'network-preserved-template.json'));ck('network-template-preserves-existing-data-and-independent-replica-binding',JSON.stringify(JSON.parse(fs.readFileSync(path.join(out,'network-preserved-template.json'),'utf8')).cnEnvelope.failover.cases[0].resourceObservations)===JSON.stringify(networkMaterial.cnEnvelope.failover.cases[0].resourceObservations));

const storageMaterial = attachStorage(context, networkMaterial);
await load(storageMaterial);
r = await get();
const sr = r.cases[0].resourceReport.storageReport;
ck('storage-declaration-exact-rates', sr.declarationsMatched && sr.expectedDevices === context.hostIds.length - lost.length &&
  sr.rows.every(row => row.maxAverageIops === 40 && row.maxAverageMiBps === 10 && row.intervalCount === 2));
ck('storage-is-separate-from-network-and-production', r.cases[0].resourceReport.networkReport.declarationsMatched &&
  !sr.instantPeakValidated && !sr.collectionCertified && !sr.canDeploy && !r.canDeploy);
ck('storage-excel-rows-match-report', await p.evaluate(() => storageObservationRows(latestDesignData).length ===
  getFailoverReview(latestDesignData).cases[0].resourceReport.storageReport.rows.length));
ck('storage-readable-status', (await p.locator('.resource-observations').textContent()).includes('本地整盘区间均值声明满足'));
await download('storage-positive');
const diskDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await diskDownload).saveAs(path.join(out, 'storage-check.json'));
const storageJson = JSON.parse(fs.readFileSync(path.join(out, 'storage-check.json'), 'utf8'));
ck('actual-storage-json-preserves-uint64', typeof storageJson.material.cnEnvelope.failover.cases[0].storageObservations
  .observations[0].samples[0].readCompleted === 'string');
const resetDisk = structuredClone(storageMaterial);
resetDisk.cnEnvelope.failover.cases[0].storageObservations.observations[0].samples[1].counterEpoch = 'restarted';
await load(resetDisk);
r = await get();
ck('storage-reset-clears-rates-and-retains-network', r.cases[0].resourceReport.networkReport.declarationsMatched &&
  r.cases[0].resourceReport.storageReport.rows.every(row => row.maxAverageIops === null && row.intervals.length === 0));
ck('storage-reset-asks-for-recollection', (await p.locator('.resource-observations').textContent()).includes('采集代次变更'));
await download('storage-reset');
const badDisk = structuredClone(storageMaterial);
badDisk.cnEnvelope.failover.cases[0].storageObservations.observations.pop();
await load(badDisk);
ck('missing-storage-disk-blocks-aggregate', !(await get()).cases.length &&
  await p.evaluate(() => getProductionReport(latestDesignData).issues.some(issue => issue.code === 'storage-device-coverage')));
await download('storage-blocked');
const blockedDiskDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await blockedDiskDownload).saveAs(path.join(out, 'storage-blocked-check.json'));
await load(storageMaterial);
const diskTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await diskTemplate).saveAs(path.join(out, 'storage-preserved-template.json'));
const templatedStorage = JSON.parse(fs.readFileSync(path.join(out, 'storage-preserved-template.json'), 'utf8'));
ck('storage-template-preserves-existing-observations', JSON.stringify(templatedStorage.cnEnvelope.failover.cases[0].storageObservations) ===
  JSON.stringify(storageMaterial.cnEnvelope.failover.cases[0].storageObservations));

const mappedMaterial = attachMapping(storageMaterial);
await load(mappedMaterial);
r = await get();
const mappedReport = r.cases[0].resourceReport.storageReport;
const mapped = mappedReport.mappingReport;
ck('mapping-two-hosts-four-paths-one-lun', mapped.declarationsMatched && mapped.sharedLunCount === 1 &&
  mapped.lunGroups[0].wwid === LUN && mapped.lunGroups[0].attachments.length === 2 &&
  mapped.lunGroups[0].attachments.every(item => item.pathCount === 2));
ck('mapping-keeps-host-local-counter-scope', mapped.nodes.filter(node => node.countsForHostIo).length === mappedReport.observedDevices &&
  mappedReport.rows.every(row => row.maxAverageIops === 40 && row.maxAverageMiBps === 10) && !mapped.sharedCapacityValidated);
ck('mapping-readable-status', (await p.locator('.resource-observations').textContent()).includes('存储映射声明一致'));
ck('mapping-excel-rows-use-audited-lineage', await p.evaluate(() => {
  const report = getFailoverReview(latestDesignData).cases[0].resourceReport.storageReport.mappingReport;
  return storageMappingRows(latestDesignData).length === report.nodes.length + report.lunGroups.length;
}));
await download('mapping-positive');
const mappedDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await mappedDownload).saveAs(path.join(out, 'mapping-check.json'));
const mapTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await mapTemplate).saveAs(path.join(out, 'mapping-template.json'));
const mappedTemplate = JSON.parse(fs.readFileSync(path.join(out, 'mapping-template.json'), 'utf8'));
ck('mapping-roundtrips-through-template', JSON.stringify(mappedTemplate.cnEnvelope.failover.cases[0].storageObservations) ===
  JSON.stringify(mappedMaterial.cnEnvelope.failover.cases[0].storageObservations));
const wrongLun = structuredClone(mappedMaterial);
const wrongScenario = wrongLun.cnEnvelope.failover.cases[0];
wrongScenario.storageObservations.inventory.mapping.nodes.find(node => node.id === 'san-path-b').wwid = 'unrelated-lun';
wrongScenario.storageObservations.binding = storage.binding(wrongScenario);
await load(wrongLun);
ck('mapping-conflicting-wwid-blocks-positive-parent', !(await get()).cases.length &&
  await p.evaluate(() => getProductionReport(latestDesignData).issues.some(issue => issue.code === 'storage-map-mixed-wwid')));
await download('mapping-blocked');
const badMapDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await badMapDownload).saveAs(path.join(out, 'mapping-blocked-check.json'));
await load(mappedMaterial);

const netMapped = attachNetworkMapping(context, mappedMaterial);
await load(netMapped);
r = await get();
const netMap = r.cases[0].resourceReport.networkMappingReport;
ck('network-mapping-positive-ui', netMap.declarationsMatched && netMap.interfaces.at(-1).kind === 'tunnel' &&
  netMap.sharedDirectionCount === 0 && netMap.uses.length === 1);
ck('network-mapping-boundaries-and-old-counters', !netMap.sharedCapacityValidated && !netMap.pathFailoverValidated &&
  !r.canDeploy && r.cases[0].resourceReport.networkReport.declarationsMatched);
ck('network-mapping-readable-summary', (await p.locator('.network-mapping summary').textContent()).includes('所列使用项共享方向 0'));
await download('net-mapping-positive');
const nmDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await nmDownload).saveAs(path.join(out, 'net-mapping-check.json'));
const nmJson = JSON.parse(fs.readFileSync(path.join(out, 'net-mapping-check.json'), 'utf8'));
ck('network-mapping-actual-JSON-agrees-with-UI', JSON.stringify(nmJson.report.cnFailoverReport.cases[0].resourceReport.networkMappingReport) ===
  JSON.stringify(netMap) && !nmJson.report.canDeploy);
const nmTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await nmTemplate).saveAs(path.join(out, 'net-mapping-template.json'));
const keptMap = JSON.parse(fs.readFileSync(path.join(out, 'net-mapping-template.json'), 'utf8'));
ck('network-mapping-roundtrips-through-template', JSON.stringify(keptMap.cnEnvelope.failover.cases[0].networkMapping) ===
  JSON.stringify(netMapped.cnEnvelope.failover.cases[0].networkMapping));
const invalidNetMapped = structuredClone(netMapped);
const badNetCase = invalidNetMapped.cnEnvelope.failover.cases[0];
badNetCase.networkMapping.uses[0].pathId = 'not-in-catalog';
badNetCase.networkMapping.binding = networkMapping.binding(badNetCase, context, invalidNetMapped);
await load(invalidNetMapped);
ck('invalid-path-withdraws-parent', !(await get()).cases.length &&
  await p.evaluate(() => getProductionReport(latestDesignData).issues.some(x => x.code === 'net-map-use')));
await download('net-mapping-blocked');
const nmBadDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await nmBadDownload).saveAs(path.join(out, 'net-mapping-blocked-check.json'));
await load(netMapped);

const fieldTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await fieldTemplate).saveAs(path.join(out, 'field-draft-template.json'));
const draftField = JSON.parse(fs.readFileSync(path.join(out, 'field-draft-template.json'), 'utf8')).cnEnvelope.failover.cases[0].fieldCollection;
ck('field-template-prefills-survivors-without-measurements', draftField.members.length > 1 && !draftField.binding &&
  draftField.members.every(x => !lost.includes(x.hostId) && !x.evidenceId && !x.buckets.length));
const fieldMaterial = attachFieldCollection(context, netMapped);
const fieldCase = fieldMaterial.cnEnvelope.failover.cases[0];
await load(fieldMaterial);
r = await get();
const fieldReport = r.cases[0].resourceReport.fieldCollectionReport;
ck('all-existing-scopes-and-gtm-observation-verified-in-ui', fieldReport.declarationsMatched && fieldReport.scopes.length === 6 &&
  fieldReport.scopes.every(x => x.matched) && fieldReport.observedMembers === fieldCase.fieldCollection.members.length);
ck('gtm-calculation-has-no-production-or-sizing-credit', !fieldReport.canDeploy && !fieldReport.appliedToSizing &&
  !fieldReport.collectionCertified && !fieldReport.transactionConsistencyCertified &&
  fieldReport.members.every(x => x.cpuPeakAverageCores === 2 && x.sampledRssPeakMiB === 64));
ck('field-collection-summary-readable', (await p.locator('.field-collection summary').textContent()).includes('六项范围的采集声明齐备'));
await download('field-collection-positive');
const fieldDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await fieldDownload).saveAs(path.join(out, 'field-collection-check.json'));
const positiveField = JSON.parse(fs.readFileSync(path.join(out, 'field-collection-check.json'), 'utf8'));
ck('field-collection-actual-JSON-same-source', JSON.stringify(positiveField.report.cnFailoverReport.cases[0].resourceReport.fieldCollectionReport) ===
  JSON.stringify(fieldReport));
const keptField = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await keptField).saveAs(path.join(out, 'field-filled-template.json'));
ck('field-template-preserves-real-input', JSON.stringify(JSON.parse(fs.readFileSync(path.join(out, 'field-filled-template.json'), 'utf8'))
  .cnEnvelope.failover.cases[0].fieldCollection) === JSON.stringify(fieldCase.fieldCollection));
const missingField = structuredClone(fieldMaterial);
const missingCase = missingField.cnEnvelope.failover.cases[0];
const missed = missingCase.fieldCollection.members[0].buckets[0];
missingCase.fieldCollection.members[0].buckets[0] = {startMs:missed.startMs,endMs:missed.endMs,state:'missing',reason:'采集进程断开'};
missingCase.fieldCollection.binding = fieldCollection.binding(context, missingField, missingCase);
await load(missingField);
r = await get();
const missingReport = r.cases[0].resourceReport.fieldCollectionReport;
ck('missing-gtm-interval-does-not-fabricate-zero', !missingReport.gtmMatched && !missingReport.declarationsMatched &&
  missingReport.members.every(x => x.cpuPeakAverageCores === null && x.sampledRssPeakMiB === null) &&
  r.cases[0].resourceReport.declarationsMatched && r.cases[0].resourceReport.storageReport.declarationsMatched);
ck('missing-interval-displays-reason', (await p.locator('.field-collection').textContent()).includes('采集进程断开'));
await download('field-collection-missing');
const missingDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await missingDownload).saveAs(path.join(out, 'field-collection-missing-check.json'));
const invalidField = structuredClone(fieldMaterial);
const invalidFieldCase = invalidField.cnEnvelope.failover.cases[0];
invalidFieldCase.fieldCollection.run.id = 'different-run';
await load(invalidField);
ck('cross-run-field-evidence-blocks-parent', !(await get()).cases.length &&
  await p.evaluate(() => getProductionReport(latestDesignData).issues.some(x => x.code === 'field-run')));
await download('field-collection-blocked');
const invalidFieldDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await invalidFieldDownload).saveAs(path.join(out, 'field-collection-blocked-check.json'));
await load(fieldMaterial);

const uplinkMaterial = attachSharedLink(context, fieldMaterial);
const uplinkCase = uplinkMaterial.cnEnvelope.failover.cases[0];
await load(uplinkMaterial);
r = await get();
const uplink = r.cases[0].resourceReport.sharedLinkReport;
ck('physical-uplink-mapped-from-two-independent-source-ports', r.cases[0].resourceReport.networkMappingReport.sharedDirectionCount === 1 &&
  r.cases[0].resourceReport.networkMappingReport.uses[0].sourcePortId !== r.cases[0].resourceReport.networkMappingReport.uses[1].sourcePortId);
ck('uplink-bidirectional-rate-and-separate-peer-rx', uplink.declarationsMatched && uplink.rows.length === 2 &&
  uplink.rows[0].maxCounterRatioPct === 40 && uplink.rows[1].maxCounterRatioPct === 20 &&
  uplink.rows[0].maxPeerRxGbps === .384 && uplink.rows[1].maxPeerRxGbps === .192);
ck('uplink-bounded-claims-and-other-resources-preserved', !uplink.lossValidated && !uplink.wireUtilizationValidated &&
  !uplink.instantPeakValidated && !r.canDeploy && r.cases[0].resourceReport.fieldCollectionReport.declarationsMatched);
ck('uplink-summary-readable', (await p.locator('.shared-link-observations').textContent()).includes('40% / 上限 40%'));
await download('shared-link-positive');
const unmappedCounters = structuredClone(uplinkMaterial);
delete unmappedCounters.cnEnvelope.failover.cases[0].sharedLinkObservations;
await load(unmappedCounters);
const pendingLink = (await get()).cases[0].resourceReport.sharedLinkReport;
ck('mapped-cable-without-observations-is-visible-and-not-zero', pendingLink.coverage.length === 2 &&
  pendingLink.coverage[0].pathIds.length === 2 && !pendingLink.countersMatched && !pendingLink.rows.length &&
  (await p.locator('.shared-link-observations').textContent()).includes('缺少本次共享线缆双端采集'));
await download('shared-link-missing');
await load(uplinkMaterial);

const uplinkDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await uplinkDownload).saveAs(path.join(out, 'shared-link-check.json'));
const actualUplink = JSON.parse(fs.readFileSync(path.join(out, 'shared-link-check.json'), 'utf8'));
ck('uplink-JSON-exact-counter-and-same-output', typeof actualUplink.material.cnEnvelope.failover.cases[0].sharedLinkObservations.links[0].a.samples[0].txOctets === 'string' &&
  JSON.stringify(actualUplink.report.cnFailoverReport.cases[0].resourceReport.sharedLinkReport) === JSON.stringify(uplink));
const uplinkTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await uplinkTemplate).saveAs(path.join(out, 'shared-link-template.json'));
ck('uplink-template-preserves-advanced-input', JSON.stringify(JSON.parse(fs.readFileSync(path.join(out, 'shared-link-template.json'), 'utf8'))
  .cnEnvelope.failover.cases[0].sharedLinkObservations) === JSON.stringify(uplinkCase.sharedLinkObservations));
const highLink = structuredClone(uplinkMaterial);
const highCase = highLink.cnEnvelope.failover.cases[0];
highCase.sharedLinkObservations.links[0].a.txLimitPct = 39;
highCase.sharedLinkObservations.binding = sharedLinks.binding(highCase, highLink);
await load(highLink);
r = await get();
const highReport = r.cases[0].resourceReport.sharedLinkReport;
ck('uplink-threshold-only-flags-the-affected-direction', highReport.countersMatched && !highReport.declarationsMatched &&
  highReport.rows[0].withinPolicy === false && highReport.rows[0].maxCounterRatioPct === 40 && highReport.rows[1].withinPolicy);
await download('shared-link-threshold');
const highDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await highDownload).saveAs(path.join(out, 'shared-link-threshold-check.json'));
const resetLink = structuredClone(uplinkMaterial);
const resetCase = resetLink.cnEnvelope.failover.cases[0];
resetCase.sharedLinkObservations.links[0].b.samples[1].epoch = 'collector-restarted';
resetCase.sharedLinkObservations.binding = sharedLinks.binding(resetCase, resetLink);
await load(resetLink);
r = await get();
const resetReport = r.cases[0].resourceReport.sharedLinkReport;
ck('uplink-reset-withdraws-counts-without-claiming-loss', !resetReport.countersMatched && !resetReport.rows.length &&
  resetReport.issues.some(x => x.code === 'shared-obs-reset') && r.cases[0].resourceReport.fieldCollectionReport.declarationsMatched);
const resetDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await resetDownload).saveAs(path.join(out, 'shared-link-reset-check.json'));
const invalidLink = structuredClone(uplinkMaterial);
const invalidLinkCase = invalidLink.cnEnvelope.failover.cases[0];
invalidLinkCase.sharedLinkObservations.links[0].a.portId = 'bond0';
invalidLinkCase.sharedLinkObservations.binding = sharedLinks.binding(invalidLinkCase, invalidLink);
await load(invalidLink);
ck('uplink-identity-blocks-parent', !(await get()).cases.length &&
  await p.evaluate(() => getProductionReport(latestDesignData).issues.some(x => x.code === 'shared-obs-identity')));
await download('shared-link-blocked');
const invalidLinkDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await invalidLinkDownload).saveAs(path.join(out, 'shared-link-blocked-check.json'));
await load(uplinkMaterial);

const queueMaterial = attachQueueObservation(uplinkMaterial);
const queueCase = queueMaterial.cnEnvelope.failover.cases[0];
await load(queueMaterial);
r = await get();
const queueReport = r.cases[0].resourceReport.sharedQueueReport;
ck('queue-audit-two-physical-ports-and-four-queues', queueReport.declarationsMatched &&
  queueReport.portRows.length === 2 && queueReport.queueRows.length === 4);
ck('queue-rate-discard-and-peak-keep-independent-meanings', queueReport.portRows[0].metrics.maxTxPps === 20000 &&
  queueReport.portRows[0].metrics.txDiscards === '6' && queueReport.queueRows[0].metrics.droppedPkts === '2' &&
  queueReport.queueRows[1].metrics.sampledPeakOccupancyBytes === '8192');
ck('queue-diagnostics-never-claim-wire-loss-or-sizing', !queueReport.lossValidated && !queueReport.instantPeakValidated &&
  !queueReport.rootCauseValidated && !queueReport.appliedToSizing && !r.canDeploy);
ck('queue-summary-distinguishes-sampled-peak-and-discard-layers', (await p.locator('.shared-queue-observations').textContent()).includes('队列峰值仅覆盖采样点'));
await download('shared-queue-positive');
const queueDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await queueDownload).saveAs(path.join(out, 'shared-queue-check.json'));
const actualQueue = JSON.parse(fs.readFileSync(path.join(out, 'shared-queue-check.json'), 'utf8'));
ck('queue-JSON-uses-precise-raw-counter-and-same-report',
  typeof actualQueue.material.cnEnvelope.failover.cases[0].sharedQueueObservations.links[0].a.samples[0].txPkts === 'string' &&
  JSON.stringify(actualQueue.report.cnFailoverReport.cases[0].resourceReport.sharedQueueReport) === JSON.stringify(queueReport));
const queueTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await queueTemplate).saveAs(path.join(out, 'shared-queue-template.json'));
ck('queue-template-preserves-filled-observation', JSON.stringify(JSON.parse(fs.readFileSync(path.join(out, 'shared-queue-template.json'), 'utf8'))
  .cnEnvelope.failover.cases[0].sharedQueueObservations) === JSON.stringify(queueCase.sharedQueueObservations));
const gapQueue = structuredClone(queueMaterial);
const gapQueueCase = gapQueue.cnEnvelope.failover.cases[0];
const qPoints = gapQueueCase.sharedQueueObservations.links[0].a.queues[0].samples;
qPoints[1] = {boundaryMs:qPoints[1].boundaryMs,state:'missing',reason:'队列采集超时'};
gapQueueCase.sharedQueueObservations.binding = queueObservation.binding(gapQueueCase,gapQueue);
await load(gapQueue);
r = await get();
const gapQueueReport = r.cases[0].resourceReport.sharedQueueReport;
ck('queue-missing-only-withholds-affected-series', !gapQueueReport.declarationsMatched && gapQueueReport.queueRows[0].metrics === null &&
  gapQueueReport.queueRows.slice(1).every(x=>x.matched) && gapQueueReport.portRows.every(x=>x.matched) &&
  r.cases[0].resourceReport.sharedLinkReport.countersMatched);
ck('queue-missing-reason-visible', (await p.locator('.shared-queue-observations').textContent()).includes('队列采集超时'));
await download('shared-queue-missing');
const queueGapDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await queueGapDownload).saveAs(path.join(out, 'shared-queue-missing-check.json'));
const badQueue = structuredClone(queueMaterial);
const badQueueCase = badQueue.cnEnvelope.failover.cases[0];
badQueueCase.sharedQueueObservations.links[0].a.queues[0].id = 'borrowed';
badQueueCase.sharedQueueObservations.binding = queueObservation.binding(badQueueCase,badQueue);
await load(badQueue);
ck('queue-inventory-conflict-blocks-parent', !(await get()).cases.length &&
  await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='queue-obs-queue')));
await download('shared-queue-blocked');
const badQueueDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await badQueueDownload).saveAs(path.join(out, 'shared-queue-blocked-check.json'));
await load(queueMaterial);

const peakMaterial = attachShortPeak(queueMaterial);
const peakCase = peakMaterial.cnEnvelope.failover.cases[0];
await load(peakMaterial);
r = await get();
const peakReport = r.cases[0].resourceReport.shortPeakReport;
const peak = peakReport.rows[0];
ck('short-peak-20ms-source-and-four-5ms-subintervals', peakReport.declarationsMatched && peak.durationUs === 20000 &&
  peak.rates.intervals.length === 4 && r.cases[0].resourceReport.sharedLinkReport.countersMatched);
ck('short-peak-distinguishes-short-average-and-device-high-water', peak.rates.maxObservedAverageGbps === .6 &&
  peak.rates.maxAverageLowerBoundGbps < .6 && peak.watermarks[0].aboveBoundarySamples &&
  peak.watermarks[0].boundarySamplePeakBytes === '4096' && peak.watermarks[0].highWaterBytes === '16384');
ck('short-peak-same-window-queue-projection', peak.portWindow.txDiscards === '3' && peak.queueWindows.length === 2 &&
  peak.queueWindows[0].droppedPkts === '1' && (await p.locator('.short-peak-observations').textContent()).includes('出口队列丢弃 1 包'));
ck('short-peak-does-not-claim-event-loss-or-sizing', !peakReport.instantPeakValidated && !peakReport.eventDetectionValidated &&
  !peakReport.lossValidated && !peakReport.appliedToSizing && !r.canDeploy);
ck('short-peak-ui-discloses-event-boundary', (await p.locator('.short-peak-observations').textContent()).includes('微突发起止需设备事件证据'));
await download('short-peak-positive');
const peakDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await peakDownload).saveAs(path.join(out, 'short-peak-check.json'));
const actualPeak = JSON.parse(fs.readFileSync(path.join(out, 'short-peak-check.json'), 'utf8'));
ck('short-peak-actual-JSON-is-same-result-and-raw64bit-string',
  typeof actualPeak.material.cnEnvelope.failover.cases[0].shortPeakObservations.windows[0].samples[0].txOctets === 'string' &&
  JSON.stringify(actualPeak.report.cnFailoverReport.cases[0].resourceReport.shortPeakReport) === JSON.stringify(peakReport));
const peakTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await peakTemplate).saveAs(path.join(out, 'short-peak-template.json'));
ck('short-peak-template-preserves-observation', JSON.stringify(JSON.parse(fs.readFileSync(path.join(out, 'short-peak-template.json'), 'utf8'))
  .cnEnvelope.failover.cases[0].shortPeakObservations) === JSON.stringify(peakCase.shortPeakObservations));
const gapPeak = structuredClone(peakMaterial);
const gapPeakCase = gapPeak.cnEnvelope.failover.cases[0];
gapPeakCase.shortPeakObservations.windows[0].samples[1] = {boundaryUs:5000,state:'missing',reason:'快速采样未返回'};
gapPeakCase.shortPeakObservations.binding = shortPeak.binding(gapPeakCase,gapPeak);
await load(gapPeak);
r = await get();
const gapPeakReport = r.cases[0].resourceReport.shortPeakReport;
ck('short-gap-withdraws-rate-but-keeps-independent-watermark', !gapPeakReport.declarationsMatched && gapPeakReport.rows[0].rates === null &&
  gapPeakReport.rows[0].watermarks[0].highWaterBytes === '16384');
ck('short-gap-reason-visible', (await p.locator('.short-peak-observations').textContent()).includes('快速采样未返回'));
await download('short-peak-gap');
const gapPeakDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await gapPeakDownload).saveAs(path.join(out, 'short-peak-gap-check.json'));
const invalidPeak = structuredClone(peakMaterial);
const invalidPeakCase = invalidPeak.cnEnvelope.failover.cases[0];
invalidPeakCase.shortPeakObservations.windows[0].watermarks[0].highWaterBytes = '4095';
invalidPeakCase.shortPeakObservations.binding = shortPeak.binding(invalidPeakCase,invalidPeak);
await load(invalidPeak);
ck('conflicting-hardware-watermark-blocks-parent', !(await get()).cases.length &&
  await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='peak-watermark-ledger')));
await download('short-peak-blocked');
const invalidPeakDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await invalidPeakDownload).saveAs(path.join(out, 'short-peak-blocked-check.json'));
await load(peakMaterial);

const backlogMaterial = attachReplicationBacklog(peakMaterial);
const backlogCase = backlogMaterial.cnEnvelope.failover.cases[0];
await load(backlogMaterial);
r = await get();
const backlogReport = r.cases[0].resourceReport.replicationBacklogReport;
ck('backlog-covers-each-live-replica-and-reuses-lag-catalogue', backlogReport.declarationsMatched &&
  backlogReport.rows.length === r.cases[0].resourceReport.replicaReport.observedMembers &&
  backlogReport.rows.every(x=>x.matched && !lost.includes(x.hostId)));
const backlogPoint = backlogReport.rows[0].metrics.observations.at(-1);
ck('backlog-independent-receive-apply-and-total', backlogPoint.receiveBacklogMinBytes === '40' &&
  backlogPoint.receiveBacklogMaxBytes === '60' && backlogPoint.applyBacklogBytes === '20' &&
  backlogPoint.totalBacklogMinBytes === '60' && backlogPoint.totalBacklogMaxBytes === '80');
ck('backlog-diagnostics-do-not-claim-consistency-or-recovery', !backlogReport.canRecover &&
  !backlogReport.transactionConsistencyCertified && !backlogReport.appliedToSizing && !r.canDeploy);
ck('backlog-page-distinguishes-byte-positions-from-lag', (await p.locator('.replication-backlog').textContent()).includes('已有延迟秒数单列'));
await download('replication-backlog-positive');
const backlogDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await backlogDownload).saveAs(path.join(out,'replication-backlog-check.json'));
const actualBacklog = JSON.parse(fs.readFileSync(path.join(out,'replication-backlog-check.json'),'utf8'));
ck('backlog-actual-JSON-is-same-result-and-preserves-64bit',
  typeof actualBacklog.material.cnEnvelope.failover.cases[0].replicationBacklog.members[0].samples[0].receivedBytes === 'string' &&
  JSON.stringify(actualBacklog.report.cnFailoverReport.cases[0].resourceReport.replicationBacklogReport) === JSON.stringify(backlogReport));
const backlogTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await backlogTemplate).saveAs(path.join(out,'replication-backlog-template.json'));
ck('backlog-template-preserves-source-and-peer-series', JSON.stringify(JSON.parse(fs.readFileSync(path.join(out,'replication-backlog-template.json'),'utf8'))
  .cnEnvelope.failover.cases[0].replicationBacklog) === JSON.stringify(backlogCase.replicationBacklog));
const gapBacklog = structuredClone(backlogMaterial), gapBacklogCase = gapBacklog.cnEnvelope.failover.cases[0];
const seriesBacklog = gapBacklogCase.replicationBacklog.members[0].samples;
seriesBacklog[1] = {boundaryMs:seriesBacklog[1].boundaryMs,state:'missing',reason:'副本位置采集超时'};
gapBacklogCase.replicationBacklog.binding = replicationBacklog.binding(gapBacklogCase,gapBacklog);
await load(gapBacklog);
r = await get();
const gapBacklogReport = r.cases[0].resourceReport.replicationBacklogReport;
ck('backlog-gap-withdraws-affected-peer-only', !gapBacklogReport.declarationsMatched && gapBacklogReport.rows[0].metrics === null &&
  gapBacklogReport.rows.slice(1).every(x=>x.matched) && r.cases[0].resourceReport.replicaReport.declarationsMatched);
ck('backlog-gap-shows-sample-reason', (await p.locator('.replication-backlog').textContent()).includes('副本位置采集超时'));
await download('replication-backlog-gap');
const gapBacklogDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await gapBacklogDownload).saveAs(path.join(out,'replication-backlog-gap-check.json'));
const badBacklog = structuredClone(backlogMaterial), badBacklogCase = badBacklog.cnEnvelope.failover.cases[0];
const badPosition = badBacklogCase.replicationBacklog.members[0].samples[1];
badPosition.appliedBytes = String(BigInt(badPosition.receivedBytes)+1n);
badBacklogCase.replicationBacklog.binding = replicationBacklog.binding(badBacklogCase,badBacklog);
await load(badBacklog);
ck('contradictory-replication-position-blocks-parent', !(await get()).cases.length &&
  await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='backlog-order')));
await download('replication-backlog-blocked');
const invalidBacklogDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await invalidBacklogDownload).saveAs(path.join(out,'replication-backlog-blocked-check.json'));
await load(backlogMaterial);

const overlapMaterial = attachBottleneck(context,backlogMaterial);
const overlapCase = overlapMaterial.cnEnvelope.failover.cases[0];
await load(overlapMaterial);
r = await get();
const overlapReport = r.cases[0].resourceReport.bottleneckReport;
ck('cross-resource-join-grows-then-drains-in-two-aligned-buckets', overlapReport.declarationsMatched &&
  overlapReport.rows.length === 2 && overlapReport.coincidentBuckets === 1 &&
  overlapReport.rows[0].totalGrowth.state === 'growing' && overlapReport.rows[1].totalGrowth.state === 'draining');
ck('cross-resource-uses-specific-units-and-diagnostic-thresholds', overlapReport.rows[0].signals.map(x=>x.unit).join() === '%,IOPS,ms' &&
  overlapReport.rows[0].signals.every(x=>x.atOrAbove) && overlapReport.rows[0].totalGrowth.minBytes === '80');
ck('cross-resource-finding-not-promoted-to-causal-or-deploy', !overlapReport.causalValidated &&
  !overlapReport.experimentVerified && !overlapReport.appliedToSizing && !r.canDeploy);
ck('cross-resource-egress-aligned', overlapReport.rows[0].egress.queues.length===2 &&
  (await p.locator('.bottleneck-review').textContent()).includes('采样最大占用'));
ck('physical-window-table-and-page', await p.evaluate(()=>{
  const sheets=buildExcelSheets(latestDesignData);
  const table=sheets.find(s=>s.name==='共享资源去重');
  const links=sheets.find(s=>s.name==='资源关联明细');
  const owners=document.querySelector('.cn-resource-owners');
  if(!owners||links?.rows.length!==10) return false;
  owners.querySelector('summary').click();
  if(!owners.open||!links.rows.slice(2).every(r=>r[12]&&r[13]&&r[14]===1&&r[15]==='已核对'))return false;
  if(!owners.textContent.includes(links.rows[2][13]))return false;
  const panel=owners.closest('.cn-physical-windows');
  const filter=panel.querySelector('.cn-physical-tools select');
  if(!filter||filter.options.length!==2)return false;
  filter.selectedIndex=1;
  filter.dispatchEvent(new Event('change',{bubbles:true}));
  if(!panel.querySelector('.cn-resource-owners summary').textContent.includes('筛选命中 1 条关联'))return false;
  const replica=panel.querySelector('[data-cn-replica]'),interval=panel.querySelector('[data-cn-interval]');
  if(replica.options.length!==2||interval.options.length!==3)return false;
  for(const el of [replica,interval]){
    el.selectedIndex=el.options.length-1;
    el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  const visible=panel.querySelectorAll('.cn-physical-list > p');
  if(visible.length!==4||![...visible].every(el=>el.textContent.includes(interval.selectedOptions[0].textContent)))return false;
  filter.selectedIndex=0;
  filter.dispatchEvent(new Event('change',{bubbles:true}));
  if(replica.selectedIndex||interval.selectedIndex||panel.querySelector('.cn-resource-owners summary').textContent.includes('筛选命中'))return false;
  const summary=document.querySelector('.cn-physical-windows summary');
  return summary?.textContent.includes('共享资源去重') && table?.rows.length===10 &&
    table.rows.slice(2).every(r=>r[8]===1 && r[9]===1);
}));
ck('cross-resource-page-readable-overlap-and-control-boundary', (await p.locator('.bottleneck-review').textContent()).includes('因果需受控对照'));
await download('bottleneck-positive');
const overlapDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await overlapDownload).saveAs(path.join(out,'bottleneck-check.json'));
const actualOverlap = JSON.parse(fs.readFileSync(path.join(out,'bottleneck-check.json'),'utf8'));
ck('cross-resource-actual-JSON-matches-report', JSON.stringify(actualOverlap.report.cnFailoverReport.cases[0].resourceReport.bottleneckReport) === JSON.stringify(overlapReport));
const overlapTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await overlapTemplate).saveAs(path.join(out,'bottleneck-template.json'));
ck('cross-resource-template-preserves-selection-and-evidence', JSON.stringify(JSON.parse(fs.readFileSync(path.join(out,'bottleneck-template.json'),'utf8'))
  .cnEnvelope.failover.cases[0].bottleneckReview) === JSON.stringify(overlapCase.bottleneckReview));
const uncertainOverlap = structuredClone(overlapMaterial), uncertainOverlapCase = uncertainOverlap.cnEnvelope.failover.cases[0];
uncertainOverlapCase.bottleneckReview.maxAlignmentErrorMs = 2;
uncertainOverlapCase.bottleneckReview.binding = bottleneck.binding(uncertainOverlapCase,uncertainOverlap);
await load(uncertainOverlap);
r = await get();
const uncertainOverlapReport = r.cases[0].resourceReport.bottleneckReport;
ck('cross-resource-clock-ambiguity-withholds-overlap-only', !uncertainOverlapReport.declarationsMatched &&
  !uncertainOverlapReport.rows.length && r.cases[0].resourceReport.replicationBacklogReport.declarationsMatched);
ck('cross-resource-clock-warning-visible', (await p.locator('.bottleneck-review').textContent()).includes('误差超出同窗容差'));
await download('bottleneck-clock');
const uncertainOverlapDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await uncertainOverlapDownload).saveAs(path.join(out,'bottleneck-clock-check.json'));
const wrongDisk = structuredClone(overlapMaterial), wrongDiskCase = wrongDisk.cnEnvelope.failover.cases[0];
wrongDiskCase.bottleneckReview.scopes[0].diskAssetId = wrongDiskCase.storageObservations.inventory.devices[0].assetId;
wrongDiskCase.bottleneckReview.binding = bottleneck.binding(wrongDiskCase,wrongDisk);
await load(wrongDisk);
ck('cross-resource-wrong-disk-scope-blocks-parent', !(await get()).cases.length &&
  await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='bottleneck-identity')));
await download('bottleneck-blocked');
const wrongDiskDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await wrongDiskDownload).saveAs(path.join(out,'bottleneck-blocked-check.json'));
await load(overlapMaterial);

const comparisonMaterial = attachComparison(overlapMaterial,overlapReport.rows[0]);
const comparisonCase = comparisonMaterial.cnEnvelope.failover.cases[0];
await load(comparisonMaterial);
r = await get();
const comparisonSize = Buffer.byteLength(JSON.stringify(comparisonMaterial));
const productionLimit = await p.evaluate(()=>GoldenDBProductionContract.LIMIT);
ck('controlled-fixture-within-production-material-budget',comparisonSize <= productionLimit);
if (!r.cases.length) throw Error('Controlled fixture did not pass prerequisite review: ' +
  JSON.stringify(await p.evaluate(()=>getProductionReport(latestDesignData).issues.filter(i=>i.severity==='error'))));
const comparisonReport = r.cases[0].resourceReport.controlledComparisonReport;
ck('controlled-one-bucket-only', await p.evaluate(()=>bottleneckObservationRows(latestDesignData).filter(row=>row[16]).length===1));
ck('controlled-two-distinct-ABA-rounds-anchor-current-overlap', comparisonReport.declarationsMatched &&
  comparisonReport.repeatableDeclared && comparisonReport.matchedRounds===2 &&
  comparisonReport.rows[0].runIds[0]===comparisonCase.bottleneckReview.run.id);
ck('controlled-latency-pressure-and-backlog-conditions', comparisonReport.rows.every(x=>x.matched &&
  x.latencyImprovementPct===20 && x.pressureReliefPct===25 && x.growth[1].maxBytes==='-20'));
ck('controlled-review-has-no-experiment-causal-or-production-credit', !comparisonReport.experimentVerified &&
  !comparisonReport.causalValidated && !comparisonReport.appliedToSizing && !r.canDeploy);
ck('controlled-review-scope-visible-on-page', (await p.locator('.controlled-comparison').textContent()).includes('原始证据和现场因果需独立核验'));
await download('controlled-comparison-positive');
const comparisonDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await comparisonDownload).saveAs(path.join(out,'controlled-comparison-check.json'));
const actualComparison = JSON.parse(fs.readFileSync(path.join(out,'controlled-comparison-check.json'),'utf8'));
ck('controlled-actual-JSON-equals-page-result-and-keeps-counts',
  typeof actualComparison.material.cnEnvelope.failover.cases[0].controlledComparison.rounds[0].phases[0].streams[0].offered==='string' &&
  JSON.stringify(actualComparison.report.cnFailoverReport.cases[0].resourceReport.controlledComparisonReport)===JSON.stringify(comparisonReport));
const comparisonTemplate = p.waitForEvent('download');
await p.locator('[data-cn-recovery-template]').click();
await (await comparisonTemplate).saveAs(path.join(out,'controlled-comparison-template.json'));
ck('controlled-template-preserves-phase-ledgers', JSON.stringify(JSON.parse(fs.readFileSync(path.join(out,'controlled-comparison-template.json'),'utf8'))
  .cnEnvelope.failover.cases[0].controlledComparison)===JSON.stringify(comparisonCase.controlledComparison));
const confounded = structuredClone(comparisonMaterial), confoundedCase = confounded.cnEnvelope.failover.cases[0];
const workload = confoundedCase.controlledComparison.rounds[1].phases[1].streams[0];
workload.offered = String(BigInt(workload.offered)-1n);
workload.successful = String(BigInt(workload.successful)-1n);
confoundedCase.controlledComparison.binding = comparison.binding(confoundedCase,confounded);
await load(confounded);
r = await get();
const confoundedReport = r.cases[0].resourceReport.controlledComparisonReport;
ck('controlled-offered-load-drift-rejects-only-mismatched-round', !confoundedReport.repeatableDeclared &&
  confoundedReport.matchedRounds===1 && confoundedReport.rows[0].matched && !confoundedReport.rows[1].matched &&
  r.cases[0].resourceReport.bottleneckReport.declarationsMatched);
ck('controlled-confounding-reason-visible', (await p.locator('.controlled-comparison').textContent()).includes('新业务量或初始未完成量不一致'));
await download('controlled-comparison-confounded');
const confoundedDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await confoundedDownload).saveAs(path.join(out,'controlled-comparison-confounded-check.json'));
const invalidControl = structuredClone(comparisonMaterial), invalidControlCase = invalidControl.cnEnvelope.failover.cases[0];
invalidControlCase.controlledComparison.rounds[0].phases[2].transition.factorId = 'different-knob';
invalidControlCase.controlledComparison.binding = comparison.binding(invalidControlCase,invalidControl);
await load(invalidControl);
ck('controlled-transition-conflict-blocks-parent', !(await get()).cases.length &&
  await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='control-change')));
await download('controlled-comparison-blocked');
const invalidControlDownload = p.waitForEvent('download');
await p.locator('[data-report]').click();
await (await invalidControlDownload).saveAs(path.join(out,'controlled-comparison-blocked-check.json'));
await load(comparisonMaterial);

for(const width of[390,875,1600]){await p.setViewportSize({width,height:1100});await p.locator('.failover-review').evaluate(e=>{e.open=true;e.querySelectorAll('details').forEach(x=>x.open=true);e.scrollIntoView({block:'start'})});await p.waitForTimeout(150);ck('no-overflow-'+width,await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.locator('.failover-review').screenshot({path:path.join(out,'recovery-'+width+'.png')});}
let bad=structuredClone(material);delete bad.cnEnvelope.requests.find(q=>q.id===c.requestIds[0]).targetScope;await load(bad);ck('omitted-scope-does-not-weaken-full-target',!(await get()).rows.length&&await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='cn-rate-shortfall')));
bad=structuredClone(material);bad.cnEnvelope.requests.find(q=>q.id===c.requestIds[0]).constraints.maxP99Ms=1;await load(bad);ck('partial-scope-still-enforces-SLO',!(await get()).rows.length);
bad=structuredClone(material);bad.cnEnvelope.failover.cases[0].onlineRecovery[0].backlogWork=null;await load(bad);r=await get();ck('missing-backlog-not-zero',!r.cases[0].recoveryRows[0].modelPassed&&r.cases[0].recoveryRows[0].drainSeconds===null);
bad=structuredClone(material);bad.cnEnvelope.failover.cases[0].onlineRecovery[0].deadlineSeconds=9;await load(bad);r=await get();ck('deadline-shortfall-distinct-from-steady-capacity',r.rows.every(x=>x.matched)&&!r.cases[0].recoveryRows[0].modelPassed&&r.cases[0].recoveryRows[0].status.includes('不足'));
bad=structuredClone(material);const firstOnline=bad.cnEnvelope.points.find(p=>p.caseId===caseId&&p.poolId===c.onlineRecovery[0].poolId);bad.capacityProfiles.records.find(x=>x.id===firstOnline.profileId).rate.value=320;await load(bad);r=await get();ck('equal-arrival-rate-no-catchup',r.rows.find(x=>x.poolId===c.onlineRecovery[0].poolId).matched&&!r.cases[0].recoveryRows[0].modelPassed&&r.cases[0].recoveryRows[0].drainSeconds===null);
bad=structuredClone(material);bad.cnEnvelope.failover.cases[0].dependencyServices[0].instanceId=first.memberIds[0];await load(bad);ck('invalid-service-choice-withdraws-whole-report',!(await get()).rows.length&&await p.evaluate(()=>getProductionReport(latestDesignData).issues.some(x=>x.code==='service-selection')));await download('recovery-blocked');
await load(comparisonMaterial);await p.evaluate(()=>{globalThis.__recoveryStructure=GoldenDBCurrentCandidateAdapter.structural;GoldenDBCurrentCandidateAdapter.structural=d=>globalThis.__recoveryStructure(d,{maxNodes:1});productionContexts.delete(latestDesignData);render({tenantEditors:false});});const structural=p.waitForEvent('download');await p.locator('[data-report]').click();await(await structural).saveAs(path.join(out,'unknown-recovery-structure.json'));const unknown=JSON.parse(fs.readFileSync(path.join(out,'unknown-recovery-structure.json'),'utf8'));ck('actual-JSON-unknown-structure-withdraws-nested-model',unknown.report.cnFailoverReport.cases[0].recoveryRows.every(x=>!x.modelPassed&&x.serviceRate===null)&&unknown.report.cnFailoverReport.rows.every(x=>x.safeRate===null));ck('unknown-parent-withdraws-observed-curve-in-actual-JSON',unknown.report.cnFailoverReport.cases[0].recoveryRows.every(x=>!x.observation.observationMatched&&x.observation.clearBySeconds===null&&!x.observation.samples.length));ck('unknown-parent-withdraws-joint-in-actual-JSON',!unknown.report.cnFailoverReport.cases[0].jointReport.jointMatched&&unknown.report.cnFailoverReport.cases[0].jointReport.rows.every(x=>x.safeRate===null)&&unknown.report.cnFailoverReport.cases[0].jointReport.transactions.every(x=>!x.matched));ck('unknown-structure-withdraws-batch-and-coverage-in-actual-JSON',!unknown.report.cnFailoverReport.cases[0].batchReport.observationsMatched&&unknown.report.cnFailoverReport.cases[0].batchReport.rows.every(x=>x.completedWork===null)&&unknown.report.cnFailoverReport.failureCoverage.recoveryObserved===0&&!unknown.report.cnFailoverReport.failureCoverage.rows.some(x=>x.recoveryMatched));ck('unknown-structure-withdraws-resources-in-actual-JSON',!unknown.report.cnFailoverReport.cases[0].resourceReport.declarationsMatched&&unknown.report.cnFailoverReport.cases[0].resourceReport.rows.every(x=>x.observed===null&&!x.matched));ck('unknown-structure-withdraws-replica-details-in-actual-JSON',!unknown.report.cnFailoverReport.cases[0].resourceReport.replicaReport.declarationsMatched&&unknown.report.cnFailoverReport.cases[0].resourceReport.replicaReport.rows.every(x=>x.maxLagSeconds===null&&!x.matched));ck('unknown-structure-withdraws-physical-network-in-actual-JSON',!unknown.report.cnFailoverReport.cases[0].resourceReport.networkReport.declarationsMatched&&unknown.report.cnFailoverReport.cases[0].resourceReport.networkReport.rows.every(x=>x.maxTxIntervalAverageGbps===null&&!x.intervals.length));const withheldMap = unknown.report.cnFailoverReport.cases[0].resourceReport.networkMappingReport;
ck('unknown-structure-withdraws-network-mapping', !withheldMap.declarationsMatched && withheldMap.sharedDirectionCount === null &&
  !withheldMap.interfaces.length && !withheldMap.sharedLinks.length && !withheldMap.uses.length);
const heldField = unknown.report.cnFailoverReport.cases[0].resourceReport.fieldCollectionReport;
ck('unknown-structure-withdraws-field-collection', !heldField.gtmMatched && !heldField.declarationsMatched &&
  heldField.scopes.every(x => !x.matched) && heldField.members.every(x => x.cpuPeakAverageCores === null));
const heldLink = unknown.report.cnFailoverReport.cases[0].resourceReport.sharedLinkReport;
ck('unknown-structure-withdraws-shared-link-counts', !heldLink.countersMatched && !heldLink.declarationsMatched &&
  heldLink.rows.every(x => x.maxCounterRatioPct === null && x.withinPolicy === null && !x.intervals.length));
const heldQueue = unknown.report.cnFailoverReport.cases[0].resourceReport.sharedQueueReport;
ck('unknown-structure-withdraws-queue-and-port-metrics', !heldQueue.declarationsMatched &&
  [...heldQueue.portRows,...heldQueue.queueRows].every(x=>!x.matched&&x.metrics===null));
const heldPeak = unknown.report.cnFailoverReport.cases[0].resourceReport.shortPeakReport;
ck('unknown-structure-withdraws-both-short-peak-diagnostics', !heldPeak.declarationsMatched &&
  heldPeak.rows.every(x=>x.rates===null&&!x.watermarks.length));
const heldBacklog = unknown.report.cnFailoverReport.cases[0].resourceReport.replicationBacklogReport;
ck('unknown-structure-withdraws-replication-progress-and-backlog', !heldBacklog.declarationsMatched &&
  heldBacklog.rows.every(x=>!x.metrics&&!x.matched));
const heldOverlap = unknown.report.cnFailoverReport.cases[0].resourceReport.bottleneckReport;
ck('unknown-structure-withdraws-cross-resource-findings', !heldOverlap.declarationsMatched &&
  !heldOverlap.rows.length && !heldOverlap.coincidentBuckets);
const heldComparison = unknown.report.cnFailoverReport.cases[0].resourceReport.controlledComparisonReport;
ck('unknown-structure-withdraws-comparison-repeatability', !heldComparison.declarationsMatched &&
  !heldComparison.repeatableDeclared && !heldComparison.rows.length && !heldComparison.matchedRounds);
await p.evaluate(()=>{GoldenDBCurrentCandidateAdapter.structural=globalThis.__recoveryStructure;delete globalThis.__recoveryStructure;productionContexts.delete(latestDesignData);render({tenantEditors:false});});
await p.locator('[data-clear]').click();ck('clear-removes-recovery',!(await get()).cases.length);await load(material);ck('reimport-recovers-declarations',(await get()).cases[0].recoveryRows.every(x=>x.modelPassed));await p.locator('#designModule').selectOption('reverse');ck('reverse-no-foreign-recovery',!(await get()).cases.length&&await p.locator('[data-cn-recovery-template]').isHidden());ck('no-page-errors',!errors.length);
}finally{await b.close();fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,errors,sourceHashes:Object.fromEntries(['cn-controlled-comparison.js','tests/cn-controlled-comparison-fixture.cjs','cn-bottleneck-review.js','tests/cn-bottleneck-fixture.cjs','cn-replication-backlog.js','tests/cn-replication-backlog-fixture.cjs','cn-short-peak-observations.js','tests/cn-short-peak-fixture.cjs','cn-shared-queue-observations.js','tests/cn-shared-queue-fixture.cjs','cn-shared-link-observations.js','tests/cn-shared-link-fixture.cjs','cn-field-collection.js','tests/cn-field-collection-fixture.cjs','cn-network-mapping.js','tests/cn-network-mapping-fixture.cjs','cn-storage-mapping.js','tests/cn-storage-mapping-fixture.cjs','cn-storage-observations.js','tests/cn-storage-fixture.cjs','cn-network-observations.js','tests/cn-network-fixture.cjs','cn-replica-observations.js','tests/cn-replica-fixture.cjs','cn-resource-observations.js','tests/cn-resource-fixture.cjs','cn-lifecycle-audit.js','cn-joint-services.js','capacity-profiles.js','cn-recovery-audit.js','cn-execution-envelope.js','cn-failover-routing.js','cn-measured-candidates.js','dn-capacity-matching.js','production-contract.js','production-contract-ui.js','app.js','index.html','fixed-constraints.html','tests/cn-recovery-ui.mjs'].map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.resolve('goldendb-architecture-designer',n))).digest('hex')]))},null,2));}console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass),errors}));if(errors.length||results.some(x=>!x.pass))process.exitCode=1;
