const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const api=require('../cn-replication-backlog.js');
const fixture=require('./cn-replication-backlog-fixture.cjs');
const results=[];
function test(name,predicate) {
  assert.ok(predicate,name);
  results.push({name,pass:true});
}
const context={hostIds:['h1','h2','h3','h4','h5','h6'],components:[
  {type:'DN',id:'S1',group:'g1',hostId:'h1'},{type:'DN',id:'A1',group:'g1',hostId:'h2'},
  {type:'DN',id:'A2',group:'g1',hostId:'h3'},{type:'DN',id:'S2',group:'g2',hostId:'h4'},
  {type:'DN',id:'B1',group:'g2',hostId:'h5'},{type:'DN',id:'B2',group:'g2',hostId:'h6'}
]};
const run={id:'joint',start:'2026-11-08T01:00:00Z',end:'2026-11-08T01:00:03.001Z'};
const samples=[{startSeconds:0,endSeconds:1.001,lagSeconds:4,state:'replicating'},
  {startSeconds:1.001,endSeconds:3.001,lagSeconds:4,state:'replicating'}];
const c={id:'case',scenario:'host-loss',unavailableHostIds:['h6'],jointServices:{run},
  dependencyServices:[{type:'DN',group:'g1',instanceId:'S1',evidenceIds:['ha1']},{type:'DN',group:'g2',instanceId:'S2',evidenceIds:['ha2']}],
  resourceObservations:{run,evidenceIds:['cap'],replicaObservations:{run,members:[
    ['g1','S1','A1','ha1'],['g1','S1','A2','ha1'],['g2','S2','B1','ha2']
  ].map(([group,referenceInstanceId,replicaInstanceId,ha])=>({group,referenceInstanceId,replicaInstanceId,evidenceIds:['cap',ha],samples}))}}
};
c.replicationBacklog=fixture.makeInput(c);
const material={design:{targetVersion:'synthetic'},evidence:[
  {id:'cap',category:'capacity',result:'pass'}, {id:'ha1',category:'ha',result:'pass'}, {id:'ha2',category:'ha',result:'pass'}
]};
const parent={replicaReport:{declarationsMatched:true}};
function review(change=()=>{},refresh=true,scope=parent) {
  const scenario=structuredClone(c),m=structuredClone(material);
  scenario.replicationBacklog.binding=api.binding(scenario,m);
  change(scenario.replicationBacklog,scenario,m);
  if(refresh&&scenario.replicationBacklog) scenario.replicationBacklog.binding=api.binding(scenario,m);
  return api.audit(scenario,context,m,scope);
}
const good=review(),row=good.rows[0];
test('two scoped groups and every surviving non-service replica',good.declarationsMatched&&good.expectedMembers===3&&
  good.rows.map(x=>x.replicaInstanceId).join()==='A1,A2,B1');
test('same-snapshot application backlog and bounded source backlog are separate',(()=>{
  const p=row.metrics.observations[1];
  return p.receiveBacklogMinBytes==='40'&&p.receiveBacklogMaxBytes==='60'&&p.applyBacklogBytes==='20'&&
    p.totalBacklogMinBytes==='60'&&p.totalBacklogMaxBytes==='80';
})());
test('64-bit byte positions and exact millisecond boundaries survive',row.metrics.observations[1].receivedBytes==='9007199254742153'&&
  row.metrics.intervals[0].elapsedMs===1001);
test('generation interval includes source bracket and elapsed uncertainty',(()=>{
  const i=row.metrics.intervals[1];
  return i.generationMinBytesPerSecond===180000/2002&&i.generationMaxBytesPerSecond===220000/1998&&
    i.receiveObservedBytesPerSecond===100&&i.applyObservedBytesPerSecond===100;
})());
test('receipt inside bracket may exceed source before read',(()=>{
  const r=review(x=>{x.members[0].samples[1].receivedBytes='9007199254742203';});
  const p=r.rows[0].metrics.observations[1];
  return r.declarationsMatched&&p.receiveBacklogMinBytes==='0'&&p.receiveBacklogMaxBytes==='10';
})());
test('no physical log continuity, recovery, consistency, capacity or deployment certification',!good.streamContinuityCertified&&
  !good.transactionConsistencyCertified&&!good.canRecover&&!good.canDeploy&&!good.appliedToSizing);
test('legacy omission preserves older report',review((x,s)=>{delete s.replicationBacklog;})===null);

function bad(name,code,change,severity='error',refresh=true,scope=parent) {
  const r=review(change,refresh,scope);
  test(name,!r.declarationsMatched&&r.issues.some(i=>i.code===code&&i.severity===severity)&&
    (severity!=='error'||r.rows.every(x=>!x.matched&&!x.metrics)));
}
bad('requires existing scoped replica report','backlog-parent',()=>{},'unknown',true,{});
bad('cross-run evidence rejected','backlog-run',x=>{x.run.id='elsewhere';});
bad('wrong selected source rejected','backlog-source',x=>{x.sources[0].referenceInstanceId='A1';});
bad('unique source required per group','backlog-source',x=>{x.sources.push(x.sources[0]);});
bad('reuse of another group stream rejected','backlog-source',x=>{x.sources[1].streamId=x.sources[0].streamId;});
bad('GTID cardinality is not a byte coordinate','backlog-source',x=>{x.sources[0].basis='gtid-count';});
bad('cross-stream member rejected','backlog-lineage',x=>{x.members[0].streamId='other';});
bad('failed host cannot be borrowed','backlog-member',x=>{x.members[2].replicaInstanceId='B2';});
bad('missing survivor remains unknown','backlog-member-missing',x=>{x.members.pop();},'unknown');
bad('missing source group remains unknown','backlog-source-missing',x=>{x.sources.pop();},'unknown');
bad('cannot use other group role evidence','backlog-proof',x=>{x.sources[0].evidenceIds=['cap','ha2'];},'unknown');
bad('cannot use missing evidence','backlog-proof',x=>{x.sources[0].evidenceIds=['cap','unknown'];});
bad('incorrect declared order blocked','backlog-order',x=>{x.sources[0].samples[1].generatedBeforeBytes='9007199254743000';});
bad('applied cannot exceed received','backlog-order',x=>{x.members[0].samples[1].appliedBytes='9007199254742160';});
bad('received cannot exceed source after read','backlog-ledger',x=>{x.members[0].samples[1].receivedBytes='9007199254742214';});
bad('source reads must bracket replica despite clock uncertainty','backlog-bracket',x=>{x.members[0].samples[1].sampledAtMs+=3;},'unknown');
bad('sample boundary must match existing replica grid','backlog-alignment',x=>{x.members[0].samples[1].boundaryMs+=1;});
bad('clock uncertainty cannot exceed source read timing','backlog-clock',x=>{x.sources[0].clockErrorMs=7;},'unknown');
bad('changed counter generation requires new window','backlog-reset',x=>{x.members[0].samples[1].epoch='restarted';},'unknown');
bad('counter rollback requires new window','backlog-reset',x=>{x.members[0].samples[2].appliedBytes='0';},'unknown');
bad('missing sample cannot assert zero','backlog-gap',x=>{
  Object.assign(x.members[0].samples[1],{state:'missing',reason:'timeout'});
});
bad('unsafe JSON number rejected','backlog-sample',x=>{x.members[0].samples[1].receivedBytes=9007199254740993;});
bad('source evidence mutation invalidates binding','backlog-binding',(x,s,m)=>{
  m.evidence[0].source='changed';
},'error',false);
bad('source double reads count toward hard sample budget','backlog-budget',x=>{
  x.sources[0].samples=Array.from({length:5001},()=>null);
},'unknown');
const partial=review(x=>{
  x.members[0].samples[1]={boundaryMs:1001,state:'missing',reason:'副本采集超时'};
});
test('missing member sample withholds its values but preserves other valid replicas',!partial.declarationsMatched&&
  partial.rows[0].metrics===null&&partial.rows.slice(1).every(x=>x.matched)&&partial.issues.some(i=>i.message.includes('副本采集超时')));
api.withdraw(good,'parent');
test('higher-level withdrawal clears every replica metric',!good.declarationsMatched&&good.rows.every(x=>!x.metrics&&!x.matched));

const out=process.env.REMEDIATION_TEST_OUTPUT;
if(out) {
  fs.mkdirSync(out,{recursive:true});
  const sources=['cn-replication-backlog.js','tests/cn-replication-backlog.cjs','tests/cn-replication-backlog-fixture.cjs'];
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,sourceHashes:Object.fromEntries(sources.map(f=>
    [f,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',f))).digest('hex')]))},null,2));
}
console.log(results.length+' replication backlog checks passed');
