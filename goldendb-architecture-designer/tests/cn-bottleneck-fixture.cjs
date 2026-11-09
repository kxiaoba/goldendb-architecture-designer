/* Synthetic whole-chain alignment, with one growing and one draining bucket. */
const api = require('../cn-bottleneck-review.js');
const mapping = require('../cn-network-mapping.js');
const shared = require('../cn-shared-link-observations.js');
const queue = require('./cn-shared-queue-fixture.cjs');
const peaks = require('../cn-short-peak-observations.js');
const backlog = require('../cn-replication-backlog.js');

function attachBottleneck(context, material) {
  const copy = structuredClone(material), c = copy.cnEnvelope.failover.cases[0];
  const physical = copy.connectivity.routing.physical;
  const cable = physical.cables.find(x => x.id === 'TEST-UPLINK');
  const portById = new Map(physical.ports.map(x => [x.id,x]));
  const hostOf = id => portById.get(id)?.owner.id;
  const hostByInstance = new Map(context.components.map(x => [x.id,x.hostId]));
  let path, member;
  for (const item of c.replicationBacklog.members) {
    path = physical.paths.find(p => hostOf(p.segments[0].fromPortId) === hostByInstance.get(item.referenceInstanceId) &&
      hostOf(p.segments.at(-1).toPortId) === hostByInstance.get(item.replicaInstanceId) &&
      p.segments.some(s => s.kind === 'cable' && s.id === cable.id && s.fromPortId === cable.aPortId));
    if (path) {member=item;break;}
  }
  if (!path) throw Error('fixture requires an aligned source-to-peer route');
  const sourcePortId = path.segments[0].fromPortId;
  let iface = c.networkMapping.interfaces.find(x => x.portId === sourcePortId);
  if (!iface) {
    iface = {id:'TEST-REPLICA-SOURCE',hostId:hostOf(sourcePortId),kind:'physical',lowerIds:[],portId:sourcePortId};
    c.networkMapping.interfaces.push(iface);
  }
  let use = c.networkMapping.uses.find(x => x.pathId === path.id && x.interfaceId === iface.id);
  if (!use) {
    use = {id:'TEST-REPLICA-PATH',interfaceId:iface.id,pathId:path.id};
    c.networkMapping.uses.push(use);
  }
  c.networkMapping.binding = mapping.binding(c,context,copy);
  // Insert the middle DN bucket boundary without removing the 20 ms short-peak sample.
  const boundaryMs = member.samples[1].boundaryMs;
  for (const link of c.sharedLinkObservations.links) for (const port of [link.a,link.b]) {
    const first = port.samples[0], last = port.samples.at(-1);
    const elapsed = BigInt(last.boundaryMs-first.boundaryMs);
    if (port.samples.some(point => point.boundaryMs === boundaryMs)) continue;
    const middle = {...first,boundaryMs,observedMs:first.observedMs+boundaryMs};
    for (const key of ['txOctets','rxOctets']) {
      const start = BigInt(first[key]);
      middle[key] = String(start+(BigInt(last[key])-start)*BigInt(boundaryMs)/elapsed);
    }
    port.samples.splice(-1,0,middle);
  }
  c.sharedLinkObservations.binding = shared.binding(c,copy);
  delete c.sharedQueueObservations;
  const fresh = queue.attachQueueObservation(copy), current = fresh.cnEnvelope.failover.cases[0];
  current.shortPeakObservations.binding = peaks.binding(current,fresh);
  const peer = current.replicationBacklog.members.find(x => x.replicaInstanceId === member.replicaInstanceId);
  peer.samples[1].receivedBytes = String(BigInt(peer.samples[1].receivedBytes)-100n);
  peer.samples[1].appliedBytes = String(BigInt(peer.samples[1].appliedBytes)-100n);
  current.replicationBacklog.binding = backlog.binding(current,fresh);
  const disk = current.storageObservations.inventory.devices.find(x => x.hostId === hostByInstance.get(peer.replicaInstanceId));
  current.bottleneckReview = {
    schema:api.SCHEMA, binding:null, run:structuredClone(current.resourceObservations.run),
    maxAlignmentErrorMs:5, evidenceIds:[...current.sharedLinkObservations.evidenceIds],
    scopes:[{group:peer.group,replicaInstanceId:peer.replicaInstanceId,diskAssetId:disk.assetId,storageMetric:'iops',
      pathUseId:use.id,cableId:cable.id,fromPortId:cable.aPortId,toPortId:cable.bPortId,
      limits:{txPct:40,storage:40,lockMs:2}}]
  };
  current.bottleneckReview.binding = api.binding(current,fresh);
  return fresh;
}

module.exports = {attachBottleneck};
