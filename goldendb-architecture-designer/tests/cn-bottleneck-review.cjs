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
const run={id:'joint',start:'2026-11-08T01:00:00Z',end:'2026-11-08T01:00:02Z'};
const scope={group:'g',replicaInstanceId:'R',diskAssetId:'d',storageMetric:'iops',
  pathUseId:'path-use',cableId:'wire',fromPortId:'a',toPortId:'b',limits:{txPct:40,storage:40,lockMs:2}};
const port={portId:'a',speedMbps:1000,clockErrorMs:1,samples:[0,500,1000,2000].map(t=>({
  boundaryMs:t,observedMs:t,txOctets:String(9007199254740993n+BigInt(t)*50000n)
}))};
const c={id:'case',scenario:'host-loss',unavailableHostIds:['dead'],dependencyServices:[{type:'DN',group:'g',instanceId:'S'}],
  resourceObservations:{run,evidenceIds:['cap'],metrics:[{targetType:'DN',targetId:'S',metric:'lockWaitP99Ms',unit:'ms',
    samples:[{startSeconds:0,endSeconds:1,value:2},{startSeconds:1,endSeconds:2,value:1}]}]},
  jointServices:{run,services:[{type:'DN',group:'g',instanceId:'S'}]},storageObservations:{run,observations:[{assetId:'d'}]},
  networkMapping:{run,uses:[{id:'path-use',pathId:'path-1'}]},sharedLinkObservations:{run,evidenceIds:['net','cap'],links:[{
    cableId:'wire',a:port,b:{portId:'b'}}]},
  replicationBacklog:{run,members:[{group:'g',replicaInstanceId:'R',clockErrorMs:1}],sources:[]},
  bottleneckReview:{schema:api.SCHEMA,binding:null,run,maxAlignmentErrorMs:5,evidenceIds:['net','cap'],scopes:[scope]}};
const material={design:{targetVersion:'synthetic'},evidence:[{id:'cap',category:'capacity',result:'pass'},{id:'net',category:'network',result:'pass'}],
  connectivity:{routing:{physical:{paths:[{id:'path-1',segments:[{fromPortId:'pS',toPortId:'pR'}]}],
    ports:[{id:'pS',owner:{kind:'host',id:'hS'}},{id:'pR',owner:{kind:'host',id:'hR'}}]}}}};
const context={components:[{id:'S',hostId:'hS'},{id:'R',hostId:'hR'}]};
const joint={jointMatched:true,rows:[{type:'DN',group:'g',instanceId:'S',matched:true,pressure:.9}]};
const parent={declarationsMatched:true,storageReport:{declarationsMatched:true,rows:[{
  matched:true,kind:'local-whole-disk',assetId:'d',hostId:'hR',
  intervals:[0,1].map(i=>({startSeconds:i,endSeconds:i+1,iopsExact:{n:'40',d:'1'},mibpsExact:{n:'10',d:'1'}}))
}]},sharedLinkReport:{countersMatched:true,rows:[{cableId:'wire',fromPortId:'a',toPortId:'b',sharedDirection:true}]},
  networkMappingReport:{declarationsMatched:true,uses:[{id:'path-use',pathId:'path-1',sourcePortId:'pS'}],
    sharedLinks:[{cableId:'wire',fromPortId:'a',toPortId:'b',useIds:['path-use','another']}]},
  replicationBacklogReport:{rows:[{group:'g',referenceInstanceId:'S',replicaInstanceId:'R',hostId:'hR',matched:true,metrics:{
    intervals:[{startMs:0,endMs:1000},{startMs:1000,endMs:2000}],
    observations:[[40,60],[140,160],[40,60]].map(([lo,hi],i)=>({sampledAtMs:i*1000+1,
      receiveBacklogMinBytes:String(lo),receiveBacklogMaxBytes:String(hi),applyBacklogBytes:'20',
      totalBacklogMinBytes:String(lo+20),totalBacklogMaxBytes:String(hi+20)}))
  }}]},replicaReport:{rows:[{group:'g',replicaInstanceId:'R'}]}};
function review(change=()=>{},refresh=true) {
  const scenario=structuredClone(c), m=structuredClone(material), p=structuredClone(parent), j=structuredClone(joint);
  scenario.bottleneckReview.binding=api.binding(scenario,m);
  change(scenario.bottleneckReview,scenario,m,p,j);
  if(refresh&&scenario.bottleneckReview) scenario.bottleneckReview.binding=api.binding(scenario,m);
  return api.audit(scenario,context,m,p,j);
}
const good=review(), row=good.rows[0];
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
