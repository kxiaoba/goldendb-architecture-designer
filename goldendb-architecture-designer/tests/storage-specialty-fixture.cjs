'use strict';
const {createHash}=require('node:crypto');
const a=require('../storage-specialty');
const enc=x=>new TextEncoder().encode(typeof x==='string'?x:JSON.stringify(x));
const hash=x=>createHash('sha256').update(x).digest('hex');
const now='2026-12-01T12:00:00Z';
const build='target-fixture';
function plan(mode){
 const p=a.template(mode,'bank','core','site',build);
 Object.assign(p,{projectRef:'TEST',carrier:'physical-fixture',environmentSha256:'f'.repeat(64),topologyRef:'TEST-topology',maxMixedTpRegressionPermille:mode==='v6-vengine-htap'?100:0});
 for(const k of Object.keys(p.bindings))p.bindings[k]={reference:'REF-'+k,sha256:hash(enc(k))};
 for(const x of p.cases){
  x.workloadRef=x.id==='mixed'||x.id==='tp-normal'?'approved-tp':'test-'+x.id; x.minWindowSeconds=30;
  for(const k of Object.keys(x.targets))x.targets[k]=k.startsWith('min')?10:k==='maxTpErrorPermille'?5:200;
 }
 return p;
}
function evidence(f, alter=()=>{}){
 const e=a.evidenceTemplate(f), files=[];
 for(const k of Object.keys(e.references)){e.references[k]=k+'.txt';files.push({name:e.references[k],bytes:enc(k)});}
 for(const x of e.cases){
  const y=a.caseOriginalTemplate(f,x.id);
  Object.assign(x,{runId:'run-'+x.id,start:'2026-12-01T10:00:00Z',end:'2026-12-01T10:01:00Z',validUntil:'2026-12-02T10:00:00Z',fileName:x.id+'.json'});
  for(const k of Object.keys(x.metrics))x.metrics[k]=k==='tpErrorPermille'?0:100;
  alter(x);
  Object.assign(y,{runId:x.runId,start:x.start,end:x.end,metrics:x.metrics,collectorReference:'fixture collector',sourceRunReference:'fixture source'});
  const b=enc(y);x.sha256=hash(b);files.push({name:x.fileName,bytes:b});
 }
 return {e,files};
}
module.exports={a,enc,hash,now,build,plan,evidence};
