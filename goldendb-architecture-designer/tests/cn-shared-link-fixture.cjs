/* Synthetic switch layout and counter samples. */
const mapping = require('../cn-network-mapping.js');
const shared = require('../cn-shared-link-observations.js');
const CABLE = 'TEST-UPLINK';

function addSwitchUplink(material) {
  const p = material.connectivity.routing.physical;
  const first = p.switches[0];
  const second = {...first, id: 'TEST-SW-B', assetId: 'TEST-SW-B-ASSET'};
  p.switches.push(second);
  const switchPorts = p.ports.filter(port => port.owner.kind === 'switch');
  switchPorts.forEach((port, index) => {
    if (index % 2) port.owner = {kind: 'switch', id: second.id};
  });
  const sideA = 'TEST-UPLINK-A', sideB = 'TEST-UPLINK-B';
  for (const [id, owner] of [[sideA, first.id], [sideB, second.id]]) {
    p.ports.push({...switchPorts[0], id, name: id, owner: {kind: 'switch', id: owner}});
  }
  p.cables.push({...p.cables[0], id: CABLE, aPortId: sideA, bPortId: sideB});
  const ports = new Map(p.ports.map(port => [port.id, port]));
  const transits = new Map();
  const segment = (kind, id, fromPortId, toPortId) => ({kind, id, fromPortId, toPortId});
  const original = p.transits[0];
  const useTransit = (fromPortId, toPortId) => {
    const key = JSON.stringify([fromPortId, toPortId]);
    if (!transits.has(key)) transits.set(key, {...original, id: 'TEST-X-' + transits.size,
      switchId: ports.get(fromPortId).owner.id, fromPortId, toPortId});
    return segment('transit', transits.get(key).id, fromPortId, toPortId);
  };
  for (const path of p.paths) {
    path.segments = path.segments.flatMap(step => {
      if (step.kind !== 'transit') return [step];
      const fromOwner = ports.get(step.fromPortId).owner.id, toOwner = ports.get(step.toPortId).owner.id;
      if (fromOwner === toOwner) return [useTransit(step.fromPortId, step.toPortId)];
      const fromUplink = fromOwner === first.id ? sideA : sideB;
      const toUplink = fromOwner === first.id ? sideB : sideA;
      return [useTransit(step.fromPortId, fromUplink), segment('cable', CABLE, fromUplink, toUplink),
        useTransit(toUplink, step.toPortId)];
    });
  }
  p.transits = [...transits.values()];
  return material;
}

function attachSharedLink(context, material) {
  const m = structuredClone(material);
  const c = m.cnEnvelope.failover.cases[0];
  const p = m.connectivity.routing.physical;
  const cable = p.cables.find(cable => cable.id === CABLE);
  const ports = new Map(p.ports.map(port => [port.id, port]));
  const live = new Set(context.hostIds.filter(id => !c.unavailableHostIds.includes(id)));
  const getHost = portId => ports.get(portId).owner.id;
  const paths = p.paths.filter(path => path.segments.some(step => step.id === CABLE && step.fromPortId === cable.aPortId) &&
    live.has(getHost(path.segments[0].fromPortId)) && live.has(getHost(path.segments.at(-1).toPortId)));
  const selected = [paths[0], paths.find(path => path.segments[0].fromPortId !== paths[0].segments[0].fromPortId)];
  if (selected.some(path => !path)) throw Error('fixture requires two distinct physical source ports sharing one direction');
  c.networkMapping.interfaces = selected.map((path, index) => ({
    id: 'TEST-PORT-' + index, kind: 'physical', lowerIds: [],
    hostId: getHost(path.segments[0].fromPortId), portId: path.segments[0].fromPortId
  }));
  c.networkMapping.uses = selected.map((path, index) => ({id: 'TEST-FLOW-' + index, interfaceId: 'TEST-PORT-' + index, pathId: path.id}));
  c.networkMapping.binding = mapping.binding(c, context, m);
  c.sharedLinkObservations = makeInput(c, cable);
  c.sharedLinkObservations.binding = shared.binding(c, m);
  return m;
}

function makeInput(c, cable) {
  const run = structuredClone(c.resourceObservations.run);
  const duration = Date.parse(run.end) - Date.parse(run.start);
  const base = 9007199254740993n;
  function end(portId, txOctetsPerMs, rxOctetsPerMs, txLimitPct, skewMs) {
    return {portId, speedMbps: 1000, duplex: 'full', clockErrorMs: 1, txLimitPct,
      samples: [0, Math.floor(duration / 2), duration].map(boundaryMs => ({
        boundaryMs, observedMs: boundaryMs + skewMs, state: 'observed', epoch: 'test-generation',
        txOctets: String(base + BigInt(boundaryMs) * BigInt(txOctetsPerMs)),
        rxOctets: String(base + BigInt(boundaryMs) * BigInt(rxOctetsPerMs))
      }))};
  }
  return {schema: shared.SCHEMA, binding: null, run, maxSkewMs: 8, maxIntervalMs: duration,
    evidenceIds: [...c.networkMapping.evidenceIds, c.resourceObservations.evidenceIds[0]],
    links: [{cableId: cable.id, basis: 'if-mib-hc-physical',
      a: end(cable.aPortId, 50000, 24000, 40, 0), b: end(cable.bPortId, 25000, 48000, 30, 2)}]};
}

module.exports = {CABLE, addSwitchUplink, attachSharedLink, makeInput};
