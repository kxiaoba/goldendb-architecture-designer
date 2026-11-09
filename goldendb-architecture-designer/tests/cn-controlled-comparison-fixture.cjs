/* Synthetic experiment manifests, never raw platform measurements. */
const crypto = require('node:crypto');
const api = require('../cn-controlled-comparison.js');
const PHASES = ['baseline','change','restore'];
const CONTROL_KEYS = ['topology','failure','build','dataset','workload','initialState','instrumentation','nonTargetConfig'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const evidenceId = index => 'CONTROL-RUN-' + index;
const operationId = index => 'CONTROL-CHANGE-' + index;

function addComparisonEvidence(material) {
  const model = material.evidence.find(e=>e.category==='operations');
  function append(id) {
    material.evidence.push({...model,id,category:'operations',result:'pass',sha256:hash(id),
      source:'synthetic://controlled-comparison/'+id,collectedAt:'2026-10-03T00:00:00Z'});
  }
  for (let i=0;i<6;i++) {
    append(evidenceId(i));
    if (i%3) append(operationId(i));
  }
  return material;
}
function makeInput(c, anchor, wide=false) {
  const factor = {domain:'network',id:'test-bandwidth-cap',baselineSetting:'40 percent',treatmentSetting:'70 percent'};
  const policy = {maxClockErrorMs:5,settleMs:500,minLatencyImprovementPct:20,minPressureReliefPct:25,maxBaselineDriftPct:5,maxSideEffectPct:5};
  const controls = Object.fromEntries(CONTROL_KEYS.map(key=>[key,hash(key)]));
  const scope = Object.fromEntries(['group','replicaInstanceId','diskAssetId','pathUseId','cableId','fromPortId','toPortId','startMs','endMs']
    .map(key=>[key,anchor[key]]));
  const baseline = Object.fromEntries(anchor.signals.map(s=>[s.domain,s.value]));
  const first = Date.parse(c.bottleneckReview.run.start)+anchor.startMs, span=anchor.endMs-anchor.startMs;
  const stamp = ms=>new Date(ms).toISOString();
  const rounds = Array.from({length:2},(_,roundIndex)=>({
    id:'round-'+(roundIndex+1),phases:PHASES.map((stage,index)=>{
      const seq=roundIndex*3+index, begin=seq?Date.parse(c.bottleneckReview.run.end)+10000+(span+10000)*(seq-1):first;
      const treatment=stage==='change';
      return {stage,run:{id:seq?'controlled-run-'+seq:c.bottleneckReview.run.id,start:stamp(begin),end:stamp(begin+span)},
        clockErrorMs:1,setting:treatment?factor.treatmentSetting:factor.baselineSetting,controls:{...controls},
        streams:c.jointServices.sources.map(s=>{
          const offered=wide?9007199254741993n:BigInt(Math.ceil((s.rate||100)*span/1000))+10n;
          return {streamId:s.streamId,offered:String(offered),successful:String(offered-10n),
            failed:'2',initialOutstanding:'0',finalOutstanding:'8'};
        }),
        metrics:{successP99Ms:treatment?8:10,signals:{...baseline,network:treatment?30:baseline.network},
          totalGrowth:treatment?{minBytes:'-60',maxBytes:'-20'}:{minBytes:anchor.totalGrowth.minBytes,maxBytes:anchor.totalGrowth.maxBytes}},
        evidenceId:evidenceId(seq),transition:stage==='baseline'?null:{eventId:'change-'+seq,at:stamp(begin-8000),clockErrorMs:1,
          factorId:factor.id,fromSetting:treatment?factor.baselineSetting:factor.treatmentSetting,
          toSetting:treatment?factor.treatmentSetting:factor.baselineSetting,evidenceId:operationId(seq)}};
    })
  }));
  return {schema:api.SCHEMA,binding:null,scope,factor,policy,outcomeStreamId:c.jointServices.sources[0].streamId,rounds};
}
function attachComparison(material, anchor) {
  const copy=structuredClone(material), c=copy.cnEnvelope.failover.cases[0];
  c.controlledComparison=makeInput(c,anchor);
  c.controlledComparison.binding=api.binding(c,copy);
  return copy;
}
module.exports={addComparisonEvidence,makeInput,attachComparison};
