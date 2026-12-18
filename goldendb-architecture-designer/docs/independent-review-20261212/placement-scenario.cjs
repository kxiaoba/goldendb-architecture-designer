'use strict';
// Operate on synthetic inputs only. The release and read-only panels remain separate.
module.exports=async function checkPlacementPanel(){
 const g=id=>document.getElementById(id);
 const requireState=(ok,msg)=>{if(!ok)throw Error(msg);};
 const current=()=>GoldenDBProjectReleaseView.activeFreeze();
 const panel=g('deliveryReviewPlacement'),status=g('deliveryReviewStatus'),workbook=g('deliveryReviewWorkbook');
 const purpose=g('deliveryReviewPurpose'),baseline=g('deliveryReviewBaseline');
 const upload=async(el,bytes,name)=>{
  Object.defineProperty(el,'files',{configurable:true,value:[new File([bytes],name)]});
  await el.onchange();
 };
 resetForm();
 for(const [k,v] of Object.entries({designModule:'reverse',planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',
    reverseDeploymentMode:'local2az',reverseServerCount:32,reverseStorageMode:'legacy',businessHostModelSource:'component'}))g(k).value=v;
 render();
 const scope=g('implementationScope'),input=g('implementationCriteria');
 scope.value='replacement';scope.onchange();g('loadImplementationCriteria').click();
 requireState(input.value,g('implementationReviewStatus').textContent+' '+g('planningInputStatus').textContent);
 const criteria=JSON.parse(input.value);
 Object.assign(criteria,{changeId:'T13-SYNTHETIC',approvalRecord:'TEST-ONLY',approvalSha256:'1'.repeat(64),requireSameCenterDnRebuild:true});
 Object.assign(criteria.pilot,{deployment:'physical-v6-rowstore',buildSupportRef:'SYNTHETIC',buildSupportSha256:'2'.repeat(64)});
 for(const t of criteria.targets){
  Object.assign(t,{rpoTargetSeconds:0,rtoTargetSeconds:120});
  Object.assign(t.method,{probeId:'synthetic',intervalSeconds:30,steadyWindows:1,minRequests:4,minGoodPerSecond:1,maxP99Ms:200,maxErrorsPermille:10,confirmationWindowSeconds:300});
 }
 input.value=JSON.stringify(criteria);input.oninput();
 const freeze=async()=>{
  requireState(!g('freezeImplementation').disabled,'冻结按钮不可用');
  await g('freezeImplementation').onclick();
  requireState(current(),g('implementationReviewStatus').textContent);
  return current();
 };
 const first=await freeze();
 await g('buildFrozenDelivery').onclick();
 const link=g('downloadFrozenDelivery');
 requireState(!link.hidden,g('deliveryBuildStatus').textContent);
 const bytes=new Uint8Array(await (await fetch(link.href)).arrayBuffer());
 const original=await GoldenDBProjectDelivery.inspect(bytes);
 const parts=GoldenDBProjectDeliveryZip.read(bytes);
 const select=async value=>{purpose.value=value;purpose.onchange();};
 const verify=async()=>{
  requireState(!g('checkFrozenDelivery').disabled,'复核按钮不可用');
  await g('checkFrozenDelivery').onclick();
  requireState(!workbook.disabled,status.textContent);
 };
 await select('history');await upload(g('deliveryReviewFile'),bytes,'old.zip');await verify();
 requireState(panel.textContent.includes('冻结摘要一致'),panel.textContent);
 const same=panel.textContent;
 await upload(workbook,parts.get(GoldenDBProjectDelivery.types.full),'renamed.xlsx');
 requireState(g('deliveryReviewWorkbookStatus').textContent.includes('完整工作簿副本'),'原件角色不符');
 // Editing the real planning input must withdraw the comparison without closing history.
 g('reverseServerCount').value='34';render();
 requireState(current()===null&&link.hidden&&!link.hasAttribute('href')&&panel.textContent.includes('尚未冻结'),'旧落位或下载链接残留');
 const expanded=await freeze();
 requireState(expanded!==first&&panel.textContent.includes('32 台，当前 34 台')&&panel.textContent.includes('落位未变')&&!panel.querySelector('li'),panel.textContent);
 const unchanged=panel.textContent;
 g('reverseServerCount').value='24';render();
 const second=await freeze();
 requireState(first!==second&&panel.textContent.includes('冻结摘要不同')&&panel.querySelectorAll('li').length===46,panel.textContent);
 const changed=panel.firstElementChild.textContent;
 for(const el of panel.querySelectorAll('details'))el.open=true;
 requireState(status.textContent.includes('历史只读')&&g('deliveryReviewWorkbookStatus').textContent.includes('完整工作簿副本'),'历史核对丢失');
 const overflow=panel.clientWidth?panel.scrollWidth-panel.clientWidth:null;
 const expandedDetails=panel.querySelectorAll('details[open]').length;
 requireState(expandedDetails===2,'未展开两侧差异');
 // Only the synthetic fixture uses an in-memory baseline. Production requires an independent order.
 await select('current');
 const base={...GoldenDBProjectDelivery.baselineTemplate('current'),approvedOrder:criteria.changeId,
   packageChangeId:criteria.changeId,freezeSha256:first,manifestSha256:original.manifestSha256};
 baseline.value=JSON.stringify(base);baseline.oninput();await verify();
 requireState(status.textContent.includes('仅历史只读')&&panel.textContent.includes('冻结摘要不同'),status.textContent);
 const stale=status.textContent;
 input.oninput();
 requireState(!panel.textContent&&!status.textContent&&workbook.disabled,'已撤销方案残留当前工单对照');
 await select('rollback');
 baseline.value=JSON.stringify({...base,purpose:'rollback',approvedOrder:'SYNTHETIC-ROLLBACK'});baseline.oninput();
 await verify();
 requireState(!panel.textContent&&status.textContent.includes('工单基线匹配'),status.textContent);
 return {first,expanded,second,same,unchanged,changed,stale,overflow,revoked:true,rollbackIndependent:true};
};
