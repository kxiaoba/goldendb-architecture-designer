const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const storage = require('../cn-storage-observations.js');
const {attachStorage} = require('./cn-storage-fixture.cjs');
const results = [];

function fixture() {
  const context = {hostIds: ['H1', 'H2', 'H3']};
  const evidence = [{id: 'inventory', category: 'inventory', result: 'pass'}, {id: 'capacity', category: 'capacity', result: 'pass'}];
  const run = {id: 'run', start: '2026-11-07T00:00:00Z', end: '2026-11-07T00:00:20Z'};
  const resourceObservations = {
    binding: {design: 'test'}, run, evidenceIds: ['capacity'],
    metrics: context.hostIds.slice(1).flatMap(targetId => [['ioTotalIOPS', 'IOPS', 80], ['ioTotalMiBps', 'MiB/s', 20]]
      .map(([metric, unit, value]) => ({
        targetType: 'host', targetId, metric, unit,
        samples: [0, 10].map(startSeconds => ({startSeconds, endSeconds: startSeconds + 10, value}))
      })))
  };
  const caseData = {id: 'fault', unavailableHostIds: ['H1'], jointServices: {run}, resourceObservations};
  const material = attachStorage(context, {
    evidence, topology: {hosts: context.hostIds.map(id => ({id, physicalId: 'physical-' + id}))},
    cnEnvelope: {failover: {cases: [caseData]}}
  }, 2);
  const current = material.cnEnvelope.failover.cases[0];
  return {context, material, current, input: current.storageObservations, parent: {declarationsMatched: true}};
}

function check(name, test) {
  const data = fixture();
  try {
    test(data, () => storage.audit(data.current, data.context, data.material, data.parent));
    results.push({name, pass: true});
  } catch (error) {
    results.push({name, pass: false, error: error.message});
  }
}

function issue(report, code, severity) {
  assert(report.issues.some(item => item.code === code && (!severity || item.severity === severity)), JSON.stringify(report.issues));
  assert(!report.declarationsMatched);
  assert.equal(report.observedDevices, 0);
  assert(report.rows.every(row => !row.matched && row.maxAverageIops === null && row.intervals.length === 0));
}

check('whole-run-two-disks-per-host-exact-thresholds', (data, audit) => {
  const report = audit();
  assert.equal(report.expectedDevices, 4);
  assert.equal(report.observedDevices, 4);
  assert(report.declarationsMatched);
  assert(report.rows.every(row => row.maxAverageIops === 40 && row.maxAverageMiBps === 10 && row.intervalCount === 2));
  assert(!report.collectionCertified && !report.instantPeakValidated && !report.storageBottleneckValidated && !report.canDeploy);
});
check('sector-conversion-and-decimal-time-exact', () => {
  const rates = storage.deriveRates({operations: 3n, sectors: 512n}, .1, .4);
  assert.equal(rates.iops.n, 10n * rates.iops.d);
  assert.equal(6n * rates.mibps.n, 5n * rates.mibps.d);
});
check('one-completion-over-device-limit', (data, audit) => {
  const point = data.input.observations[0].samples[2];
  point.readCompleted = String(BigInt(point.readCompleted) + 1n);
  issue(audit(), 'storage-over-limit', 'unknown');
});
check('one-sector-over-device-limit', (data, audit) => {
  const point = data.input.observations[0].samples[2];
  point.readSectors = String(BigInt(point.readSectors) + 1n);
  issue(audit(), 'storage-over-limit', 'unknown');
});
check('host-bound-sums-per-host-and-bucket', (data, audit) => {
  data.current.resourceObservations.metrics[0].samples[1].value = 79.999;
  data.input.binding = storage.binding(data.current);
  issue(audit(), 'storage-host-lower-bound', 'error');
});
check('host-bandwidth-bound-uses-mib-not-mb', (data, audit) => {
  data.current.resourceObservations.metrics[1].samples[0].value = 19.999;
  data.input.binding = storage.binding(data.current);
  issue(audit(), 'storage-host-lower-bound', 'error');
});
check('asynchronous-disk-peaks-are-never-added', (data, audit) => {
  const [first, second] = data.input.observations;
  first.samples[1].readCompleted = first.samples[2].readCompleted;
  second.samples[1].readCompleted = second.samples[0].readCompleted;
  first.limitIops = second.limitIops = 70;
  const report = audit();
  assert(report.declarationsMatched, JSON.stringify(report.issues));
  assert.equal(report.rows[0].maxAverageIops + report.rows[1].maxAverageIops, 140);
});
check('major-minor-per-host-is-not-global-identity', (data, audit) => {
  assert.equal(data.input.inventory.devices[0].majorMinor, data.input.inventory.devices[2].majorMinor);
  assert(audit().declarationsMatched);
});
for (const [name, mutate, code, severity] of [
  ['duplicate-physical-asset', d => {d.input.inventory.devices[2].assetId = d.input.inventory.devices[0].assetId.toUpperCase();}, 'storage-alias', 'error'],
  ['duplicate-kernel-number', d => {d.input.inventory.devices[1].majorMinor = '8:0';}, 'storage-alias', 'error'],
  ['failed-host-inventory', d => {d.input.inventory.devices[0].hostId = 'H1';}, 'storage-device', 'error'],
  ['wrong-physical-host', d => {d.input.inventory.devices[0].physicalHostId = 'wrong';}, 'storage-device', 'error'],
  ['partition-scope', d => {d.input.inventory.devices[0].kind = 'partition';}, 'storage-layer', 'unknown'],
  ['missing-device-observation', d => {d.input.observations.pop();}, 'storage-device-coverage', 'error'],
  ['missing-inventory-source', d => {d.input.inventory.sourceEvidenceId = null;}, 'storage-inventory-proof', 'unknown'],
  ['wrong-collection-run', d => {d.input.run.id = 'other';}, 'storage-run', 'error'],
  ['counter-regression', d => {d.input.observations[0].samples[1].writeCompleted = '0';}, 'storage-reset', 'unknown'],
  ['attachment-reset-with-monotonic-counters', d => {d.input.observations[0].samples[1].counterEpoch = 'replacement';}, 'storage-reset', 'unknown'],
  ['wrong-sample-kernel-number', d => {d.input.observations[0].samples[1].majorMinor = '8:16';}, 'storage-sample', 'error'],
  ['reject-unsafe-json-number', d => {d.input.observations[0].samples[1].readCompleted = 9007199254740992;}, 'storage-sample', 'error'],
  ['reject-out-of-range-u64', d => {d.input.observations[0].samples[1].readSectors = '18446744073709551616';}, 'storage-sample', 'error'],
  ['unmatched-sample-boundary', d => {d.input.observations[0].samples[1].tSeconds = 9;}, 'storage-sample', 'error'],
  ['incomplete-window', d => {d.input.observations[0].samples.pop();}, 'storage-sample-count', 'unknown'],
  ['unaligned-host-metrics', d => {d.current.resourceObservations.metrics[1].samples[0].endSeconds = 9;}, 'storage-host-windows', 'unknown'],
  ['unconfirmed-counter-basis', d => {d.input.hostBasis = null;}, 'storage-basis', 'unknown'],
  ['upper-level-withdrawal', d => {d.parent.declarationsMatched = false;}, 'storage-parent', 'unknown'],
  ['stale-inventory-binding', d => {d.input.binding.inventory.devices[0].kernelName = 'other';}, 'storage-binding', 'error'],
  ['whole-case-budget', d => {d.input.observations[0].samples = Array(10001).fill(null);}, 'storage-budget', 'unknown']
]) {
  check(name, (data, audit) => {
    mutate(data);
    if (name !== 'stale-inventory-binding') data.input.binding = storage.binding(data.current);
    issue(audit(), code, severity);
  });
}
check('backward-compatible-template-and-withdraw', (data, audit) => {
  const report = audit();
  storage.withdraw(report, 'parent');
  assert(report.rows.every(row => !row.matched && row.maxAverageMiBps === null && row.intervals.length === 0));
  const template = storage.templateCases(data.material);
  assert.deepEqual(template, data.material);
  delete data.current.storageObservations;
  assert.equal(storage.templateCases(data.material).cnEnvelope.failover.cases[0].storageObservations.binding, null);
  issue(audit(), 'storage-missing', 'unknown');
});

const out = process.env.REMEDIATION_TEST_OUTPUT || '/tmp/goldendb-storage-core';
fs.mkdirSync(out, {recursive: true});
const sourceHashes = Object.fromEntries(['cn-storage-observations.js', 'tests/cn-storage-fixture.cjs', 'tests/cn-storage-observations.cjs']
  .map(name => [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', name))).digest('hex')]));
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({results, sourceHashes}, null, 2));
const failed = results.filter(item => !item.pass);
console.log(JSON.stringify({total: results.length, passed: results.length - failed.length, failed}));
if (failed.length) process.exitCode = 1;
