const assert=require('node:assert/strict');
const api=require('../tenant-isolation-review.js');

const context={plan:{build:'6.1.4-P2'},cnPolicy:'shared',dnPolicy:'shared',tenants:[
  {id:'TID1',name:'same',pool:'shared',shape:'distributed',groups:2,replicas:3,tps:900,qps:9000,cnHosts:['H1'],dnHosts:['H2']},
  {id:'TID2',name:'same',pool:'shared',shape:'distributed',groups:2,replicas:3,tps:800,qps:8000,cnHosts:['H1'],dnHosts:['H3']},
  {id:'TID3',name:'same',pool:'shared',shape:'distributed',groups:2,replicas:3,tps:500,qps:5000,cnHosts:['H4'],dnHosts:['H2']}
]};
const ids=['TID1','TID2'];
function sample(kind='cluster-share',members=ids,ctx=context) {
  const draft=api.template(ctx,members,kind);
  if (kind!=='host-share') draft.proposal.clusterId='cluster-target';
  if (kind==='tenant-merge') draft.proposal.tenantId='tenant-target';
  draft.members.forEach((m,i)=>Object.assign(m,{businessId:'B'+i,sourceClusterId:'C'+i,
    compatibility:'MYSQL',charset:'UTF8MB4',constraints:[],
    approval:{...draft.proposal,members:[...members],build:ctx.plan.build,decision:'approved',source:'Synthetic owner record '+i}}));
  for (const key of Object.keys(draft.checks)) draft.checks[key]={decision:'supported',source:'Synthetic '+key};
  draft.load={basis:'aligned',source:'Synthetic target replay',start:'2026-11-11T01:00:00.000Z',seconds:60,members:[
    {tenantId:'TID1',tps:[900,100],qps:[1000,9000]},
    {tenantId:'TID2',tps:[100,800],qps:[8000,1000]}
  ]};
  if (members.length===3) draft.load.members.push({tenantId:'TID3',tps:[500,100],qps:[100,5000]});
  return draft;
}
const run=(material,ctx=context)=>api.evaluate(JSON.stringify(material),ctx);
const aligned=run(sample());
assert.equal(aligned.status,'声明条件齐备，待项目复核');
assert.deepEqual([aligned.peak.tps,aligned.peak.qps],[1000,10000]);
assert.match(aligned.peak.detail,/TPS 峰值桶 2026-11-11T01:00:00.000Z，QPS 峰值桶 2026-11-11T01:01:00.000Z/);
assert.equal(aligned.canDeploy,false);
const overlap=sample();
overlap.load.members[1].tps=[800,100];
overlap.load.members[1].qps=[1000,8000];
assert.deepEqual([run(overlap).peak.tps,run(overlap).peak.qps],[1700,17000]);
const conservative=sample();
conservative.load={basis:'conservative',source:'Synthetic peaks',members:[
  {tenantId:'TID1',tps:900,qps:9000},{tenantId:'TID2',tps:800,qps:8000}]};
assert.deepEqual([run(conservative).peak.tps,run(conservative).peak.qps],[1700,17000]);

const cross=sample();
cross.members[1].compatibility='ORACLE';
assert.equal(run(cross).status,'声明条件齐备，待项目复核');
assert(run(cross).rows.some(r=>r[1]==='需精确构建支持'));
cross.checks.versionCompatibility=null;
assert.equal(run(cross).status,'候选待补资料');
assert.equal(run(cross).peak,null);
const merge=sample('tenant-merge');
merge.members[1].compatibility='ORACLE';
assert.match(run(merge).detail,/兼容模式或字符集不同/);
merge.members[1].compatibility='MYSQL';
merge.members[1].charset='UTF8';
assert.match(run(merge).detail,/兼容模式或字符集不同/);

for (const [mutate,expected] of [
  [m=>m.members[1].charset=null,/字符集未知/],
  [m=>m.members[0].constraints=['dedicated-cluster'],/分别规划管理面、资源和故障域/],
  [m=>m.members[1].constraints=['dedicated-host'],/独占宿主/],
  [m=>m.checks.changeWindow.decision='blocked',/共同变更与回退窗口存在阻断/],
  [m=>m.checks.authorization=null,/租户授权和运维访问待核验/],
  [m=>m.members[1].approval.decision='denied',/负责人明确拒绝/],
  [m=>m.members[1].approval.clusterId='elsewhere',/同意记录与候选范围不一致/],
  [m=>m.members[1].approval.members=['TID1','TID3'],/同意记录与候选范围不一致/],
  [m=>m.members[1].approval.build='6.1.4-P1',/同意记录与候选范围不一致/],
  [m=>m.members[1].businessId='B0',/业务 ID 重复/],
  [m=>m.load.members[1].tps=[800],/等长完整/],
  [m=>m.load.members[1].tps=[799,0],/未覆盖当前联机/],
  [m=>m.load.members[1].tenantId='TID3',/身份不一致/],
  [m=>m.load.start='2026-11-11T09:00:00+08:00',/统一 UTC/],
  [m=>m.proposal.kind={toString:null},/明确候选类型/]
]){
  const m=sample();mutate(m);
  const report=run(m);
  assert.match(report.detail,expected);
  assert.equal(report.peak,null);
}
const separate=sample('tenant-merge');
separate.members[0].constraints=['separate-tenant'];
assert.match(run(separate).detail,/独立租户边界/);
const host=sample('host-share',ids);
host.proposal.component='CN';
host.members.forEach(m=>m.approval.component='CN');
assert(run(host).rows.some(r=>r[2].includes('跨成员共宿 1 台')));
const isolated={...context,cnPolicy:'isolated'};
const blockedHost=sample('host-share',ids,isolated);
blockedHost.proposal.component='CN';
blockedHost.members.forEach(m=>m.approval.component='CN');
assert.match(run(blockedHost,isolated).detail,/跨租户放置策略/);
const dedicated={...context,tenants:context.tenants.map(t=>t.id==='TID2'?{...t,pool:'tenant-TID2'}:t)};
assert.match(run(sample('host-share',ids,dedicated),dedicated).detail,/独立资源池冲突/);
assert.equal(run(sample(),dedicated).status,'待重新绑定');
const triple=sample('host-share',['TID1','TID2','TID3']);
assert(run(triple).rows.some(r=>r[2].includes('跨成员共宿 1 台，全部成员共宿 0 台')));
assert.equal(api.template(context,['TID1','TID1'],'host-share'),null);
assert.equal(api.evaluate('{',context).status,'资料需修正');
console.log('RD-B5 isolation, approval scope and synchronous peak checks passed');
