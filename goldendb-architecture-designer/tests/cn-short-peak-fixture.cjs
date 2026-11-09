/* Synthetic short capture subdividing one verified 20 ms interval. */
const api = require('../cn-short-peak-observations.js');
const shared = require('../cn-shared-link-observations.js');
const {attachQueueObservation} = require('./cn-shared-queue-fixture.cjs');

function makeInput(c) {
  const base = c.sharedLinkObservations;
  const link = base.links[0], port = link.a;
  const [first, last] = port.samples;
  const duration = (last.observedMs - first.observedMs) * 1000;
  const windowTx = BigInt(last.txOctets) - BigInt(first.txOctets);
  const multipliers = [0n, 1n, 7n, 11n, 16n];
  const samples = multipliers.map((n, i) => ({
    boundaryUs: duration * i / 4, observedUs: duration * i / 4, state:'observed',
    epoch:first.epoch, txOctets:String(BigInt(first.txOctets) + windowTx*n/16n)
  }));
  return {schema:api.SCHEMA, binding:null, run:structuredClone(base.run), evidenceIds:[...base.evidenceIds],
    windows:[{cableId:link.cableId, fromPortId:port.portId, windowStartMs:first.boundaryMs, windowEndMs:last.boundaryMs,
      maxIntervalUs:6000, maxTimingErrorUs:8, timeErrorUs:5, samples,
      watermarks:[{queueId:'be',basis:'reset-scoped-hardware-watermark-bytes',beforeEpoch:'before',clearEpoch:'after',
        readEpoch:'after',clearOffsetUs:0,readOffsetUs:duration,afterClearBytes:'0',highWaterBytes:'16384'}]}]};
}

function attachShortPeak(material) {
  const copy = structuredClone(material), c = copy.cnEnvelope.failover.cases[0];
  delete c.sharedQueueObservations;
  for (const link of c.sharedLinkObservations.links) for (const port of [link.a,link.b]) {
    const [first,middle,last] = port.samples;
    const elapsed = BigInt(last.boundaryMs - first.boundaryMs);
    const shortBoundary = 20;
    for (const key of ['txOctets','rxOctets']) {
      const start = BigInt(first[key]), total = BigInt(last[key])-start;
      middle[key] = String(start+total*BigInt(shortBoundary)/elapsed);
    }
    middle.boundaryMs = shortBoundary;
    middle.observedMs = first.observedMs + shortBoundary;
  }
  c.sharedLinkObservations.binding = shared.binding(c,copy);
  const withQueue = attachQueueObservation(copy);
  const caseData = withQueue.cnEnvelope.failover.cases[0];
  caseData.shortPeakObservations = makeInput(caseData);
  caseData.shortPeakObservations.binding = api.binding(caseData,withQueue);
  return withQueue;
}
module.exports = {makeInput, attachShortPeak};
