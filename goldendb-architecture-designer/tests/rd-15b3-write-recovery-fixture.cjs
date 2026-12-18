'use strict';
function writeObservation(scenario,layout,primaryCenter='A'){
  const old={id:'synthetic-old-writer',center:primaryCenter};
  const changed=scenario==='dn-host'||scenario==='center-'+primaryCenter;
  const nextCenter=scenario==='dn-host'&&layout.find(row=>row.center===primaryCenter)?.dn>1
    ?primaryCenter:layout.find(row=>row.center!==primaryCenter&&row.dn>0)?.center;
  return {
    sourceRef:'Synthetic driver, DN and reconciliation logs',
    beforeWriter:old,afterWriter:changed?{id:'synthetic-new-writer',center:nextCenter}: {...old},
    failureAt:'2026-11-28T01:00:00.000Z',
    oldWriterIsolatedAt:changed?'2026-11-28T01:00:03.000Z':null,
    newWriterWritableAt:changed?'2026-11-28T01:00:10.000Z':null,
    driverReconnectedAt:changed?'2026-11-28T01:00:15.000Z':null,
    writeVerifiedAt:changed?'2026-11-28T01:00:20.000Z':'2026-11-28T01:00:01.000Z',
    uncertainRequestIds:changed?['REQ-A','REQ-B']:[],
    outcomes:changed?[
      {requestId:'REQ-A',appResult:'committed',dnResult:'committed',durableWrites:1},
      {requestId:'REQ-B',appResult:'rolled-back',dnResult:'rolled-back',durableWrites:0}
    ]:[]
  };
}
module.exports={writeObservation};
