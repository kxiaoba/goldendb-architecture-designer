// Project JSON samples only. Not GoldenDB native output or vendor-supported parser fixtures.
const {make:base}=require('./rd-d6c-linkage-fixture.cjs'),files=require('../drsp-evidence-files.js'),api=require('../drsp-content-mapping.js'),{createHash}=require('node:crypto');
const TEXT='{"run":"SYNTHETIC-DRSP-RUN","build":"SYNTHETIC-DRSP-build-1","pos":"native-position-17","cpu":4,"memory":8,"groups":["T1-DN-G2","T1-DN-G1"],"stamp":"2026-10-01T01:00:00.000Z"}';
async function make(raw=TEXT){const w=base(),bytes=Buffer.from(raw),sha=createHash('sha256').update(bytes).digest('hex');w.evidenceLinkage.evidence.forEach(e=>e.sha256=sha);let b=null;for(const e of w.evidenceLinkage.evidence)b=await files.attach(b,w.evidenceLinkage,e.id,e.id+'.json',bytes);w.rawEvidence=b;const m=await api.template(w.evidenceLinkage);m.rows=[
 {id:'RUN',factId:JSON.stringify(['environment','runId']),pointer:'/run',sourceUnit:'text'},
 {id:'BUILD',factId:JSON.stringify(['build','drsp']),pointer:'/build',sourceUnit:'text'},
 {id:'POSITION',factId:JSON.stringify(['stream','source-to-target-metadata','sourcePosition']),pointer:'/pos',sourceUnit:'opaque'},
 {id:'CPU',factId:JSON.stringify(['process','source-P','cpuPhysicalCores']),pointer:'/cpu',sourceUnit:'physicalCores'},
 {id:'MEMORY',factId:JSON.stringify(['process','source-P','memoryGiB']),pointer:'/memory',sourceUnit:'GiB'},
 {id:'GROUPS',factId:JSON.stringify(['catalog','target','target-tenant-1','groupIds']),pointer:'/groups',sourceUnit:'ids'},
 {id:'TIME',factId:JSON.stringify(['environment','start']),pointer:'/stamp',sourceUnit:'UTC'}
 ].map(r=>({...r,evidenceId:'ha',sourceSha256:sha}));w.contentMapping=m;return w;}
module.exports={make,api,TEXT};
