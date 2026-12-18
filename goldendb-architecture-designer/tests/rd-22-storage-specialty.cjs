'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {a,enc,now,build,plan,evidence}=require('./storage-specialty-fixture.cjs');
(async()=>{
 for(const solution of Object.keys(a.paths)){
  for(const sector of Object.keys(a.industry))for(const p of ['core','peripheral']){
   const c=a.concept(solution,sector,p,'city');assert.equal(c.canDeploy,false);assert.equal(c.canSize,false);assert(c.scenario.length);
  }
  const f=await a.freeze(plan(solution));
  const {e,files}=evidence(f);
  const r=await a.evaluate(f,e,files,now);assert.match(r.status,/待专项独立复核/,JSON.stringify(r.issues));assert.equal(r.canSize,false);
 }
 const f=await a.freeze(plan('v6-vengine-htap')), x=evidence(f);
 let z=evidence(f,y=>{if(y.id==='mixed')y.metrics.tpP99Ms=120;});
 assert.match((await a.evaluate(f,z.e,z.files,now)).issues[0].message,/相对/);
 z=evidence(f,y=>{if(y.id==='sync-fault')y.metrics.backlogMiB=201;});
 assert.equal((await a.evaluate(f,z.e,z.files,now)).status,'阻断');
 z=evidence(f,y=>{if(y.id==='mixed')y.metrics.freshnessSeconds=null;});
 assert.equal((await a.evaluate(f,z.e,z.files,now)).status,'待核验');
 z=evidence(f,y=>{if(y.id==='mixed-fault')y.fault='city';});
 assert.equal((await a.evaluate(f,z.e,z.files,now)).status,'阻断');
 z=evidence(f,y=>{if(y.id==='tp-normal')y.metrics.tpP99Ms=0;});
 assert.match((await a.evaluate(f,z.e,z.files,now)).issues[0].message,/零毫秒/);
 assert.equal((await a.evaluate(f,x.e,x.files,'2026-12-03T00:00:00Z')).status,'待核验');
 assert.equal((await a.evaluate(f,x.e,x.files.slice(1),now)).status,'待核验');
 const altered=structuredClone(x.e);altered.cases[3].metrics.backlogMiB=1;
 assert.match((await a.evaluate(f,altered,x.files,now)).issues[0].message,/原件和索引/);
 const same=structuredClone(x.e);same.cases[1].sha256=same.cases[0].sha256;
 assert.match((await a.evaluate(f,same,x.files,now)).issues[0].message,/复用/);
 const p=plan('v6-vengine-htap');p.build='other';
 assert.equal((await a.evaluate(await a.freeze(p),x.e,x.files,now)).status,'阻断');
 p.build=build;p.cases.find(y=>y.id==='mixed').workloadRef='changed';
 await assert.rejects(()=>a.freeze(p),/同一 TP/);
 assert.throws(()=>a.read(enc('{"x":1,"x":2}')),/重复/);
 const html=fs.readFileSync('storage-specialty.html','utf8'), map=new Map([...html.matchAll(/id="([^"]+)"/g)].map(x=>[x[1],{value:'',files:[],textContent:'',children:[],hidden:false,replaceChildren(...v){this.children=v},append(v){this.children.push(v)},click(){}}]));
 class Option{constructor(label,value){Object.assign(this,{label,value})}}
 let obj,last=null;
 const dom={Option,Uint8Array,TextEncoder,Blob,setTimeout(){},URL:{createObjectURL(x){obj=x;return 'blob:test'},revokeObjectURL(){}},
  GoldenDBStorageSpecialty:{...a,evaluate:(f,i,m)=>a.evaluate(f,i,m,now)},
  document:{getElementById:id=>map.get(id),createElement:()=>({children:[],append(x){this.children.push(x)},click(){last=this.download}})}};
 const el=k=>map.get(k), file=(name,bytes)=>({name,size:bytes.length,arrayBuffer:async()=>bytes.buffer});
 el('specialPriority').value='core';
 vm.runInNewContext(fs.readFileSync('storage-specialty-ui.js','utf8'),dom);
 el('specialSolution').value='v6-vengine-htap';el('specialFault').value='site';el('specialSolution').oninput();
 assert.match(el('specialCandidate').textContent,/HTAP/);
 el('specialPlanDownload').onclick();assert.match(last,/专项标准/);
 assert.equal(JSON.parse(await obj.text()).build,null);
 el('specialPlanFile').files=[file('plan.json',enc(f.plan))];await el('specialPlanFile').onchange();
 assert.equal(el('specialEvidenceDownload').disabled,false);
 el('specialEvidenceFile').files=[file('index.json',enc(x.e))];el('specialEvidenceFile').onchange();
 el('specialOriginalFiles').files=x.files.map(y=>file(y.name,y.bytes));el('specialOriginalFiles').onchange();
 await el('specialCheck').onclick();
 assert.match(el('specialReviewStatus').textContent,/待专项独立复核/);
 assert(el('specialMetricRows').children.length>5);
 el('specialBuild').value='change';el('specialBuild').oninput();
 assert(el('specialReviewPane').hidden&&el('specialReportDownload').disabled);
 console.log('PASS four paths × eight industry/priority combinations, evidence binding, HTAP absolute/relative gates, and in-memory UI');
})().catch(e=>{console.error(e);process.exitCode=1});
