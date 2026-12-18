const assert=require('node:assert/strict');
const production=require('../production-contract.js');
const scopes=require('../shared-fault-scopes.js');
const membership=require('../component-membership.js');
const {make}=require('./rd-d3-shared-scopes-fixture.cjs');
const {fillCapabilities}=require('./capability-fixture.cjs');
const START='2026-09-30T23:20:00Z';
const END='2026-09-30T23:50:00Z';

function metro(){
  const v=make(),c=v.context,m=v.material;
  m.infrastructure.flows.find(f=>f.id==='F2').purpose='replication';
  const city=m.sharedFaultScopes.domains.find(d=>d.id==='CITY-0');
  city.subjects.push({kind:'dc',id:'D1'});
  m.sharedFaultScopes.domains=m.sharedFaultScopes.domains.filter(d=>d.id!=='CITY-1');
  rebind(c,m);
  const filled=production.scenarioConstraintsTemplate(c,m);
  const input=filled.scenarioConstraints;
  input.tables.scopeSource='Synthetic one-table source';
  input.tables.evidenceIds=['capacity'];
  const table=input.tables.items[0];
  Object.assign(table,{tableId:'orders',routing:'single-group',partitionKey:'synthetic:account_id',
    mappingVersion:'route-r1',asOf:END,totalRows:25000000,maxRowsPerGroup:100000000,
    limitSource:'Synthetic project threshold',hotKeyAssessment:'none-in-scope'});
  table.groups[0].rows=25000000;
  input.metro.scopeSource='Synthetic directory, account for each current same-city DN link';
  assert.equal(input.metro.items.length,1);
  const link=input.metro.items[0];
  assert.equal(link.linkId,'L2');
  Object.assign(link.target,{percentile:99,maxRttMs:4,minimumSuccessfulSamples:1000,maxTimeoutPermille:5,
    load:'profile-r1',source:'Synthetic project network budget'});
  Object.assign(link.observation,{percentile:99,rttMs:4,attempts:2000,timeouts:10,start:START,end:END,
    method:'Synthetic same-protocol RTT from initiator, P99 computed from successful probes',
    load:'profile-r1',evidenceIds:['network']});
  return {c,m:filled,link};
}
function rebind(c,m){
  fillCapabilities(m,c);
  m.sharedFaultScopes.configuration=scopes.configuration(c,m);
  m.replicaMembership.configuration=membership.configuration(c,m);
}
module.exports={metro,rebind};
