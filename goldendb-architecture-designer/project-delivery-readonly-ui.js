(function(root){
'use strict';
const $=id=>document.getElementById(id),api=root.GoldenDBProjectDelivery, v3=root.GoldenDBProjectReleaseReview;
const upload=$('deliveryReviewFile'),purpose=$('deliveryReviewPurpose'),baseline=$('deliveryReviewBaseline'),check=$('checkFrozenDelivery');
if(!upload||!api)return;
const status=$('deliveryReviewStatus'), details=$('deliveryReviewDetails'), form=$('deliveryReviewTemplate');
const workbook=$('deliveryReviewWorkbook'), workbookStatus=$('deliveryReviewWorkbookStatus');
const placement=$('deliveryReviewPlacement');
function showPlacement(){
 if(!placement)return;
 placement.replaceChildren();
 if(!verified?.alignment||purpose.value==='rollback')return;
 const view=root.GoldenDBProjectReleaseView;
 const note=text=>{const p=document.createElement('p');p.textContent=text;placement.append(p);};
 const diff=view?.comparePlacement?.(verified);
 if(!diff){
  if(view?.activeFreeze?.()===null)note('当前方案尚未冻结。重新冻结后可对照包内的实例落位。');
  return;
 }
 if(!diff.comparable){
  note('无法确认调研项目、变更单、规划入口和实施用途一致，未对照实例落位。');
  return;
 }
 if(diff.sameFreeze){
  note('冻结摘要一致，包内与当前方案的 '+diff.common+' 条实例落位记录一致。');
  return;
 }
 const {packageOnly,currentOnly}=diff;
 note('冻结摘要不同。包内规划主机 '+diff.packageHosts+' 台，当前 '+diff.currentHosts+' 台。实例落位相同 '+diff.common+' 条，仅在包内 '+packageOnly.length+' 条，仅在当前方案 '+currentOnly.length+' 条。');
 if(!packageOnly.length&&!currentOnly.length){
  note('实例落位未变。请另核对主机清单、规格和验收标准。');
  return;
 }
 for(const [title,items] of [['仅在包内',packageOnly],['仅在当前方案',currentOnly]]){
  if(!items.length)continue;
  const panel=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('ul');
  summary.textContent=title+'（'+items.length+' 条）';
  for(const c of items){
   const row=document.createElement('li');
   row.textContent=c.hostId+' · 逻辑中心 '+c.zone+' · '+c.type+' · 租户 '+(c.tenantId??'—')+' · '+c.group+' · '+c.role+' · 实例 ID '+c.id;
   list.append(row);
  }
  panel.append(summary,list);placement.append(panel);
 }
}
let generation=0, workbookGeneration=0, busy=false, verified=null;
function clearWorkbook(){
 verified=null;workbookGeneration++;placement?.replaceChildren();
 if(workbook)workbook.value='';
 if(workbookStatus)workbookStatus.textContent='';
}
function sync(){
 baseline.disabled=purpose.value==='history';
 if(form)form.disabled=busy||baseline.disabled;
 if(workbook)workbook.disabled=busy||!verified;
 check.disabled=busy||!upload.files.length||(purpose.value!=='history'&&!baseline.value.trim());
}
function reset(){
 generation++;busy=false;clearWorkbook();details.replaceChildren();status.textContent='';sync();
}
root.GoldenDBDeliveryReadOnly={onFreezeChange(){if(purpose.value==='current')reset();else showPlacement();}};
upload.onchange=reset;purpose.onchange=reset;baseline.oninput=reset;
if(form)form.onclick=()=>{
 if(form.disabled)return;
 const data=api.baselineTemplate(purpose.value);
 const blob=new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json;charset=utf-8'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='GoldenDB-空白包外基线-'+data.purpose+'.json';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),15000);
};
if(workbook&&workbookStatus)workbook.onchange=async()=>{
 const attempt=++workbookGeneration, context=verified, file=workbook.files[0];
 workbookStatus.textContent='';
 if(!context||!file||busy)return;
 workbookStatus.textContent='正在本机计算工作簿摘要…';
 try{
  if(!/\.xlsx$/i.test(file.name)||file.size>api.MAX||file.size===0)throw Error('请选择非空、≤ 64 MiB 的 XLSX。');
  const r=await api.compareWorkbook(context,new Uint8Array(await file.arrayBuffer()));
  if(attempt!==workbookGeneration||context!==verified)return;
  workbookStatus.textContent=(r.classification==='exact-member'
   ?'字节一致：是已核包的'+(r.role==='full'?'完整':'精简')+'工作簿副本。只证明字节一致，不能独立签审。'
   :'字节不一致：不是已核包中的任一工作簿原件。即使保留冻结首表，也不能替代冻结包；来源需人工核实。')
   +' 工作簿 SHA-256 '+r.sha256;
 }catch(e){if(attempt===workbookGeneration&&context===verified)workbookStatus.textContent='对照中止：'+e.message;}
};
check.onclick=async()=>{
 if(check.disabled)return;
 const attempt=++generation,selected=purpose.value,file=upload.files[0];
 busy=true;clearWorkbook();details.replaceChildren();status.textContent='正在只读核对 ZIP、冻结、各文件摘要和包外工单…';sync();
 try{
  if(file.size>api.MAX)throw Error('项目 ZIP 不可超过 64 MiB。');
  if(selected!=='history'&&baseline.value.length>16384)throw Error('包外基线超出输入限额。');
  const expected=selected==='history'?null:v3.read(new TextEncoder().encode(baseline.value));
  const r=await api.inspect(new Uint8Array(await file.arrayBuffer()),{baseline:expected,purpose:selected,activeFreeze:root.GoldenDBProjectReleaseView?.activeFreeze?.()});
  if(attempt!==generation)return;
  status.textContent=r.status+'。未认证签名，不放行生产。';
  const add=t=>{const p=document.createElement('p');p.textContent=t;details.append(p);};
  add('变更单 '+r.manifest.changeId+'；构建 '+r.manifest.build+'；制品 '+r.manifest.entries.length+' 项。');
  if(r.alignment)add('逐项核对一致。'+r.alignment.hosts+' 台规划主机，其中 '+r.alignment.idleHosts+' 台无实例。两张图、两份工作簿和实施清单共用 '+r.alignment.components+' 个实例编号。项目与修订 · '+r.alignment.project);
  else add('旧版未提供完整的逐实例对照表，仅保留历史核查结果。');
  add('冻结 SHA-256 '+r.manifest.freezeSha256);
  add('清单 SHA-256 '+r.manifestSha256);
  if(r.report){
   add('当前时点的演练原件复核：'+r.report.status);
   for(const v of r.report.measurements)add(v3.measurementText(v));
   for(const v of r.report.issues)add((v.severity==='error'?'阻断：':'待核：')+v.message);
  }else add('未附已核对的演练材料，此包仅为评审草案。');
  const list=document.createElement('ul');
  for(const entry of r.manifest.entries){
   const row=document.createElement('li');
   row.textContent=entry.role+'｜'+entry.path+(entry.originalName?'（原件：'+entry.originalName+'）':'')+'｜'+entry.bytes+' 字节';
   list.append(row);
  }
  details.append(list);verified=r;showPlacement();
 }catch(e){if(attempt===generation)status.textContent='复核中止：'+e.message;}
 finally{if(attempt===generation){busy=false;sync();}}
};
sync();
})(globalThis);
