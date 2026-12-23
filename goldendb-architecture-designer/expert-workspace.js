/* Presentation only. Keep the planner's original controls, listeners and product gates. */
(function(root){
'use strict';
const $=id=>document.getElementById(id);
const wizard=root.GoldenDBPlanningWizard,workspace=root.GoldenDBDesignWorkspace;
const steps=$('expertSteps'),panel=document.querySelector('.input-panel'),business=$('businessParams');
const token=location.hash.match(/^#workspace-([a-f0-9]{32})$/)?.[1];
const embedded=!!token&&root.parent!==root;
const hints={
  project:'先确认环境、产品模板与站点。规划阶段可留空构建号。',
  tenant:'检查租户、组网和来源。完成差异预览与隔离试算，再确认应用。',
  load:'先核对增长和容量水位。有匹配压测数据时，可在第一步切换高级计算方式。',
  host:'确认物理资源、预留水位、混部和反亲和，再看逐机落位。',
  verify:'核对结构、风险与实施材料。规划结果不代表已通过上线验收。',
  all:'显示全部输入。切换步骤不会重置参数。'
};
const groups=new Map();
const sessionNotice=' 专业参数已修改，刷新或关闭前请先导出所需结果。';
let standaloneEdited=false;
let step='all',port=null,epoch=0,file=null,applied=null,handed=false;
function classify(){
  for(const node of panel.children){
    if(node===business||node.id==='reverseParams'||node.matches('.panel-head,#expertSteps,#expertStepHint,#planningInputStatus,#verifyActions'))continue;
    groups.set(node,node.id==='controlResourceFields'?'host':'project');
  }
  const firstHost=$('businessHostStart');
  let current='project';
  for(const node of business.children){
    if(node.classList.contains('tenant-editor-section'))current='tenant';
    if(node.contains($('businessProductionTenantCnLimit')))current='load';
    if(node===firstHost)current='host';
    groups.set(node,current);
  }
}
function show(which){
  const reverse=$('designModule').value==='reverse';
  step=reverse?'all':which;
  for(const [node,key] of groups)node.classList.toggle('step-folded',step!=='all'&&key!==step);
  for(const b of steps.querySelectorAll('button')){
    b.setAttribute('aria-pressed',String(b.dataset.step===step));
    b.disabled=reverse&&b.dataset.step!=='all';
  }
  $('expertStepHint').textContent=reverse?'资源反推保留完整输入。切回业务场景后可分步设计。':hints[step];
  if(standaloneEdited)$('expertStepHint').textContent+=sessionNotice;
  $('verifyActions').hidden=step!=='verify';
}
function reveal(field){
  for(const [node,key] of groups)if(node.contains(field)){show(key);return;}
}
function jump(target){
  if(target.tagName==='DETAILS')target.open=true;
  target.scrollIntoView({block:'start'});
}
// Only use an explicit standard choice or an unambiguous two-room inventory.
// A scope gap, a special layout or a mere recommendation cannot approve a handoff.
function quickMode({network,data}){
  const chosen=data.topology;
  if(network.status==='candidate'&&network.candidates.includes(chosen)&&
     ['local2az','twoSiteThreeDc'].includes(chosen))return chosen;
  const metro=data.siteInventory==='metro'||(data.siteInventory==='custom'&&
    data.localSiteCount===2&&data.remoteSiteCount===0);
  if(metro&&['unknown','local2az'].includes(chosen)&&data.failureScope!=='city'&&
     (['candidate','unknown'].includes(network.status)||data.failureScope==='unknown'))return 'local2az';
  return null;
}
function syncTopology(){
  if(!handed||!file||$('designModule').value!=='business')return;
  const mode=quickMode(wizard.assess(file.inputs)),select=$('deploymentMode');
  if(!mode||select.value===mode)return;
  select.value=mode;
  select.dispatchEvent(new Event('change',{bubbles:true}));
}
function updateBrief(){
  if(!file)return;
  const d=file.inputs;
  const result=wizard.assess(d),mode=$('deploymentMode').value;
  const businessMode=$('designModule').value==='business';
  const target=quickMode(result), mismatch=target&&mode!==target;
  const fmt=(n,unit)=>n==null?'待补':n+' '+unit;
  $('expertBrief').hidden=false;
  const purpose=({new:'新建',expansion:'扩容',replacement:'替换'})[d.purpose]||'用途待核';
  $('briefProject').textContent=[d.projectId||'未编号项目',d.tenantName,wizard.scenes[d.scene],purpose,'快速修订 '+d.revision].filter(Boolean).join(' · ');
  $('briefScope').textContent=[wizard.failureScopes[d.failureScope],wizard.topologies[d.topology],
    'RPO '+fmt(d.rpoSeconds,'秒'),'RTO '+fmt(d.rtoSeconds,'秒'),result.network.inventory].filter(Boolean).join(' / ');
  $('briefDemand').textContent=[d.capacityBasis==='current'?'当前表量':d.capacityBasis==='planned'?'目标期单份':'容量时点待核',
    fmt(d.dataTb,'TB'),fmt(d.tps,'TPS'),fmt(d.qps,'SQL QPS')].join(' · ')+
    (d.capacityBasis==='current'&&result.observed.volume!==null?
      ' · '+(result.volumeComplete?'目标期单份 ':'已知项下界 ')+new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:12}).format(result.observed.volume)+' TB':'')+
    (d.externalBackup===null?'':' · 独立备份 '+d.externalBackup+' TB（另计）');
  $('alignMode').hidden=!handed||!businessMode||!mismatch;
  $('alignMode').textContent='改用'+wizard.topologies[target||d.topology];
  $('viewHandoff').disabled=!businessMode;
  const note=!businessMode?'资源反推不自动映射业务。请切回业务场景。':
    !handed?'当前对照已切换或清除，重新进入会恢复快速交接。':
    mismatch?'专业页当前组网与交接不同。可切回快速设计的组网后再试算。':
    target&&d.topology==='unknown'?'按现有同城两个机房展示草案。请返回快速设计确认故障范围与评估组网，租户负载尚未应用。':
    ['conflict','gap','review'].includes(result.network.status)?result.network.title+'。'+result.network.reason+(target?'':' 未同步组网，专业页保留原参数。'):
    result.network.specialReview&&mode!==d.topology?'专业页当前组网与交接不同。专项方案须单独核对。':
    d.topology==='unknown'?'快速版尚未确认候选。请返回选择评估组网。':
    !target&&!result.network.specialReview?'尚未同步组网，请先核对故障范围与可用机房。':
    result.batchReview?'跑批复核 · '+result.batchReview.title+'。在「核对租户与交接」查看明细。跑批须单独评审，不能直接应用。':
    workspace.bound(file,applied,getBusinessMappingContext())?'需求已应用。当前为规划试算，仍须完成校验。':
    (target?'组网已同步。':'')+'租户负载仍按专业页参数试算，请核对差异后确认应用。';
  const review=handed&&result.network.specialReview;
  $('briefDecision').textContent=(review?review+' ':'')+note+(d.purpose==='expansion'?' 扩容须单独确认现网基线。':'');
}
function receiveApplied(mapping,applicationRevision){
  const identity=mapping?.handoff?.file;
  applied=null;
  if(file&&handed&&workspace.same(identity,file)&&mapping.bindings?.length===1){
    const target=mapping.bindings[0].targetTenantId;
    const tenant=getBusinessMappingContext().tenants.find(t=>t.tenantId===target);
    if(tenant){
      const demand=Object.fromEntries(root.GoldenDBBusinessDemandApply.DEMAND.map(k=>[k,tenant[k]]));
      applied={file:identity,target,applicationRevision,demand};
    }
  }
  updateBrief();
}
function overview(){
  const mode=$('designModule').value==='business'?$('deploymentMode'):$('reverseDeploymentMode');
  const label=[mode.selectedOptions[0]?.textContent,$('planningProduct').value||'产品待选',
    $('planningBuild').value||'版本未绑定',$('summaryDeliveryStage').textContent].join(' · ');
  const response={type:'overview',epoch,label,totals:null,reason:'专业参数已保留，尚无与本次需求一致的落位。请核对组网、绑定租户并确认应用。'};
  const review=file&&handed&&wizard.assess(file.inputs).network.specialReview;
  if(review)response.label+=' · 快速交接的'+review;
  if(file&&handed&&workspace.bound(file,applied,getBusinessMappingContext())){
    response.totals=workspace.rollup(latestDesignData,getDeliverySitePlacement(latestDesignData));
    if(!response.totals)response.reason='组件目标与逐机目录尚未对齐。本次不汇总台数。';
  }
  return response;
}
async function onMessage({data:message}){
  if(message?.type==='overview'&&message.epoch===epoch){
    try{port.postMessage(overview());}
    catch{port.postMessage({type:'overview',epoch,label:'专业结果待核',reason:'未取得完整目录，暂不展示汇总。'});}
    return;
  }
  if(message?.type!=='handoff'||!Number.isSafeInteger(message.epoch)||message.epoch<=epoch)return;
  epoch=message.epoch;
  const ticket=epoch;
  try{
    const next=message.file;
    const restored=wizard.readProjectHandoff(JSON.stringify(next));
    if(!handed||!workspace.same(next,file)){
      // A new revision can leave the previous plan unchanged, e.g. a site conflict.
      // Retire download links before replacing the handoff, even in that case.
      root.syncPlanActionAvailability?.({resetDownloads:true});
      handed=false;applied=null;
      const ok=await root.GoldenDBBusinessMappingView.receiveProject(next);
      if(ticket!==epoch)return;
      if(!ok)throw Error('无法读取本次资料，原专业参数未改。');
      file=next;
      handed=true;
      syncTopology();
    }
    updateBrief();
    port.postMessage({type:'ack',epoch,text:restored.document?'已带入 · 请核对差异':'已带入背景 · 负载待补'});
  }catch(e){
    if(ticket!==epoch)return;
    file=null;applied=null;handed=false;
    $('expertBrief').hidden=true;
    port.postMessage({type:'ack',epoch,text:'交接未完成 · '+e.message});
  }
}
classify();
steps.hidden=false;
$('expertStepHint').hidden=false;
steps.addEventListener('click',e=>{
  if(e.target.dataset.step)show(e.target.dataset.step);
});
$('goRisks').onclick=()=>jump($('riskHeading'));
$('goReview').onclick=()=>jump($('implementationReview'));
$('goDrawing').onclick=()=>jump($('placementHeading'));
$('designModule').addEventListener('change',()=>show('all'));
$('alignMode').onclick=()=>{
  if(!file||!handed||!quickMode(wizard.assess(file.inputs))||$('designModule').value!=='business')return;
  syncTopology();
  show('project');
  updateBrief();
};
$('viewHandoff').onclick=()=>{show('tenant');jump($('businessMappingPanel'));};
show(embedded?'project':'all');
root.GoldenDBProfessionalView={reveal,applied:receiveApplied};
// The quick workspace owns its frame's warning. A direct expert entry has no parent guard.
if(!embedded){
  function protectSession(){
    if(standaloneEdited)return;
    standaloneEdited=true;
    $('expertStepHint').textContent+=sessionNotice;
    root.addEventListener('beforeunload',event=>{
      event.preventDefault();
      event.returnValue=true;
    });
  }
  panel.addEventListener('input',protectSession);
  panel.addEventListener('change',protectSession);
  // Count button-only edits as well. Navigation, help and downloads leave the plan alone.
  const edits=new Set(['adjust-business-cn','adjust-business-shards','auto-business-cn','auto-business-shards',
    'remove-business-tenant','remove-reverse-tenant','reset-business-capacity-projection','load-shard-candidate-template']);
  panel.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(button&&(['addBusinessTenantBtn','addReverseTenantBtn'].includes(button.id)||edits.has(button.dataset.action)))protectSession();
  });
  return;
}
$('expertLinks').hidden=true;
document.body.classList.add('integrated-expert');
// Keep local specialist pages from replacing the active planner in this frame.
for(const link of document.querySelectorAll('a[href]:not([target]):not([download])')){
  if(!link.getAttribute('href').startsWith('./'))continue;
  link.target='_blank';
  link.rel='noopener';
}
const pair=new MessageChannel();
port=pair.port1;
port.onmessage=onMessage;
// File origins are opaque. This bootstrap contains only a random nonce and a fresh port.
root.parent.postMessage({type:'goldendb-desk-ready',token},location.protocol==='file:'?'*':location.origin,[pair.port2]);
function changed(e){
  if(['businessMappingFile','clearBusinessMapping'].includes(e.target.id)){handed=false;applied=null;}
  if(e.target.id==='resetBtn'){applied=null;syncTopology();show('project');}
  if(e.target.id==='designModule'&&e.type==='change')syncTopology();
  if(applied||e.target.id==='designModule'||e.target.id==='deploymentMode'||e.target.id==='resetBtn'||
    e.target.id==='businessMappingFile'||e.target.id==='clearBusinessMapping')updateBrief();
  port.postMessage({type:'edited',epoch});
}
panel.addEventListener('input',changed);
panel.addEventListener('change',changed);
panel.addEventListener('click',event=>{
  if(event.target.closest('button')&&!event.target.closest('#expertSteps,#verifyActions'))changed(event);
});
})(globalThis);
