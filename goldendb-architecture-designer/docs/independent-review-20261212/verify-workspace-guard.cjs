'use strict';
// Offline event regression. No layout engine, native dialogs or download manager.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {resolveObjectURL}=require('node:buffer');
const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');
const base=path.resolve(process.argv[2]||'.');
const read=name=>fs.readFileSync(path.join(base,name),'utf8');
function openDocument(expert){
 const entry=expert?'index.html':'wizard.html';
 const dom=new JSDOM(read(entry),{url:pathToFileURL(path.join(base,entry)).href+(expert?'?view=expert':''),
   runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,doc=w.document,errors=[];
 const run=(code,filename)=>vm.runInContext(code,dom.getInternalVMContext(),{filename});
 Object.assign(w,{TextEncoder,TextDecoder,Uint8Array,Blob,structuredClone,confirm:()=>true,alert:s=>errors.push(s),scrollTo(){}});
 Object.defineProperty(w,'crypto',{value:crypto});
 w.HTMLElement.prototype.scrollIntoView=function(options){this.scrollBlock=options?.block;};
 w.addEventListener('error',e=>errors.push(e.message));
 w.URL.createObjectURL=URL.createObjectURL;w.URL.revokeObjectURL=URL.revokeObjectURL;
 doc.addEventListener('click',e=>{if(e.target.closest('a[download]'))e.preventDefault();},true);
 if(expert)run(doc.querySelector('head script').textContent,entry);
 const root=expert?doc.getElementById('expertRuntime').content:doc;
 for(const script of root.querySelectorAll('script[src]')){
  const name=script.getAttribute('src');run(read(name),name);
 }
 const get=id=>doc.getElementById(id);
 const warns=()=>!w.dispatchEvent(new w.Event('beforeunload',{cancelable:true}));
 const set=(id,value,type='input')=>{
  get(id).value=value;get(id).dispatchEvent(new w.Event(type,{bubbles:true}));
 };
 return {w,doc,get,warns,set,close(){w.close();assert.deepEqual(errors,[]);}};
}
async function quick(){
 const {w,doc,get,warns,set,close}=openDocument(false);
 try{
  const click=id=>get(id).click();
  const focus=id=>{assert.equal(doc.activeElement.id,id);assert.equal(get(id).scrollBlock,'center');};
  const survey=w.GoldenDBBusinessIntake.template();
  survey.project={id:'R31',name:'合成项目'};
  survey.tenants=['A','B'].map((tenantId,i)=>{
   const t=structuredClone(survey.tenants[0]);
   Object.assign(t,{tenantId,name:'业务'+tenantId,shape:'distributed'});
   Object.assign(t.capacity,{unit:i?'TiB':'TB',basis:'planned',plannedYears:2,plannedTotal:4,source:'synthetic'});
   Object.assign(t.online,{basis:'current',tps:300,qps:5000,source:'synthetic'});
   t.batch.state='none';return t;
  });
  assert(!warns());set('dataTb','1.1');assert(warns());
  click('saveDraft');
  const link=get('draftRetry').href,stamp=get('projectStamp').textContent;
  const draft=await resolveObjectURL(link).text();
  assert.equal(JSON.parse(draft).inputs.dataTb,1.1);
  click('draftConfirm');assert(!warns());
  set('importText','{"a":1,"a":2}');click('importJson');
  focus('importText');assert(get('filePanel').open&&get('textPanel').open);
  assert.match(get('fileStatus').textContent,/重复键/);
  click('clearImportText');assert(!warns());
  const text=JSON.stringify(survey);
  set('importText',text);click('importJson');focus('intakeTenant');
  set('intakeTenant','1','change');focus('unitTitle');
  assert(!get('unitReview').hidden&&get('clearImportText').disabled);
  click('clearImportText');assert.equal(get('importText').value,text);assert(warns()&&warns());
  click('cancelImport');assert.equal(get('draftRetry').href,link);
  assert.equal(get('projectStamp').textContent,stamp);assert.equal(get('importText').value,text);
  click('importJson');set('intakeTenant','1','change');click('confirmUnit');
  assert.equal(get('projectId').value,'R31');assert(!warns());
  assert.equal(get('importText').value,'');assert(!resolveObjectURL(link));
  const tb=Number(get('dataTb').value);assert.equal(tb,4.398046511104);
  set('importText',draft);click('importJson');
  assert.equal(get('dataTb').value,'1.1');assert.equal(get('projectStamp').textContent,stamp);
  return {draftReimport:true,duplicateKeyFocused:true,tenantFocused:true,unitFocused:true,originalRetained:true,
   cancelledLinkPreserved:true,replacedLinkRevoked:true,convertedTB:tb};
 }finally{close();}
}
function expert(){
 const {doc,get,warns,close}=openDocument(true);
 try{
  assert(!warns());
  doc.querySelector('[data-step="tenant"]').click();assert(!warns());
  const plus=doc.querySelector('[data-action="adjust-business-cn"][data-delta="1"]');
  assert(plus&&!plus.disabled);plus.click();
  assert(warns()&&warns());
  doc.querySelector('[data-step="host"]').click();
  assert.match(get('expertStepHint').textContent,/刷新或关闭/);
  return {noGuardBeforeEdit:true,manualCnGuard:true,repeatedGuard:true,noticeAfterStepChange:true};
 }finally{close();}
}
(async()=>console.log(JSON.stringify({quick:await quick(),expert:expert(),nativeBrowser:false},null,2)))()
 .catch(err=>{console.error(err);process.exitCode=1;});

