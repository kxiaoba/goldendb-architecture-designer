(function(root){'use strict';const api=root.GoldenDBBusinessIntakeMapping,intake=root.GoldenDBBusinessIntake,$=id=>document.getElementById(id);let token=0,bytes=null,checked=null,report=null,bindings=new Map(),pending=false,projectFile=null;
const context=()=>getBusinessMappingContext();
function paintProject(project){
  const box=$('projectHandoffContext');
  box.replaceChildren();
  box.hidden=!project;
  if(!project)return;
  const api=root.GoldenDBPlanningWizard,apiMapping=root.GoldenDBBusinessIntakeMapping,{result,original}=project,d=result.data;
  const h=document.createElement('h3');h.textContent='项目交接 · 只读';
  const note=document.createElement('p');note.textContent='此处是业务声明。目标组网须手工对齐。当前量的增长与年限只在匹配租户中试算，原全局参数和其他租户不变。缺项须补充后才能试算。';
  const summary=document.createElement('ul'), value=v=>v??'待确认';
  for(const line of [
    (d.projectId?'项目 '+d.projectId:'项目待确认')+' / '+(d.tenantId??'业务编号待确认')+' / 修订 '+d.revision,
    api.failureScopes[d.failureScope]+' / '+api.siteInventories[d.siteInventory]+' · '+result.network.title,
    ...(result.network.specialReview?[result.network.specialReview]:[]),
    ...(result.network.inventory?[result.network.inventory,...(d.siteMemo?['站点备注（仅供对照） · '+d.siteMemo]:[])]:[]),
    result.network.task,
    '容量来源 '+value(d.capacitySource)+' / 负载来源 '+value(d.onlineSource),
    ...(d.capacityConversion?['导入时由 TiB 换算为 TB。以下为导入时对照，后续修改以当前字段为准。',...api.reviewTiB(original).lines]:[]),
    ...(d.previousCapacitySource||d.previousOnlineSource?['既往来源已失效，仅供对照。'+[d.previousCapacitySource,d.previousOnlineSource].filter(Boolean).join(' / ')]:[]),
    api.scenes[d.scene]+' / '+({new:'新建',replacement:'数据库替换',expansion:'扩容'}[d.purpose]??'用途待确认')+' / '+api.compatibility[d.compatibility],
    '容灾：'+api.topologies[d.topology]+'；RPO '+value(d.rpoSeconds)+' 秒 / RTO '+value(d.rtoSeconds)+' 秒',
    '容量：'+value(d.dataTb)+' TB（'+({current:'当前业务数据总量（单实例／单租户）',planned:'目标期单份净量'}[d.capacityBasis]??'口径待确认')+'），年增长 '+value(d.growthPercent)+'%，目标期 '+value(d.years)+' 年',
    '负载：'+value(d.qps)+' QPS / '+value(d.tps)+' TPS；'+api.hosts[d.host],
    ...(result.batchReview?[
      '跑批窗口 · '+result.batchReview.title+'。仅供核对，不自动写入联机或分池参数。',
      '工作量时点 '+({current:'当前',planned:'目标期'}[d.batchBasis]||'待核')+' / 来源 '+value(d.batchSource),
      '跑批需求 '+value(d.batchTransactions)+' 笔事务 / '+value(d.batchSql)+' 条 SQL / '+value(d.batchWindowSeconds)+' 秒',
      ...(d.previousBatchSource?['既往跑批来源已失效 · '+d.previousBatchSource]:[]),
      ...result.batchReview.lines
    ]:[]),
    '初筛：'+result.stage+'，'+result.conclusion+(result.batchReview?'（仅联机与容量）':'')
  ]){const li=document.createElement('li');li.textContent=line;summary.append(li);}
  if(result.batchReview?.timeline.length){
    const trace=document.createElement('details'),title=document.createElement('summary'),items=document.createElement('ul');
    title.textContent='逐段核对完成量（'+result.batchReview.timeline.length+' 段）';
    for(const line of result.batchReview.timeline){
      const li=document.createElement('li');li.textContent=line;items.append(li);
    }
    trace.append(title,items);box.append(h,note,summary,trace);
  }else box.append(h,note,summary);
  const details=document.createElement('details'),label=document.createElement('summary'),raw=document.createElement('pre');
  label.textContent='完整交接字段和原调研（如有）';
  raw.style.whiteSpace='pre-wrap';raw.style.overflowWrap='anywhere';
  raw.textContent=JSON.stringify({inputs:d,originalTenant:original},null,2);
  details.append(label,raw);box.append(details);
  if(project.document){
    const field=document.createElement('label'),control=document.createElement('select');
    field.textContent='确认本业务的试算形态（须与专家当前租户一致）';
    control.id='projectHandoffShape';
    control.append(new Option('请选择',''),new Option('集中式','centralized'),new Option('分布式','distributed'));
    const changed=()=>{report=null;root.GoldenDBBusinessTrialView?.invalidate();
      $('saveBusinessMapping').disabled=true;$('businessMappingRows').replaceChildren();
      $('businessMappingStatus').textContent='项目确认或专项补充已变化，请重新预览差异。';};
    control.onchange=changed;
    field.append(control);box.append(field);
    const missing=document.createElement('details'),title=document.createElement('summary'),tenant=project.document.tenants[0];
    title.textContent='补充本次试算尚缺的专项数据（不覆盖原值）';missing.append(title);
    for(const [key,[part,name,label,type]] of Object.entries(apiMapping.supplementFields??{})){
      if(tenant[part][name]!=null||part==='capacity'&&tenant.capacity.basis!=='current'&&['indexPercent','replicaLog'].includes(name))continue;
      const tag=document.createElement('label'),input=document.createElement('input');
      tag.textContent=label;input.id='handoffSupplement-'+key;input.type=type;
      if(type==='number'){input.min='0';input.step='any';}else input.maxLength=400;
      input.oninput=changed;tag.append(input);missing.append(tag);
    }
    if(missing.children.length>1)box.append(missing);
  }
}
function invalidate(){token++;pending=false;report=null;root.GoldenDBBusinessTrialView?.invalidate();$('saveBusinessMapping').disabled=true;$('businessMappingRows').replaceChildren();problems(checked?.issues??[]);$('businessMappingStatus').textContent=bytes?'当前规划已变化，请重新预览差异；旧对照已撤销。':'尚未导入调研；当前参数保持不变。';$('previewBusinessMapping').disabled=!checked?.valid;if(checked?.valid)paintBindings();}
function problems(items){const box=$('businessMappingIssues');box.replaceChildren();const list=xs=>{const ul=document.createElement('ul');for(const i of xs){const li=document.createElement('li');li.textContent=(i.location??i.path)+'：'+i.message;ul.append(li);}return ul;};if(items.length){box.append(list(items.slice(0,4)));if(items.length>4){const d=document.createElement('details'),s=document.createElement('summary');s.textContent='其余 '+(items.length-4)+' 项（全部保留）';d.append(s,list(items.slice(4)));box.append(d);}}}
function paintBindings(){const box=$('businessMappingBindings');box.replaceChildren();if(!checked?.valid)return;let current;try{current=context();}catch{return;}for(const source of checked.document.tenants){const row=document.createElement('div'),label=document.createElement('label'),span=document.createElement('span'),select=document.createElement('select');row.className='business-mapping-bind';span.textContent=source.name+' ['+source.tenantId+']';label.textContent='对应的当前租户';select.dataset.businessSourceId=source.tenantId;select.append(new Option('明确选择，不按同名猜测',''));for(const t of current.tenants)select.append(new Option(t.name+' ['+t.tenantId+']',t.tenantId));select.value=bindings.get(source.tenantId)??'';select.onchange=()=>{bindings.set(source.tenantId,select.value);report=null;root.GoldenDBBusinessTrialView?.invalidate();$('saveBusinessMapping').disabled=true;$('businessMappingRows').replaceChildren();problems(checked.issues);$('businessMappingStatus').textContent='对应关系已改变，请重新预览。';};label.append(select);row.append(span,label);box.append(row);}}
function display(value){const text=value===null?'未提供':typeof value==='string'?value:JSON.stringify(value);return text.length>600?text.slice(0,600)+'（展示截断；保存记录保留完整值）':text;}
function paint(){const r=report;$('saveBusinessMapping').disabled=!r||!api.isCurrent(r,context());$('businessMappingStatus').textContent=r?r.status+'；'+r.rows.length+' 条字段记录。'+r.limitation:'未形成对照';problems(r?.issues??[]);const table=document.createElement('table'),head=document.createElement('tr');for(const label of ['目标字段','当前值','调研映射值','处理','口径/原因','来源业务ID','当前租户ID']){const th=document.createElement('th');th.textContent=label;head.append(th);}table.append(head);const names={name:'业务名称',businessDataBasis:'容量时点',businessCapacityProjection:'专家采用的租户年限与年增长率',dataTb:'当前业务数据总量 TB',businessPlannedDataTb:'目标期单份总量 TB',businessPlannedDataYears:'目标期年限',dnIndexPercent:'索引/表数据比例 %',dnTenantLogTb:'随副本日志 TB',dnExternalBackupTb:'独立备份池 TB',businessOnlineLoadBasis:'联机负载时点',transactionTps:'数据库事务 TPS',qps:'SQL QPS',dnLocalTxnTps:'DN本地事务 TPS',dnLocalQps:'DN本地 SQL QPS',cnSizingMode:'CN规格方式',cnCores:'单CN物理核',cnMemoryGb:'单CN标称内存 GB',dnSizingMode:'DN规格方式',dnCores:'单DN物理核',dnMemoryGb:'单DN标称内存 GB',cnPerAzManual:'CN数量是否手工',cnPerAz:'每生产中心 CN 数',minShardsManual:'Group数量是否手工',minShards:'DN Group 数',replicaCount:'每Group数据副本',followReplicaRecommendation:'副本数跟随部署模式',businessDemandSources:'容量/联机/跑批来源',businessDemandSource:'原共用来源',businessIntakeOrigin:'调研原始记录'};const value=(row,side)=>{const v=row[side];if(row.field==='businessCapacityProjection'&&v==null)return '全局：'+r.binding.context.inputs.years+' 年，年增长系数 '+r.binding.context.inputs.growthFactor;if(row.field==='businessIntakeOrigin')return v==null?'未提供':'原始业务ID与调研记录已保留，保存记录可查';if(row.field==='businessDemandSources'&&v)return ['capacity','online','batch'].map((k,i)=>['容量','联机','跑批'][i]+'：'+(v[k]??'待补')).join('；');if(['businessDataBasis','businessOnlineLoadBasis'].includes(row.field))return v==='planned'?'目标期量（已含增长）':v==='current'?'当前量':display(v);return display(v);};for(const row of r?.rows??[]){const tr=document.createElement('tr');for(const v of [names[row.field]??row.field,value(row,'before'),value(row,'after'),row.state,row.reason,row.sourceTenantId,row.targetTenantId]){const td=document.createElement('td');td.textContent=v;tr.append(td);}table.append(tr);}$('businessMappingRows').replaceChildren(table);root.GoldenDBBusinessTrialView?.invalidate();}
$('businessMappingFile').onchange=()=>readMapping($('businessMappingFile').files[0]);
async function readMapping(file){
const current=++token;bytes=null;checked=null;report=null;projectFile=null;root.GoldenDBBusinessTrialView?.invalidate();bindings.clear();paintProject(null);pending=!!file;$('saveBusinessMapping').disabled=true;$('previewBusinessMapping').disabled=true;$('businessMappingRows').replaceChildren();$('businessMappingBindings').replaceChildren();problems([]);$('businessMappingStatus').textContent=file?'正在读取调研…':'未选择文件';if(!file)return;try{const xlsx=/\.xlsx$/i.test(file.name),reader=root.GoldenDBBusinessIntakeXlsx;if(file.size>(xlsx?reader.LIMITS.file:intake.LIMITS.bytes))throw Error(xlsx?'XLSX 超过 2 MiB 工具限额':'调研文件超过512KiB工具保护');const read=new Uint8Array(await file.arrayBuffer());if(current!==token)return;const wizard=root.GoldenDBPlanningWizard;
let schema=null;
if(!xlsx){try{schema=root.GoldenDBStrictJsonSource.parse(read).data?.schema;}catch{/* Legacy intake returns its own diagnostics. */}}
const project=[wizard.HANDOFF,wizard.LEGACY_HANDOFF].includes(schema)?wizard.readProjectHandoff(read):null;
if(current!==token)return;
if(project&&!project.document){
  pending=false; paintProject(project);
  $('businessMappingStatus').textContent='已恢复项目背景；没有可映射的租户容量或负载，当前规划未改。';
  return true;
}
const result=project?intake.evaluate(JSON.stringify(project.document)):xlsx?await reader.evaluate(read):intake.evaluate(read);
if(current!==token)return;
bytes=project||xlsx?(result.valid?new TextEncoder().encode(JSON.stringify(result.document)):null):read;checked=result;pending=false;
if(project){projectFile=wizard.projectHandoff(project.result,project.original);paintProject(project);}problems(checked.issues);$('businessMappingStatus').textContent=checked.status+(checked.valid?'。请选择对应租户再预览。':'。请修正后重新选择文件。');paintBindings();$('previewBusinessMapping').disabled=!checked.valid;return checked.valid;}catch(e){if(current!==token)return;pending=false;problems([{path:'$',message:e.message}]);$('businessMappingStatus').textContent='读取失败；当前规划未改。';}};
function selectedProject(){
 if(!projectFile)return null;
 const supplement={};
 for(const [key,config] of Object.entries(api.supplementFields)){
   const field=$('handoffSupplement-'+key);
   if(field?.validity.badInput)throw Error(config[2]+'不是有效的数值。');
   const value=field?.value.trim();
   if(value)supplement[key]=config[3]==='number'?Number(value):value;
 }
 return {file:projectFile,shape:$('projectHandoffShape').value,supplement};
}
$('previewBusinessMapping').onclick=()=>{if(!bytes||!checked?.valid)return;try{report=api.evaluate(bytes,context(),[...bindings].filter(([,id])=>id).map(([sourceTenantId,targetTenantId])=>({sourceTenantId,targetTenantId})),selectedProject());}catch(error){report=null;problems([{path:'$handoff',message:error.message}]);$('businessMappingStatus').textContent='补充值未通过，不能试算。';return;}
const workbookLocations=new Map(checked.issues.filter(issue=>issue.location).map(issue=>[issue.path,issue.location]));
report.issues=report.issues.map(issue=>workbookLocations.has(issue.path)?{...issue,location:workbookLocations.get(issue.path)}:issue);
paint();};
$('clearBusinessMapping').onclick=()=>{token++;pending=false;bytes=null;checked=null;report=null;projectFile=null;root.GoldenDBBusinessTrialView?.invalidate();bindings.clear();paintProject(null);$('businessMappingFile').value='';$('businessMappingBindings').replaceChildren();invalidate();};
$('saveBusinessMapping').onclick=()=>{if(!report||!api.isCurrent(report,context())){invalidate();return;}const blob=new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='只读对照-不可应用-GoldenDB业务调研.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
// The connected view follows the same parser, preview and approval path as a local file.
async function receiveProject(file){
 const data=new TextEncoder().encode(JSON.stringify(file));
 root.GoldenDBPlanningWizard.readProjectHandoff(data);
 $('businessMappingFile').value='';
 return readMapping({name:'project.json',size:data.byteLength,arrayBuffer:async()=>data.buffer});
}
root.GoldenDBBusinessMappingView={invalidate,receiveProject,report:()=>report?JSON.parse(JSON.stringify(report)):null,pending:()=>pending};
})(globalThis);
