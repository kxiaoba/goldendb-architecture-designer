const collection = require('../cn-field-collection.js');

function attachFieldCollection(context, material) {
  const copy = collection.templateCases(context, material);
  const c = copy.cnEnvelope.failover.cases[0];
  const input = c.fieldCollection;
  const duration = Date.parse(input.run.end) - Date.parse(input.run.start);
  const midpoint = Math.floor(duration / 2);
  input.maxBucketMs = duration - midpoint;
  for (const member of input.members) {
    member.evidenceId = c.resourceObservations.evidenceIds.find(id => copy.evidence.some(item => item.id === id && item.category === 'capacity'));
    member.buckets = [
      {startMs: 0, endMs: midpoint, state: 'observed', processEpoch: 'fixture-generation', cpuTimeMs: 0, sampledRssPeakMiB: 32},
      {startMs: midpoint, endMs: duration, state: 'observed', processEpoch: 'fixture-generation',
        cpuTimeMs: (duration - midpoint) * 2, sampledRssPeakMiB: 64}
    ];
  }
  input.binding = collection.binding(context, copy, c);
  return copy;
}

module.exports = {attachFieldCollection};
