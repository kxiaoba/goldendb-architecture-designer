const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const mapping = require('../cn-network-mapping.js');
const results = [];
function test(name, predicate) {
  assert.ok(predicate, name);
  results.push({name, pass: true});
}
const context = {hostIds: ['h1', 'h2', 'h3', 'h4']};
const run = {id: 'r', start: '2026-11-07T00:00:00Z', end: '2026-11-07T00:01:00Z'};
const material = {design: {targetVersion: 'test'}, evidence: [{id: 'network', category: 'network', result: 'pass'}],
  connectivity: {routing: {physical: {
    schema: 'goldendb-network-physical-v1', targetVersion: 'test',
    review: {coverage: 'declared-complete', source: 'synthetic'},
    ports: [], paths: [], cables: [], transits: [],
    switches: [{id: 's1', source: 'synthetic'}, {id: 's2', source: 'synthetic'}]
  }}}};
const p = material.connectivity.routing.physical;
const evidence = {source: 'synthetic', state: 'up', networkId: 'net'};
for (const [id, kind, owner] of [
  ['p1','host','h1'], ['p1b','host','h1'], ['p2','host','h2'], ['p3','host','h3'],
  ['s1a','switch','s1'], ['s1b','switch','s1'], ['s1c','switch','s1'], ['s1d','switch','s1'],
  ['s2a','switch','s2'], ['s2b','switch','s2']
]) p.ports.push({id, owner: {kind, id: owner}, ...evidence});
function cable(id, aPortId, bPortId) {p.cables.push({id, aPortId, bPortId, ...evidence});}
function transit(id, switchId, fromPortId, toPortId) {p.transits.push({id, switchId, fromPortId, toPortId, ...evidence});}
cable('c1', 'p1', 's1a'); cable('c1b', 'p1b', 's1b'); cable('c2', 'p2', 's1d');
cable('shared', 's1c', 's2a'); cable('c3', 's2b', 'p3');
transit('a', 's1', 's1a', 's1c'); transit('b', 's1', 's1b', 's1c'); transit('d', 's1', 's1d', 's1c');
transit('e', 's2', 's2a', 's2b'); transit('er', 's2', 's2b', 's2a'); transit('ar', 's1', 's1c', 's1a');
const link = (id, fromPortId, toPortId) => ({kind: 'cable', id, fromPortId, toPortId});
const through = (id, fromPortId, toPortId) => ({kind: 'transit', id, fromPortId, toPortId});
for (const [id, cableId, transId, sourcePort, switchPort] of [
  ['first','c1','a','p1','s1a'], ['standby','c1b','b','p1b','s1b'], ['second','c2','d','p2','s1d']
]) p.paths.push({id, source: 'synthetic', segments: [link(cableId, sourcePort, switchPort),
  through(transId, switchPort, 's1c'), link('shared', 's1c', 's2a'), through('e','s2a','s2b'), link('c3','s2b','p3')]});
p.paths.push({id: 'reverse', source: 'synthetic', segments: [link('c3','p3','s2b'), through('er','s2b','s2a'),
  link('shared','s2a','s1c'), through('ar','s1c','s1a'), link('c1','s1a','p1')]});
const c = {id: 'fault', unavailableHostIds: ['h4'], evidenceIds: ['network'], resourceObservations: {run},
  networkMapping: {schema: mapping.SCHEMA, run, evidenceIds: ['network'], interfaces: [
    ...[['nic1','h1','p1'], ['nic2','h1','p1b'], ['nic3','h2','p2'], ['nic4','h3','p3']]
      .map(([id,hostId,portId]) => ({id,hostId,portId,kind:'physical',lowerIds:[]})),
    {id:'bond',hostId:'h1',kind:'bond',mode:'active-backup',activeMemberId:'nic1',lowerIds:['nic1','nic2']},
    {id:'vlan',hostId:'h1',kind:'vlan',vlanId:123,lowerIds:['bond']},
    {id:'tunnel',hostId:'h1',kind:'tunnel',tunnelType:'vxlan',lowerIds:['vlan']}
  ], uses: [{id:'A',interfaceId:'tunnel',pathId:'first'}, {id:'B',interfaceId:'nic3',pathId:'second'},
    {id:'C',interfaceId:'nic4',pathId:'reverse'}]}};

function review(change = () => {}, refresh = true, parent = true) {
  const a = structuredClone(c), m = structuredClone(material);
  const caseMapping = a.networkMapping;
  caseMapping.binding = mapping.binding(a, context, m);
  change(caseMapping, m.connectivity.routing.physical, a, m);
  if (refresh && a.networkMapping) caseMapping.binding = mapping.binding(a, context, m);
  return mapping.audit(a, context, m, {declarationsMatched: parent});
}
const good = review();
test('active backup member set resolves through VLAN and tunnel', good.declarationsMatched &&
  JSON.stringify(good.interfaces.at(-1).portIds) === '["p1","p1b"]' && good.interfaces.at(-1).egressPortIds.join() === 'p1');
test('same directed cable shared, reverse kept separate', good.sharedDirectionCount === 1 &&
  good.sharedLinks[0].cableId === 'shared' && good.sharedLinks[0].useIds.join() === 'A,B');
test('no bandwidth, completeness, failover or deployment claim', !good.sharedCapacityValidated &&
  !good.pathFailoverValidated && !good.collectionCertified && !good.canDeploy);
test('opposite directions do not imply directional sharing', review(x => x.uses.splice(1,1)).sharedDirectionCount === 0);
test('absent optional section preserves legacy behavior', review((x,p,c) => delete c.networkMapping) === null);
test('802.3ad permits any up declared member without a capacity claim', review(x => {
  x.interfaces[4].mode = '802.3ad'; delete x.interfaces[4].activeMemberId; x.uses[0].pathId = 'standby';
}).declarationsMatched);
test('missing parent clears conclusions', !review(undefined, true, false).declarationsMatched);
const bad = (name, code, change, refresh = true) => {
  const r = review(change, refresh);
  test(name, !r.declarationsMatched && r.sharedDirectionCount === null && !r.sharedLinks.length &&
    !r.interfaces.length && !r.uses.length && r.issues.some(issue => issue.code === code));
};
bad('standby cannot carry active-backup path','net-map-egress', x => {x.uses[0].pathId = 'standby';});
bad('other owner is rejected','net-map-port', x => {x.interfaces[0].portId = 'p2';});
bad('same host port cannot be reintroduced as new physical','net-map-port', x => {x.interfaces[1].portId = 'p1';});
bad('interface cannot reference other host','net-map-lineage', x => {x.interfaces[5].lowerIds = ['nic3'];});
bad('same member cannot be used in two bonds','net-map-bond', x => {x.interfaces.push({...x.interfaces[4], id: 'second-bond'});});
bad('reject layer cycle','net-map-lineage', x => {x.interfaces[5].lowerIds = ['tunnel'];});
bad('reject invalid tag','net-map-overlay', x => {x.interfaces[5].vlanId = 4095;});
bad('reject unsupported tunnel','net-map-overlay', x => {x.interfaces[6].tunnelType = 'unspecified';});
bad('cannot address enslaved physical member directly','net-map-use', x => {x.uses[0].interfaceId = 'nic1';});
bad('path alias cannot inflate use count','net-map-use', (x,p) => {
  p.paths.push({...p.paths[0], id: 'alias'});
  x.uses.push({id:'D',interfaceId:'tunnel',pathId:'alias'});
});
bad('reject malformed path start without throwing','net-map-egress', (x,p) => {p.paths[0].segments[0] = null;});
bad('reject disconnected path','net-map-path', (x,p) => {p.paths[0].segments.splice(1,1);});
bad('reject false switch transit','net-map-path', (x,p) => {p.transits[0].switchId = 's2';});
bad('reject terminal switch as truncated path','net-map-path', (x,p) => {p.paths[0].segments.splice(3);});
bad('reject duplicate physical wire even under a new cable ID','net-map-path', (x,p) => {
  p.cables.push({...p.cables[3], id:'alias-wire', aPortId:p.cables[3].bPortId, bPortId:p.cables[3].aPortId});
});
bad('reject a used physical port assigned to another cable','net-map-path', (x,p) => {
  p.cables.push({...p.cables[3], id:'other-wire', bPortId:'s2b'});
});
bad('reject down cable','net-map-path', (x,p) => {p.cables[3].state = 'down';});
bad('reject stale catalog binding','net-map-binding', (x,p) => {p.ports[0].source = 'different';}, false);
bad('reject stale path declarations','net-map-binding', x => {x.interfaces[5].vlanId = 200;}, false);
bad('reject other run','net-map-run', x => {x.run = {...x.run, id: 'other'};});
bad('reject missing evidence ID','net-map-proof', x => {x.evidenceIds = ['not-found'];});
bad('report unresolved for nonpassing network evidence','net-map-proof', (x,p,a,m) => {m.evidence[0].result = 'unknown';});
bad('reject additional passed assertion','net-map-fields', x => {x.canDeploy = true;});
mapping.withdraw(good, 'parent');
test('withdraw clears every mapped conclusion', !good.declarationsMatched && good.sharedDirectionCount === null &&
  !good.interfaces.length && !good.uses.length && !good.sharedLinks.length);

const out = process.env.REMEDIATION_TEST_OUTPUT;
if (out) {
  fs.mkdirSync(out, {recursive: true});
  const sources = ['cn-network-mapping.js','tests/cn-network-mapping.cjs'];
  fs.writeFileSync(path.join(out,'results.json'), JSON.stringify({results, sourceHashes: Object.fromEntries(
    sources.map(f => [f,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',f))).digest('hex')])
  )},null,2));
}
console.log(results.length + ' network mapping core checks passed');
