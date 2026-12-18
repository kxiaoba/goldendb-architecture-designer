'use strict';
const A=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {a,plan,evidence,enc}=require('./storage-specialty-fixture.cjs');
const root=process.env.GOLDENDB_RUNTIME_ROOT||path.resolve(__dirname,'..');
const capi=require(path.join(root,'htap-capacity-review')),t=require(path.join(root,'htap-telemetry'));
const now=new Date(Math.floor(Date.now()/1000)*1000), time=ms=>new Date(+now+ms).toISOString();
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rd24-'));
const checks=[];async function check(name,fn){try{await fn();checks.push({name,pass:true});}catch(e){console.error(name,e);checks.push({name,pass:false});process.exitCode=1;}}
const write=(p,v)=>fs.writeFileSync(p,typeof v==='string'||v instanceof Uint8Array?v:JSON.stringify(v),{flag:'wx'});
(async()=>{
 const f=await a.freeze(plan('v6-vengine-htap'));
 const d=evidence(f,x=>Object.assign(x,{start:time(-240000),end:time(-180000),validUntil:time(86400000)}));
 const p=capi.template(f),mk=(obj)=>Object.fromEntries(Object.keys(obj).map(k=>[k,{ceiling:100,reserve:20}]));
 const h=mk(p.hosts[0].limits),i=mk(p.io[0].limits),l=mk(p.links[0].limits);
 Object.assign(p,{candidateRef:'CAND-RD24',inventoryRef:'ASSETS-RD24',collection:{methodSha256:f.plan.bindings['approved-method'].sha256,measurementRef:'fixture',intervalSeconds:10},
 hosts:[{id:'h1',site:'dc1',limits:h},{id:'h2',site:'dc1',limits:h},{id:'h3',site:'dc2',limits:h}],
 io:[{id:'pool1',assetRef:'diskpool1',memberHosts:['h1'],limits:i},{id:'pool2',assetRef:'diskpool2',memberHosts:['h2','h3'],limits:i}],
 links:[{id:'link1',assetRef:'shared1',memberHosts:['h1','h2','h3'],limits:l}],
 units:[{id:'tp',role:'TP',scopeRef:'tp'},{id:'ap',role:'AP',scopeRef:'ap'},{id:'sync',role:'SYNC',scopeRef:'sync'}],
 lossRef:'dc1',normalPlacement:{tp:'h1',ap:'h3',sync:'h2'},faultPlacement:{tp:'h3',ap:'h3',sync:'h3'}});
 const c=await capi.freeze(f,p),base=capi.obsTemplate(f,c,d.e);
 const material=(mode,transform=x=>x)=>{
  const rows=t.template(base,mode).trimEnd().split('\n');
  rows[0]+='collector-'+mode;
  for(let j=1;j<=3;j++){const fields=rows[j].split('\t');rows[j]=[fields[0],fields[1],base.rows[mode].placement[fields[1]]].join('\t');}
  const cols=rows[4].split('\t');
  for(let k=0;k<=6;k++)rows.push([time(-240000+k*10000),...cols.slice(1).map((name,j)=>name==='host/h3/cpuMillicores'?10+k:20+j%8)].join('\t'));
  return enc(transform(rows).join('\n')+'\n');
 };
 const raw=Object.fromEntries(t.MODES.map(m=>[m,material(m)]));
 const run=(src=raw,expect,at=now.toISOString())=>t.compile(f,c,d.e,d.files,src,at,expect);
 const replace=(m,fn)=>({...raw,[m]:material(m,fn)});
 const exe=(args)=>spawnSync(process.execPath,[path.join(root,'htap-telemetry-cli.js'),...args],{encoding:'utf8'});
 const src=path.join(tmp,'in');fs.mkdirSync(src);fs.mkdirSync(path.join(src,'d1-originals'));fs.mkdirSync(path.join(src,'telemetry'));
 for(const [n,v] of Object.entries({'d1-freeze':f,'capacity-freeze':c,'d1-index':d.e}))write(path.join(src,n+'.json'),v);
 for(const a of d.files)write(path.join(src,'d1-originals',a.name),a.bytes);
 for(const mode of t.MODES)write(path.join(src,'telemetry',mode+'.tsv'),raw[mode]);
 await check('TSV extrema, same sample window and placement; exact machine/site loss',async()=>{
  const r=await run();A.match(r.report.capacityReport.status,/待独立复核/);
  const mixed=r.observation.rows.mixed;A.equal(mixed.host.h3.cpuMillicores,16);A.equal(mixed.samples,7);A.equal(mixed.maxGapSeconds,10);
  A.equal(r.report.maxima.find(x=>x.mode==='mixed'&&x.asset==='h3'&&x.metric==='cpuMillicores').atUtc,time(-180000));
  A.deepEqual(Object.keys(r.observation.rows['mixed-fault'].host),['h3']);
  A.deepEqual(Object.keys(r.observation.rows['mixed-fault'].io),['pool2']);A(!r.report.canDeploy&&!r.report.authenticated);
 });
 await check('Missing tick inside window; missing whole scene',async()=>{
  await A.rejects(()=>run(replace('mixed',rows=>rows.filter((_,i)=>i!==7))),/间隔/);
  await A.rejects(()=>run({mixed:raw.mixed}),/三类/);
 });
 await check('Wrong time anchor, duplicate/reordered tick and wrong end',async()=>{
  for(const i of [5,7,11])await A.rejects(()=>run(replace('mixed',rows=>{rows[i]=rows[i===5?6:i-1];return rows;})),/严格递增|时窗/);
  await A.rejects(()=>run(replace('mixed',rows=>rows.slice(0,-1))),/末条/);
 });
 await check('Columns, numeric boundary, unknown null and nonfinite',async()=>{
  await A.rejects(()=>run(replace('mixed',rows=>{rows[4]=rows[4].replace('host/h1','host/unknown');return rows;})),/遥测列/);
  for(const x of ['', 'NaN','2.5','1000000000001','-1'])await A.rejects(()=>run(replace('mixed',rows=>{
   const fields=rows[6].split('\t');fields[1]=x;rows[6]=fields.join('\t');return rows;})),/整数/);
 });
 await check('wrong D1 original hash, wrong scenario, wrong postfault placement',async()=>{
  await A.rejects(()=>run(replace('mixed',rows=>{rows[0]=rows[0].replace(base.rows.mixed.d1RunSha256,'f'.repeat(64));return rows;})),/元数据/);
  await A.rejects(()=>run({...raw,mixed:raw['sync-fault']}),/元数据/);
  await A.rejects(()=>run(replace('mixed-fault',rows=>{rows[2]=rows[2].replace('h3','h1');return rows;})),/实际落点/);
 });
 await check('independent recomputation detects hand-edited summary',async()=>{
  const base=(await run()).observation;
  A.deepEqual((await run(raw,base)).observation,base);
  base.rows.mixed.host.h3.cpuMillicores=5;
  await A.rejects(()=>run(raw,base),/重算结果/);
 });
 await check('short resource spike blocks; exact waterline passes',async()=>{
  const set=(val)=>replace('mixed',rows=>{
   const names=rows[4].split('\t'),fields=rows[7].split('\t');fields[names.indexOf('link/link1/reverseMbps')]=String(val);
   rows[7]=fields.join('\t');return rows;
  });
  A.match((await run(set(80))).report.capacityReport.status,/待独立复核/);
  const x=await run(set(81));A.equal(x.report.capacityReport.status,'阻断');
  A.equal(x.report.maxima.find(m=>m.mode==='mixed'&&m.metric==='reverseMbps').atUtc,time(-220000));
 });
 await check('formal D1 prior expiry rejects and fixture cannot deploy',async()=>{
  await A.rejects(()=>run(raw,undefined,time(86401000)),/过期/);
 });
 await check('real CLI template → compile → verify; no overwrite',async()=>{
  for(const [cmd,n] of [['template','template'],['compile','out'],['verify','verified']]){
   const args=[cmd,src,path.join(tmp,n)];if(cmd==='verify')args.push(path.join(tmp,'out','resource-observation.json'));
   const r=exe(args);A.equal(r.status,0,r.stderr);
  }
  const x=fs.readFileSync(path.join(tmp,'verified','resource-observation.json'));A.deepEqual(x,fs.readFileSync(path.join(tmp,'out','resource-observation.json')));
  A.equal(exe(['compile',src,path.join(tmp,'out')]).status,1);
  A(fs.readFileSync(path.join(tmp,'template','mixed.tsv'),'utf8').includes('host/h1/cpuMillicores'));
 });
 await check('Symlink file and alien file rejected before result',async()=>{
  const victim=path.join(src,'telemetry','mixed.tsv'),dest=path.join(tmp,'elsewhere.tsv');
  fs.renameSync(victim,dest);fs.symlinkSync(dest,victim);
  const x=exe(['compile',src,path.join(tmp,'no-symlink')]);A.equal(x.status,1);A(!fs.existsSync(path.join(tmp,'no-symlink')));
  fs.unlinkSync(victim);fs.renameSync(dest,victim);
  write(path.join(src,'telemetry','extra.tsv'),'fixture not selected');
  A.equal(exe(['compile',src,path.join(tmp,'no-extra')]).status,1);
 });
 const out=process.env.REMEDIATION_TEST_OUTPUT;
 if(out)fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(checks,null,2)+'\n');
 console.log(checks.filter(x=>x.pass).length+'/'+checks.length+' structured HTAP telemetry checks');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
