const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const api = require('../cn-shared-link-observations.js');
const {makeInput} = require('./cn-shared-link-fixture.cjs');
const results = [];
function test(name, predicate) {
  assert.ok(predicate, name);
  results.push({name, pass: true});
}
const run = {id:'same',start:'2026-11-07T00:00:00.001Z',end:'2026-11-07T00:00:02.001Z'};
const cable = {id:'ab',aPortId:'a',bPortId:'b'};
const c = {id:'case',scenario:'host-loss',resourceObservations:{run,evidenceIds:['cap']},
  networkMapping:{run,evidenceIds:['net'],binding:{snapshot:'test'}},jointServices:{run}};
c.sharedLinkObservations = makeInput(c, cable);
const material = {design:{id:'d',targetVersion:'synthetic'},
  evidence:[{id:'net',category:'network',result:'pass',source:'test'},{id:'cap',category:'capacity',result:'pass'}],
  connectivity:{routing:{physical:{cables:[cable],ports:[{id:'a'},{id:'b'}]}}}};
const parent = {declarationsMatched:true,networkMappingReport:{declarationsMatched:true,
  sharedLinks:[{cableId:'ab',fromPortId:'a',toPortId:'b',useIds:['P1','P2']}]}};
function review(change = () => {}, rebind = true, scope = parent) {
  const a = structuredClone(c), m = structuredClone(material);
  a.sharedLinkObservations.binding = api.binding(a,m);
  change(a.sharedLinkObservations, a, m);
  if (rebind && a.sharedLinkObservations) a.sharedLinkObservations.binding = api.binding(a,m);
  return api.audit(a,m,scope);
}
const good = review();
test('one physical cable yields independent forward and reverse rows', good.declarationsMatched && good.expectedLinks === 1 &&
  good.rows.length === 2 && good.rows[0].sharedDirection && !good.rows[1].sharedDirection);
test('TX ratio denominator is per-direction full-duplex speed', good.rows[0].maxCounterRatioPct === 40 &&
  good.rows[1].maxCounterRatioPct === 20);
test('peer RX is separate and neither added nor substituted', good.rows[0].maxTxGbps === .4 &&
  good.rows[0].maxPeerRxGbps === .384 && good.rows[1].maxTxGbps === .2 && good.rows[1].maxPeerRxGbps === .192);
test('64-bit counters are differenced before converting to floating point', good.rows[0].intervals[0].txOctetDelta === '50000000');
test('exact threshold equality passes', good.rows[0].withinPolicy && good.rows[0].maxCounterRatioPct === good.rows[0].txLimitPct);
test('no actual loss, wire utilization, capacity or deployment claim', !good.lossValidated && !good.wireUtilizationValidated &&
  !good.instantPeakValidated && !good.sharedCapacityValidated && !good.canDeploy);
test('valid direction remains independent when its peer exceeds threshold', (() => {
  const r = review(x => {x.links[0].a.txLimitPct = 39.99999;});
  return !r.declarationsMatched && r.countersMatched && !r.rows[0].withinPolicy && r.rows[0].maxCounterRatioPct === 40 &&
    r.rows[1].withinPolicy && r.issues.some(i => i.code === 'shared-obs-threshold');
})());
test('duplicate same-cable directional mapping does not duplicate measurement', (() => {
  const r = review(undefined,true,{...parent,networkMappingReport:{declarationsMatched:true,
    sharedLinks:[...parent.networkMappingReport.sharedLinks,{cableId:'ab',fromPortId:'b',toPortId:'a'}]}});
  return r.rows.length === 2 && r.rows.every(x => x.sharedDirection);
})());
test('calculates duration separately for each device despite tolerated skew', review(x => {
  x.links[0].b.samples[1].observedMs += 2;
}).rows[0].intervals[0].peerRxElapsedMs === 1002);
test('both devices may report verified exact zero delta', review(x => {
  for (const port of [x.links[0].a,x.links[0].b]) for (const p of port.samples) {
    p.txOctets = '9007199254740993'; p.rxOctets = p.txOctets;
  }
}).rows.every(row => row.maxTxGbps === 0 && row.maxPeerRxGbps === 0));
const absent = review((x,a) => {delete a.sharedLinkObservations;});
test('mapped link without counters retains two directions and distinct routes', absent.coverage.length === 2 &&
  absent.coverage[0].useIds.join(',') === 'P1,P2' && absent.coverage[1].useIds.length === 0 &&
  !absent.countersMatched && absent.rows.length === 0 && absent.issues.some(i =>
    i.code === 'shared-obs-missing-link' && i.path.endsWith(' / ab')));
test('legacy case without shared mapping or counters remains unchanged',
  review((x,a) => {delete a.sharedLinkObservations;}, true, {declarationsMatched:true}) === null);
test('missing link in submitted list retains directional coverage', (() => {
  const r = review(x => {x.links=[];});
  return r.coverage.length === 2 && r.rows.length === 0 && r.issues.some(i => i.path.endsWith(' / ab'));
})());
test('missing sample identifies the physical endpoint', (() => {
  const r = review(x => {x.links[0].b.samples[1]={boundaryMs:1000,state:'missing',reason:'no reading'};});
  return r.coverage.length === 2 && !r.countersMatched && r.issues.some(i =>
    i.code === 'shared-obs-gap' && i.message.startsWith('b：'));
})());
const bad = (name, code, change, severity = 'error', rebind = true, scope = parent) => {
  const r = review(change,rebind,scope);
  test(name, !r.countersMatched && !r.declarationsMatched && r.rows.every(row => row.maxCounterRatioPct === null) &&
    r.issues.some(i => i.code === code && i.severity === severity));
};
bad('wrong physical ID cannot use another link','shared-obs-coverage',x => {x.links[0].cableId='not-ab';});
bad('missing shared cable not treated as zero','shared-obs-coverage',x => {x.links=[];},'unknown');
bad('same cable cannot be double-counted','shared-obs-coverage',x => {x.links.push(x.links[0]);});
bad('missing parent mapping prevents counting','shared-obs-parent',() => {},'unknown',true,{declarationsMatched:true});
bad('mapped zero eligible cables is not positive coverage','shared-obs-coverage',x => {x.links=[];},'unknown',true,
  {...parent,networkMappingReport:{declarationsMatched:true,sharedLinks:[]}});
bad('port aliases are rejected','shared-obs-identity',x => {x.links[0].a.portId='bond0';});
bad('counter convention cannot be silently mixed','shared-obs-identity',x => {x.links[0].basis='linux-interface';});
bad('different run cannot substitute','shared-obs-run',x => {x.run.id='different';});
bad('a negotiated speed mismatch is unresolved','shared-obs-line-policy',x => {x.links[0].b.speedMbps=100;},'unknown');
bad('half duplex is outside scope','shared-obs-line-policy',x => {x.links[0].b.duplex='half';},'unknown');
bad('nonexact timestamp rejected','shared-obs-point',x => {x.links[0].a.samples[1].observedMs=1000.5;});
bad('numeric 64-bit counter rejected','shared-obs-point',x => {x.links[0].a.samples[0].txOctets=0;});
bad('unsigned 64-bit overflow rejected','shared-obs-point',x => {x.links[0].a.samples[2].txOctets='18446744073709551616';});
bad('explicit missing point does not become zero','shared-obs-gap',x => {
  x.links[0].a.samples[1]={boundaryMs:1000,state:'missing',reason:'agent stopped'};
},'unknown');
bad('missing point cannot carry counts','shared-obs-point',x => {
  Object.assign(x.links[0].a.samples[1],{state:'missing',reason:'agent stopped'});
});
bad('counter rollback withdraws rather than assuming a wrap','shared-obs-reset',x => {x.links[0].a.samples[1].txOctets='0';},'unknown');
bad('epoch change detected even for increasing counts','shared-obs-reset',x => {x.links[0].b.samples[2].epoch='new';},'unknown');
bad('truncated run is unresolved','shared-obs-window',x => {x.links[0].a.samples.pop();},'unknown');
bad('out-of-order grid is rejected','shared-obs-point',x => {x.links[0].a.samples[1].boundaryMs=0;});
bad('valid own grids that differ are unpaired','shared-obs-pairing',x => {
  x.links[0].a.samples[1].boundaryMs += 1;
},'unknown');
bad('worst-case cross-device clock error is checked separately','shared-obs-pairing',x => {
  x.links[0].a.samples[1].observedMs -= 4;x.links[0].b.samples[1].observedMs += 3;
},'unknown');
bad('counter above full-duplex reference is unresolved','shared-obs-reference',x => {
  x.links[0].a.samples[2].txOctets='9007199994740993';
},'unknown');
bad('missing evidence cannot be backfilled','shared-obs-proof',x => {x.evidenceIds=['net'];},'unknown');
bad('material change invalidates binding','shared-obs-binding',(x,a,m) => {m.evidence[0].source='other';},'error',false);
bad('point budget prevents partial results','shared-obs-budget',x => {
  x.links[0].a.samples=Array.from({length:10001},()=>null);
},'unknown');
api.withdraw(good,'parent');
test('withdraw clears rates, policy results and interval values', !good.countersMatched && !good.coverage.length && good.rows.every(row =>
  !row.intervals.length && row.withinPolicy === null && row.maxCounterRatioPct === null));

const out = process.env.REMEDIATION_TEST_OUTPUT;
if (out) {
  fs.mkdirSync(out,{recursive:true});
  const sources = ['cn-shared-link-observations.js','tests/cn-shared-link-observations.cjs','tests/cn-shared-link-fixture.cjs'];
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,sourceHashes:Object.fromEntries(sources.map(f =>
    [f,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',f))).digest('hex')]))},null,2));
}
console.log(results.length + ' shared link observation checks passed');
