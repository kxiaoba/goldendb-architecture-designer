'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const {resolveObjectURL}=require('node:buffer');
const reviewFourTenantCuts=require('./four-tenants.cjs');
const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');
const {pathToFileURL}=require('node:url');
const base=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]);
fs.mkdirSync(out);
const read=name=>fs.readFileSync(path.join(base,name),'utf8');
const dom=new JSDOM(read('index.html'),{url:pathToFileURL(path.join(base,'index.html')).href+'?inputs=all',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window, doc=w.document,ctx=dom.getInternalVMContext();
const run=(src,filename)=>vm.runInContext(src,ctx,{filename});
const errors=[];
w.addEventListener('error',event=>errors.push(event.message));
w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
Object.assign(w,{TextEncoder,TextDecoder,Blob,structuredClone,alert:s=>errors.push(s),confirm:()=>true});
Object.defineProperty(w,'crypto',{value:crypto});
w.URL.createObjectURL=URL.createObjectURL;
w.URL.revokeObjectURL=URL.revokeObjectURL;
doc.addEventListener('click',e=>{if(e.target.closest('a[download]'))e.preventDefault()},true);
function checkPagination(){
 const sizes=[0,1,79,80,81,160,161];
 for(const total of sizes){
  const labels=Array.from({length:total},(_,i)=>['<b>&'+i+'</b>']);
  const review={summary:'边界检查',tables:[{name:'测试',title:'分页',headers:['值'],dataRows:labels}]};
  const root=doc.createElement('div');
  root.innerHTML=w.renderCnHostLossReview(null,review);
  w.bindCnLossPages(root,review);
  const buttons=root.querySelectorAll('button');
  assert.equal(buttons.length,total>80?2:0);
  const [prev,next]=buttons;
  const read=()=>Array.from(root.querySelectorAll('tbody tr'),r=>[r.textContent]);
  const actual=read();
  for(let offset=80;offset<total;offset+=80){
   assert.equal(next.disabled,false);
   next.click();
   actual.push(...read());
   assert.equal(root.querySelector('span').textContent,'第 '+(offset+1)+'–'+Math.min(total,offset+80)+' 条，共 '+total+' 条');
  }
  assert.deepEqual(actual,labels);
  if(next){
   assert.ok(next.disabled);
   for(let offset=80;offset<total;offset+=80)prev.click();
   assert.ok(prev.disabled);
   assert.deepEqual(read(),labels.slice(0,80));
  }
  assert.equal(root.querySelector('b'),null);
 }
 return sizes;
}

async function checkHistory(dir){
 const g=id=>doc.getElementById(id);
 const file=g('deliveryReviewWorkbook'), upload=g('deliveryReviewFile'), purpose=g('deliveryReviewPurpose');
 const status=g('deliveryReviewStatus'), message=g('deliveryReviewWorkbookStatus');
 const select=async(el,name,alias=name)=>{
  const bytes=fs.readFileSync(path.join(dir,name));
  Object.defineProperty(el,'files',{configurable:true,value:[new File([bytes],alias)]});
  await el.onchange();
 };
 assert.ok(file.disabled);
 assert.equal(purpose.value,'history');
 await select(upload,'synthetic-project.zip');
 assert.ok(file.disabled);
 await g('checkFrozenDelivery').onclick();
 assert.match(status.textContent,/历史只读/);
 assert.ok(!file.disabled);
 const original=status.textContent;
 const checks=[];
 for(const [name,alias,expected] of [
  ['synthetic-full.xlsx','renamed.xlsx','完整工作簿副本'],
  ['synthetic-concise.xlsx','concise.xlsx','精简工作簿副本'],
  ['edited-full.xlsx','synthetic-full.xlsx','不能替代冻结包']
 ]){
  await select(file,name,alias);
  assert.ok(message.textContent.includes(expected),message.textContent);
  assert.equal(status.textContent,original);
  checks.push(message.textContent);
 }
 purpose.value='current';
 purpose.onchange();
 assert.ok(file.disabled&&!message.textContent&&!status.textContent&&g('checkFrozenDelivery').disabled);
 assert.equal(g('implementationCriteria').value,'');
 return {original,checks,invalidated:true};
}

(async()=>{
 run(doc.querySelector('head script').textContent,'index.html');
 for(const el of doc.getElementById('expertRuntime').content.querySelectorAll('script[src]')){
  const name=el.getAttribute('src');
  run(read(name),name);
 }
 if(process.argv[4]==='--placement'){
  const scenario=require('../placement-scenario.cjs');
  Object.assign(w,{File,Uint8Array});
  w.fetch=async url=>resolveObjectURL(url);
  // Release downloads use detached anchors. jsdom cannot navigate to Blob URLs.
  const click=w.HTMLAnchorElement.prototype.click;
  w.HTMLAnchorElement.prototype.click=function(){if(!this.download)return click.call(this);};
  run(scenario.toString(),'placement-scenario.cjs');
  const result=await w.checkPlacementPanel();
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'placement.json'),JSON.stringify(result,null,2));
  return;
 }
 const pagination=checkPagination();
 const history=process.argv[4]?await checkHistory(process.argv[4]):null;
 fs.writeFileSync(path.join(out,'controls.json'),JSON.stringify({pagination,history},null,2));
 run(reviewFourTenantCuts.toString(),'four-tenants.cjs');
 const actions=[['downloadExcelBtn','preparedFullExcel','full'],['downloadConciseExcelBtn','preparedConciseExcel','brief']];
 for(const policy of ['isolated','shared']){
  const result=await w.reviewFourTenantCuts(policy,false);
  if(errors.length)throw Error(errors.join('\n'));
  console.log(JSON.stringify({...result,rows:undefined}));
  result.runner='jsdom';
  fs.writeFileSync(path.join(out,policy+'.json'),JSON.stringify(result,null,2));
  for(const [id,link,kind] of actions){
   const button=doc.getElementById(id),anchor=doc.getElementById(link);
   assert.equal(button.disabled,false,id+' disabled before export');
   button.click();
   const url=anchor.getAttribute('href');
   assert.ok(!anchor.hidden&&url?.startsWith('blob:')&&anchor.download.startsWith('不可采购草稿'),kind);
   assert.equal(button.disabled,true);
   const bytes=await resolveObjectURL(url).arrayBuffer();
   fs.writeFileSync(path.join(out,policy+'-'+kind+'.xlsx'),new Uint8Array(bytes));
  }
  doc.querySelector('[data-index="2"][data-action="auto-business-cn"]').click();
  assert.equal(w.getCurrentPlanForAction().tenantPlans[2].cnPerAz,6);
  for(const [id,link] of actions){
   const button=doc.getElementById(id),anchor=doc.getElementById(link);
   assert.ok(anchor.hidden&&!anchor.hasAttribute('href')&&!anchor.hasAttribute('download'));
   assert.equal(button.disabled,false,id+' disabled after plan changed');
   assert.equal(button.dataset.busy,undefined);
   assert.ok(!button.textContent.includes('已生成'));
  }
  if(errors.length)throw Error(errors.join('\n'));
 }
})().catch(e=>{console.error(e.stack,errors);process.exitCode=1}).finally(()=>w.close());
