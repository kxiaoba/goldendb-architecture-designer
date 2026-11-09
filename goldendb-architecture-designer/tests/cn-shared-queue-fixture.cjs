/* Synthetic same-snapshot packet counters and queue samples. */
const queue = require('../cn-shared-queue-observations.js');

function makeInput(c) {
  const base = 9007199254740993n;
  const source = c.sharedLinkObservations;
  const snapshot = (point, epoch) => ({
    boundaryMs: point.boundaryMs, observedMs: point.observedMs, state: 'observed', epoch
  });
  function endpoint(port, side) {
    const start = port.samples[0].observedMs;
    const samples = port.samples.map((point, i) => {
      const elapsed = BigInt(point.observedMs - start);
      return {...snapshot(point, 'port-generation'),
        txPkts: String(base + BigInt(side === 'a' ? 20 : 10) * elapsed),
        rxPkts: String(base + BigInt(side === 'a' ? 9 : 19) * elapsed),
        txDiscards: String(base + BigInt(i * 3)), rxDiscards: String(base + BigInt(i))};
    });
    const queues = ['be', 'priority'].map((id, n) => ({
      id, basis: 'openconfig-egress-queue', occupancyBasis: 'sampled-occupancy-bytes',
      samples: port.samples.map((point, i) => ({
        ...snapshot(point, 'queue-generation'),
        droppedPkts: String(base + BigInt(i * (n + 1))),
        occupancyBytes: String(i === 1 ? (n + 1) * 4096 : 0)
      }))
    }));
    return {portId: port.portId, basis: 'openconfig-physical-interface',
      samples, expectedQueueIds: queues.map(item => item.id), queues};
  }
  return {schema: queue.SCHEMA, binding: null, run: structuredClone(source.run), evidenceIds: [...source.evidenceIds],
    links: source.links.map(link => ({cableId: link.cableId, a: endpoint(link.a, 'a'), b: endpoint(link.b, 'b')}))};
}

function attachQueueObservation(material) {
  const copy = structuredClone(material);
  const c = copy.cnEnvelope.failover.cases[0];
  c.sharedQueueObservations = makeInput(c);
  c.sharedQueueObservations.binding = queue.binding(c, copy);
  return copy;
}

module.exports = {makeInput, attachQueueObservation};
