(function(root){
'use strict';

const api=root.GoldenDBPlanningWizard;
const intake=root.GoldenDBBusinessIntake;
const xlsx=root.GoldenDBBusinessIntakeXlsx;
const strict=root.GoldenDBStrictJsonSource;
const field=id=>document.getElementById(id);
const inputIds=Object.keys(api.empty()).filter(key=>!api.metadata.includes(key));
const count=new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:12});
const labels={volume:'volume',tps:'tpsValue',qps:'qpsValue'};
const candidateLinks={
  'v6-centralized':'./index.html?view=expert','v6-distributed':'./index.html?view=expert','lite-v7':'./lite-v7-planning.html',
  'v7-distributed':api.MATRIX_URL
};
const defaults=()=>({...api.empty(),capacityBasis:"planned"});
let result=null,original=null,identity={},activeSurvey=null,pendingSurvey=null,sequence=0,reading=false;
const busy=()=>reading||pendingSurvey!==null;
let dirty=false,unitPreview=null,prepared=null;
const machineFields=['cores','memoryGb','diskCount','diskTb'];
let retainedHost=false,textError=false;
const fieldNames={
  purpose:'规划用途',scene:'业务场景',failureScope:'故障范围',siteInventory:'现有机房',criticalDependency:'核心业务依赖',
  remoteCityCount:'异地城市数',drspPair:'DRSP 双集群规划',
  localSiteCount:'生产城市现有机房数',remoteSiteCount:'异地现有机房数',plannedSiteCount:'拟新增机房数',siteMemo:'站点备注',
  topology:'评估组网',compatibility:'兼容需求',rpoSeconds:'RPO（秒）',rtoSeconds:'RTO（秒）',
  capacityBasis:'容量时点',dataTb:'业务容量（TB）',years:'目标期（年）',growthPercent:'数据年增长（%）',
  indexPercent:'索引占比（%）',replicaLog:'随副本日志（TB）',externalBackup:'独立备份池（TB）',
  tps:'事务 TPS',qps:'SQL QPS',onlineBasis:'联机负载时点',batch:'是否跑批',batchBasis:'跑批工作量时点',
  batchOverlap:'与联机重叠',batchTransactions:'跑批总事务数',batchSql:'跑批 SQL 总数',
  batchWindowSeconds:'跑批窗口（秒）',batchSamples:'窗口采样明细',batchSource:'跑批与采样来源',
  projectId:'项目编号',host:'主机档位',raid:'数据盘 RAID',cores:'物理核',memoryGb:'内存（GB）',
  diskCount:'数据盘块数',diskTb:'单盘标称 TB',capacitySource:'容量来源',onlineSource:'负载来源',
  policy:'形态判断口径',policyRef:'项目策略版次及批准记录'
};
// Unsubmitted JSON is independent of the current revision and its download.
const hasImportText=()=>/\S/.test(field('importText').value);
root.addEventListener?.('beforeunload',event=>{
  if(!dirty&&!hasImportText())return;
  event.preventDefault();
  event.returnValue=true;
});
function pendingDownload(){
  return dirty&&!!prepared?.url&&prepared.kind!=='intake';
}
function updateChangeStatus(){
  field('changeStatus').textContent=!dirty||busy()?'':pendingDownload()?
    '尚未确认'+prepared.label+'已保存。请核对浏览器下载列表，再在下载提示中确认。':
    '本次修改尚未保存。切换业务或清空前，请先保存。';
}
function revisionWarning(incoming,source){
  const current=result.data;
  // Revision counters only have meaning within one identified project and tenant.
  if(!current.projectId||incoming.projectId!==current.projectId||incoming.tenantId!==current.tenantId)return '';
  if(incoming.revision<current.revision)
    return '当前为修订 '+current.revision+'，即将载入较早的修订 '+incoming.revision+'。';
  if(incoming.revision===current.revision&&
     (!root.GoldenDBDesignWorkspace.same(current,incoming)||!root.GoldenDBDesignWorkspace.same(original,source)))
    return '同一项目的修订 '+current.revision+' 内容不同，请核对输入和原始调研后再替换。';
  return '';
}
function allowReplacement(context='',fromText=false){
  const discardText=!fromText&&hasImportText()?'继续将清空尚未载入的粘贴文本。':'';
  const warning=context+discardText+(!dirty?'':pendingDownload()?'快速设计的下载尚未确认保存，继续可能丢失修改。':
    '快速设计还有未导出的修改，继续将丢失这些修改。');
  if(root.GoldenDBQuickDesk)return root.GoldenDBQuickDesk.allowSwitch(warning);
  return !warning||root.confirm(warning+'确定继续？');
}
function updateImportText(){
  field('textPending').hidden=!hasImportText();
  if(textError)showFile('');
}
function clearImportText(){
  field('importText').value='';
  updateImportText();
}
function accept(data,tenant=null,survey=null){
  clearImportText();
  clearDownload();
  root.GoldenDBQuickDesk?.reset();
  identity=Object.fromEntries(api.metadata.map(key=>[key,data[key]]));
  dirty=false;
  retainedHost=false;
  original=tenant;
  activeSurvey=survey;
  pendingSurvey=null;
  unitPreview=null;
  field('projectId').readOnly=!!data.projectId;
  writeForm(data);
  picker();
}
function picker(){
  const tenants=(pendingSurvey||activeSurvey)?.tenants||[];
  const select=field('intakeTenant');
  const previous=pendingSurvey?-1:tenants.indexOf(original);
  select.replaceChildren(new Option('请选择业务',''),...tenants.map((t,i)=>new Option(t.name+' · '+t.tenantId,i)));
  select.value=unitPreview?String(unitPreview.index):previous<0?'':String(previous);
  field('intakeTenantBox').hidden=reading||tenants.length<2;
}

function options(id,values){
  field(id).replaceChildren(...Object.entries(values).map(([value,text])=>new Option(text,value)));
}
// Search is transient. Only a confirmed key goes into the existing select and the revision history.
function setupSceneSearch(){
  const source=field('scene'),box=field('sceneSearch'),popup=field('scenePopup');
  const list=field('sceneOptions'),status=field('sceneStatus');
  const examples={
    bankCore:'核心账务',bankPeripheral:'手机银行登录',
    financeCore:'证券清算',financePeripheral:'保单查询',
    governmentCore:'统一受理',governmentPeripheral:'信息公开',
    carrierCore:'在线计费',carrierPeripheral:'客服工单'
  };
  const entries=Object.entries(api.scenes).map(([id,label])=>{
    const example=examples[id]||'';
    return {id,label,example,match:label.replace(/[\s·]/g,'')+' '+example+' '+id.toLowerCase()};
  });
  let active=-1;
  function close(){
    box.value=api.scenes[source.value]||'';
    box.setAttribute('aria-expanded','false');
    box.removeAttribute('aria-activedescendant');
    popup.hidden=list.hidden=true;
    list.replaceChildren();
    status.textContent='';
    active=-1;
  }
  function move(index){
    const items=list.children;
    if(!items.length)return;
    if(active>=0)items[active].setAttribute('aria-selected','false');
    active=(index+items.length)%items.length;
    const item=items[active];
    item.setAttribute('aria-selected','true');
    box.setAttribute('aria-activedescendant',item.id);
    if(item.offsetTop<list.scrollTop)list.scrollTop=item.offsetTop;
    else if(item.offsetTop+item.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=item.offsetTop+item.offsetHeight-list.clientHeight;
  }
  function commit(item){
    if(busy()||popup.hidden||!item)return;
    source.value=item.dataset.scene;
    close();
    edited('scene');
    box.select();
  }
  function filter(query){
    if(busy())return close();
    const words=query.normalize('NFKC').toLowerCase().split(/[\s·]+/).filter(Boolean);
    const matches=entries.filter(entry=>words.every(word=>entry.match.includes(word)));
    active=-1;
    box.removeAttribute('aria-activedescendant');
    list.replaceChildren(...matches.map(({id,label,example})=>{
      const item=document.createElement('div');
      item.id='sceneOption-'+id;
      item.dataset.scene=id;
      item.setAttribute('role','option');
      item.setAttribute('aria-selected','false');
      item.textContent=label;
      if(example){
        const hint=document.createElement('small');
        hint.textContent=example;
        item.append(hint);
      }
      item.addEventListener('click',()=>commit(item));
      return item;
    }));
    popup.hidden=list.hidden=false;
    box.setAttribute('aria-expanded','true');
    status.textContent=matches.length?matches.length+' 项 · 回车选择，Esc 取消':'未找到场景，请换个关键词或清空搜索。';
    move(words.length?0:Math.max(0,matches.findIndex(entry=>entry.id===source.value)));
  }
  function open(){
    box.value='';
    filter('');
  }
  // Keep the input focused through the option click, including when scrolling a long list.
  popup.addEventListener('mousedown',event=>event.preventDefault());
  box.addEventListener('focus',()=>box.select());
  box.addEventListener('click',()=>{if(popup.hidden)open();});
  box.addEventListener('input',()=>filter(box.value));
  box.addEventListener('blur',close);
  box.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229||busy())return;
    const key=event.key;
    if(key==='Tab'){close();return;}
    if(key==='Escape'&&!popup.hidden){
      event.preventDefault();close();box.select();return;
    }
    if(key==='ArrowDown'||key==='ArrowUp'){
      event.preventDefault();
      if(popup.hidden)open();
      move(active+(key==='ArrowDown'?1:-1));
    }else if(key==='Enter'){
      event.preventDefault();
      if(popup.hidden)open();
      else commit(list.children[active]);
    }
  });
  return close;
}
const closeSceneSearch=setupSceneSearch();
const editor=id=>field(id==='scene'?'sceneSearch':id);
function writeForm(data){
  for(const key of inputIds)field(key).value=data[key]??'';
}
function readForm(){
  const raw={...api.empty(),...identity};
  for(const id of inputIds){
    const el=field(id);
    raw[id]=id==='drspPair'?el.value||null:el.type==='number'?(el.validity.badInput?NaN:el.value===''?null:el.valueAsNumber):
      id==='batchSamples'?el.value.trim()?el.value:null:el.type==='text'?el.value.trim()||null:el.value;
  }
  return raw;
}
// Keep only the latest validated bytes. A click cannot prove the browser saved a file.
function clearDownload(){
  if(!prepared)return;
  const {link,panel,url,notice,confirmButton}=prepared;
  prepared=null;
  panel.hidden=link.hidden=confirmButton.hidden=true;
  link.removeAttribute('href');
  link.removeAttribute('download');
  link.textContent=notice.textContent='';
  if(url)URL.revokeObjectURL(url);
}
function checkedBytes(payload,kind){
  const bytes=new TextEncoder().encode(JSON.stringify(payload,null,2)+'\n');
  if(bytes.length>intake.LIMITS.bytes)throw Error('JSON 超出当前导入容量，请拆分调研后再导出。');
  let copy;
  if(kind==='draft'){
    copy=api.draft(api.readDraft(bytes));
  }else if(kind==='project'){
    const restored=api.readProjectHandoff(bytes);
    copy=api.projectHandoff(restored.result,restored.original);
  }else{
    const restored=intake.evaluate(bytes);
    copy=restored.valid?restored.document:null;
  }
  if(!copy||JSON.stringify(copy)!==JSON.stringify(payload))throw Error('文件回读与当前导出内容不一致。');
  return bytes;
}
function save(kind,label,filename,build){
  if(busy()||!result?.valid)return;
  clearDownload();
  const prefix=kind==='draft'?'draft':'handoff';
  const panel=field(prefix+'Download'),link=field(prefix+'Retry'),notice=field(prefix+'Notice');
  const confirmButton=field(prefix+'Confirm');
  confirmButton.hidden=true;
  prepared={panel,link,notice,confirmButton,kind,label,url:null};
  panel.hidden=false;
  panel.toggleAttribute('data-error',false);
  try{
    const payload=build();
    if(!payload)throw Error('无法生成'+label+'，请核对业务值和来源。');
    const bytes=checkedBytes(payload,kind);
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/json;charset=utf-8'}));
    prepared.url=url;
    link.href=url;
    link.download=filename;
    link.textContent='重新下载'+label;
    link.hidden=false;
    notice.textContent='修订 '+result.data.revision+' 的'+label+'已通过回读。请在浏览器中确认下载完成。';
    // The browser may silently cancel a download even when click() succeeds.
    confirmButton.hidden=!pendingDownload();
    link.click();
  }catch(error){
    panel.toggleAttribute('data-error',true);
    notice.textContent=prepared.url?'自动下载未能启动，请点击下方链接。':'未导出。'+error.message;
  }
  updateChangeStatus();
}
function confirmDownload(button){
  if(busy()||!pendingDownload()||prepared.confirmButton!==button)return;
  dirty=false;
  button.hidden=true;
  prepared.panel.toggleAttribute('data-error',false);
  prepared.notice.textContent='已确认保存'+prepared.label+'（修订 '+result.data.revision+'）。';
  updateChangeStatus();
}
function showFile(status,error=false,retry=''){
  textError=error&&retry==='importText';
  if(error&&retry==='wizardFile')field('wizardFile').setAttribute('aria-invalid','true');
  else field('wizardFile').removeAttribute('aria-invalid');
  if(textError)field('importText').setAttribute('aria-invalid','true');
  else field('importText').removeAttribute('aria-invalid');
  field('fileStatus').textContent=status;
  field('fileStatus').toggleAttribute('data-error',error);
}
function focusField(id){
  const control=editor(id);
  for(let details=control.closest('details');details;details=details.parentElement?.closest('details'))details.open=true;
  control.focus({preventScroll:true});
  control.scrollIntoView({block:'center',inline:'nearest'});
}
// Offer one concrete action. It must never select a topology or change a user input.
function nextCheck({data,network,valid}){
  if(!valid)return null;
  for(const id of ['purpose','scene','failureScope','siteInventory']){
    if(data[id]==='unknown')return [id,'确认'+fieldNames[id]];
  }
  if(data.scene.endsWith('Peripheral')&&data.criticalDependency==='unknown')return ['criticalDependency','确认核心业务依赖'];
  if(network.checkField)return [network.checkField,'核对'+fieldNames[network.checkField]];
  if(network.status==='gap')return ['siteInventory','核对现有机房'];
  if(network.status==='review')return [data.failureScope==='city'?'rpoSeconds':'siteInventory',
    data.failureScope==='city'?'核对城市级 RPO':'核对现有机房'];
  if(network.recommended&&!network.candidates.includes(data.topology))return null;
  if(data.rpoSeconds===null)return ['rpoSeconds','补充 RPO（允许丢失的时间）'];
  if(data.rtoSeconds===null)return ['rtoSeconds','补充 RTO（恢复时限）'];
  if(data.dataTb===null)return ['dataTb','补充业务容量'];
  return null;
}
function list(items,focusable=false,errors=false){
  const ul=document.createElement('ul');
  for(const item of items){
    const li=document.createElement('li');
    if(focusable&&inputIds.includes(item.field)){
      const button=document.createElement('a');
      const name=fieldNames[item.field];
      button.textContent=errors&&name?name+' · '+item.message:item.message;
      button.href='#'+editor(item.field).id;
      button.className='issue-link';
      button.addEventListener('click',event=>{
        event.preventDefault();
        focusField(item.field);
      });
      li.append(button);
    }else li.textContent=item.message;
    ul.append(li);
  }
  return ul;
}
function render(){
  closeSceneSearch();
  result=api.assess(readForm());
  const {data,policy,observed,valid}=result;
  const planned=data.capacityBasis==='planned';
  const {network}=result;
  const locked=busy();
  if(prepared)prepared.panel.hidden=locked;
  root.GoldenDBQuickDesk?.render(result,locked);
  field('wizardInputs').hidden=locked;
  field('resultPane').hidden=locked;
  field('cancelImport').hidden=!locked;
  // Keep the exact source until the tenant and any unit conversion are resolved.
  field('clearImportText').disabled=locked;
  field('unitReview').hidden=!unitPreview;
  field('unitValues').replaceChildren(...(unitPreview?.lines||[]).map(line=>{
    const li=document.createElement('li');li.textContent=line;return li;
  }));
  field('unitHistory').hidden=locked||!data.capacityConversion;
  field('unitHistory').textContent=data.capacityConversion?
    '导入时已将 TiB 换算成 TB。草稿和基础调研只保留 TB 数值，请下载完整项目交接留存原表。':'';
  field('resetWizard').disabled=locked;
  field('projectStamp').textContent=(locked?'暂存 · ':'')+(data.projectId?'项目 '+data.projectId:'项目待确认')+
    (data.projectName?' · '+data.projectName:'')+(data.tenantId?' · '+data.tenantName+' / '+data.tenantId:'')+' · 修订 '+data.revision;
  const expired=[data.previousCapacitySource&&'容量来源 '+data.previousCapacitySource,data.previousOnlineSource&&'负载来源 '+data.previousOnlineSource,
    data.previousBatchSource&&'跑批来源 '+data.previousBatchSource].filter(Boolean);
  field('sourceHistory').hidden=!expired.length;
  field('sourceHistory').textContent=expired.length?'以下既往记录已失效，仅供对照。'+expired.join(' / ')+'。请核对新口径后重新填写。':'';
  field('customSites').hidden=data.siteInventory!=='custom';
  const questions=api.siteQuestions(data);
  field('cityCountGroup').hidden=!questions.cities;
  field('drspPairGroup').hidden=!questions.pair;
  field('dependencyBox').hidden=!data.scene.endsWith('Peripheral');
  field('networkCard').dataset.status=valid?network.status:'review';
  field('networkTitle').textContent=valid?network.title:'请修正输入后再评估';
  field('networkReason').textContent=valid?network.reason:'点击下方字段名，返回对应输入位置。';
  field('compactAdvice').textContent=field('networkTitle').textContent;
  field('jumpToAdvice').dataset.status=field('networkCard').dataset.status;
  const next=nextCheck(result);
  field('nextCheck').hidden=!next;
  field('nextCheck').textContent=next?next[1]+' →':'';
  const invalidFields=new Set(result.issues.map(v=>v.field).filter(key=>inputIds.includes(key)));
  const first=invalidFields.values().next().value;
  field('firstIssue').hidden=locked||!first;
  field('firstIssue').textContent=first?'需修正 '+invalidFields.size+' 项 · 定位到'+fieldNames[first]+' ↑':'';
  const alternatives=network.candidates.filter(id=>id!==(network.evaluated||network.recommended)).map(id=>api.topologies[id]);
  field('networkSelection').textContent=valid?[
    network.inventory,
    data.topology==='unknown'?'':'当前指定 · '+api.topologies[data.topology],
    alternatives.length?'备选 · '+alternatives.join(' / '):'',
    network.dependent?'周边中断影响核心交易，按核心链路验收。':''
  ].filter(Boolean).join('　'):'';
  field('useRecommendation').hidden=!valid||!network.recommended||data.topology===network.recommended;
  field('useRecommendation').textContent=network.recommended?(data.topology==='unknown'?'采用':'改为')+'「'+api.topologies[network.recommended]+'」进行评估':'';
  const hasLoad=[data.dataTb,data.tps,data.qps].some(v=>v!==null);
  field('shapeSection').hidden=!hasLoad;
  const review=valid?result.batchReview:null;
  field('batchPanel').hidden=!review;
  const box=field('batchReview');
  box.replaceChildren();
  box.hidden=!review;
  if(review){
    const title=document.createElement('strong');
    title.textContent=review.title;
    box.dataset.status=review.deadline&&review.deadline.status!=='matched'?review.deadline.status:review.status;
    box.append(title,list(review.lines.map(message=>({message}))));
  }
  const trace=field('batchTrace');
  trace.replaceChildren();
  trace.hidden=!review?.timeline.length;
  if(trace.hidden)trace.open=false;
  else{
    const heading=document.createElement('summary');
    heading.textContent='逐段核对完成量（'+review.timeline.length+' 段）';
    trace.append(heading,list(review.timeline.map(message=>({message}))));
  }
  field('batchRates').hidden=!valid||!result.batchRates;
  field('batchRates').textContent=result.batchRates?'跑批窗口平均需求 · '+count.format(result.batchRates.tps)+' TPS / '+count.format(result.batchRates.qps)+' SQL QPS。未与联机峰值相加。':'';
  const cautions=result.pending.filter(v=>['batch','dataTb','host'].includes(v.field)&&(
    (v.field==='batch'&&data.batch==='present')||(v.field==='dataTb'&&hasLoad)||(v.field==='host'&&data.host==='custom')));
  field('loadCaution').hidden=!valid||!cautions.length;
  field('loadCaution').textContent=cautions.map(v=>v.message).join(' ');
  // A preset must not hide a validation error in values still carried by the JSON.
  const machineIssue=result.issues.some(x=>machineFields.includes(x.field));
  if(data.host==='custom')retainedHost=false;
  else if(machineIssue)retainedHost=true;
  field('customHost').hidden=data.host!=='custom'&&!retainedHost;
  field('retainedHostNote').hidden=!retainedHost;
  field('retainedHostNote').textContent='当前档位不使用这些自填规格。交接文件会保留自填值。'+
    (machineIssue?'请修正或清空标红项。':'');
  field('policyRefLabel').hidden=data.policy!=='project';
  field('growthGroup').hidden=data.capacityBasis!=='current';
  for(const [group,key] of [['indexGroup','indexPercent'],['logGroup','replicaLog']]){
    field(group).hidden=field(key).disabled=data.capacityBasis!=='current';
  }
  field('growthPercent').disabled=data.capacityBasis!=='current';
  field('batchDetails').hidden=field('batchEvidence').hidden=data.batch!=='present';
  field('growthHint').textContent=planned?'目标期总量已含增长。':'使用项目预测或历史年增长率。未知留空。';
  field('capacityHint').textContent=planned
    ?'按单实例／单租户填写，已含增长、索引和随副本日志，不重复累计副本。使用十进制 TB。'
    :data.capacityBasis==='unknown'
    ?'先确认当前量或目标期量，再按单实例／单租户填写，不重复累计副本。'
    :'集中式按单实例，分布式按单租户汇总全部分片。所有业务表合计，不含索引、日志，不重复累计主备副本。使用十进制 TB。';
  field('capacityLabel').textContent=planned?'目标期单份净量（TB）':data.capacityBasis==='unknown'?'业务数据总量（TB，时点待确认）':'当前业务数据总量（单实例／单租户，TB）';
  for(const id of inputIds){
    if(invalidFields.has(id))editor(id).setAttribute('aria-invalid','true');
    else editor(id).removeAttribute('aria-invalid');
  }
  field('issues').replaceChildren(...(valid?[]:[list(result.issues,true,true)]));
  field('conclusion').textContent=result.conclusion+(review?'（仅联机与容量）':'');
  const state=valid&&['gap','conflict'].includes(network.status)?'组网不满足':
    valid&&['review','special'].includes(network.status)?'需专项核查':result.stage;
  field('reviewStage').textContent=state+' · 不可采购或实施';
  field('profileSection').hidden=!valid||!result.profile;
  if(valid&&result.profile){
    const profile=result.profile;
    field('profileSummary').textContent=api.scenes[profile.id]+' · '+network.task;
    field('purposeNote').textContent=network.purpose;
    field('profileNotes').replaceChildren(...list(profile.notes.map(message=>({message}))).children);
  }
  const reference=result.deploymentReference;
  field('deploymentReference').hidden=!valid||!reference;
  if(valid&&reference){
    field('deploymentReferenceTitle').textContent=reference.title+' · 待核验';
    field('deploymentReferenceText').textContent=reference.review+' 规则版次 '+reference.version+'。目标构建、实测标定、资产及例外审批未确认前，不生成可实施清单。';
    field('deploymentReferenceSource').href=reference.source;
  }
  field('source').hidden=policy.mode!=='guide';
  if(policy.mode==='guide')field('source').href=policy.source;
  const source=policy.mode==='project'&&policy.source?' · '+policy.source:'';
  field('policySummary').textContent=policy.label+source+(policy.thresholds?
    '。参考分界为 4/16 TB、50000/80000 SQL QPS 与 2000 TPS。':'。适用的版本和现场负载需核验。');
  field('measures').hidden=!valid||!hasLoad;
  for(const reason of result.reasons){
    const key=reason.field;
    field(labels[key]).textContent=reason.value===null?'待补':count.format(reason.value)+(key==='volume'?' TB':'');
    field(key+'Signal').textContent=reason.value===null?'':reason.label;
  }
  const backup=data.externalBackup===null?'独立备份池待核。':'独立备份池 '+count.format(data.externalBackup)+' TB，另计。';
  const index=data.indexPercent===null?'索引待补':'索引占比 '+count.format(data.indexPercent)+'%';
  const log=data.replicaLog===null?'随副本日志待补':'随副本日志 '+count.format(data.replicaLog)+' TB';
  const basis=planned?'采用目标期单份净量，已含增长、索引和日志。':
    data.capacityBasis==='current'?'当前业务数据总量按表量填写。'+index+'，'+log+'。'+(observed.volume===null?'增长口径待补。':
      (result.volumeComplete?'单份容量':'已知项下界')+'按已填各项合计，'+(data.years===0?'采用当期值。':'再按年增长 '+count.format(data.growthPercent)+'% 计算 '+data.years+' 年。')):'容量口径待核。';
  field('capacityFormula').textContent=valid&&(data.dataTb!==null||data.externalBackup!==null)?basis+backup:'';
  field('targetSummary').textContent=valid&&hasLoad?
    [api.scenes[data.scene],api.topologies[data.topology],api.hosts[data.host]].join(' · '):'';

  const shown=valid&&result.candidates.length>0;
  field('candidateSection').hidden=!shown;
  field('candidates').replaceChildren(...result.candidates.map(({id,label})=>{
    const li=document.createElement('li'),link=document.createElement('a');
    link.href=candidateLinks[id];
    if(id.startsWith('v6-'))link.addEventListener('click',event=>{
      if(!root.GoldenDBQuickDesk)return;
      event.preventDefault();
      root.GoldenDBQuickDesk.open(link);
    });
    link.textContent=label;
    if(id==='v7-distributed'){
      link.target='_blank';
      link.rel='noopener';
    }
    const note=id==='lite-v7'?' · 在专页核对构建、驱动与 PoC':id==='v7-distributed'?
      ' · 查看厂商产品公告；具体构建与部署拓扑需另查支持清单':' · 在专家规划中选择目标构建并核对标定';
    li.append(link,note);
    return li;
  }));
  const pending=field('pending');
  field('pendingSummary').textContent='查看待核对事项（'+result.pending.length+'）';
  pending.replaceChildren(...list(result.pending,true).children);
  field('drspLink').hidden=data.topology!=='twoSiteFourDcDrsp'||!valid||
    (data.siteInventory==='custom'&&!network.candidates.includes(data.topology));
  field('saveDraft').disabled=locked||!valid;
  updateChangeStatus();
  field('saveProject').disabled=locked||!valid;
  field('saveIntake').disabled=locked||!valid||(data.batch!=='present'&&[data.dataTb,data.tps,data.qps].every(v=>v===null));
  field('handoffHint').textContent=data.purpose==='expansion'?
    '扩容先导入并冻结现网基线。基础调研表用于对照，新增主机和放置需在专家页复算。':
    '切换到专业设计，会自动带入当前项目供对照。租户数据经预览、试算和确认后生效。跨电脑请下载完整项目交接。';
}
function chooseTenant(survey,index,confirmed=false){
  unitPreview=null;
  const tenant=survey?.tenants[index];
  if(!tenant)throw Error('请明确选择业务。');
  const conversion=tenant.capacity.unit==='TiB'?api.reviewTiB(tenant):null;
  // Only the new survey may contribute values. Never merge the previous project's form.
  const preview=api.assess({...defaults(),...api.fromIntake(conversion?.tenant??tenant),
    capacityConversion:conversion?api.TIB_CONVERSION:null,
    projectId:survey.project?.id??null,projectName:survey.project?.name??null});
  if(!preview.valid)throw Error(preview.issues[0].message);
  if(conversion&&!confirmed){
    pendingSurvey=survey;
    unitPreview={index,lines:conversion.lines};
    picker();
    showFile((survey.project?.id||'项目待确认')+' · '+tenant.name+' ['+tenant.tenantId+'] 使用 TiB。请核对后再替换当前项目。');
    return;
  }
  accept(preview.data,tenant,survey);
  showFile('已带入 '+tenant.name+' 的初筛字段。完整调研可在专家页继续对照。');
}
function cancelReading(message){
  sequence++;
  reading=false;
  pendingSurvey=null;
  unitPreview=null;
  field('wizardFile').value='';
  picker();
  showFile(message);
  render();
}
for(const [id,values] of Object.entries({scene:api.scenes,topology:api.topologies,compatibility:api.compatibility,
    host:api.hosts,failureScope:api.failureScopes,siteInventory:api.siteInventories})){
  options(id,values);
}
accept(defaults());
render();
function expire(source,history){
  const previous=field(source).value.trim();
  if(previous&&previous.length<=400&&!result.issues.some(problem=>problem.field===source))identity[history]=previous;
  field(source).value='';
}
function edited(id){
  if(busy()||!inputIds.includes(id))return;
  const value=readForm()[id];
  if(Object.is(result.data[id],value))return;
  if(id==='projectId'&&root.GoldenDBQuickDesk){
    if(!root.GoldenDBQuickDesk.allowSwitch()){field(id).value=result.data[id]??'';return;}
    root.GoldenDBQuickDesk.reset();
  }
  clearDownload();
  dirty=true;
  identity.revision++;
  if(id==='capacitySource'&&result.data.capacitySource&&!value&&!result.issues.some(v=>v.field===id))
    identity.previousCapacitySource=result.data.capacitySource;
  if(id==='onlineSource'&&result.data.onlineSource&&!value&&!result.issues.some(v=>v.field===id))
    identity.previousOnlineSource=result.data.onlineSource;
  if(id==='batchSource'&&result.data.batchSource&&!value&&!result.issues.some(v=>v.field===id))
    identity.previousBatchSource=result.data.batchSource;
  if(['batch','batchBasis','batchTransactions','batchSql','batchWindowSeconds','batchOverlap','batchSamples'].includes(id)||
    (id==='onlineBasis'&&result.data.batchOverlap==='present')||
    (id==='years'&&result.data.batchBasis==='planned'))
    expire('batchSource','previousBatchSource');
  if(id==='host')retainedHost=false;
  if(id==='capacityBasis'){
    field('dataTb').value='';
    if(value!=='current')for(const key of ['growthPercent','indexPercent','replicaLog'])field(key).value='';
  }
  if(id==='siteInventory'&&value!=='custom')for(const key of api.customSiteFields)field(key).value='';
  if(id==='remoteSiteCount')field('remoteCityCount').value='';
  if(['remoteSiteCount','remoteCityCount','localSiteCount'].includes(id))field('drspPair').value='';
  if(id==='failureScope'){
    field('rpoSeconds').value='';
    field('rtoSeconds').value='';
  }
  if(id==='scene')field('criticalDependency').value='unknown';
  if(id==='policy'&&value!=='project')field('policyRef').value='';
  if(id==='batch'&&value!=='present'){
    for(const key of ['batchTransactions','batchSql','batchWindowSeconds'])field(key).value='';
    field('batchOverlap').value=field('batchBasis').value='unknown';
    field('batchSamples').value='';
    field('batchEvidence').open=false;
  }
  if(['dataTb','years','growthPercent','capacityBasis','indexPercent','replicaLog','externalBackup'].includes(id))expire('capacitySource','previousCapacitySource');
  if(['tps','qps','onlineBasis'].includes(id)||(id==='years'&&result.data.onlineBasis==='planned'))expire('onlineSource','previousOnlineSource');
  render();
}
field('wizardInputs').addEventListener('input',event=>edited(event.target.id));
field('jumpToAdvice').addEventListener('click',()=>{
  if(busy())return;
  field('networkTitle').focus({preventScroll:true});
  field('resultPane').scrollIntoView({block:'start'});
});
field('nextCheck').addEventListener('click',()=>{
  const next=nextCheck(result);
  if(!busy()&&next)focusField(next[0]);
});
field('firstIssue').addEventListener('click',()=>{
  const first=result.issues.find(v=>inputIds.includes(v.field));
  if(!busy()&&first)focusField(first.field);
});
field('useRecommendation').addEventListener('click',()=>{
  if(busy()||!result.valid||!result.network.recommended)return;
  field('topology').value=result.network.recommended;
  edited('topology');
  field('targetFields').open=true;
});
field('reviewSamples').addEventListener('click',()=>{
  field('demandFields').open=field('batchEvidence').open=true;
  field('batchSamples').focus();
});
field('confirmUnit').addEventListener('click',()=>{
  if(reading||!pendingSurvey||!unitPreview)return;
  try{chooseTenant(pendingSurvey,unitPreview.index,true);}
  catch(error){picker();showFile(error.message,true);}
  render();
});
field('cancelImport').addEventListener('click',()=>cancelReading('导入已取消。已保留原项目。'));
field('resetWizard').addEventListener('click',()=>{
  if(!allowReplacement())return;
  cancelReading('');
  accept(defaults());
  for(const id of ['targetFields','demandFields','capacityDetails','batchEvidence','advancedFields','pendingDetails','textPanel','filePanel'])field(id).open=false;
  render();
});
for(const id of ['draftConfirm','handoffConfirm']){
  const button=field(id);
  button.addEventListener('click',()=>confirmDownload(button));
}
field('saveDraft').addEventListener('click',()=>
  save('draft','向导草稿','GoldenDB-项目初筛草稿.json',()=>api.draft(result)));
field('saveProject').addEventListener('click',()=>
  save('project','完整项目交接','不可采购草稿-GoldenDB-完整项目交接.json',()=>api.projectHandoff(result,original)));
field('saveIntake').addEventListener('click',()=>
  save('intake','基础调研','GoldenDB-基础业务调研.json',()=>api.handoff(result,original)));
field('intakeTenant').addEventListener('change',()=>{
  const value=field('intakeTenant').value;
  if(reading||value===''){picker();return;}
  if(!pendingSurvey&&activeSurvey?.tenants[Number(value)]===original)return;
  if(!pendingSurvey&&!allowReplacement()){picker();return;}
  try{chooseTenant(pendingSurvey||activeSurvey,Number(value));}
  catch(error){picker();showFile(error.message,true);}
  render();
  if(unitPreview)focusField('unitTitle');
});
function pastedBytes(text){
  const max=intake.LIMITS.bytes;
  if(text.length>max)throw Error('文本超过工具读取限额，请拆分后再导入。');
  if(!text.trim())throw Error('请先粘贴完整的 JSON 文本。');
  if(/[\uD800-\uDFFF]/u.test(text))throw Error('文本包含未配对的 Unicode 字符。');
  const bytes=new TextEncoder().encode(text);
  if(bytes.length>max)throw Error('文本超过工具读取限额，请拆分后再导入。');
  return bytes;
}
async function readLocalFile(file){
  try{return new Uint8Array(await file.arrayBuffer());}
  catch{throw Error('无法读取所选文件，请确认文件仍在本机并重新选择。JSON 也可粘贴导入。');}
}
// Both entry points must validate the entire payload before asking to replace a project.
async function importProject(file){
  const ticket=++sequence;
  let retry='';
  reading=true;
  pendingSurvey=null;
  unitPreview=null;
  picker();
  showFile('正在本机读取调研文件…');
  render();
  try{
    const workbook=!!file&&/\.xlsx$/i.test(file.name);
    const limit=workbook?xlsx.LIMITS.file:intake.LIMITS.bytes;
    if(file&&file.size>limit)throw Error('文件超过工具读取限额，请拆分调研文件。');
    const bytes=file?await readLocalFile(file):pastedBytes(field('importText').value);
    if(ticket!==sequence)return;
    const schema=!workbook?strict.parse(bytes).data?.schema:null;
    const project=[api.HANDOFF,api.LEGACY_HANDOFF].includes(schema);
    const draft=[api.SCHEMA,api.LEGACY_SCHEMA].includes(schema);
    if(project||draft){
      const restored=project?api.readProjectHandoff(bytes):{result:api.readDraft(bytes),original:null};
      if(!restored.result.valid)throw Error(restored.result.issues[0].message);
      const data=restored.result.data;
      if(!allowReplacement(revisionWarning(data,restored.original),!file)){
        showFile('已取消替换，保留当前项目。');
        return;
      }
      accept(data,restored.original);
      showFile(project?'已恢复完整项目交接，并按当前规则重新初筛。':'已恢复向导草稿，并按当前口径重新初筛。');
    }else{
      const imported=workbook?await xlsx.evaluate(bytes):intake.evaluate(bytes);
      if(ticket!==sequence)return;
      if(!imported.valid){
        const issue=imported.issues.find(v=>v.severity==='error');
        throw Error((issue?.location??issue?.path??'调研文件')+' · '+(issue?.message??'读取失败。'));
      }
      if(!allowReplacement('',!file)){
        showFile('已取消替换，保留当前项目。');
        return;
      }
      const doc=imported.document;
      if(doc.tenants.length===1)chooseTenant(doc,0);
      else{
        pendingSurvey=doc;
        showFile((doc.project?.id||doc.project?.name||'项目待确认')+' · 已读取 '+doc.tenants.length+' 个业务，请明确选择其中一个。切换将替换当前工作内容。');
      }
    }
  }catch(error){
    if(ticket===sequence){
      retry=file?'wizardFile':'importText';
      showFile(error.message+' 未替换原项目。',true,retry);
    }
  }finally{
    if(ticket===sequence){
      reading=false;
      field('wizardFile').value='';
      picker();
      render();
      // Focus after restoring the form height. Ignore superseded asynchronous reads.
      if(retry)focusField(retry);
      else if(unitPreview)focusField('unitTitle');
      else if(pendingSurvey)focusField('intakeTenant');
    }
  }
}
field('wizardFile').addEventListener('change',()=>{
  const file=field('wizardFile').files[0];
  if(file)return importProject(file);
});
field('importJson').addEventListener('click',()=>importProject(null));
field('importText').addEventListener('input',()=>{
  updateImportText();
  // A late file read or a previously parsed tenant must never consume a newer edit.
  if(busy())cancelReading('已取消上一次导入，保留原项目。请校验新文本。');
});
field('clearImportText').addEventListener('click',()=>{
  if(busy())return;
  clearImportText();
  field('importText').focus();
});
root.GoldenDBQuickDesk?.connect(()=>busy()||!result?.valid?null:api.projectHandoff(result,original));
field('wizardStartup').hidden=true;
})(globalThis);
