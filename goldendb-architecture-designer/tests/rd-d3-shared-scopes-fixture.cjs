// Declared exposure fixtures only; no real power, networking, geography or recovery claims.
const scopes=require('../shared-fault-scopes.js'),{make:base}=require('./rd-d2-membership-fixture.cjs'),{fillCapabilities}=require('./capability-fixture.cjs');
function fill(c,m){
 const hostIds=c.hostIds,dcIds=m.topology.dcs.map(d=>d.id),nativeId='SCOPED-NETWORK',p=m.connectivity.routing.physical;
 if(!p.faultDomains.some(d=>d.id===nativeId))p.faultDomains.push({id:nativeId,kind:'other',source:'Synthetic shared host-access domain'});
 for(const port of p.ports)if(port.owner?.kind==='host'&&hostIds.slice(2,5).includes(port.owner.id)&&!port.faultDomainIds.includes(nativeId))port.faultDomainIds.push(nativeId);
 fillCapabilities(m,c);const t=scopes.template(c,m);
 const domain=(id,kind,subjects,physicalDomainIds=[])=>({id,kind,identity:{namespace:'synthetic-cmdb',value:id},source:'Synthetic full scope and dependency inventory: '+id,coverage:'declared-complete',purposes:kind==='network'?['replication']:[],physicalDomainIds,subjects});
 t.evidenceIds=['inventory','network','ha'];
 t.domains=[domain('UPS-A','power',hostIds.slice(0,3).map(id=>({kind:'host',id}))),domain('NET','network',hostIds.slice(2,5).map(id=>({kind:'host',id})),[nativeId]),...dcIds.map((id,i)=>domain('CITY-'+i,'city',[{kind:'dc',id}]))];
 t.scenarios=[['POWER',['UPS-A']],['NETWORK',['NET']],['CITY',['CITY-0']],['COMBINED',['UPS-A','NET']]].map(([id,domainIds])=>({id,label:'Synthetic '+id,domainIds,source:'Synthetic scenario design; exposure only'}));
 return t;
}
function make(){const m=base();m.material.sharedFaultScopes=fill(m.context,m.material);m.input=m.material.sharedFaultScopes;return m;}
module.exports={make,fill};
