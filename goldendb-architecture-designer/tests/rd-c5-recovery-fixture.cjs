/* Reconciled declaration fixtures only; no physical recovery or evidence authentication. */
const previous=require('./rd-c4-gtm-fault-fixture.cjs'),tx=require('../transaction-result-ledger.js'),capacity=require('../gtm-fault-capacity.js');
function attach(context,material){
 const m=tx.template(context,material);
 for(const c of m.cnEnvelope.failover.cases){
  const input=c.jointRecovery;input.evidenceIds=[...c.jointServices.evidenceIds];
  for(const g of input.gtmCohorts){
   const service=c.jointServices.services.find(s=>s.type==='GTM'&&s.group===g.groupId),state=service.transactionState,tenants=service.gtmScope.tenantIds;
   const ids=Array.from({length:state.before},(_,i)=>'SYNTHETIC-GTID-'+i);
   Object.assign(g,{observedAt:state.observedAt,gtmSource:'Synthetic fixed GTM snapshot',dnSource:'Synthetic DN final reconciliation',appSource:'Synthetic app idempotency reconciliation',evidenceIds:[...state.evidenceIds],beforeGtids:ids,
    committedGtids:ids.slice(0,state.resolvedCommit),rolledBackGtids:ids.slice(state.resolvedCommit,state.resolvedCommit+state.resolvedRollback),unresolvedGtids:ids.slice(state.resolvedCommit+state.resolvedRollback)});
   g.transactions=ids.map((gtid,i)=>{const tenantId=tenants[i%tenants.length],groups=[...new Set(context.components.filter(c=>c.type==='DN'&&c.tenantId===tenantId).map(c=>c.group))].slice(0,1),result=g.committedGtids.includes(gtid)?'committed':g.rolledBackGtids.includes(gtid)?'rolled-back':'unknown';return {gtid,tenantId,participantGroupIds:groups,dnResults:groups.map(groupId=>({groupId,result})),appResult:result};});
   g.externalEffects={mode:'none',source:'Synthetic explicit no-external-effect scope',outcomes:[]};
  }
 }
 return m;
}
function make(shared=false){const m=shared?previous.makeShared():previous.make();m.context.structuralStatus='passed';m.material=attach(m.context,m.material);m.input=m.material.cnEnvelope.failover;return m;}
function reports(m){const parent=previous.review(m),report=capacity.evaluate(JSON.stringify(m.window),m.group,m.context,m.material,parent);return {parent,gtm:[{groupId:m.group.id,caseId:m.window.faultReview.caseId,report}]};}
module.exports={make,attach,reports};
