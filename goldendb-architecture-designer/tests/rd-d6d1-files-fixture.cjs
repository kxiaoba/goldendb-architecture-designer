// All categories deliberately refer to the same synthetic3bytes. Not seven actual proof documents.
const {make:base}=require('./rd-d6c-linkage-fixture.cjs'),api=require('../drsp-evidence-files.js');
const ABC='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
async function make(all=true){const w=base();w.evidenceLinkage.evidence.forEach(e=>e.sha256=ABC);if(all){let bundle=null;for(const e of w.evidenceLinkage.evidence)bundle=await api.attach(bundle,w.evidenceLinkage,e.id,e.id+'.bin',new TextEncoder().encode('abc'));w.rawEvidence=bundle;}return w;}
module.exports={make,api,ABC};
