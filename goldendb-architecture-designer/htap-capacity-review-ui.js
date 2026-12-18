/* Optional D2 panel. It does not change the D1 form or load project state. */
(function(root){
'use strict';
const api=root.GoldenDBHtapCapacityReview,$=id=>document.getElementById(id);
function mount(){
 let context=null,capacity=null,report=null,epoch=0,busy=false;
 const plan=$('htapCapacityPlan'),evidence=$('htapCapacityEvidence'),sources=$('htapCapacitySources');
 const status=message=>{$('htapCapacityStatus').textContent=message;};
 function sync(){
  $('htapCapacityPanel').hidden=!context;
  $('htapCapacityPlanTemplate').disabled=busy||!context;plan.disabled=busy||!context;
  for(const id of ['htapCapacityFreeze','htapCapacityEvidenceTemplate','htapCapacityEvidence','htapCapacitySources'])$(id).disabled=busy||!capacity;
  $('htapCapacityRun').disabled=busy||!capacity||!context?.index||!evidence.files.length;
  $('htapCapacityReport').disabled=busy||!report;
 }
 function clearReport(){
  report=null;$('htapCapacityOutput').hidden=true;
  for(const id of ['htapCapacityIssues','htapCapacityPlaces','htapCapacityRows'])$(id).replaceChildren();
 }
 function clearPlan(){
  epoch++;busy=false;capacity=null;evidence.value='';sources.value='';clearReport();sync();
 }
 function setContext(value){
  const next=value&&api.applicable(value.frozen)?value:null;
  const sameFreeze=next&&context?.frozen.sha256===next.frozen.sha256;
  context=next;
  if(!sameFreeze){plan.value='';clearPlan();}
  else {epoch++;busy=false;clearReport();sync();}
  status(context?(context.index?'原专项已核对，可验同次资源观测。':'可先冻结候选预算和落点；原专项材料通过后才可核验容量。'):'');
 }
 function download(name,obj){
  const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)+'\n'],{type:'application/json;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),12000);
 }
 async function read(file){
  if(!file||file.size>api.MAX_JSON)throw Error('请提供不超过 256 KiB 的 UTF-8 JSON，不截断。');
  return api.read(new Uint8Array(await file.arrayBuffer()));
 }
 function line(tag,parts){
  const t=document.createElement(tag);
  if(tag==='tr')for(const p of parts){const c=document.createElement('td');c.textContent=String(p);t.append(c);}
  else t.textContent=parts.join(' ');
  return t;
 }
 function display(r){
  report=r;$('htapCapacityOutput').hidden=false;
  $('htapCapacityResult').textContent=r.status+' · 不可实施';
  $('htapCapacityIssues').replaceChildren(...r.issues.slice(0,80).map(x=>line('li',[x.context+'：',x.message])));
  $('htapCapacityIssueCount').textContent=r.issues.length>80?'仅预览前 80 项，完整问题清单见核验报告。':'';
  $('htapCapacityPlaces').replaceChildren(...r.placements.map(x=>line('li',[x.mode+'：',x.lostObject?'故障对象 '+x.lostObject+'；':'',
   Object.entries(x.placement).map(([u,h])=>u+' → '+h).join('，')])));
  $('htapCapacityRows').replaceChildren(...r.resources.slice(0,120).map(x=>line('tr',
   [x.mode,x.kind+'/'+x.asset,x.label,x.observed,x.budget,x.margin,x.pass?'符合':'超限'])));
  $('htapCapacityRowCount').textContent=r.resources.length>120?'仅预览前 120 条，完整资源行见核验报告。':'';
 }
 $('htapCapacityPlanTemplate').onclick=()=>{if(context)download('GoldenDB-HTAP候选登记模板.json',api.template(context.frozen));};
 plan.onchange=async()=>{
  const file=plan.files[0];clearPlan();
  if(!file||!context){status('尚未导入候选清单。');return;}
  const key=epoch,f=context.frozen;busy=true;sync();
  status('正在核对候选预算和正常／故障落点…');
  try{
   const loaded=await read(file),isFreeze=loaded?.schema===api.FREEZE;
   const c=await api.freeze(f,isFreeze?loaded.plan:loaded);
   if(isFreeze&&(Object.keys(loaded).length!==4||loaded.sha256!==c.sha256||loaded.canDeploy!==false))throw Error('导入的容量冻结外壳或摘要已改变。');
   if(key!==epoch)return;
   capacity=c;status('容量候选已冻结：'+c.sha256+'。核验尚未执行。');
  }catch(err){if(key===epoch)status(err.message);}
  finally{if(key===epoch){busy=false;sync();}}
 };
 $('htapCapacityFreeze').onclick=()=>{if(capacity)download('GoldenDB-HTAP容量候选冻结.json',capacity);};
 $('htapCapacityEvidenceTemplate').onclick=()=>{
  if(capacity&&context)download('GoldenDB-HTAP资源观测模板.json',api.obsTemplate(context.frozen,capacity,context.index));
 };
 evidence.onchange=sources.onchange=()=>{epoch++;busy=false;clearReport();status('资源文件已变化，旧结论已撤销。');sync();};
 async function check(save){
  const file=evidence.files[0];if(!capacity||!context?.index||!file||busy)return;
  const key=++epoch,{frozen,index,originals}=context,c=capacity;
  busy=true;clearReport();sync();
  try{
   const items=Array.from(sources.files);
   if(items.length>3||items.reduce((n,x)=>n+x.size,0)>api.MAX_TOTAL)throw Error('最多 3 份资源原件，合计不超过 16 MiB。');
   const o=await read(file),raw=await Promise.all(items.map(async x=>({name:x.name,bytes:new Uint8Array(await x.arrayBuffer())})));
   if(key!==epoch)return;
   const r=await api.evaluate(frozen,c,index,originals,o,raw,new Date().toISOString());
   if(key!==epoch)return;
   display(r);status('已重新核对原专项有效期、同次资源和落位；结果不会写入原规划。');
   if(save)download('GoldenDB-HTAP容量与落位复核.json',r);
  }catch(err){if(key===epoch)status(err.message);}
  finally{if(key===epoch){busy=false;sync();}}
 }
 $('htapCapacityRun').onclick=()=>check(false);
 $('htapCapacityReport').onclick=()=>check(true);
 sync();return {setContext};
}
root.GoldenDBHtapCapacityReviewUI={mount};
})(globalThis);
