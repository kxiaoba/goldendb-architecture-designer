(function(root){
'use strict';
const api=root.GoldenDBLiteV7Planner,originalApi=root.GoldenDBLiteV7OriginalEvidence,$=id=>document.getElementById(id);
let evidence=null,evidenceBytes=null,report=null,generation=0,reading=false;
let originalIndex=null,originalReport=null,originalBusy=false,originalIssue='',originalGeneration=0;
const rows=()=>Array.from($('tenants').querySelectorAll('.tenant-row'));
function project(){
  return {build:$('build').value,mode:$('mode').value,topology:$('topology').value,purpose:$('purpose').value,
    restoreTargets:{rpoSeconds:$('restoreRpo').valueAsNumber,rtoSeconds:$('restoreRto').valueAsNumber},
    p99Ms:$('p99').valueAsNumber,rpoSeconds:$('rpo').valueAsNumber,rtoSeconds:$('rto').valueAsNumber,
    tenants:rows().map(row=>Object.fromEntries(Array.from(row.querySelectorAll('[data-field]'),el=>[
      el.dataset.field,el.type==='number'?el.valueAsNumber:el.value
    ])))};
}
function addRow(){
  const row=$('tenantRow').content.firstElementChild.cloneNode(true);
  row.querySelector('[data-field="name"]').value='实例 '+(rows().length+1);
  row.querySelector('.remove-tenant').onclick=()=>{row.remove();projectEdited();};
  $('tenants').append(row);
  projectEdited();
}
function tableRow(values){
  const tr=document.createElement('tr');
  for(const value of values){
    const td=document.createElement('td');
    td.textContent=value;
    tr.append(td);
  }
  return tr;
}
function paint(){
  const input=project(),tenantRows=rows();
  const allowMore=input.mode==='managed';
  $('addTenant').disabled=!allowMore||tenantRows.length>=api.MAX_TENANTS;
  for(const [i,row] of tenantRows.entries()){
    row.querySelector('legend').textContent='业务实例 '+(i+1);
    row.querySelector('.remove-tenant').hidden=tenantRows.length<2;
  }
  $('template').disabled=!api.readProject(input).binding;
  $('clearEvidence').disabled=!reading&&evidence==null&&!$('fileMessage').textContent;
  report=api.assess(input,evidence);
  $('pocTemplate').disabled=reading||!report.expectedPocConfiguration;
  $('status').textContent=reading?'正在读取资料…':report.status;
  $('issues').replaceChildren(...report.issues.map(message=>{
    const li=document.createElement('li');li.textContent=message;return li;
  }));
  $('quorum').hidden=reading||!report.quorumChecks.length;
  $('quorumRows').replaceChildren(...report.quorumChecks.map(row=>tableRow([
    row.instance,row.lostCenter,row.data,row.arbiters,row.possibleVotes+' / '+row.needed,
    row.meetsReference?'满足参考模型':'存在缺口'
  ])));
  const c=report.candidate;
  $('candidate').hidden=!c||reading;
  $('download').disabled=!c||reading;
  paintOriginal();
  if(!c||reading){
    $('totals').textContent='';
    $('basis').textContent='';
    $('pools').replaceChildren();
    return;
  }
  $('totals').textContent=c.build+' · '+c.access+' · '+c.hosts+' 台物理机 · CN 0 · GTM 0';
  $('basis').textContent=c.basis+' 写入恢复已完成声明对账的场景 '+report.writeChecks.length+' 项，备份恢复 '+report.restoreChecks.length+' 项'+
    (report.rollbackChecks.length?'，替换演练 '+report.rollbackChecks.length+' 项':'')+'。正常写入中心 '+c.primaryCenters.map(row=>row.instance+'／'+row.center).join('、')+'。';
  $('pools').replaceChildren(...c.pools.map(row=>tableRow([row.center,row.role,row.instance??'集群',row.quantity,
    row.spec.model+'／'+row.spec.cores+' 核／'+row.spec.memoryGb+' GB／净盘 '+row.spec.usableTb+' TB',row.replicaDemandTb
  ])));
}
function save(name,data){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function list(id,values){
  $(id).replaceChildren(...values.map(value=>{
    const row=document.createElement('li');row.textContent=value;return row;
  }));
}
function paintOriginal(){
  const available=!!report?.candidate&&!reading;
  const current=available?originalReport:null;
  $('originalTemplate').disabled=!available||originalBusy;
  $('originalIndexFile').disabled=!available;
  $('originalFiles').disabled=!available||!current?.indexSha256||originalBusy;
  $('originalDownload').disabled=!available||originalBusy||!current?.allMatched;
  const state=!available?'先完成当前 PoC 声明检查。':originalBusy?'正在读取并实算 SHA-256…':
    current?current.status+(current.expectedCount?' · '+current.matchedCount+' / '+current.expectedCount+' 项':''):
      '待核验原件。下载并补齐当前索引。';
  $('originalStatus').textContent=state;
  list('originalIssues',originalIssue?[originalIssue]:current?.issues??[]);
  const missing=current?.rows.filter(row=>!row.matched)??[];
  $('originalMissing').hidden=!missing.length;
  list('originalMissingRows',missing.map(row=>row.scope+' · '+row.reference));
}
function resetOriginal(){
  originalGeneration++;originalIndex=null;originalReport=null;originalBusy=false;originalIssue='';
  $('originalIndexFile').value='';$('originalFiles').value='';
}
function projectEdited(){resetOriginal();paint();}
async function examineOriginals(indexFile=null,selected=[]){
  if(!report?.candidate||reading)return;
  const ticket=++originalGeneration;
  const input=project(),assessment=evidence,bytes=evidenceBytes;
  originalReport=null;originalIssue='';originalBusy=true;
  if(indexFile){
    originalIndex=null;
    $('originalFiles').value='';
  }
  paintOriginal();
  try{
    let index=originalIndex;
    if(indexFile){
      if(indexFile.size>originalApi.limits.indexBytes)throw Error('索引文件超过 256 KiB。');
      const raw=new Uint8Array(await indexFile.arrayBuffer());
      index=root.GoldenDBStrictJsonSource.parse(raw).data;
    }
    const checked=await originalApi.audit(input,assessment,index,selected,bytes);
    if(ticket!==originalGeneration)return;
    originalIndex=index;originalReport=checked;
  }catch(error){
    if(ticket!==originalGeneration)return;
    originalIssue='读取原件索引失败。'+error.message;
  }
  originalBusy=false;paintOriginal();
}
$('project').addEventListener('input',projectEdited);
$('originalTemplate').onclick=async()=>{
  const ticket=originalGeneration;
  try{
    const index=await originalApi.template(project(),evidence,evidenceBytes);
    if(ticket===originalGeneration&&index)save('GoldenDB-Lite-V7-原件索引模板.json',index);
  }catch{
    if(ticket!==originalGeneration)return;
    originalIssue='当前浏览器无法实算 SHA-256，原件索引未生成。';paintOriginal();
  }
};
$('originalIndexFile').onchange=()=>{
  const file=$('originalIndexFile').files[0];
  if(file)examineOriginals(file);
  else{resetOriginal();paintOriginal();}
};
$('originalFiles').onchange=()=>examineOriginals(null,Array.from($('originalFiles').files));
$('originalDownload').onclick=()=>{
  if(originalBusy||!report?.candidate||!originalReport?.allMatched)return;
  save('不可采购草稿-GoldenDB-Lite-V7-原件字节核对.json',
    {exportStatus:'不可采购草稿',project:api.readProject(project()).binding,originalEvidence:originalReport});
};
$('addTenant').onclick=addRow;
$('template').onclick=()=>{
  const data=api.template(project());
  if(data)save('GoldenDB-Lite-V7-取证模板.json',data);
};
$('pocTemplate').onclick=()=>{
  if(reading)return;
  const data=api.pocTemplate(project(),evidence);
  if(data)save('GoldenDB-Lite-V7-配置绑定PoC模板.json',data);
};
$('clearEvidence').onclick=()=>{
  generation++;reading=false;evidence=null;evidenceBytes=null;$('evidenceFile').value='';$('fileMessage').textContent='';resetOriginal();paint();
};
$('evidenceFile').onchange=async()=>{
  const file=$('evidenceFile').files[0],ticket=++generation;
  evidence=null;evidenceBytes=null;reading=!!file;$('fileMessage').textContent='';resetOriginal();paint();
  if(!file)return;
  try{
    if(file.size>api.LIMIT)throw Error('资料超过 256 KiB 工具保护。');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const next=originalApi.readAssessment(bytes);
    if(ticket!==generation)return;
    if(!next||Array.isArray(next)||typeof next!=='object')throw Error('请选择本页填写后的 JSON 模板。');
    evidence=next;evidenceBytes=bytes;$('fileMessage').textContent='已读取 '+file.name;
  }catch(error){
    if(ticket!==generation)return;
    $('fileMessage').textContent='读取失败。'+error.message;
  }
  reading=false;paint();
};
$('download').onclick=()=>{
  if(reading||!report?.candidate)return;
  const current=originalBusy?null:originalReport;
  const originalEvidence=current?{
    status:current.status,matchedCount:current.matchedCount,expectedCount:current.expectedCount,
    assessmentSha256:current.assessmentSha256,assessmentFileSha256:current.assessmentFileSha256??null,indexSha256:current.indexSha256,
    allMatched:current.allMatched,authenticated:false
  }:{status:'待核验原件',allMatched:false,authenticated:false};
  save('不可采购草稿-GoldenDB-Lite-V7-候选.json',
    {exportStatus:'不可采购草稿',project:api.readProject(project()).binding,assessment:report,originalEvidence});
};
addRow();
})(globalThis);
