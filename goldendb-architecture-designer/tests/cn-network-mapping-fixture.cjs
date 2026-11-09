const mapping = require('../cn-network-mapping.js');
const pathPort = (path, first) => first ? path.segments[0].fromPortId : path.segments.at(-1).toPortId;

function attachNetworkMapping(context, material) {
  const copy = structuredClone(material);
  const c = copy.cnEnvelope.failover.cases[0];
  const catalog = copy.connectivity.routing.physical;
  const ports = new Map(catalog.ports.map(port => [port.id, port]));
  const live = new Set(context.hostIds.filter(id => !c.unavailableHostIds.includes(id)));
  const path = catalog.paths.find(path => [true, false].every(first => live.has(ports.get(pathPort(path, first)).owner.id)));
  const port = ports.get(pathPort(path, true));
  const hostId = port.owner.id;
  c.networkMapping = {
    schema: mapping.SCHEMA, run: structuredClone(c.resourceObservations.run),
    evidenceIds: [copy.evidence.find(item => item.category === 'network' && c.evidenceIds.includes(item.id)).id],
    interfaces: [
      {id: 'TEST-NIC', hostId, kind: 'physical', lowerIds: [], portId: port.id},
      {id: 'TEST-VLAN', hostId, kind: 'vlan', lowerIds: ['TEST-NIC'], vlanId: 220},
      {id: 'TEST-VXLAN', hostId, kind: 'tunnel', lowerIds: ['TEST-VLAN'], tunnelType: 'vxlan'}
    ],
    uses: [{id: 'TEST-USE', interfaceId: 'TEST-VXLAN', pathId: path.id}]
  };
  c.networkMapping.binding = mapping.binding(c, context, copy);
  return copy;
}

module.exports = {attachNetworkMapping};
