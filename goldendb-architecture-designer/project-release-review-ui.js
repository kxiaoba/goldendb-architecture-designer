(function(root){
'use strict';
const api=root.GoldenDBProjectReleaseReview;
const $=id=>document.getElementById(id);
const delivery=root.GoldenDBProjectDelivery;
let token=0,current=null,mode=null,frozen=null,result=null,reading=false,packageEvidence=null,archiveUrl=null;
function clearPreparedArchive(){
 if(!$('downloadFrozenDelivery'))return;
 if(archiveUrl)URL.revokeObjectURL(archiveUrl);archiveUrl=null;
 const a=$('downloadFrozenDelivery');a.hidden=true;a.removeAttribute?.('href');a.removeAttribute?.('download');
 if($('deliveryBuildStatus'))$('deliveryBuildStatus').textContent='';
}

const fileSize=files=>files.reduce((sum,f)=>sum+f.size,0);
const valid=key=>key===token;
const status=(text)=>{$('implementationReviewStatus').textContent=text;};
function disable(){
 if(delivery&&$('buildFrozenDelivery'))$('buildFrozenDelivery').disabled=!frozen?.payload.preflight||reading;

 $('loadImplementationCriteria').disabled=!current||reading||!$('implementationScope').value;
 $('freezeImplementation').disabled=!current||reading||!$('implementationScope').value||!$('implementationCriteria').value.trim();
 for(const id of ['saveImplementationPreflight','saveRecoveryTemplate'])if($(id))$(id).disabled=!frozen||reading;
 $('saveEvidenceTemplate').disabled=!frozen||reading||!$('implementationScope').value;
 $('implementationEvidenceIndex').disabled=!frozen||reading;
 $('implementationEvidenceFiles').disabled=!frozen||reading;
 $('checkImplementation').disabled=!frozen||reading||!$('implementationEvidenceIndex').files.length||!$('implementationScope').value;
 $('saveImplementationAssessment').disabled=!result||reading;
}
// An untouched standalone reader can check an external baseline. An edited local design must be frozen again.
let trackedFreeze;
function publishFreeze(value){
 trackedFreeze=value;
 root.GoldenDBDeliveryReadOnly?.onFreezeChange();
}
function withdraw(message){
 if(trackedFreeze!==undefined||current)publishFreeze(null);
 token++;frozen=null;result=null;reading=false;packageEvidence=null;clearPreparedArchive();
 if($('deliveryAllowOriginals')){$('deliveryAllowOriginals').checked=false;$('deliveryAllowOriginals').disabled=false;}
 $('implementationEvidenceIndex').value='';$('implementationEvidenceFiles').value='';
 $('implementationReviewDetails').replaceChildren();status(message);disable();
}
function update(data,provider=null){
 if(!$('implementationReview'))return;
 const reason=data?api.eligibility(data):'先生成一个有效的当前方案。';
 current=reason?null:provider;mode=reason?null:data.mode;
 withdraw(reason||'方案或门禁输入已更新。请重新冻结本次方案并交接。');
}
function download(name,value){
 const blob=new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json;charset=utf-8'});
 const url=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),15000);
}
function criteria(){
 const v=api.read(new TextEncoder().encode($('implementationCriteria').value));
 if($('saveImplementationPreflight')&&v?.schema!==api.PILOT)throw Error('旧验收标准仅供归档。请重新载入试点模板并按批准原件填写。');
 return v;
}
async function freezeCurrent(){
 if(!current||reading)return;
 publishFreeze(null);
 const key=++token;reading=true;result=null;frozen=null;packageEvidence=null;clearPreparedArchive();
 $('implementationEvidenceIndex').value='';$('implementationEvidenceFiles').value='';
 $('implementationReviewDetails').replaceChildren();disable();status('正在计算冻结摘要…');
 try{
  const next=await api.freeze({...current(),scope:$('implementationScope').value,criteria:criteria()});
  if(!valid(key))return;
  download('不可采购草稿-GoldenDB-实施评审冻结.json',next);
  frozen=next;publishFreeze(next.sha256);
  status('已生成冻结和下载请求。SHA-256：'+frozen.sha256+'。'+(next.payload.preflight?'预检：'+next.payload.preflight.staticStatus+'；实测及签审待核。':'')+'请确认浏览器已保存。');
 }catch(error){if(valid(key))status(error.message);}
 finally{if(valid(key)){reading=false;disable();}}
}
function render(report){
 const list=document.createElement('ul');
 for(const issue of report.issues){
  const li=document.createElement('li');
  li.textContent=(issue.severity==='error'?'阻断：':'待补：')+issue.message;list.append(li);
 }
 const box=$('implementationReviewDetails');box.replaceChildren();
 if(report.drillCoverage){
  const summary=document.createElement('p');summary.textContent=api.coverageText(report.drillCoverage);box.append(summary);
 }
 for(const text of api.fieldLoadText(report)){
  const line=document.createElement('p');line.textContent=text;box.append(line);
 }
 for(const row of [...report.records,...report.measurements]){
  const line=document.createElement('p');line.textContent=api.measurementText(row);box.append(line);
 }
 if(report.benchmark){const line=document.createElement('p');line.textContent=report.benchmark.status;box.append(line);}
 box.prepend(list);
}
async function assess(){
 const index=$('implementationEvidenceIndex').files[0], files=Array.from($('implementationEvidenceFiles').files);
 if(!frozen||!index||reading)return;
 const key=++token,target=frozen;
 reading=true;result=null;packageEvidence=null;clearPreparedArchive();disable();status('正在核对索引、实测值和原件字节…');
 try{
  if(index.size>api.MAX_MANIFEST||files.length>api.MAX_FILES||fileSize(files)>api.MAX_BYTES)throw Error('材料超过本地核对上限；不要截断原件。');
  const input=api.read(new Uint8Array(await index.arrayBuffer()));
  if(input?.scope!==$('implementationScope').value)throw Error('证据索引的用途与当前选择不符。');
  if(!valid(key))return;
  const originals=await Promise.all(files.map(async file=>({name:file.name,bytes:new Uint8Array(await file.arrayBuffer())})));
  if(!valid(key))return;
  const fresh=await api.freeze({...current(),scope:$('implementationScope').value,criteria:criteria()});
  if(!valid(key))return;
  if(fresh.sha256!==target.sha256){withdraw('当前门禁或冻结输入已变化。请重新冻结并核对。');return;}
  const reviewed=await api.review(target,input,originals);
  if(!valid(key))return;
  result=reviewed;packageEvidence={index:input,files:originals};status(result.status+'。项目签审和生产放行不由本工具决定。');render(result);
 }catch(error){if(valid(key))status(error.message);}
 finally{if(valid(key)){reading=false;disable();}}
}
function invalidateSelection(){
 if($('deliveryAllowOriginals')){$('deliveryAllowOriginals').checked=false;$('deliveryAllowOriginals').disabled=false;}
 token++;reading=false;result=null;packageEvidence=null;clearPreparedArchive();
 $('implementationReviewDetails').replaceChildren();
 if(frozen)status('材料已变化，请重新核对。');disable();
}
$('freezeImplementation').onclick=freezeCurrent;
$('implementationScope').onchange=()=>withdraw('实施用途已更改。请核对验收标准后重新冻结。');
$('loadImplementationCriteria').onclick=()=>{
 if(!current||!mode||!$('implementationScope').value)return;
 const editor=$('implementationCriteria');
 if(editor.value.trim()&&!root.confirm('用空白模板覆盖当前编辑的验收标准？'))return;
 const scope=$('implementationScope').value;
 editor.value=JSON.stringify($('saveImplementationPreflight')?api.fieldCriteriaTemplate(mode,scope):api.criteriaTemplate(mode,scope),null,2);
 withdraw('已载入空白标准。请按正式批准记录填写，不用演练结果倒推目标。');
};
$('implementationCriteria').oninput=()=>withdraw('验收标准已更改。旧冻结和证据核对状态已撤销。');
$('saveEvidenceTemplate').onclick=()=>{if(frozen&&!reading)download('GoldenDB-实施证据索引-填写模板.json',api.template(frozen));};
if($('saveImplementationPreflight'))$('saveImplementationPreflight').onclick=()=>{
 if(!frozen?.payload.preflight||reading)return;
 download('不可实施草案-GoldenDB-预检清单.json',{freezeSha256:frozen.sha256,...frozen.payload.preflight});
};
if($('saveRecoveryTemplate'))$('saveRecoveryTemplate').onclick=()=>{
 if(!frozen?.payload.preflight||reading)return;
 download('GoldenDB-业务恢复原件填写范例.json',{scenarios:frozen.payload.criteria.targets.map(row=>api.recoveryTemplate(frozen,row.id,!!$('includeTransactionRegisters')?.checked,!!$('includePostingRegister')?.checked)),benchBase:api.benchmarkTemplate(frozen),
  ...(frozen.payload.criteria.loadTargets?{fieldLoad:api.loadTemplate(frozen)}:{}),
  ...(frozen.payload.criteria.drillProfile===api.traceProfile?{capacityTrace:api.traceTemplate(frozen)}:{})});
};
$('implementationEvidenceIndex').onchange=invalidateSelection;
$('implementationEvidenceFiles').onchange=invalidateSelection;
$('checkImplementation').onclick=assess;
$('saveImplementationAssessment').onclick=()=>{if(result&&!reading)download('不可采购草稿-GoldenDB-实施证据核对记录.json',result);};
if(delivery&&$('buildFrozenDelivery')){
 $('deliveryAllowOriginals').onchange=clearPreparedArchive;
 $('buildFrozenDelivery').onclick=async()=>{
  if(!current||!frozen?.payload.preflight||reading)return;
  const key=++token,target=frozen,access=current,checked=packageEvidence;
  const allow=$('deliveryAllowOriginals').checked===true, line=$('deliveryBuildStatus');
  clearPreparedArchive();reading=true;disable();$('deliveryAllowOriginals').disabled=true;
  line.textContent='正在按同一冻结生成两份 Excel、图和清单…';
  try{
   const ver=()=>api.freeze({...access(),scope:$('implementationScope').value,criteria:criteria()});
   if((await ver()).sha256!==target.sha256)throw Error('当前方案已变化，请重新冻结。');
   if(!valid(key))return;
   if(!checked&&$('implementationEvidenceIndex').files.length)throw Error('请先核对已选证据，或取消选择以生成草案。');
   if(checked?.files.length&&!allow)throw Error('打包前请确认原件可随交付传递，且不含密码、私钥或明文生产数据。');
   const runtime=access();
   if(!runtime.makeDelivery||!runtime.deliveryZip)throw Error('当前规划无法生成同冻结工作簿。');
   const wb=runtime.makeDelivery(target);
   const [concise,full]=await Promise.all([wb.concise.arrayBuffer(),wb.full.arrayBuffer()]);
   if(!valid(key))return;
   if((await ver()).sha256!==target.sha256)throw Error('当前方案已变化，请重新冻结。');
   if(!valid(key))return;
   const pack=await delivery.build({frozen:target,workbooks:{concise:new Uint8Array(concise),full:new Uint8Array(full)},
      ...checked,allowOriginals:allow});
   if(!valid(key))return;
   const archive=runtime.deliveryZip(pack.parts);
   if(archive.size>delivery.MAX)throw Error('项目 ZIP 超限。');
   const a=$('downloadFrozenDelivery');
   archiveUrl=URL.createObjectURL(archive);a.href=archiveUrl;
   a.download=(pack.manifest.stage==='review'?'待独立签审':'不可实施草案')+'-GoldenDB项目-'+target.sha256.slice(0,12)+'.zip';
   line.textContent=(pack.manifest.stage==='review'?'材料齐备，待独立签审':'仅评审草案，不能实施')+'。请点击下载。清单 SHA-256（供包外工单核验）：'+pack.manifestSha256;
   a.hidden=false;
  }catch(e){if(valid(key))line.textContent=e.message;}
  finally{if(valid(key)){reading=false;disable();$('deliveryAllowOriginals').disabled=false;}}
 };
}
root.GoldenDBProjectReleaseView={update,activeFreeze:()=>trackedFreeze,
 comparePlacement:checked=>frozen&&trackedFreeze===frozen.sha256?delivery.comparePlacement(checked,frozen):null
};
})(globalThis);
