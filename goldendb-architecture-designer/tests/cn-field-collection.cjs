const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const api = require('../cn-field-collection.js');
const {attachFieldCollection} = require('./cn-field-collection-fixture.cjs');
const results = [];
function test(name, predicate) {
  assert.ok(predicate, name);
  results.push({name, pass: true});
}
const context = {hostIds: ['h1','h2','h3'], components: [
  {id:'a1',type:'GTM',group:'a',hostId:'h1'}, {id:'a2',type:'GTM',group:'a',hostId:'h2'},
  {id:'b1',type:'GTM',group:'b',hostId:'h1'}, {id:'b2',type:'GTM',group:'b',hostId:'h3'},
  {id:'dn',type:'DN',group:'a',hostId:'h1'}
]};
const run = {id:'run',start:'2026-11-07T01:00:00.001Z',end:'2026-11-07T01:00:02.002Z'};
const capacity = {id:'cap',category:'capacity',result:'pass',sha256:'a'.repeat(64)};
const original = {
  design: {id:'d',targetVersion:'synthetic'}, evidence: [capacity],
  cnEnvelope: {failover: {cases: [{
    id:'case',scenario:'host-loss',unavailableHostIds:['h3'],
    dependencyServices: [{type:'GTM',group:'a',instanceId:'a2',role:'gtm-serving'},
      {type:'GTM',group:'b',instanceId:'b1',role:'gtm-serving'}],
    jointServices:{run,services:[]},resourceObservations:{run,evidenceIds:['cap']}
  }]}}
};
const material = attachFieldCollection(context, original);
const parent = {declarationsMatched:true, replicaReport:{declarationsMatched:true},
  networkReport:{declarationsMatched:true}, storageReport:{declarationsMatched:true}};
const caseOf = input => input.cnEnvelope.failover.cases[0];

function review(change = () => {}, rebind = true, scope = parent) {
  const m = structuredClone(material), c = caseOf(m);
  change(c.fieldCollection, c, m);
  if (rebind && c.fieldCollection) c.fieldCollection.binding = api.binding(context, m, c);
  return api.audit(c, context, m, scope);
}
const good = review();
test('all six scopes, three GTM instances across two groups', good.gtmMatched && good.declarationsMatched &&
  good.scopes.length === 6 && good.observedMembers === 3 && good.members.map(x => x.instanceId).join() === 'a1,a2,b1');
test('serving selection comes from explicit scenario, not node suffix', good.members.filter(x => x.selectedService).map(x => x.instanceId).join() === 'a2,b1');
test('CPU uses bucket wall duration; RSS is a sampled maximum', good.members.every(x => x.bucketCount === 2 &&
  x.cpuPeakAverageCores === 2 && x.sampledRssPeakMiB === 64));
test('no sizing or proof flag', !good.appliedToSizing && !good.authenticated && !good.collectionCertified &&
  !good.transactionConsistencyCertified && !good.canRecover && !good.canDeploy);
test('old case unchanged when no field material', api.audit(caseOf(original), context, original, parent) === null);
test('template prelists only surviving GTM; avoids filling measurements', caseOf(api.templateCases(context, original)).fieldCollection.members.every(x =>
  x.instanceId !== 'b2' && x.evidenceId === null && !x.buckets.length));
test('existing section preserved by template', JSON.stringify(api.templateCases(context, material)) === JSON.stringify(material));
test('GTM coverage is distinct from other collection scopes', (() => {
  const r = review(undefined, true, {...parent, storageReport:null});
  return r.gtmMatched && !r.declarationsMatched && !r.scopes.find(x => x.label === '本地整盘').matched;
})());
test('measured CPU zero remains a valid explicit value', review(x => {
  for (const b of x.members[0].buckets) b.cpuTimeMs = 0;
}).members[0].cpuPeakAverageCores === 0);

const bad = (name, code, change, severity = 'error', rebind = true, scope = parent) => {
  const r = review(change, rebind, scope);
  test(name, !r.gtmMatched && !r.declarationsMatched && r.observedMembers === 0 &&
    r.members.every(x => x.bucketCount === null && x.cpuPeakAverageCores === null && x.sampledRssPeakMiB === null) &&
    r.issues.some(i => i.code === code && i.severity === severity) &&
    (severity !== 'error' || r.scopes.every(s => !s.matched)));
};
bad('missing surviving member remains unknown','field-missing-member', x => {x.members.pop();}, 'unknown');
bad('different host is an error','field-member', x => {x.members[0].hostId = 'h2';});
bad('different GTM group is an error','field-member', x => {x.members[0].group = 'b';});
bad('failed host cannot be reported as survivor','field-member', x => {
  x.members.push({...x.members[0],instanceId:'b2',group:'b',hostId:'h3'});
});
bad('duplicate member rejected','field-member', x => {x.members.push(x.members[0]);});
bad('selected service must be alive','field-catalogue', (x,c) => {c.dependencyServices[1].instanceId = 'b2';}, 'unknown');
bad('unrecognized result field rejected','field-fields', x => {x.canDeploy = true;});
bad('invalid UTC run not filled by assumption','field-run', x => {x.run.start = 'invalid';}, 'unknown');
bad('different exact run rejected','field-run', x => {x.run.id = 'other';});
bad('missing source evidence not zero load','field-proof', x => {x.members[0].evidenceId = null;}, 'unknown');
bad('unrecognized evidence blocks','field-proof', x => {x.members[0].evidenceId = 'not-known';});
bad('evidence not allowed outside parent references','field-proof', (x,c,m) => {
  m.evidence.push({...capacity,id:'other'});x.members[0].evidenceId = 'other';
}, 'unknown');
bad('stale evidence digest invalidates collection binding','field-binding', (x,c,m) => {
  m.evidence[0].sha256 = 'b'.repeat(64);
}, 'error', false);
bad('missing bucket width policy','field-bucket-policy', x => {x.maxBucketMs = 0;}, 'unknown');
bad('omitted entire member series stays unknown','field-buckets', x => {x.members[0].buckets = [];}, 'unknown');
bad('gap inside window','field-gaps', x => {x.members[0].buckets[1].startMs += 1;}, 'unknown');
bad('truncated window','field-gaps', x => {x.members[0].buckets[1].endMs -= 1;}, 'unknown');
bad('overlap blocks','field-interval', x => {x.members[0].buckets[1].startMs -= 1;});
bad('beyond the window blocks','field-interval', x => {x.members[0].buckets[1].endMs += 1;});
bad('bucket longer than collection policy is unresolved','field-gaps', x => {x.maxBucketMs -= 1;}, 'unknown');
bad('restart invalidates uninterrupted process view','field-gaps', x => {x.members[0].buckets[1].processEpoch = 'new';}, 'unknown');
bad('explicit missing cannot carry zero metrics','field-gap-values', x => {
  Object.assign(x.members[0].buckets[0],{state:'missing',reason:'agent stopped'});
});
bad('explicit missing remains unknown','field-gaps', x => {
  x.members[0].buckets[0] = {startMs:0,endMs:1000,state:'missing',reason:'agent stopped'};
}, 'unknown');
bad('RSS must contain a positive sampled value','field-values', x => {x.members[0].buckets[0].sampledRssPeakMiB = 0;});
bad('missing parent suppresses results','field-parent', () => {}, 'unknown', true, {declarationsMatched:false});
bad('sample budget precludes partial result','field-budget', x => {
  x.members[0].buckets = Array.from({length:10001}, () => null);
}, 'unknown');
api.withdraw(good, 'parent');
test('withdraw clears scope conclusions and positive numeric results', !good.gtmMatched && good.scopes.every(x => !x.matched) &&
  !good.observedMembers && good.members.every(x => x.cpuPeakAverageCores === null));

const out = process.env.REMEDIATION_TEST_OUTPUT;
if (out) {
  fs.mkdirSync(out,{recursive:true});
  const sources = ['cn-field-collection.js','tests/cn-field-collection.cjs','tests/cn-field-collection-fixture.cjs'];
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,sourceHashes:Object.fromEntries(sources.map(f =>
    [f,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',f))).digest('hex')]))},null,2));
}
console.log(results.length + ' field collection core checks passed');
