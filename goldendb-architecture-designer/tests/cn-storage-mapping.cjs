const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const mapping = require('../cn-storage-mapping.js');
const {mappingFor, LUN} = require('./cn-storage-mapping-fixture.cjs');
const results = [];

function check(name, test) {
  const devices = ['H1', 'H2', 'H3'].map((hostId, index) => ({
    hostId, assetId: 'disk-' + index, kernelName: 'sda', majorMinor: '8:0'
  }));
  const input = mappingFor(devices);
  const audit = () => mapping.audit(input, new Map(devices.map(disk => [disk.assetId, disk])));
  try {
    test({devices, input, audit});
    results.push({name, pass: true});
  } catch (error) {
    results.push({name, pass: false, error: error.message});
  }
}

check('two-partitions-of-one-disk-have-one-local-identity', ({audit}) => {
  const report = audit();
  assert(report.declarationsMatched);
  const node = report.nodes.find(item => item.id === 'local-volume');
  assert.deepEqual(node.physicalResources, ['disk:disk-0']);
  assert(!node.countsForHostIo);
  assert.equal(report.nodes.filter(item => item.countsForHostIo).length, 3);
});
check('two-hosts-four-paths-one-wwid', ({audit}) => {
  const report = audit();
  assert(report.declarationsMatched);
  assert.equal(report.sharedLunCount, 1);
  assert.deepEqual(report.lunGroups, [{wwid: LUN, attachments: [
    {hostId: 'H1', nodeId: 'san-map', pathCount: 2}, {hostId: 'H2', nodeId: 'san-map', pathCount: 2}
  ], shared: true}]);
  assert(report.nodes.filter(item => item.id === 'san-volume').every(item => item.physicalResources[0] === 'lun:' + LUN));
  assert(!report.sharedCapacityValidated && !report.throughputValidated && !report.pathFailoverValidated && !report.canDeploy);
});
check('single-remaining-path-does-not-assert-redundancy', ({input, audit}) => {
  input.nodes = input.nodes.filter(item => item.hostId !== 'H1' || item.id !== 'san-path-b');
  input.nodes.find(item => item.hostId === 'H1' && item.id === 'san-map').backingIds = ['san-path-a'];
  const report = audit();
  assert(report.declarationsMatched);
  assert.equal(report.lunGroups[0].attachments[0].pathCount, 1);
  assert(!report.pathFailoverValidated);
});
check('distinct-wwids-across-hosts-remain-distinct', ({input, audit}) => {
  input.nodes.filter(item => item.hostId === 'H2' && item.wwid).forEach(item => {item.wwid = 'other-wwid';});
  const report = audit();
  assert(report.declarationsMatched);
  assert.equal(report.lunGroups.length, 2);
  assert.equal(report.sharedLunCount, 0);
});

const node = (input, id) => input.nodes.find(item => item.id === id);
for (const [name, mutate, code, severity = 'error'] of [
  ['local-volume-cycle', i => {node(i,'local-volume').backingIds = ['local-volume'];}, 'storage-map-cycle'],
  ['dangling-reference', i => {node(i,'local-volume').backingIds = ['missing'];}, 'storage-map-edge'],
  ['cross-host-dependency', i => {node(i,'local-volume').backingIds = ['disk-1'];}, 'storage-map-edge'],
  ['direct-path-as-lvm-source', i => {node(i,'local-volume').backingIds = ['san-path-a'];}, 'storage-map-edge'],
  ['duplicate-path-in-map', i => {node(i,'san-map').backingIds.push('san-path-a');}, 'storage-map-node'],
  ['mixed-wwid', i => {node(i,'san-path-b').wwid = 'unrelated';}, 'storage-map-mixed-wwid'],
  ['orphan-path', i => {node(i,'san-map').backingIds = ['san-path-a'];}, 'storage-map-orphan-path'],
  ['duplicate-host-map', i => {i.nodes.push({...node(i,'san-map'), id:'second', kernelName:'dm-9', majorMinor:'253:9'});}, 'storage-map-duplicate-lun-map'],
  ['duplicate-device-number', i => {node(i,'part-a').majorMinor = '8:0';}, 'storage-map-alias'],
  ['missing-counted-disk', i => {i.nodes = i.nodes.filter(item => item.id !== 'disk-2');}, 'storage-map-inventory'],
  ['wrong-counted-disk-identity', i => {node(i,'disk-1').kernelName = 'sdb';}, 'storage-map-inventory'],
  ['partition-has-two-parents', i => {node(i,'part-a').backingIds.push('san-map');}, 'storage-map-edge-count'],
  ['failed-host-cannot-add-node', i => {node(i,'san-path-a').hostId = 'H4';}, 'storage-map-node'],
  ['lun-and-local-counter-identity-overlap', i => {node(i,'disk-0').wwid = LUN;}, 'storage-map-local-lun-overlap'],
  ['duplicate-local-wwid-with-different-asset-id', i => {node(i,'disk-0').wwid = node(i,'disk-1').wwid = 'local-wwid';}, 'storage-map-alias'],
  ['unsupported-layer', i => {node(i,'local-volume').kind = 'raid';}, 'storage-map-kind', 'unknown'],
  ['malformed-kind-object', i => {node(i,'local-volume').kind = {toString:null};}, 'storage-map-kind', 'unknown'],
  ['no-mapping-declarations', i => {i.nodes = [];}, 'storage-map-empty', 'unknown'],
  ['node-budget', i => {i.nodes = Array(2001).fill(null);}, 'storage-map-budget', 'unknown'],
  ['self-certified-fields-rejected', i => {i.canDeploy = true;}, 'storage-map-fields']
]) {
  check(name, ({input, audit}) => {
    mutate(input);
    const report = audit();
    assert(!report.declarationsMatched && report.nodes.length === 0 && report.sharedLunCount === null);
    assert(report.issues.some(issue => issue.code === code && issue.severity === severity), JSON.stringify(report.issues));
  });
}

check('dependency-budget', ({input, audit}) => {
  node(input,'local-volume').backingIds = Array.from({length:8001}, (_, index) => 'dependency-' + index);
  const report = audit();
  assert(!report.declarationsMatched && !report.nodes.length);
  assert(report.issues.some(item => item.code === 'storage-map-budget' && item.severity === 'unknown'));
});
check('projection-budget-without-large-edge-list', () => {
  const disks = Array.from({length:145}, (_, index) => ({
    hostId:'H1', assetId:'disk-' + index, kernelName:'disk' + index, majorMinor:'8:' + index
  }));
  const nodes = disks.map(disk => ({...disk, id:disk.assetId, kind:'whole-disk', backingIds:[]}));
  nodes.push({id:'all', hostId:'H1', kind:'logical-volume', kernelName:'dm-0', majorMinor:'253:0',
    backingIds:disks.map(disk => disk.assetId)});
  for (let index = 1; index <= 145; index++) {
    nodes.push({id:'alias-' + index, hostId:'H1', kind:'logical-volume', kernelName:'dm-' + index,
      majorMinor:'253:' + index, backingIds:['all']});
  }
  const report = mapping.audit({schema:mapping.SCHEMA, nodes}, new Map(disks.map(disk => [disk.assetId,disk])));
  assert(!report.declarationsMatched && !report.nodes.length);
  assert(report.issues.some(item => item.code === 'storage-map-budget' && item.severity === 'unknown'));
});

check('parent-withdraw-removes-resolved-lineage', ({audit}) => {
  const report = audit();
  mapping.withdraw(report, '上层条件未齐');
  assert(!report.declarationsMatched && report.nodes.length === 0 && report.lunGroups.length === 0 && report.sharedLunCount === null);
});

const out = process.env.REMEDIATION_TEST_OUTPUT || '/tmp/goldendb-storage-mapping-core';
fs.mkdirSync(out, {recursive:true});
const sourceHashes = Object.fromEntries(['cn-storage-mapping.js','tests/cn-storage-mapping-fixture.cjs','tests/cn-storage-mapping.cjs']
  .map(name => [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',name))).digest('hex')]));
fs.writeFileSync(path.join(out,'results.json'), JSON.stringify({results, sourceHashes}, null, 2));
const failed = results.filter(item => !item.pass);
console.log(JSON.stringify({total:results.length, passed:results.length-failed.length, failed}));
if (failed.length) process.exitCode = 1;
