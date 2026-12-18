'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {execFileSync}=require('node:child_process');
const project=path.resolve(__dirname,'..'), runtime=process.env.GOLDENDB_RELEASE_DIR||project;
const delivery=require(path.join(runtime,'project-delivery.js')), zip=require(path.join(runtime,'project-delivery-zip.js'));
const external=process.env.GOLDENDB_WORKBOOK_FIXTURE;
const fixture=external||fs.mkdtempSync(path.join(os.tmpdir(),'goldendb-rd27-'));
(async()=>{
 if(!external)execFileSync(process.execPath,['tests/rd-21-frozen-delivery.cjs'],{cwd:project,env:{...process.env,REMEDIATION_TEST_OUTPUT:fixture}});
 const name=external?'chrome-synthetic-same-freeze-draft.zip':'synthetic-project.zip';
 const raw=fs.readFileSync(path.join(fixture,name)),ct=zip.read(raw),at=delivery.baselineTemplate('current');
 const checked=await delivery.inspect(raw,{now:'2026-12-01T13:00:00.000Z'});
 Object.assign(at,{approvedOrder:checked.manifest.changeId,packageChangeId:checked.manifest.changeId,freezeSha256:checked.manifest.freezeSha256,
  manifestSha256:checked.manifestSha256});
 assert.equal(checked.canDeploy,false);
 for(const role of ['full','concise']){
  const bytes=ct.get(delivery.types[role]);
  const r=await delivery.compareWorkbook(checked,bytes);
  assert.equal(r.classification,'exact-member');assert.equal(r.role,role);assert.equal(r.canDeploy,false);
  assert.equal(r.authenticated,false);assert.equal(r.freezeSha256,checked.manifest.freezeSha256);
  const changed=Uint8Array.from(bytes);changed[0]^=1;
  assert.equal((await delivery.compareWorkbook(checked,changed)).classification,'unbound');
 }
 const fake=structuredClone(checked);
 await assert.rejects(()=>delivery.compareWorkbook(fake,ct.get(delivery.types.full)),/先检查/);
 const declared=checked.manifest.entries.find(row=>row.role==='full');
 declared.sha256='0'.repeat(64);declared.role='concise';
 assert.equal((await delivery.compareWorkbook(checked,ct.get(delivery.types.full))).role,'full');
 await assert.rejects(()=>delivery.compareWorkbook(checked,new Uint8Array(0)),/为空/);
 const again=await delivery.inspect(raw,{baseline:at,purpose:'current',now:'2026-12-01T13:00:00.000Z'});
 assert.equal(again.baselineMatched,true);assert.equal(again.canDeploy,false);
 if(process.env.GOLDENDB_OFFICE_ROUNDTRIP)for(const role of ['full','concise']){
  const f=path.join(process.env.GOLDENDB_OFFICE_ROUNDTRIP,'SYNTHETIC-planning-'+role+'.xlsx');
  const result=await delivery.compareWorkbook(again,fs.readFileSync(f));
  assert.equal(result.classification,'unbound');assert.equal(result.role,null);
  console.log('PASS real LibreOffice Save As copy unbound:',role);
 }
 const controls=new Map(), item=id=>{
  if(!controls.has(id))controls.set(id,{value:'',files:[],textContent:'',append(){},replaceChildren(){}});
  return controls.get(id);
 };
 const vm=require('node:vm');
 const toBytes=v=>v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength);
 const pack=item('deliveryReviewFile'),purpose=item('deliveryReviewPurpose'),button=item('checkFrozenDelivery');
 const file=item('deliveryReviewWorkbook'),status=item('deliveryReviewWorkbookStatus');
 purpose.value='history';pack.files=[{size:raw.length,arrayBuffer:async()=>toBytes(raw)}];
 vm.runInNewContext(fs.readFileSync(path.join(runtime,'project-delivery-readonly-ui.js'),'utf8'),{
  Uint8Array,TextEncoder,GoldenDBProjectDelivery:{...delivery,inspect:(data,opts)=>delivery.inspect(data,{...opts,now:'2026-12-01T13:00:00.000Z'})},
  GoldenDBProjectReleaseReview:require(path.join(runtime,'project-release-review.js')),document:{getElementById:item,createElement:()=>({append(){}})}
 });
 assert(file.disabled);await button.onclick();assert(!file.disabled);
 let resolve;const full=ct.get(delivery.types.full),concise=ct.get(delivery.types.concise);
 file.files=[{name:'slow.xlsx',size:full.length,arrayBuffer:()=>new Promise(r=>{resolve=r;})}];
 const stale=file.onchange();
 file.files=[{name:'second.xlsx',size:concise.length,arrayBuffer:async()=>toBytes(concise)}];
 await file.onchange();assert.match(status.textContent,/精简/);
 resolve(toBytes(full));await stale;assert.match(status.textContent,/精简/);
 file.files=[{name:'slow-again.xlsx',size:full.length,arrayBuffer:()=>new Promise(r=>{resolve=r;})}];
 const onReset=file.onchange();purpose.value='current';purpose.onchange();
 resolve(toBytes(full));await onReset;
 assert(file.disabled);assert.equal(status.textContent,'');
 console.log('PASS async replacement and purpose reset hide stale workbook results');
 console.log('PASS historical package, exact roles, same-size edits, detached/fake contexts, package-approval invariance');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(!external)fs.rmSync(fixture,{recursive:true,force:true});});
