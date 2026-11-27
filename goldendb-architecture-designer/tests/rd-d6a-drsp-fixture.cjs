// Synthetic independent inventories only; no DRSP support/capacity certification.
const api=require('../drsp-boundary.js'),{make:base}=require('./rd-d2-membership-fixture.cjs');
function pack(side){const v=base();v.material.topology.hosts.forEach(h=>h.physicalId=side+'-PHYSICAL-'+h.id);return api.createPackage(v.context,v.context.hostZones.map(h=>({id:h.id,spec:{model:'SYNTHETIC-'+side,cores:64,memoryGb:128,diskTb:20}})),v.material,{status:'未评估',errorCount:0,unknownCount:1},{packageId:side+'-PACKAGE',exportedAt:'2026-10-01T02:00:00Z'});}
function make(){return {...api.template(),source:pack('PROD'),target:pack('DR')};}
module.exports={pack,make};
