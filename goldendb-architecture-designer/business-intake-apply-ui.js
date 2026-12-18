(function(root){'use strict';const api=root.GoldenDBBusinessDemandApply,$=id=>document.getElementById(id);let reviewed=null,last=null,epoch=0,busy=false;const mapping=()=>root.GoldenDBBusinessMappingView.report(),trial=()=>root.GoldenDBBusinessTrialView.report(),context=()=>getBusinessMappingContext();
function showRecord(history){
 const status=$('businessDemandApplyStatus'),save=$('saveBusinessDemandRecord');
 save.disabled=busy||!last;
 save.textContent=history&&last?'保存上次应用记录':'保存应用记录';
 if(!last){status.textContent='尚未应用调研需求。';return;}
 const summary=history?'上次操作（历史记录） · '+last.status+'。当前输入须重新对照、试算和确认。':last.status+'。'+last.message;
 status.textContent=summary+(last.specialReview?' '+last.specialReview:'');
}
function clearReview(){
 epoch++;reviewed=null;
 $('businessDemandConfirm').checked=false;$('businessPolicyConfirm').checked=false;
 $('businessPolicyConfirmRow').hidden=true;$('businessDemandWritePreview').replaceChildren();
 $('commitBusinessDemand').disabled=true;
 try{api.review(mapping(),trial(),context());$('reviewBusinessDemand').disabled=busy;}
 catch{$('reviewBusinessDemand').disabled=true;}
}
function invalidate(){
 clearReview();
 if(!busy)showRecord(true);
}
const labels={name:'业务名称',businessDataBasis:'容量时点',businessCapacityProjection:'租户容量年限与年增长率',dataTb:'当前表数据TB',businessPlannedDataTb:'目标期单份总量TB',businessPlannedDataYears:'目标年限',dnIndexPercent:'索引/表数据比例%',dnTenantLogTb:'随副本日志TB',dnExternalBackupTb:'独立备份TB',businessOnlineLoadBasis:'联机负载时点',transactionTps:'数据库事务TPS',qps:'SQL QPS',dnLocalTxnTps:'DN本地事务TPS',dnLocalQps:'DN本地SQL QPS',businessDemandSources:'容量/联机/跑批来源',businessIntakeOrigin:'原始调研记录',cnSizingMode:'CN规格方式',cnCores:'单CN物理核',cnMemoryGb:'单CN内存GB',dnSizingMode:'DN规格方式',dnCores:'单DN物理核',dnMemoryGb:'单DN内存GB',cnPerAzManual:'CN数量是否手工',cnPerAz:'每生产中心CN数',minShardsManual:'Group数量是否手工',minShards:'DN Group数',replicaCount:'每Group数据副本',followReplicaRecommendation:'副本数跟随部署模式'};
const value=v=>v===null?'未提供':v==='current'?'当前量':v==='planned'?'目标期量（已含增长）':typeof v==='string'?v:JSON.stringify(v);
function sync(){ $('commitBusinessDemand').disabled=busy||!reviewed||!$('businessDemandConfirm').checked||(reviewed.policyChanges.length>0&&!$('businessPolicyConfirm').checked); }
$('businessDemandConfirm').onchange=()=>{epoch++;sync();};$('businessPolicyConfirm').onchange=()=>{epoch++;sync();};
$('reviewBusinessDemand').onclick=()=>{
 if(busy)return;
 try{
  if(last)$('saveBusinessDemandRecord').textContent='保存上次应用记录';
  reviewed=api.review(mapping(),trial(),context());const box=$('businessDemandWritePreview');box.replaceChildren();const p=document.createElement('p');p.textContent='将应用 '+reviewed.rows.length+' 项差异，涉及 '+new Set(reviewed.rows.map(r=>r.targetTenantId)).size+' 个现有租户；保留全部高级原文，撤销旧核验标记。当前试算仍有 '+reviewed.warnings.filter(c=>c.severity==='blocking').length+' 项约束缺口。';const d=document.createElement('details'),s=document.createElement('summary'),list=document.createElement('ul');s.textContent='核对全部写入字段及前后值';for(const row of reviewed.rows){const li=document.createElement('li');li.textContent=row.targetTenantId+' / '+(labels[row.field]??row.field)+'：';if(['businessDemandSources','businessIntakeOrigin'].includes(row.field)){const details=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('pre');summary.textContent=row.field==='businessIntakeOrigin'?'来源业务 '+row.sourceTenantId+'（展开核对完整原文）':'展开核对三类来源';body.textContent=value(row.before)+' → '+value(row.after);details.append(summary,body);li.append(details);}else li.append(document.createTextNode(value(row.before)+' → '+value(row.after)));list.append(li);}d.append(s,list);
  box.append(p);
  if(reviewed.specialReview){
   const note=document.createElement('p');
   note.textContent=reviewed.specialReview;
   box.append(note);
  }
  box.append(d);
  $('businessDemandConfirm').checked=false;$('businessPolicyConfirm').checked=false;$('businessPolicyConfirmRow').hidden=!reviewed.policyChanges.length;$('businessDemandApplyStatus').textContent='请确认差异和仍存在的缺口后应用；采购及生产审批须另行完成。';sync();}catch(e){invalidate();$('businessDemandApplyStatus').textContent=e.message;}};
$('commitBusinessDemand').onclick=async()=>{
 if(busy||!reviewed)return;
 const ticket=epoch,m=mapping(),t=trial(),snapshot=reviewed;
 const ack={demand:$('businessDemandConfirm').checked,policy:$('businessPolicyConfirm').checked};
 busy=true;sync();$('reviewBusinessDemand').disabled=true;$('saveBusinessDemandRecord').disabled=true;
 $('businessDemandApplyStatus').textContent='正在重新核对并应用需求…';
 try{
  await new Promise(r=>requestAnimationFrame(r));
  if(ticket!==epoch){
   // The current tenant may have changed. Do not attach its data to the cancelled attempt.
   last=api.record({specialReview:snapshot.specialReview},{message:'当前输入或确认已变化，本次未应用；请重新对照和确认。'});
   return;
  }
  last=applyBusinessMappingDemand(m,t,ack);
  if(last.applied){
   // The planning transaction has finished. A view error cannot turn it into a failed write.
   try{root.GoldenDBProfessionalView?.applied(m,last.revision);}
   catch{last.message+=' 快速页摘要未更新，请在专业页核对本次应用记录。';}
  }
 }catch(e){last=api.record(snapshot,{message:e.message});}
 finally{busy=false;clearReview();showRecord(false);}
};
$('saveBusinessDemandRecord').onclick=()=>{if(!last)return;const url=URL.createObjectURL(new Blob([JSON.stringify(last,null,2)+'\n'],{type:'application/json;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='不可采购草稿-GoldenDB-需求应用记录.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
root.GoldenDBBusinessDemandWriteView={invalidate,record:()=>last?JSON.parse(JSON.stringify(last)):null,review:()=>reviewed?JSON.parse(JSON.stringify(reviewed)):null};invalidate();
})(globalThis);
