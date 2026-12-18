(function(root){
'use strict';
const $=id=>document.getElementById(id), api=root.GoldenDBStorageSpecialty;
const option=(value,label)=>{const o=new Option(label,value);return o;};
const text=(id,value)=>$(id).textContent=value;
const ids=['specialSolution','specialSector','specialPriority','specialFault','specialBuild'];
let revision=0,busy=false,frozen=null,result=null;
const capacity=root.GoldenDBHtapCapacityReviewUI?.mount();
for(const [id,items] of [['specialSolution',Object.entries(api.paths).map(([k,v])=>[k,v.label])],
 ['specialSector',Object.entries(api.industry).map(([k,v])=>[k,v[0]])],['specialFault',Object.entries(api.faults)]]){
 const el=$(id);el.replaceChildren(...items.map(x=>option(...x)));el.value=items[0][0];
}
const selection=()=>ids.map(id=>$(id).value);
function list(id,values){
 $(id).replaceChildren(...values.map(s=>{const n=document.createElement('li');n.textContent=s;return n;}));
}
function render(){
 const c=api.concept(...selection());
 for(const [id,value] of Object.entries({specialCandidate:c.label,specialFlow:c.flow,specialLimits:c.limits,specialIndustryNote:c.industry+'：'+c.scenario,
 specialFaultWarning:c.warning}))text(id,value);
 $('specialSource').href=c.source;list('specialComparison',c.comparison);list('specialCases',c.tests);
}
function sync(){
 for(const id of ['specialFreezeDownload','specialEvidenceDownload','specialEvidenceFile','specialOriginalFiles'])$(id).disabled=busy||!frozen;
 $('specialCheck').disabled=busy||!frozen||!$('specialEvidenceFile').files.length;
 $('specialReportDownload').disabled=busy||!result;
}
function clearResult(){
 capacity?.setContext(frozen?{frozen}:null);result=null;$('specialReviewPane').hidden=true;list('specialIssueList',[]);$('specialMetricRows').replaceChildren();
}
function invalidatePlan(message){
 revision++;busy=false;frozen=null;clearResult();render();
 $('specialEvidenceFile').value='';$('specialOriginalFiles').value='';
 text('specialFileStatus',message);sync();
}
function download(name,value){
 const b=new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json;charset=utf-8'});
 const u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=name;a.click();
 setTimeout(()=>URL.revokeObjectURL(u),12000);
}
for(const id of ids)$(id).oninput=()=>{
 $('specialPlanFile').value='';invalidatePlan('候选或构建已变化，旧结果已撤销。');
};
$('specialPlanDownload').onclick=()=>download('GoldenDB-专项标准模板.json',api.template(...selection()));
$('specialPlanFile').onchange=async()=>{
 const file=$('specialPlanFile').files[0], expected=selection();invalidatePlan('正在核对并冻结批准的专项标准…');
 if(!file){text('specialFileStatus','未选择专项标准。');return;}
 const key=revision;busy=true;sync();
 try{
  if(file.size>api.MAX_JSON)throw Error('专项标准超出 256 KiB。');
  const plan=api.read(new Uint8Array(await file.arrayBuffer()));
  const actual=[plan.solution,plan.sector,plan.priority,plan.fault];
  if(actual.some((x,i)=>x!==expected[i])||(expected[4]&&expected[4]!==plan.build))throw Error('专项标准与页面所选产品、行业、业务级别、故障域或构建不符。');
  const f=await api.freeze(plan);
  if(key!==revision)return;
  frozen=f;capacity?.setContext({frozen:f});$('specialBuild').value=f.plan.build;
  text('specialFileStatus','已冻结 '+f.plan.build+' · '+f.sha256+'。请继续导入原件；尚未批准实施。');
 }catch(e){if(key===revision)text('specialFileStatus',e.message);}
 finally{if(key===revision){busy=false;sync();}}
};
$('specialFreezeDownload').onclick=()=>{if(frozen)download('GoldenDB-专项冻结.json',frozen);};
$('specialEvidenceDownload').onclick=()=>{if(frozen)download('GoldenDB-专项证据填报模板.json',{
 index:api.evidenceTemplate(frozen),originals:frozen.plan.cases.map(v=>api.caseOriginalTemplate(frozen,v.id))});};
for(const id of ['specialEvidenceFile','specialOriginalFiles'])$(id).onchange=()=>{revision++;busy=false;clearResult();sync();};
$('specialCheck').onclick=async()=>{
 if(!frozen||busy)return;
 const file=$('specialEvidenceFile').files[0], sources=Array.from($('specialOriginalFiles').files);
 if(!file)return;
 const key=++revision, f=frozen;clearResult();busy=true;sync();
 text('specialFileStatus','正在核对专项冻结、时间窗、原件和观测阈值…');
 try{
  if(file.size>api.MAX_JSON||sources.length>api.MAX_FILES||sources.reduce((sum,x)=>sum+x.size,0)>api.MAX_TOTAL)
   throw Error('选择的本地材料超过工具限额，不截断。');
  const index=api.read(new Uint8Array(await file.arrayBuffer()));
  const originals=await Promise.all(sources.map(async x=>({name:x.name,bytes:new Uint8Array(await x.arrayBuffer())})));
  if(key!==revision)return;
  const r=await api.evaluate(f,index,originals);
  if(key!==revision)return;
  if(!r.issues.length)capacity?.setContext({frozen:f,index,originals});
  result=r;$('specialReviewPane').hidden=false;text('specialReviewStatus',r.status+' · 不可实施');
  list('specialIssueList',r.issues.map(x=>x.id+'：'+x.message));
  const rows=r.metrics.map(x=>{
   const tr=document.createElement('tr');
   for(const val of [x.caseLabel+' · '+x.label,x.value,(x.direction==='min'?'≥ ':'≤ ')+x.target,x.pass?'符合':'不符合']){
    const td=document.createElement('td');td.textContent=String(val);tr.append(td);
   }return tr;
  });$('specialMetricRows').replaceChildren(...rows);
  text('specialFileStatus','已核对本轮材料。项目结果不会更改原规划或冻结 ZIP。');
 }catch(e){if(key===revision)text('specialFileStatus',e.message);}
 finally{if(key===revision){busy=false;sync();}}
};
$('specialReportDownload').onclick=()=>{if(result)download('GoldenDB-专项结构化复核记录.json',result);};
render();sync();
})(globalThis);
