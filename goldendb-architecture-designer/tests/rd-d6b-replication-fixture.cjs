// Synthetic declarations: not actual DRSP configuration or vendor support evidence.
const boundary=require('../drsp-boundary.js'),scope=require('../drsp-replication-scope.js'),{make:base}=require('./rd-d6a-drsp-fixture.cjs');
function make(){
 const v=base(),p=v.target.plan,g=p.replicaGroups[0];p.replicaGroups.push({...g,id:'T1-DN-G2'});
 const added=p.components.filter(c=>c.type==='DN').map(c=>({...c,id:'SECOND-'+c.id,group:'T1-DN-G2'}));p.components.push(...added);for(const c of added)v.target.hosts.find(h=>h.id===c.hostId).componentIds.push(c.id);
 const s=scope.template(v.source,v.target);for(const side of ['source','target'])Object.assign(s.catalogs[side],{state:'complete',source:'synthetic://native-object-catalog/'+side});
 s.mappings=[{id:'M1',sourceObjectIds:['source-tenant-1'],targetObjectIds:['target-tenant-1'],rule:'Synthetic one logical tenant redistributed from1group to2groups; no product assertion',consistency:'Synthetic cross-shard transaction reconciliation procedure',confirmation:'Synthetic persisted target checkpoint, no RPO assertion',source:'synthetic://exact-build-mapping'}];
 s.dependencies={state:'complete',source:'synthetic://dependency-inventory',items:[{id:'AUTH',kind:'security',shared:'yes',owner:'Security owner',source:'synthetic://auth-config',failover:'Independent tested target authentication path required',failback:'Restore writer authentication with client draining'}]};
 for(const steps of Object.values(s.procedures))for(const v of Object.values(steps))Object.assign(v,{state:'declared',owner:'Synthetic DBA',source:'synthetic://runbook',method:'Synthetic explicit prerequisite method; not a performed operation'});
 v.replicationScope=s;return v;
}
module.exports={make,boundary,scope};
