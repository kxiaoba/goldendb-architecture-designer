const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const api=require('../cn-bottleneck-review.js');
const results=[];
function test(name,predicate) {
  assert.ok(predicate,name);
  results.push({name,pass:true});
}
const {windowFixture,aligned}=require('./cn-window-fixture.cjs');
const {run,c,material,context,joint,parent}=windowFixture();
function review(change=()=>{},refresh=true) {
  const scenario=structuredClone(c), m=structuredClone(material), p=structuredClone(parent), j=structuredClone(joint);
  scenario.bottleneckReview.binding=api.binding(scenario,m);
  change(scenario.bottleneckReview,scenario,m,p,j);
  if(refresh&&scenario.bottleneckReview) scenario.bottleneckReview.binding=api.binding(scenario,m);
  return api.audit(scenario,context,m,p,j);
}
const good=review(), row=good.rows[0];
const trace=review();
assert.deepEqual(trace.run,c.bottleneckReview.run);
api.withdraw(trace,'test');
test('withdrawn physical evidence cannot supply a host alignment run',!trace.run&&!trace.rows.length);
c.bottleneckReview.binding=api.binding(c,material);
test('physical path is distinct from its use and tenant comes from both DNs',
  row.pathId==='path-1'&&row.pathUseId==='path-use'&&row.owner.tenantId==='T1');
for (const [label,mutate] of [
 ['missing component',x=>x.components.pop()],
 ['duplicate component',x=>x.components.push({...x.components[1]})],
 ['wrong type',x=>x.components[0].type='CN'],
 ['wrong group',x=>x.components[1].group='other'],
 ['wrong host',x=>x.components[1].hostId='hS'],
 ['tenant mismatch',x=>x.components[1].tenantId='T2'],
 ['absent tenant ID',x=>delete x.components[0].tenantId],
 ['missing catalog',x=>delete x.snapshot],
 ['name cannot stand in for ID',x=>x.snapshot.tenantPlans=[{name:'T1'}]],
 ['ambiguous tenant',x=>x.snapshot.tenantPlans.push({tenantId:'T1'})]
]) {
 const copy=structuredClone(context);
 mutate(copy);
 const result=api.audit(c,copy,material,parent,joint);
 test(label+' leaves attribution pending and physical evidence intact',result.declarationsMatched&&result.rows.length===2&&
   result.rows.every(r=>r.owner.tenantId===null&&r.owner.reason&&r.pathId==='path-1'&&r.signals[0].value===40));
}
const ambiguousSource=structuredClone(context);
ambiguousSource.components.push({...context.components[0]});
test('ambiguous source still invalidates physical path',!api.audit(c,ambiguousSource,material,parent,joint).rows.length);
test('coincidence counts only definitely growing bucket',good.declarationsMatched&&good.rows.length===2&&
  good.coincidentBuckets===1&&row.coincident&&!good.rows[1].coincident);
test('network supports a complete union of finer buckets with exact endpoint arithmetic',row.signals[0].value===40&&row.signals[0].atOrAbove);
test('network, IO and service use separate declared units',row.signals.map(x=>x.unit).join()==='%,IOPS,ms'&&
  row.signals.map(x=>x.value).join()==='40,40,2'&&row.signals.every(x=>x.atOrAbove));
test('interval subtraction compares end lower to start upper',row.totalGrowth.minBytes==='80'&&
  row.totalGrowth.maxBytes==='120'&&row.totalGrowth.state==='growing'&&row.applyGrowth.state==='flat');
test('draining even when resources hit thresholds is not a growing coincidence',good.rows[1].totalGrowth.state==='draining');
test('no causal, experiment, sizing or production flags',!good.causalValidated&&!good.experimentVerified&&!good.appliedToSizing&&!good.canDeploy);
test('legacy omission has no added output',review((x,s)=>{delete s.bottleneckReview;})===null);
test('storage MiB/s is selected explicitly and not added to IOPS',review(x=>{
  x.scopes[0].storageMetric='mibps';x.scopes[0].limits.storage=10;
}).rows[0].signals[1].unit==='MiB/s');
test('overlapping backlog bounds remain uncertain even when all thresholds are met',(()=>{
  const r=review((x,s,m,p)=>{
    const point=p.replicationBacklogReport.rows[0].metrics.observations[1];
    point.totalBacklogMinBytes='79';point.totalBacklogMaxBytes='100';
  });
  return r.rows[0].totalGrowth.state==='uncertain'&&!r.rows[0].coincident;
})());
test('thresholds are diagnostic triggers, not a single average score',review(x=>{
  x.scopes[0].limits={txPct:41,storage:41,lockMs:3};
}).coincidentBuckets===0);

function bad(name,code,change,severity='error',refresh=true) {
  const r=review(change,refresh);
  test(name,!r.declarationsMatched&&r.issues.some(i=>i.code===code&&i.severity===severity)&&
    (severity!=='error'||(!r.rows.length&&!r.coincidentBuckets)));
}
bad('cross-run materials rejected','bottleneck-run',(x,s)=>{s.storageObservations.run={...run,id:'other'};});
bad('unavailable parent remains unknown','bottleneck-parent',(x,s,m,p)=>{p.storageReport.declarationsMatched=false;},'unknown');
bad('unmatched service parent remains unknown','bottleneck-parent',(x,s,m,p,j)=>{j.jointMatched=false;},'unknown');
bad('unmatched parent storage cannot be treated as zero','bottleneck-parent',(x,s,m,p)=>{delete p.storageReport;},'unknown');
bad('threshold without evidence unresolved','bottleneck-proof',x=>{x.evidenceIds=['net'];},'unknown');
bad('stale source data invalidates binding','bottleneck-binding',(x,s)=>{s.resourceObservations.metrics[0].samples[0].value=1;},'error',false);
bad('duplicate scope cannot inflate coincidence','bottleneck-scope',x=>{x.scopes.push(x.scopes[0]);});
bad('wrong replica group rejected','bottleneck-peer',x=>{x.scopes[0].group='g2';});
bad('disk belongs to replica host','bottleneck-identity',(x,s,m,p)=>{p.storageReport.rows[0].hostId='hS';});
bad('remote storage is not a local whole disk','bottleneck-identity',(x,s,m,p)=>{p.storageReport.rows[0].kind='shared-lun';});
bad('reverse direction is not substituted','bottleneck-identity',x=>{x.scopes[0].fromPortId='b';x.scopes[0].toPortId='a';});
bad('declared path has the correct destination host','bottleneck-identity',(x,s,m)=>{
  m.connectivity.routing.physical.ports[1].owner.id='elsewhere';
});
bad('path use must actually cross shared direction','bottleneck-identity',(x,s,m,p)=>{
  p.networkMappingReport.sharedLinks[0].useIds=['elsewhere'];
});
bad('nonpositive diagnostic trigger unresolved','bottleneck-limit',x=>{x.scopes[0].limits.storage=0;},'unknown');
bad('nominally matching net point still needs clock bound','bottleneck-clock',(x,s)=>{
  s.sharedLinkObservations.links[0].a.samples[0].observedMs=10;
},'unknown');
bad('coarse service bucket not split to match replica','bottleneck-grid',(x,s)=>{
  s.resourceObservations.metrics[0].samples=[{startSeconds:0,endSeconds:2,value:2}];
},'unknown');
const partial=review((x,s)=>{s.sharedLinkObservations.links[0].a.samples.pop();});
test('missing network endpoint does not manufacture a bucket',!partial.declarationsMatched&&partial.rows.length===1&&partial.coincidentBuckets===1);
const joined=aligned();
test('align all finer intervals, separate directions, keep the next bucket independent',
  joined.rows[0].egress.txDiscards==='6' && joined.rows[1].egress.txDiscards==='3' &&
  joined.rows[0].egress.queues[0].droppedPkts==='2' && joined.rows[1].egress.queues[0].droppedPkts==='1' &&
  joined.rows[0].egress.queues[1].samplePeakBytes==='8192' && joined.rows[1].egress.queues[1].samplePeakBytes==='0');
test('duplicate queue names on the reverse port cannot fill a missing queue',(()=>{
  const r=aligned(a=>a.queues.shift());
  const q=r.rows[0].egress.queues;
  return q[0].id==='be' && q[0].droppedPkts===null && q[1].droppedPkts==='4' && r.coincidentBuckets===1;
})());
test('no queue input does not turn into zero or change existing signals',row.egress===null &&
  JSON.stringify(row.signals)===JSON.stringify(joined.rows[0].signals));
test('mismatched queue run is not reused',aligned((a,b,s)=>s.sharedQueueObservations.run.id='other').rows[0].egress===null);
test('shifted or incomplete subinterval cannot produce a partial count',(()=>{
  const r=aligned(undefined,p=>{
    p.sharedQueueReport.queueRows[0].metrics.intervals[1].startMs++;
    p.sharedQueueReport.portRows[0].metrics.intervals[1].elapsedMs++;
  });
  return r.rows[0].egress.txDiscards===null && r.rows[0].egress.queues[0].droppedPkts===null &&
    r.rows[0].egress.queues[1].droppedPkts==='4' && r.rows[1].egress.txDiscards==='3';
})());
test('queue counter retains unsigned integer precision',aligned(a=>{
  a.queues[0].samples.forEach((v,i)=>v.droppedPkts=i<2?'0':'9007199254740993');
}).rows[0].egress.queues[0].droppedPkts==='9007199254740993');
test('a measured zero remains distinct from missing',aligned(a=>{
  a.queues[0].samples.forEach(v=>v.droppedPkts='0');
}).rows[0].egress.queues[0].droppedPkts==='0');
api.withdraw(good,'parent');
test('upstream withdrawal removes all same-window evidence',!good.declarationsMatched&&!good.rows.length&&!good.coincidentBuckets);

const out=process.env.REMEDIATION_TEST_OUTPUT;
if(out) {
  fs.mkdirSync(out,{recursive:true});
  const sources=['cn-bottleneck-review.js','tests/cn-bottleneck-review.cjs','tests/cn-bottleneck-fixture.cjs'];
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,sourceHashes:Object.fromEntries(sources.map(f=>
    [f,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',f))).digest('hex')]))},null,2));
}
console.log(results.length+' bottleneck review checks passed');
