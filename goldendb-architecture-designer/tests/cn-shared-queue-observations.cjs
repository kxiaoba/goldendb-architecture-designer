const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const api = require('../cn-shared-queue-observations.js');
const link = require('./cn-shared-link-fixture.cjs');
const fixture = require('./cn-shared-queue-fixture.cjs');

const results = [];
function test(name, predicate) {
  assert.ok(predicate, name);
  results.push({name, pass: true});
}
const run = {id:'same',start:'2026-11-08T00:00:00.001Z',end:'2026-11-08T00:00:02.002Z'};
const material = {design:{targetVersion:'synthetic'},evidence:[
  {id:'net',category:'network',result:'pass'}, {id:'cap',category:'capacity',result:'pass'}
]};
const c = {id:'case',scenario:'host-loss',resourceObservations:{run,evidenceIds:['cap']},networkMapping:{evidenceIds:['net']}};
c.sharedLinkObservations = link.makeInput(c,{id:'wire',aPortId:'a',bPortId:'b'});
c.sharedQueueObservations = fixture.makeInput(c);
const parent = {sharedLinkReport:{countersMatched:true,declarationsMatched:true}};

function review(change = () => {}, refresh = true, scope = parent) {
  const scenario = structuredClone(c), m = structuredClone(material);
  scenario.sharedQueueObservations.binding = api.binding(scenario,m);
  change(scenario.sharedQueueObservations,scenario,m);
  if (refresh && scenario.sharedQueueObservations) scenario.sharedQueueObservations.binding = api.binding(scenario,m);
  return api.audit(scenario,m,scope);
}
const good = review();
test('both physical endpoints and all four declared queues are evaluated', good.declarationsMatched &&
  good.expectedLinks === 1 && good.portRows.length === 2 && good.queueRows.length === 4);
test('exact packet rate from independently timed intervals', good.portRows[0].metrics.maxTxPps === 20000 &&
  good.portRows[0].metrics.maxRxPps === 9000 && good.portRows[1].metrics.maxTxPps === 10000 &&
  good.portRows[1].metrics.maxRxPps === 19000 && good.portRows[0].metrics.intervals[1].elapsedMs === 1001);
test('queue boundary peaks are scoped per original window', good.queueRows[0].metrics.intervals.every(x =>
  x.boundarySamplePeakBytes === '4096') && good.queueRows[1].metrics.intervals[0].boundarySamplePeakBytes === '8192' &&
  good.portRows[0].metrics.intervals[0].boundarySamplePeakBytes === undefined);
test('64-bit deltas are exact and preserved as strings', good.portRows[0].metrics.intervals[1].txPktsDelta === '20020');
test('interface and queue discards remain separate even when queue total exceeds interface total', (() => {
  const separate = review(x => {x.links[0].a.queues[0].samples.at(-1).droppedPkts = '9007199254741023';});
  return separate.portRows[0].metrics.txDiscards === '6' && separate.portRows[0].metrics.rxDiscards === '2' &&
    separate.queueRows[0].metrics.droppedPkts === '30' && separate.queueRows[1].metrics.droppedPkts === '4' &&
    separate.portRows[0].discardScope !== separate.queueRows[0].discardScope && !separate.lossValidated;
})());
test('queue gauge can decrease and keeps highest sampled point', good.queueRows[1].metrics.sampledPeakOccupancyBytes === '8192');
test('same queue label on distinct ports is allowed', good.queueRows.filter(x => x.queueId === 'be').length === 2);
test('diagnostics never claim wire loss, cause, actual peak, sizing or approval', !good.lossValidated && !good.rootCauseValidated &&
  !good.instantPeakValidated && !good.appliedToSizing && !good.canDeploy);
test('parent octet threshold violation does not erase independently valid counters', review(undefined,true,{
  sharedLinkReport:{countersMatched:true,declarationsMatched:false}
}).declarationsMatched);
test('missing optional section preserves older report', review((x,s) => {delete s.sharedQueueObservations;}) === null);
test('true recorded zero samples remain visible as zero', (() => {
  const r=review(x => {
    for (const p of x.links[0].a.queues[0].samples) {p.droppedPkts='9007199254740993';p.occupancyBytes='0';}
  });
  return r.queueRows[0].metrics.droppedPkts === '0' && r.queueRows[0].metrics.sampledPeakOccupancyBytes === '0';
})());

function bad(name, code, change, severity='error', refresh=true, scope=parent) {
  const r = review(change,refresh,scope);
  test(name, !r.declarationsMatched && r.issues.some(i => i.code === code && i.severity === severity) &&
    (severity !== 'error' || [...r.portRows,...r.queueRows].every(row => !row.matched && row.metrics === null)));
}
bad('mismatched run rejected','queue-obs-run',x=>{x.run.id='different';});
bad('unknown shared link parent stops calculation','queue-obs-parent',()=>{},'unknown',true,{sharedLinkReport:{countersMatched:false}});
bad('unmapped cable rejected','queue-obs-coverage',x=>{x.links[0].cableId='other';});
bad('missing required cable unresolved','queue-obs-coverage',x=>{x.links=[];},'unknown');
bad('duplicate cable rejected','queue-obs-coverage',x=>{x.links.push(x.links[0]);});
bad('physical port alias rejected','queue-obs-port',x=>{x.links[0].a.portId='VLAN-1';});
bad('unknown packet layer rejected','queue-obs-port',x=>{x.links[0].a.basis='if-mib-sub-layer';});
bad('invalid queue id rejected','queue-obs-queue',x=>{x.links[0].a.queues[0].id='other';});
bad('duplicate queue rejected','queue-obs-queue',x=>{x.links[0].a.queues.push(x.links[0].a.queues[0]);});
bad('duplicate queue inventory rejected','queue-obs-inventory',x=>{x.links[0].a.expectedQueueIds.push('be');});
bad('missing expected queue unresolved','queue-obs-inventory',x=>{x.links[0].a.queues.pop();},'unknown');
bad('missing evidence remains unknown','queue-obs-proof',x=>{x.evidenceIds.pop();},'unknown');
bad('unknown evidence reference rejected','queue-obs-proof',x=>{x.evidenceIds[0]='missing';});
bad('historical watermark rejected','queue-obs-queue',x=>{x.links[0].a.queues[0].occupancyBasis='max-queue-len';});
bad('boundary conflict rejected','queue-obs-alignment',x=>{x.links[0].b.queues[0].samples[1].boundaryMs+=1;});
bad('actual time conflict rejected','queue-obs-alignment',x=>{x.links[0].a.samples[1].observedMs+=1;});
bad('unsafe numeric counter rejected','queue-obs-counter',x=>{x.links[0].a.samples[1].txPkts=9007199254740993;});
bad('unsigned overflow rejected','queue-obs-counter',x=>{x.links[0].a.queues[0].samples[1].occupancyBytes='18446744073709551616';});
bad('counter rollback unresolved','queue-obs-reset',x=>{x.links[0].b.queues[0].samples[1].droppedPkts='0';},'unknown');
bad('counter generation change unresolved even when increasing','queue-obs-reset',x=>{x.links[0].a.samples[1].epoch='changed';},'unknown');
bad('missing sample cannot contain numbers','queue-obs-gap',x=>{
  Object.assign(x.links[0].a.samples[1],{state:'missing',reason:'timeout'});
});
bad('empty aligned series remains unresolved','queue-obs-gap',x=>{x.links[0].a.queues[1].samples=[];},'unknown');
bad('updated source material invalidates binding','queue-obs-binding',(x,s,m)=>{m.evidence[0].description='changed';},'error',false);
bad('point budget avoids partial results','queue-obs-budget',x=>{x.links[0].a.samples=Array.from({length:10001},()=>null);},'unknown');

const missing = review(x => {
  const points = x.links[0].a.queues[0].samples;
  points[1] = {boundaryMs: points[1].boundaryMs, state:'missing', reason:'采集超时'};
});
test('one queue missing does not erase valid physical ports and other queues', !missing.declarationsMatched &&
  missing.portRows.every(row=>row.matched) && missing.queueRows[0].metrics === null &&
  missing.queueRows.slice(1).every(row=>row.matched) && missing.issues.some(i=>i.message.includes('采集超时')));
api.withdraw(good,'parent');
test('parent withdrawal clears every diagnostic value', !good.declarationsMatched &&
  [...good.portRows,...good.queueRows].every(row=>row.metrics === null && !row.matched));

const out = process.env.REMEDIATION_TEST_OUTPUT;
if (out) {
  fs.mkdirSync(out,{recursive:true});
  const sources = ['cn-shared-queue-observations.js','tests/cn-shared-queue-observations.cjs','tests/cn-shared-queue-fixture.cjs'];
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,sourceHashes:Object.fromEntries(sources.map(f =>
    [f,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',f))).digest('hex')]))},null,2));
}
console.log(results.length + ' shared queue observation checks passed');
