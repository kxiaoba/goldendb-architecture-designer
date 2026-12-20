const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const api = require('../cn-short-peak-observations.js');
const link = require('./cn-shared-link-fixture.cjs');
const queue = require('./cn-shared-queue-fixture.cjs');
const fixture = require('./cn-short-peak-fixture.cjs');
const results = [];
function test(name,predicate) {
  assert.ok(predicate,name);
  results.push({name,pass:true});
}
const run={id:'same',start:'2026-11-08T00:00:00.001Z',end:'2026-11-08T00:00:00.041Z'};
const c={id:'case',scenario:'host-loss',resourceObservations:{run,evidenceIds:['cap']},networkMapping:{evidenceIds:['net']}};
c.sharedLinkObservations=link.makeInput(c,{id:'wire',aPortId:'a',bPortId:'b'});
c.sharedQueueObservations=queue.makeInput(c);
c.shortPeakObservations=fixture.makeInput(c);
const material={design:{targetVersion:'synthetic'},evidence:[
  {id:'net',category:'network',result:'pass'},{id:'cap',category:'capacity',result:'pass'}]};
const queueApi=require('../cn-shared-queue-observations.js');
const queueParent={sharedLinkReport:{countersMatched:true}};
c.sharedQueueObservations.links[0].a.queues[0].samples[2].droppedPkts='9007199254741100';
c.sharedQueueObservations.links[0].b.queues[0].samples[1].droppedPkts='9007199254741000';
c.sharedQueueObservations.links[0].b.queues[0].samples[2].droppedPkts='9007199254741005';
c.sharedQueueObservations.binding=queueApi.binding(c,material);
const parent={...queueParent,sharedQueueReport:queueApi.audit(c,material,queueParent)};
assert(parent.sharedQueueReport.declarationsMatched);

function review(change=()=>{},refresh=true,scope=parent) {
  const scenario=structuredClone(c), m=structuredClone(material);
  scenario.shortPeakObservations.binding=api.binding(scenario,m);
  change(scenario.shortPeakObservations,scenario,m);
  if(refresh && scenario.shortPeakObservations) scenario.shortPeakObservations.binding=api.binding(scenario,m);
  return api.audit(scenario,m,scope);
}
const good=review(), row=good.rows[0];
test('four fine slices reconcile to one validated 20 ms source interval', good.declarationsMatched &&
  row.durationUs===20000 && row.rates.intervals.length===4 &&
  row.rates.intervals.reduce((sum,x)=>sum+BigInt(x.txOctetDelta),0n)===1000000n);
test('0.6 Gbps observed max and timing-aware conservative lower bound', row.rates.maxObservedAverageGbps===.6 &&
  row.rates.maxAverageLowerBoundGbps===3000000/5010000);
test('same window and sending port only; no lifetime or reverse count borrowed', row.portWindow.txDiscards==='3' &&
  row.queueWindows.length===2 && row.queueWindows[0].droppedPkts==='1' &&
  row.queueWindows[0].boundarySamplePeakBytes==='4096' && row.queueWindows[1].droppedPkts==='2');
test('neighbor window cannot fill a missing same-window queue count', (() => {
  const scoped=structuredClone(parent);
  scoped.sharedQueueReport.queueRows[0].metrics.intervals.shift();
  const result=review(undefined,true,scoped);
  return !result.declarationsMatched && result.rows[0].watermarks.length===0 &&
    result.rows[0].missingQueueIds.includes('be') && result.rows[0].queueWindows.every(x=>x.queueId!=='be');
})());
test('wrong elapsed time cannot substitute for same-window counts', (() => {
  const scoped=structuredClone(parent);
  scoped.sharedQueueReport.portRows[0].metrics.intervals[0].elapsedMs++;
  scoped.sharedQueueReport.queueRows[0].metrics.intervals[0].elapsedMs++;
  const r=review(undefined,true,scoped);
  return r.rows[0].portWindow===null && r.rows[0].queueWindows.every(x=>x.queueId!=='be');
})());
test('reset-scoped watermark exceeds boundary samples and reset baseline', row.watermarks[0].highWaterBytes==='16384' &&
  row.watermarks[0].boundarySamplePeakBytes==='4096' && row.watermarks[0].aboveBoundarySamples);
test('high watermark equal to boundary sample provides no additional evidence', !review(x=>{
  x.windows[0].watermarks[0].highWaterBytes='4096';
}).rows[0].watermarks[0].aboveBoundarySamples);
test('no event timing, instant peak, loss or production credit', !good.eventDetectionValidated && !good.instantPeakValidated &&
  !good.lossValidated && !good.appliedToSizing && !good.canDeploy);
test('legacy absence adds no section', review((x,c)=>{delete c.shortPeakObservations;})===null);
test('source threshold status does not substitute for actual counter integrity', review(undefined,true,{
  ...parent,sharedLinkReport:{countersMatched:true,declarationsMatched:false}
}).declarationsMatched);
test('fine gaps withhold rate while preserving valid watermark', (() => {
  const r=review(x=>{x.windows[0].samples[1]={boundaryUs:5000,state:'missing',reason:'packet snapshot unavailable'};});
  return !r.declarationsMatched && r.rows[0].rates===null && r.rows[0].watermarks.length===1 && r.rows[0].queueWindows[0].droppedPkts==='1' &&
    r.issues.some(issue=>issue.code==='peak-gap');
})());
test('watermark clear ambiguity withholds watermark while retaining valid fine rates', (() => {
  const r=review(x=>{x.windows[0].watermarks[0].readEpoch='later';});
  return !r.declarationsMatched && r.rows[0].rates.maxObservedAverageGbps===.6 && !r.rows[0].watermarks.length &&
    r.issues.some(issue=>issue.code==='peak-clear-window');
})());

function bad(name,code,change,severity='error',refresh=true,scope=parent) {
  const r=review(change,refresh,scope);
  test(name,!r.declarationsMatched && r.issues.some(i=>i.code===code&&i.severity===severity) &&
    (severity!=='error' || r.rows.every(x=>x.rates===null&&!x.watermarks.length)));
}
bad('cross-run borrow rejected','peak-run',x=>{x.run.id='other';});
bad('missing base counters prevent positive result','peak-parent',()=>{},'unknown',true,{});
bad('missing queue inventory unresolved','peak-queue',(x,c)=>{delete c.sharedQueueObservations;},'unknown');
bad('uncertified queue series withholds watermarks','peak-queue',()=>{},'unknown',true,
  {...parent,sharedQueueReport:{queueRows:[]}});
bad('unknown source port rejected','peak-window-identity',x=>{x.windows[0].fromPortId='bond0';});
bad('nonadjacent parent windows cannot be merged','peak-window-identity',x=>{x.windows[0].windowEndMs=40;});
bad('duplicate source bucket rejected','peak-window',x=>{x.windows.push(x.windows[0]);});
bad('endpoints must reconcile byte counts','peak-ledger',x=>{x.windows[0].samples.at(-1).txOctets='9007199255740994';});
bad('intermediate timestamp error cannot be hidden','peak-clock',x=>{x.windows[0].samples[1].observedUs+=4;},'unknown');
bad('coarse sampling passed off as fine is unresolved','peak-resolution',x=>{x.windows[0].maxIntervalUs=20000;},'unknown');
bad('same duration but skipped interior bucket is unresolved','peak-gap',x=>{x.windows[0].samples.splice(1,1);},'unknown');
bad('epoch change withdraws short average','peak-reset',x=>{x.windows[0].samples[2].epoch='reset';},'unknown');
bad('counter rollback withdraws short average','peak-reset',x=>{x.windows[0].samples[2].txOctets='0';},'unknown');
bad('unsigned overflow rejected','peak-sample',x=>{x.windows[0].samples[1].txOctets='18446744073709551616';});
bad('false super-line-rate exceeds conservative timing bound','peak-line-rate',x=>{
  x.windows[0].samples[1].txOctets='9007199255590993';
},'unknown');
bad('wrong queue rejected','peak-queue',x=>{x.windows[0].watermarks[0].queueId='unknown';});
bad('historical watermark cannot substitute','peak-watermark',x=>{x.windows[0].watermarks[0].basis='since-boot';});
bad('read offset outside cleared interval unresolved','peak-clear-window',x=>{
  x.windows[0].watermarks[0].readOffsetUs=20001;
},'unknown');
bad('clear must advance generation','peak-clear-window',x=>{
  x.windows[0].watermarks[0].beforeEpoch='after';
},'unknown');
bad('watermark below simultaneous boundary samples contradicts data','peak-watermark-ledger',x=>{
  x.windows[0].watermarks[0].highWaterBytes='4095';
});
bad('watermark below baseline contradicts data','peak-watermark-ledger',x=>{
  x.windows[0].watermarks[0].afterClearBytes='20000';
});
bad('stale parent sample binding rejected','peak-binding',(x,c)=>{
  c.sharedQueueObservations.links[0].a.queues[0].samples[1].occupancyBytes='4097';
},'error',false);
bad('proof outside existing scoped collection is unresolved','peak-proof',x=>{x.evidenceIds=['net'];},'unknown');
bad('budget counts samples and watermark endpoints','peak-budget',x=>{
  x.windows[0].samples=Array.from({length:10000},()=>null);
},'unknown');
api.withdraw(good,'parent');
test('withdraw clears both kinds of diagnostics',!good.declarationsMatched&&good.rows.every(x=>!x.rates&&!x.watermarks.length&&!x.portWindow&&!x.queueWindows.length));

const out=process.env.REMEDIATION_TEST_OUTPUT;
if(out) {
  fs.mkdirSync(out,{recursive:true});
  const sources=['cn-short-peak-observations.js','tests/cn-short-peak-observations.cjs','tests/cn-short-peak-fixture.cjs'];
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,sourceHashes:Object.fromEntries(sources.map(f=>
    [f,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',f))).digest('hex')]))},null,2));
}
console.log(results.length+' short peak observation checks passed');
