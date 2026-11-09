/* Synthetic topology declarations, including a single WWID on two hosts. */
const mapping = require('../cn-storage-mapping.js');
const storage = require('../cn-storage-observations.js');
const LUN = '3600508b400105e210000900000490000';

function mappingFor(devices) {
  const nodes = devices.map((device, index) => ({
    id: 'disk-' + index, hostId: device.hostId, kind: 'whole-disk', kernelName: device.kernelName,
    majorMinor: device.majorMinor, assetId: device.assetId, backingIds: []
  }));
  const hosts = [...new Set(devices.map(device => device.hostId))].slice(0, 2);
  const add = (hostId, id, kind, kernelName, majorMinor, backingIds, wwid) => {
    const node = {hostId, id, kind, kernelName, majorMinor, backingIds};
    if (wwid) node.wwid = wwid;
    nodes.push(node);
  };
  for (const [index, host] of hosts.entries()) {
    const identity = index ? LUN.toUpperCase() : LUN;
    add(host, 'san-path-a', 'lun-path', 'sdy', '8:384', [], identity);
    add(host, 'san-path-b', 'lun-path', 'sdz', '8:400', [], identity);
    add(host, 'san-map', 'multipath', 'dm-0', '253:0', ['san-path-a', 'san-path-b'], identity);
    add(host, 'san-part', 'partition', 'dm-1', '253:1', ['san-map']);
    add(host, 'san-volume', 'logical-volume', 'dm-2', '253:2', ['san-part']);
  }
  if (nodes.length) {
    const disk = nodes[0];
    add(disk.hostId, 'part-a', 'partition', 'sda1', '8:1', [disk.id]);
    add(disk.hostId, 'part-b', 'partition', 'sda2', '8:2', [disk.id]);
    add(disk.hostId, 'local-volume', 'logical-volume', 'dm-3', '253:3', ['part-a', 'part-b']);
  }
  return {schema: mapping.SCHEMA, nodes};
}

function attachMapping(material) {
  const copy = structuredClone(material);
  for (const scenario of copy.cnEnvelope.failover.cases) {
    const input = scenario.storageObservations;
    input.inventory.mapping = mappingFor(input.inventory.devices);
    input.binding = storage.binding(scenario);
  }
  return copy;
}

module.exports = {LUN, mappingFor, attachMapping};
