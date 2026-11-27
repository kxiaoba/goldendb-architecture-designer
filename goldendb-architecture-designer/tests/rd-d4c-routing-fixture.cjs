// Synthetic two-router effective selections. Never GoldenDB required routes or real captures.
const api=require('../network-routing-snapshots.js'),failure=require('../network-failure-conditions.js'),scope=require('../shared-fault-scopes.js'),{make:base,fill:fillMembers}=require('./rd-d2-membership-fixture.cjs'),{fillPhysical}=require('./physical-fixture.cjs'),{fillIdentities}=require('./identity-fixture.cjs'),{fillCapabilities}=require('./capability-fixture.cjs');
const copy=v=>JSON.parse(JSON.stringify(v));
function attach(c,m){
 const x=m.connectivity,r=x.routing,f=r.fabric,ep=new Map(x.endpoints.map(v=>[v.id,v])),comps=new Map(c.components.map(v=>[v.id,v])),ifaces=new Map(m.infrastructure.interfaces.map(v=>[v.id,v]));
 const host=e=>comps.get(ep.get(e)?.componentId)?.hostId;
 const link=x.links.find(l=>host(l.sourceEndpointId)!==host(l.targetEndpointId));if(!link)throw Error('Synthetic fixture needs two hosts');
 const a=ifaces.get(ep.get(link.sourceEndpointId).interfaceId),b=ifaces.get(ep.get(link.targetEndpointId).interfaceId),network=m.infrastructure.networks.find(n=>n.id===a.networkId),source='synthetic://same-window-routing-capture';
 const path=r.paths.find(v=>v.linkId===link.id),table=r.tables.find(v=>v.id===path.forward.tableId);
 for(const [id,address]of [['SNAP-R1','10.0.254.251'],['SNAP-R2','10.0.254.252']]){
  f.devices.push({id,assetId:'ASSET-'+id,model:'synthetic-router',osVersion:'synthetic-os',forwarding:{ipv4:'enabled',ipv6:'enabled'},source});f.interfaces.push({id:id+'-IF',deviceId:id,networkId:network.id,address,state:'up',addressRole:'unicast',source});
  for(const iface of [a,b]){f.adjacencies.push({id:iface.id+'-TO-'+id,source:{kind:'host-interface',id:iface.id},target:{kind:'router-interface',id:id+'-IF'},state:'up',evidenceSource:source});f.adjacencies.push({id:id+'-TO-'+iface.id,source:{kind:'router-interface',id:id+'-IF'},target:{kind:'host-interface',id:iface.id},state:'up',evidenceSource:source});}
 }
 r.forwarding.tables=['SNAP-R1','SNAP-R2'].map(id=>({id:'FIB-'+id,deviceId:id,vrf:network.vrf,deviceOsVersion:'synthetic-os',mode:'destination-only',coverage:'declared-complete',source,routes:[{id:'DIRECT',destination:network.cidr,kind:'direct',interfaceId:id+'-IF',nextHop:'not-applicable'}]}));
 table.routes.push({id:'SNAPSHOT-VIA',destination:b.address+'/32',kind:'via',networkId:network.id,interfaceId:a.id,nextHop:'10.0.254.251'});
 for(const p of r.paths)for(const side of ['forward','reverse']){const l=x.links.find(v=>v.id===p.linkId),destination=ifaces.get(ep.get(side==='forward'?l.targetEndpointId:l.sourceEndpointId)?.interfaceId);if(p[side]?.tableId===table.id&&destination?.address===b.address)p[side].routeId='SNAPSHOT-VIA';}
 f.gatewayBindings.push({id:'SNAP-GATEWAY-A',tableId:table.id,routeId:'SNAPSHOT-VIA',routerInterfaceId:'SNAP-R1-IF',adjacencyId:a.id+'-TO-SNAP-R1'});
 fillPhysical(m);r.physical.faultDomains.push({id:'FAILED-R1',kind:'other',source});for(const p of r.physical.ports)if(p.owner.kind==='router'&&p.owner.id==='SNAP-R1')p.faultDomainIds.push('FAILED-R1');fillIdentities(m,c);
 for(const category of ['network','ha'])m.evidence.push({...copy(m.evidence.find(e=>e.category===category)),id:'POST-'+category.toUpperCase(),source:source+'/'+category,sourceVersion:'capture-run-1',sha256:(category==='network'?'b':'c').repeat(64),collectedAt:'2026-11-12T02:03:00Z'});
 fillCapabilities(m,c);m.replicaMembership=fillMembers(c,m);m.powerConditions=null;
 m.sharedFaultScopes=scope.template(c,m);m.sharedFaultScopes.evidenceIds=['inventory','network','ha'];m.sharedFaultScopes.domains=[{id:'ROUTER-FAIL',kind:'network',identity:{namespace:'synthetic-cmdb',value:'FAILED-R1'},source,coverage:'declared-complete',purposes:['business','replication','management','backup'],physicalDomainIds:['FAILED-R1'],subjects:[]}];m.sharedFaultScopes.scenarios=[{id:'ROUTER-EVENT',label:'Synthetic R1 network-domain interruption',domainIds:['ROUTER-FAIL'],source}];
 m.networkFailureConditions=failure.template(c,m);m.networkFailureConditions.evidenceIds=['inventory','network','ha'];m.networkFailureConditions.cases=[{scenarioId:'ROUTER-EVENT',source,model:'fixed-selection',linkIds:x.links.map(l=>l.id)}];
 const t=api.template(c,m),selections=copy(api.selected(r));selections.hostTables.find(v=>v.id===table.id).routes.find(v=>v.id==='SNAPSHOT-VIA').nextHop='10.0.254.252';Object.assign(selections.gatewayBindings.find(v=>v.id==='SNAP-GATEWAY-A'),{routerInterfaceId:'SNAP-R2-IF',adjacencyId:a.id+'-TO-SNAP-R2'});
 t.snapshots=[{id:'POST-1',scenarioId:'ROUTER-EVENT',eventId:'EVENT-1',runId:'capture-run-1',source,failureAt:'2026-11-12T02:00:00Z',captureStart:'2026-11-12T02:01:00Z',captureEnd:'2026-11-12T02:02:00Z',failureState:'declared-active',evidenceIds:['inventory','POST-NETWORK','POST-HA'],selections,changes:[{section:'hostTables',id:table.id,source},{section:'gatewayBindings',id:'SNAP-GATEWAY-A',source}]}];m.networkRoutingSnapshots=t;
 return {input:t,linkId:link.id,sourceInterface:a,targetInterface:b,tableId:table.id};
}
function regress(v){const s=v.input.snapshots[0],r=v.material.connectivity.routing,old=r.paths.find(p=>p.linkId===v.linkId),table=s.selections.hostTables.find(t=>t.id===old.reverse.tableId),a=v.sourceInterface,b=v.targetInterface;
 table.routes.push({id:'REVERSE-VIA-FAILED',destination:a.address+'/32',kind:'via',networkId:a.networkId,interfaceId:b.id,nextHop:'10.0.254.251'});s.selections.hostPaths.find(p=>p.id===old.id).reverse={tableId:table.id,routeId:'REVERSE-VIA-FAILED'};s.selections.gatewayBindings.push({id:'SNAP-GATEWAY-B',tableId:table.id,routeId:'REVERSE-VIA-FAILED',routerInterfaceId:'SNAP-R1-IF',adjacencyId:b.id+'-TO-SNAP-R1'});
 for(const [section,id]of [['hostTables',table.id],['hostPaths',old.id],['gatewayBindings','SNAP-GATEWAY-B']])s.changes.push({section,id,source:'synthetic://intentional-return-path-regression'});
}
function make(){const v=base();return {...v,...attach(v.context,v.material)};}
module.exports={make,attach,regress};
