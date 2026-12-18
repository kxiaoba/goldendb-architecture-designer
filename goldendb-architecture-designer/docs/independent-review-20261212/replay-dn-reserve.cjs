'use strict';
// Replay the fixed page in Node. This checks script wiring and file contents, not browser layout or real downloads.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const [root,samples,outputDir]=process.argv.slice(2);
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const page=read('fixed-constraints.html'),scripts=[...page.matchAll(/<script src="\.\/([^"]+)"/g)].map(m=>m[1]);
const fields=new Map();
let blob;
function get(id){
 if(fields.has(id))return fields.get(id);
 const el={value:'',dataset:{},files:[],children:[],addEventListener(){},focus(){},setAttribute(){},removeAttribute(){},
  click(){this.onclick?.();},replaceChildren(){},querySelector:get,querySelectorAll:()=>[],
  set innerHTML(v){
   this.body=v;
   if(id==='tenants'){
    this.children=[...v.matchAll(/<tr>(.*?)<\/tr>/g)].map(row=>({
     querySelectorAll:()=>[...row[1].matchAll(/data-key="([^"]+)"[^>]*?value="([^"]*)"/g)].map(m=>({dataset:{key:m[1]},value:m[2]}))
    }));
   }
  },get innerHTML(){return this.body;}
 };
 fields.set(id,el);return el;
}
const document={querySelector:get,createElement:get,getElementById:id=>{
 assert(page.includes('id="'+id+'"'),'missing control '+id);return get(id);
}};
const box=vm.createContext({document,console,crypto:require('node:crypto').webcrypto,TextDecoder,TextEncoder,Uint8Array,Blob,
 setTimeout(){},URL:{createObjectURL(value){blob=value;return 'blob:synthetic';}}});
for(const name of scripts)vm.runInContext(read(name),box,{filename:name});
async function output(id){
 blob=null;
 const button=get(id);assert(!button.disabled,id+' disabled');
 await button.onclick();assert(blob,'no output for '+id);
 return blob.text();
}
function file(name){return new Blob([fs.readFileSync(path.join(samples,name))]);}
async function run(){
 assert.equal(get('tenants').children.length,3);
 const defaults=JSON.parse(await output('downloadJson'));assert.equal(defaults.dnReserve.gaps,42);
 get('loadReservePreset').click();assert.equal(get('tenants').children.length,4);
 assert(get('downloadJson').disabled);get('fixedPlanningBuild').value='6.1.4-P2';
 const report={scripts:scripts.length,counts:[],browser:false};
 for(const n of [34,36,38]){
  get('serverCount').value=String(n);get('run').click();
  const d=JSON.parse(await output('downloadJson'));
  assert.equal(d.audit.passed,n!==34);
  if(n===34)assert.equal(d.dnReserve,null);
  else assert.deepEqual([d.dnReserve.gaps,d.dnReserve.pending],n===36?[8,0]:[0,8]);
  report.counts.push([n,d.audit.passed,d.dnReserve?.decision??null]);
 }
 const input=get('[data-file]');input.files=[file('material.json')];await input.onchange({target:input});
 const blank=JSON.parse(await output('downloadReserve'));assert.equal(blank.hosts.length,2);
 for(const [name,gaps] of [['qualified',0],['invalid',4]]){
  get('reserveFile').files=[file(name+'.json')];await get('reserveFile').onchange();
  const d=JSON.parse(await output('downloadJson')),v=d.dnReserve;
  assert(v.bound&&!v.canDeploy);assert.equal(v.gaps,gaps);assert.equal(v.powerCases[0].rows[0].gap,4);
  const html=await output('downloadReport');
  assert(html.includes(get('dnReserveResult').innerHTML));assert.equal((html.match(/data-reserve-loss=/g)||[]).length,8);
  assert.deepEqual(JSON.parse(await output('exportClusterPackage')).plan.snapshot,blank.inventory.configuration);
  if(name==='qualified')assert.deepEqual(v,JSON.parse(await file('diagnostic.json').text()).dnReserve);
  if(outputDir){
   fs.writeFileSync(path.join(outputDir,name+'.html'),html,{flag:'wx'});
   fs.writeFileSync(path.join(outputDir,name+'-diagnostic.json'),JSON.stringify(d,null,2),{flag:'wx'});
  }
  report[name]={gaps,pending:v.pending,powerGap:v.powerCases[0].rows[0].gap,canDeploy:v.canDeploy};
 }
 get('[data-clear]').click();assert.equal(JSON.parse(await output('downloadJson')).dnReserve.pending,8);
 get('reset').click();assert.equal(get('tenants').children.length,3);assert.equal(JSON.parse(await output('downloadJson')).dnReserve.gaps,42);
 report.reset=true;console.log(JSON.stringify(report));
}
run().catch(error=>{console.error(error);process.exitCode=1;});
