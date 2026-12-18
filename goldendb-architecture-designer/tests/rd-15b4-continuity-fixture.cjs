'use strict';
const restoreTargets={rpoSeconds:30,rtoSeconds:600};
function restoreObservation(){
  return {
    sourceRef:'Synthetic restored dataset and first business write',
    backupId:'backup-synthetic-1',restoreTargetRef:'isolated-synthetic-target',
    method:'pitr',archiveRef:'synthetic contiguous archive',
    recoveryPointAt:'2026-11-28T03:59:40.000Z',incidentAt:'2026-11-28T04:00:00.000Z',
    restoreStartedAt:'2026-11-28T04:00:05.000Z',dataVerifiedAt:'2026-11-28T04:04:00.000Z',
    businessWriteVerifiedAt:'2026-11-28T04:05:00.000Z',expectedChecks:5,completedChecks:5,mismatchCount:0
  };
}
function rollbackObservation(instances){
  const one=(runId,hour)=>{
    const time=m=>'2026-11-28T'+hour+':'+m+':00.000Z';
    return {runId,sourceRef:'Synthetic rehearsal and reconciliation',
      coveredInstances:[...instances],decisionAt:time('10'),businessWriteVerifiedAt:time('25'),
      window:{approvalRef:'Synthetic versioned change approval',startsAt:time('00'),decisionBy:time('15'),endsAt:time('30')}};
  };
  return {
    before:{...one('synthetic-no-effect','05'),targetWriteState:'confirmed-none',externalEffectsState:'confirmed-none'},
    after:{...one('synthetic-after-effect','06'),firstTargetEffectAt:'2026-11-28T06:04:00.000Z',
      targetWriteIsolatedAt:'2026-11-28T06:08:00.000Z',reconciledAt:'2026-11-28T06:18:00.000Z',
      resolution:'reverse-sync',unreconciledTargetWrites:0,unresolvedExternalEffects:0,mismatchCount:0}
  };
}
module.exports={restoreTargets,restoreObservation,rollbackObservation};
