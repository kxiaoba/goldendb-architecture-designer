/* Synthetic declared counters. No customer or production evidence. */
const storage = require('../cn-storage-observations.js');

function attachStorage(context, material, perHost = 1) {
  const copy = structuredClone(material);
  for (const caseData of copy.cnEnvelope.failover.cases) {
    const resource = caseData.resourceObservations;
    const capacity = resource.evidenceIds.find(id => copy.evidence.find(item => item.id === id)?.category === 'capacity');
    const inventoryId = copy.evidence.find(item => item.category === 'inventory')?.id;
    const devices = [];
    for (const hostId of context.hostIds.filter(id => !caseData.unavailableHostIds.includes(id))) {
      const physicalHostId = copy.topology.hosts.find(host => host.id === hostId).physicalId;
      for (let index = 0; index < perHost; index++) {
        devices.push({
          hostId, physicalHostId, assetId: 'synthetic-disk-' + hostId + '-' + index,
          kernelName: index ? 'sdb' : 'sda', majorMinor: index ? '8:16' : '8:0', kind: 'local-whole-disk'
        });
      }
    }
    caseData.storageObservations = {
      schema: storage.SCHEMA, run: {...resource.run}, hostBasis: storage.HOST_BASIS,
      inventory: {sourceEvidenceId: inventoryId, devices}, evidenceIds: [capacity],
      observations: devices.map(device => {
        const windows = resource.metrics.find(metric => metric.metric === 'ioTotalIOPS' && metric.targetId === device.hostId).samples;
        const base = 9007199254740993n;
        return {
          assetId: device.assetId, policyEvidenceIds: [capacity], limitIops: 40, limitMiBps: 10,
          samples: [0, ...windows.map(window => window.endSeconds)].map(tSeconds => {
            const seconds = BigInt(tSeconds);
            return {
              tSeconds, majorMinor: device.majorMinor, counterEpoch: 'synthetic-epoch',
              readCompleted: String(base + 30n * seconds), writeCompleted: String(base + 10n * seconds),
              readSectors: String(base + 16384n * seconds), writeSectors: String(base + 4096n * seconds)
            };
          })
        };
      })
    };
    caseData.storageObservations.binding = storage.binding(caseData);
  }
  return copy;
}

module.exports = {attachStorage};
