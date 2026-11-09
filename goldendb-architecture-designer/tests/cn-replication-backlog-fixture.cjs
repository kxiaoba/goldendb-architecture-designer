/* Synthetic common logical byte coordinates; no vendor or GTID assumptions. */
const backlog = require('../cn-replication-backlog.js');

function makeInput(c) {
  const base = c.resourceObservations.replicaObservations;
  const byteOrigin = 9007199254741993n;
  const groups = new Map();
  const boundaries = row => [row.samples[0].startSeconds, ...row.samples.map(x=>x.endSeconds)].map(x=>Math.round(x*1000));
  const members = base.members.map((row,index) => {
    const {group,referenceInstanceId,replicaInstanceId} = row;
    const streamId = 'synthetic-stream/' + group;
    if (!groups.has(group)) groups.set(group,{
      group,referenceInstanceId,streamId,basis:'contiguous-source-log-bytes',clockErrorMs:1,evidenceIds:[...row.evidenceIds],
      samples:boundaries(row).map((boundaryMs,i)=>({
        boundaryMs,beforeAtMs:boundaryMs-5,afterAtMs:boundaryMs+5,epoch:'source-epoch',state:'observed',
        generatedBeforeBytes:String(byteOrigin+200n*BigInt(i)),generatedAfterBytes:String(byteOrigin+200n*BigInt(i)+20n)
      }))
    });
    const behind = 40n + 10n*BigInt(index);
    return {group,referenceInstanceId,replicaInstanceId,streamId,clockErrorMs:1,
      samples:boundaries(row).map((boundaryMs,i)=>({
        boundaryMs,sampledAtMs:boundaryMs+1,epoch:'peer-epoch',state:'observed',
        receivedBytes:String(byteOrigin+200n*BigInt(i)-behind),appliedBytes:String(byteOrigin+200n*BigInt(i)-behind-20n)
      }))};
  });
  return {schema:backlog.SCHEMA,binding:null,run:structuredClone(base.run),maxBracketMs:10,sources:[...groups.values()],members};
}
function attachReplicationBacklog(material) {
  const copy = structuredClone(material), c = copy.cnEnvelope.failover.cases[0];
  c.replicationBacklog = makeInput(c);
  c.replicationBacklog.binding = backlog.binding(c,copy);
  return copy;
}
module.exports = {makeInput,attachReplicationBacklog};
