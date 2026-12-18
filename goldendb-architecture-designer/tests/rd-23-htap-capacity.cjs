'use strict';
const A=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.env.GOLDENDB_RUNTIME_ROOT||path.resolve(__dirname,'..');
const b=require(path.join(root,'htap-capacity-review'));
const {a,enc,hash,now,plan,evidence}=require('./storage-specialty-fixture.cjs');
const checks=[];
async function test(name,f){try{await f();checks.push({name,pass:true});}catch(e){checks.push({name,pass:false});console.error(name,e);process.exitCode=1;}}
function candidate(f){
 const p=b.template(f), budgets=t=>Object.fromEntries(Object.keys(t).map(k=>[k,{ceiling:100,reserve:20}]));
 const host=(id,site)=>({id,site,limits:budgets(p.hosts[0].limits)});
 const asset=(id,memberHosts,key)=>({id,assetRef:'asset-'+id,memberHosts,limits:budgets(p[key][0].limits)});
 return Object.assign(p,{candidateRef:'CAND-012',inventoryRef:'INV-012',collection:{methodSha256:f.plan.bindings['approved-method'].sha256,
 measurementRef:'approved fixed 10 sec sampling',intervalSeconds:10},hosts:[host('h1','dc1'),host('h2','dc1'),host('h3','dc2')],
 io:[asset('disk1',['h1'],'io'),asset('disk3',['h2','h3'],'io')],links:[asset('shared-port',['h1','h2','h3'],'links')],
 units:[{id:'tp-unit',role:'TP',scopeRef:'TP active service'},{id:'ap-unit',role:'AP',scopeRef:'AP service'},{id:'sync-unit',role:'SYNC',scopeRef:'sync service'}],
 lossRef:f.plan.fault==='host'?'h1':'dc1',normalPlacement:{'tp-unit':'h1','ap-unit':'h3','sync-unit':'h3'},
 faultPlacement:{'tp-unit':f.plan.fault==='host'?'h2':'h3','ap-unit':'h3','sync-unit':'h3'}});
}
const raw=['mixed','sync-fault','mixed-fault'].map(k=>({name:k+'.fixture.csv',bytes:enc('Synthetic collector '+k)}));
const obs=(f,c,e)=>{
 const o=b.obsTemplate(f,c,e);
 for(const [k,v] of Object.entries(o.rows)){
  const source=raw.find(x=>x.name.startsWith(k+'.'));
  Object.assign(v,{sourceRef:'collector-'+k,sourceFile:source.name,sourceSha256:hash(source.bytes),samples:7,maxGapSeconds:10});
  for(const kind of ['host','io','link'])for(const x of Object.values(v[kind]))for(const key of Object.keys(x))x[key]=80;
 }
 return o;
};
(async()=>{
 const f=await a.freeze(plan('v6-vengine-htap')), orig=evidence(f), p=candidate(f), c=await b.freeze(f,p), o=obs(f,c,orig.e);
 const run=(o2=o,c2=c,e2=orig.e,s=orig.files,t=now,x=raw)=>b.evaluate(f,c2,e2,s,o2,x,t);
 const change=async(fn,status,message)=>{const x=structuredClone(o);fn(x);const r=await run(x);A.equal(r.status,status);if(message)A(r.issues.some(i=>message.test(i.message)),JSON.stringify(r.issues));return r;};
 const block='阻断',pending='待核验';
 await test('site including all failed hosts, exact 80 even at cap',async()=>{
  const r=await run();A.match(r.status,/待独立复核/);A(!r.canSize&&!r.canDeploy&&!r.authenticated);
  A(r.resources.every(x=>x.pass&&x.budget===80&&x.margin===0));A.equal(r.observationSha256.length,64);
  A.deepEqual(Object.keys(o.rows['mixed-fault'].host),['h3']);A.deepEqual(Object.keys(o.rows['mixed-fault'].io),['disk3']);
  A.equal(r.placements.find(x=>x.mode==='mixed-fault').placement['tp-unit'],'h3');
 });
 await test('single host separately retains same-site surviving h2',async()=>{
  const x=plan('v6-vengine-htap');x.fault='host';const fh=await a.freeze(x);
  const z=evidence(fh),ch=await b.freeze(fh,candidate(fh)),oh=obs(fh,ch,z.e);
  A.deepEqual(Object.keys(oh.rows['mixed-fault'].host),['h2','h3']);
  A.match((await b.evaluate(fh,ch,z.e,z.files,oh,raw,now)).status,/待独立复核/);
 });
 await test('commingled EBASE or unsupported fault cannot enter',async()=>{
  const a1=plan('v6-vengine-htap');a1.fault='rack';
  for(const x of [plan('ebase-ap'),a1])A(!b.applicable(await a.freeze(x)));
 });
 await test('moving to failed host, omission and non-triggering placement rejected',async()=>{
  for(const fn of [v=>v.faultPlacement['tp-unit']='h2',v=>delete v.faultPlacement['sync-unit'],
   v=>v.normalPlacement['tp-unit']='h3',v=>v.units[1].role='TP']){
    const x=structuredClone(p);fn(x);await A.rejects(()=>b.freeze(f,x));
  }
 });
 await test('exact same run, build, original hash and fault object required',async()=>{
  for(const fn of [x=>x.capacitySha256='a'.repeat(64),x=>x.build='another',x=>x.rows.mixed.runId='run-ap-normal',
   x=>x.rows.mixed.d1RunSha256='a'.repeat(64),x=>x.rows.mixed.start='2026-12-01T10:00:01Z',
   x=>x.rows['mixed-fault'].lostObject='dc2',x=>x.rows.mixed.placement['tp-unit']='h3'])await change(fn,block);
 });
 await test('tampering with budget after freeze / missing references cannot advance',async()=>{
  const x=structuredClone(c);x.plan.hosts[0].limits.cpuMillicores.ceiling=200;
  A.equal((await run(o,x)).status,block);
  const v=structuredClone(p);v.collection.methodSha256='f'.repeat(64);await A.rejects(()=>b.freeze(f,v));
  const d=structuredClone(p);d.hosts[0].limits.memoryMiB.reserve=100;await A.rejects(()=>b.freeze(f,d),/预留/);
  const dup=structuredClone(p);dup.io[0].assetRef=dup.io[1].assetRef;await A.rejects(()=>b.freeze(f,dup),/重复/);
 });
 await test('missing is not zero; failure data, shared pools and per-host pressures separated',async()=>{
  await change(x=>x.rows.mixed.host.h1.cpuMillicores=null,pending,/缺实测/);
  await change(x=>x.rows['mixed-fault']=null,pending);
  await change(x=>delete x.rows.mixed.link['shared-port'],block,/逐一覆盖/);
  await change(x=>x.rows.mixed.io.disk3.occupiedMiB=81,block,/存储池合计/);
  await change(x=>x.rows.mixed.link['shared-port'].reverseMbps=81,block,/反向/);
  await change(x=>x.rows['sync-fault'].io.disk3.writeIops=81,block,/写 IOPS/);
  await change(x=>x.rows['mixed-fault'].host.h3.spillMiB=81,block,/临时盘/);
  await change(x=>x.rows.mixed.host.h1.memoryMiB=80.1,block,/整数/);
  await change(x=>x.rows.mixed.host.h1.cpuMillicores=0,'声明候选符合本轮水位，待独立复核');
 });
 await test('coverage, reference reuse, replacement, expiry, missing originals',async()=>{
  await change(x=>x.rows.mixed.samples=6,pending,/覆盖不足/);
  await change(x=>x.rows.mixed.maxGapSeconds=11,pending,/覆盖不足/);
  await change(x=>x.rows['sync-fault'].sourceRef=x.rows.mixed.sourceRef,block,/复用/);
  A.equal((await run(o,c,orig.e,orig.files,'2026-12-03T00:00:00Z')).status,pending);
  A.equal((await run(o,c,orig.e,orig.files.slice(1))).status,pending);
  A.equal((await run(o,c,orig.e,orig.files,now,raw.slice(1))).status,pending);
  const changed=[{...raw[0],bytes:enc('changed bytes')},...raw.slice(1)];
  A.equal((await run(o,c,orig.e,orig.files,now,changed)).status,block);
  const y=evidence(f,v=>{if(v.id==='mixed')v.metrics.tpP99Ms=120;});
  A.equal((await run(o,c,y.e,y.files)).status,block);
  A.throws(()=>b.read(enc('{"cpuMillicores":1,"cpuMillicores":2}')),/重复/);
 });
 await test('D1 → HTAP panel → plan → evidence → report → invalidation (in-memory DOM)',async()=>{
  const html=fs.readFileSync(path.join(root,'storage-specialty.html'),'utf8');
  const map=new Map([...html.matchAll(/id="([^"]+)"/g)].map(x=>[x[1],{value:'',files:[],textContent:'',children:[],hidden:false,replaceChildren(...v){this.children=v;}}]));
  let blob,last,clock=now;
  class Option{constructor(label,value){Object.assign(this,{label,value});}}
  class TestDate extends Date{constructor(...args){super(...(args.length?args:[clock]));}}
  const globals={Date:TestDate,Option,Uint8Array,TextEncoder,Blob,setTimeout(){},
   URL:{createObjectURL(x){blob=x;return 'blob:test';},revokeObjectURL(){}},
   GoldenDBStorageSpecialty:{...a,evaluate:(f,i,m)=>a.evaluate(f,i,m,clock)},GoldenDBHtapCapacityReview:b,
   document:{getElementById:k=>map.get(k),createElement:()=>({children:[],append(x){this.children.push(x);},click(){last=this.download;}})}};
  const get=k=>map.get(k),file=(name,bytes)=>({name,size:bytes.length,arrayBuffer:async()=>bytes.buffer});
  get('specialPriority').value='core';
  for(const file of ['htap-capacity-review-ui.js','storage-specialty-ui.js'])vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),globals);
  A(get('htapCapacityPanel').hidden);
  get('specialSolution').value='v6-vengine-htap';get('specialFault').value='site';get('specialSolution').oninput();
  get('specialPlanFile').files=[file('plan.json',enc(f.plan))];await get('specialPlanFile').onchange();
  A(!get('htapCapacityPanel').hidden);get('htapCapacityPlanTemplate').onclick();A.match(last,/候选登记/);
  get('htapCapacityPlan').files=[file('capplan.json',enc(p))];await get('htapCapacityPlan').onchange();
  get('htapCapacityFreeze').onclick();A.deepEqual(JSON.parse(await blob.text()),c);
  get('htapCapacityPlan').files=[file('saved-freeze.json',enc(c))];await get('htapCapacityPlan').onchange();
  get('htapCapacityEvidenceTemplate').onclick();A.equal(JSON.parse(await blob.text()).rows.mixed.runId,null);
  A(get('htapCapacityRun').disabled);
  get('specialEvidenceFile').files=[file('index.json',enc(orig.e))];get('specialEvidenceFile').onchange();
  get('specialOriginalFiles').files=orig.files.map(y=>file(y.name,y.bytes));get('specialOriginalFiles').onchange();
  await get('specialCheck').onclick();
  get('htapCapacityEvidenceTemplate').onclick();A.equal(JSON.parse(await blob.text()).rows.mixed.runId,'run-mixed');
  get('htapCapacityEvidence').files=[file('observation.json',enc(o))];get('htapCapacityEvidence').onchange();
  get('htapCapacitySources').files=raw.map(y=>file(y.name,y.bytes));get('htapCapacitySources').onchange();
  await get('htapCapacityRun').onclick();A.match(get('htapCapacityResult').textContent,/待独立复核/);
  A.equal(get('htapCapacityRows').children.length,(await run()).resources.length);
  await get('htapCapacityReport').onclick();A.match(last,/复核/);A.equal(JSON.parse(await blob.text()).canDeploy,false);
  clock='2026-12-03T00:00:00Z';await get('htapCapacityReport').onclick();A.equal(JSON.parse(await blob.text()).status,pending);
  get('specialBuild').value='changed';get('specialBuild').oninput();
  A(get('htapCapacityPanel').hidden&&get('htapCapacityReport').disabled);
 });
 const out=process.env.REMEDIATION_TEST_OUTPUT;
 if(out){
  for(const [name,x] of Object.entries({'d1-plan':f.plan,'d1-index':orig.e,'capacity-plan':p,'capacity-observation':o,'capacity-report':await run(),results:checks}))
   fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(x,null,2)+'\n');
  for(const x of [...orig.files,...raw])fs.writeFileSync(path.join(out,x.name),x.bytes);
 }
 console.log(checks.filter(x=>x.pass).length+'/'+checks.length+' tests: HTAP capacity, scope, shared assets and D1 workflow');
})().catch(e=>{console.error(e);process.exitCode=1;});
