'use strict';
const assert=require('node:assert/strict');
const api=require('../lite-v7-planner.js');
const {writeObservation}=require('./rd-15b3-write-recovery-fixture.cjs');
const {restoreTargets,restoreObservation,rollbackObservation}=require('./rd-15b4-continuity-fixture.cjs');

const spec={model:'Synthetic DN',cores:32,memoryGb:128,usableTb:4};
const base={build:'7.1.2-test',mode:'standalone',topology:'twoSiteThreeDc',p99Ms:12,rpoSeconds:0,rtoSeconds:40,restoreTargets,
  tenants:[{name:'ledger',tps:1000,qps:6000,netTb:4}]};
function deployment(project=base){
  const manifest=api.template(project);
  manifest.supportRef='Synthetic build support and replication case files';
  manifest.execution={environmentId:'lab-a',driverVersion:'lite-driver-test',replicationConfigRef:'synthetic-confirmation-a'};
  for(const t of manifest.instances){
    t.primaryCenter='A';
    t.layout.forEach((row,i)=>Object.assign(row,{dn:i<2?1:0,arbiter:i<2?0:1}));
    t.dnSpec={...spec};
    t.arbiterSpec={model:'Synthetic voter',cores:2,memoryGb:4,usableTb:.1};
  }
  if(project.mode==='managed'){
    manifest.management=[{center:'A',count:1,spec:{model:'Synthetic manager',cores:8,memoryGb:24,usableTb:1}}];
  }
  return manifest;
}
function evidence(project=base,layout=deployment(project)){
  const result=api.pocTemplate(project,layout);
  for(const t of result.instances){
    t.pocRef='Synthetic same-build PoC normal/failure footprints';
    t.restore=restoreObservation();
    t.normal={tps:1000,qps:6000,p99Ms:12};
    for(const failure of t.failures)Object.assign(failure,{tps:1000,qps:6000,p99Ms:12,rpoSeconds:0,rtoSeconds:40,
      writeRecovery:writeObservation(failure.id,t.layout,t.primaryCenter)});
  }
  if(result.binding.purpose==='replacement')result.rollback=rollbackObservation(project.tenants.map(t=>t.name));
  return result;
}
function denied(report,pattern){
  assert.equal(report.candidate,null);
  assert.equal(report.canDeploy,false);
  assert.match(report.issues.join('\n'),pattern);
}

const no=api.assess(base,null);
denied(no,/下载当前模板/);
assert.deepEqual(api.template(base).instances[0].failures.map(x=>x.id),['dn-host','center-A','center-B','center-C']);
denied(api.assess({...base,build:'6.2.1-test'},null),/版本主号不符/);

const wrongFamily={...base,build:'GoldenDB V7.1.2-test'};
assert.equal(api.template(wrongFamily),null);
denied(api.assess(wrongFamily,evidence()),/产品名.*GoldenDB Lite 不符/);
const positive=api.assess(base,evidence());
assert.equal(positive.canDeploy,false);
assert.deepEqual([positive.candidate.hosts,positive.candidate.cn,positive.candidate.gtm],[3,0,0]);
assert.deepEqual(positive.candidate.pools.map(r=>[r.center,r.role,r.quantity,r.replicaDemandTb]),[
  ['A','DN',1,4],['B','DN',1,4],['C','仲裁',1,0]
]);

const voteCounts=report=>report.quorumChecks.map(r=>[r.lostCenter,r.data,r.arbiters,r.possibleVotes,r.needed,r.meetsReference]);
assert.deepEqual(voteCounts(positive),[['A',1,1,2,2,true],['B',1,1,2,2,true],['C',2,0,2,2,true]]);
for(const dn of [[1,1,0],[2,1,1]]){
  const missingArbiter=deployment();
  missingArbiter.instances[0].layout.forEach((site,i)=>Object.assign(site,{dn:dn[i],arbiter:0}));
  denied(api.assess(base,missingArbiter),/偶数数据副本候选须填写 1 个独立仲裁/);
  assert.equal(api.pocTemplate(base,missingArbiter),null);
}
const twoArbiters=deployment();
twoArbiters.instances[0].layout[0].arbiter=1;
denied(api.assess(base,twoArbiters),/偶数数据副本候选须填写 1 个独立仲裁/);
const sharedCenter=deployment();
sharedCenter.instances[0].layout[0].arbiter=1;
sharedCenter.instances[0].layout[2].arbiter=0;
const sharedReport=api.assess(base,sharedCenter);
denied(sharedReport,/失去机房 A 后按等权模型只剩 1 票，参考多数需 2 票/);
assert.deepEqual(voteCounts(sharedReport),[['A',1,0,1,2,false],['B',1,1,2,2,true],['C',2,1,3,2,true]]);
const fourCopies=deployment();
fourCopies.instances[0].layout.forEach((site,i)=>Object.assign(site,{dn:[2,1,1][i],arbiter:i===1?1:0}));
const fourReport=api.assess(base,evidence(base,fourCopies));
assert.equal(fourReport.candidate.hosts,5);
assert.deepEqual(voteCounts(fourReport),[['A',2,1,3,3,true],['B',3,0,3,3,true],['C',3,1,4,3,true]]);
assert.equal(fourReport.candidate.pools.find(r=>r.role==='仲裁').replicaDemandTb,0);

const disk=evidence();
disk.instances[0].dnSpec.usableTb=3.99;
denied(api.assess(base,disk),/每份 DN 数据副本容量不足/);

const rates=evidence();
rates.instances[0].normal.qps=5999;
rates.instances[0].failures.find(f=>f.id==='center-A').tps=999;
rates.instances[0].failures.find(f=>f.id==='center-B').rpoSeconds=1;
rates.instances[0].failures.find(f=>f.id==='center-C').p99Ms=12.01;
assert.deepEqual(api.assess(base,rates).checks.filter(x=>!x.fits).map(x=>x.label),[
  'ledger 正常写入','ledger 机房 A 故障','ledger 机房 B 故障','ledger 机房 C 故障'
]);
denied(api.assess(base,rates),/未达到 TPS、QPS/);

const missing=evidence();
missing.instances[0].failures.pop();
denied(api.assess(base,missing),/缺少 机房 C 故障/);
const concentrated=evidence();
concentrated.instances[0].layout[0].dn=2;
concentrated.instances[0].layout[1].dn=0;
denied(api.assess(base,concentrated),/失去机房 A 后无数据副本/);
const noVoter=evidence();
noVoter.instances[0].arbiterSpec=null;
denied(api.assess(base,noVoter),/提供独立仲裁节点/);
denied(api.assess({...base,p99Ms:13},evidence()),/已改变/);
denied(api.assess(base,{...evidence(),canDeploy:true}),/格式不匹配/);
denied(api.assess({...base,tenants:[...base.tenants,{...base.tenants[0],name:'analytics'}]},null),/独立存储方案仅规划一个/);

const managed={...base,mode:'managed',tenants:[...base.tenants,{...base.tenants[0],name:'second'}]};
const managedProof=evidence(managed);
denied(api.assess(managed,{...managedProof,management:[]}),/管理面/);
const accepted=api.assess(managed,managedProof);
assert.equal(accepted.candidate.hosts,7);
assert.equal(accepted.candidate.pools.filter(x=>x.role==='管理').length,1);
assert.equal(accepted.candidate.pools.filter(x=>x.role==='仲裁').reduce((sum,x)=>sum+x.replicaDemandTb,0),0);
assert.equal(accepted.productionStatus,'未评估');
for(const edit of [
  v=>{v.execution.driverVersion='different';},
  v=>{v.execution.replicationConfigRef='another policy';},
  v=>{v.execution.environmentId='another env';},
  v=>{v.instances[0].primaryCenter='B';},
  v=>{v.instances[0].dnSpec.cores=16;}
]){
  const proof=evidence();
  edit(proof);
  denied(api.assess(base,proof),/PoC 所测配置与当前方案不一致/);
}
denied(api.assess(base,deployment()),/下载当前配置的 PoC 观测模板/);
denied(api.assess(base,{...evidence(),schema:'goldendb-lite-v7-assessment-v1'}),/旧版资料缺少/);
for(const [project,id,pattern] of [
  [base,'arbiter-host',/缺少 任一仲裁主机故障/],
  [managed,'management-host',/缺少 任一管理主机故障/]
]){
  const proof=evidence(project);
  proof.instances[0].failures=proof.instances[0].failures.filter(row=>row.id!==id);
  denied(api.assess(project,proof),pattern);
}
const reversed=evidence();
reversed.instances[0].layout.reverse();
assert.ok(api.assess(base,reversed).candidate);
const fresh=api.pocTemplate(base,evidence());
assert.equal(fresh.instances[0].pocRef,null);
assert.deepEqual(fresh.instances[0].normal,{tps:null,qps:null,p99Ms:null});
assert.ok(fresh.instances[0].failures.every(x=>x.tps===null&&x.rtoSeconds===null));
const writerFailure=proof=>proof.instances[0].failures.find(row=>row.id==='dn-host');
const clean=api.assess(base,evidence());
assert.deepEqual(clean.writeChecks[0].transactions,{expected:2,committed:1,rolledBack:1});
assert.equal(clean.writeChecks[0].observedWriteRtoSeconds,20);
assert.equal(clean.writeChecks.find(row=>row.scenario==='center-B').route,'retained');
for(const [edit,pattern] of [
  [f=>{delete f.writeRecovery;},/缺少故障写入/],
  [f=>{f.rtoSeconds=0;},/填写的 RTO 小于.*20 秒/],
  [f=>{f.writeRecovery.oldWriterIsolatedAt='2026-11-28T01:00:12.000Z';},/切换时序/],
  [f=>{f.writeRecovery.driverReconnectedAt=null;},/驱动重连/],
  [f=>{f.writeRecovery.afterWriter={...f.writeRecovery.beforeWriter};},/须证实业务改由另一个 DN/],
  [f=>{f.writeRecovery.outcomes[0].durableWrites=2;},/重复写入/],
  [f=>{f.writeRecovery.outcomes[0].dnResult='unknown';},/最终结果不一致或仍未知/],
  [f=>{f.writeRecovery.outcomes.pop();},/未逐笔对账/],
  [f=>{f.writeRecovery.outcomes.push(f.writeRecovery.outcomes[0]);},/重复的请求 ID/]
]){
  const proof=evidence();
  edit(writerFailure(proof));
  denied(api.assess(base,proof),pattern);
}
const lost=evidence();
lost.instances[0].failures.find(row=>row.id==='center-A').writeRecovery.afterWriter.center='A';
denied(api.assess(base,lost),/故障机房仍被记录为写入端/);
denied(api.assess(base,{...evidence(),schema:'goldendb-lite-v7-assessment-v2'}),/旧版资料缺少故障写入/);
assert.deepEqual(api.assess(base,evidence()).restoreChecks,[{
  instance:'ledger',fits:true,method:'pitr',rpoSeconds:20,rtoSeconds:300,completedChecks:5
}]);
assert.deepEqual(api.assess(base,evidence()).rollbackChecks,[]);
for(const [edit,pattern] of [
  [v=>{delete v.instances[0].restore;},/缺少备份恢复演练/],
  [v=>{v.instances[0].restore.archiveRef=null;},/连续归档日志链/],
  [v=>{v.instances[0].restore.completedChecks=4;},/覆盖全部预定检查/],
  [v=>{v.instances[0].restore.businessWriteVerifiedAt='2026-11-28T04:10:01.000Z';},/RTO 601 秒/],
  [v=>{v.instances[0].restore.recoveryPointAt='2026-11-28T03:59:29.000Z';},/RPO 31 秒/],
  [v=>{v.instances[0].restore.dataVerifiedAt='2026-11-28T04:06:00.000Z';},/时序须为恢复点/]
]){
  const proof=evidence();
  edit(proof);
  denied(api.assess(base,proof),pattern);
}
const replacement={...base,purpose:'replacement'};
const replaced=api.assess(replacement,evidence(replacement));
assert.equal(replaced.candidate.purpose,'replacement');
assert.deepEqual(replaced.rollbackChecks.map(r=>[r.phase,r.method,r.elapsedSeconds]),[
  ['before','restore-routing',900],['after','reverse-sync',900]
]);
for(const [edit,pattern] of [
  [v=>{v.rollback=null;},/两次独立演练/],
  [v=>{v.rollback.before.externalEffectsState='unknown';},/只有确认目标无业务写入且无外部副作用/],
  [v=>{v.rollback.after.resolution='restore-routing';},/反向同步、受控恢复或前向修复/],
  [v=>{v.rollback.after.unresolvedExternalEffects=1;},/未处理外部副作用/],
  [v=>{v.rollback.after.targetWriteIsolatedAt='2026-11-28T06:26:00.000Z';},/隔离和决策均须早于对账/],
  [v=>{v.rollback.after.businessWriteVerifiedAt='2026-11-28T06:30:01.000Z';},/窗口关闭前/],
  [v=>{v.rollback.before.decisionAt='2026-11-28T05:16:00.000Z';},/最晚决策前/],
  [v=>{v.rollback.after.runId=v.rollback.before.runId;},/演练编号须独立/],
  [v=>{v.rollback.after.coveredInstances=[];},/覆盖当前规划的全部业务实例/]
]){
  const proof=evidence(replacement);
  edit(proof);
  denied(api.assess(replacement,proof),pattern);
}
const blank=api.pocTemplate(replacement,evidence(replacement));
assert.equal(blank.instances[0].restore.backupId,null);
assert.equal(blank.rollback.after.runId,null);
denied(api.assess(base,{...evidence(),schema:'goldendb-lite-v7-assessment-v3'}),/旧版资料缺少备份恢复/);
console.log('Lite V7 project, capacity, failure coverage, mode isolation and resources verified');
