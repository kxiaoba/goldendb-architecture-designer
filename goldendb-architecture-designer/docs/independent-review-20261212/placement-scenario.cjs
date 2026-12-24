'use strict';
// Operate on synthetic inputs only. The release and read-only panels remain separate.
module.exports=async function checkPlacementPanel(readDownload,saveFixture,inspectFilter){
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
 for(const [i,t] of criteria.loadTargets.entries())Object.assign(t,{probeId:'business',intervalSeconds:30,
  startAt:'2026-12-01T07:0'+i+':00Z',endAt:'2026-12-01T07:0'+(i+1)+':00Z',
  minGoodPerSecond:33,maxErrorsPermille:10,maxP99Ms:200});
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
 const record=readDownload?await readDownload('rebuildTemplate'):GoldenDBProjectDelivery.rebuildTemplate(original);
 requireState(record.binding.freezeSha256===first&&record.binding.manifestSha256===original.manifestSha256,'模板与项目包不符');
 const recordFile=g('rebuildFile'),recordStatus=g('rebuildStatus'),recordReport=g('rebuildReport');
 requireState(!recordFile.disabled&&record.rows.filter(r=>r.kind==='组件').length===43,'未绑定已核项目');
 const initialStatus=status.textContent;
 record.environmentId='SYNTHETIC-LAB-45';record.operator='TEST-ONLY';
 const moved=record.rows.find(r=>r.kind==='组件');
 // Simulate a move with unchanged build and monitoring results, all under one test reference.
 for(const row of record.rows.filter(r=>r.id===moved.id&&['组件','构建','监控'].includes(r.kind))){
  row.actual={...row.expected};row.evidenceRef='TEST-REF';
 }
 moved.actual.hostId='SYNTHETIC-WRONG';
 for(const r of record.rows.filter(r=>r.kind==='主机').slice(0,11))r.evidenceRef='TEST-REF';
 const corrected=structuredClone(record);
 corrected.rows.find(r=>r.kind==='组件'&&r.id===moved.id).actual.hostId=moved.expected.hostId;
 corrected.rows.reverse();
 const mixed=structuredClone(corrected);
 const replaced=mixed.rows.filter(r=>r.kind==='主机'&&r.evidenceRef==='TEST-REF');
 replaced[0].evidenceRef='TEST-REF-OTHER';
 replaced[1].evidenceRef='';
 const added=mixed.rows.find(r=>r.kind==='主机'&&!r.evidenceRef&&r!==replaced[1]);
 added.evidenceRef='TEST-REF';
 if(saveFixture)saveFixture(bytes,...[record,corrected,mixed].map(value=>new TextEncoder().encode(JSON.stringify(value))));
 await upload(recordFile,JSON.stringify(record),'isolated.json');
 requireState(recordStatus.textContent.includes('偏差 1 条')&&!recordReport.disabled&&status.textContent===initialStatus,'偏差未隔离');
 requireState(g('rebuildIssues').firstElementChild.textContent.includes('SYNTHETIC-WRONG'),'实装偏差应优先展示');
 const exceptions=g('rebuildIssues');
 const [stateFilter,kindFilter,dependencyFilter]=exceptions.querySelectorAll('select');
 const search=exceptions.querySelector('input[type=search]');
 const [clearFilter,issuePrev,next]=exceptions.querySelectorAll('button');
 const shown=()=>exceptions.querySelectorAll('strong');
 requireState(shown().length===12&&issuePrev.disabled&&!next.disabled&&shown()[0].textContent.includes(moved.id),'异常排序或分页错误');
 next.click();
 requireState(!issuePrev.disabled&&exceptions.textContent.includes('第 13–24 项'),'异常第二页不可查');
 kindFilter.value='组件';kindFilter.onchange();
 stateFilter.value='偏差';stateFilter.onchange();
 for(const term of ['synthetic-wrong',moved.expected.hostId,moved.id]){
  search.value=term;search.oninput();
  requireState(shown().length===1&&shown()[0].textContent.includes(moved.id)
   &&exceptions.textContent.includes('规划主机 '+moved.expected.hostId)
   &&exceptions.textContent.includes('填报主机 SYNTHETIC-WRONG'),'按实装和规划编号筛选失败');
 }
 search.value='not-present-<img>';search.oninput();
 requireState(!shown().length&&!exceptions.querySelector('img')&&exceptions.textContent.includes('没有匹配项'),'空结果显示错误');
 clearFilter.click();
 requireState(!search.value&&!stateFilter.value&&!kindFilter.value&&shown().length===12&&shown()[0].textContent.includes(moved.id),'重置异常筛选失败');
 dependencyFilter.value='仅依赖待核';dependencyFilter.onchange();
 requireState(shown().length===2&&['构建','监控'].every(k=>[...shown()].some(t=>t.textContent.includes(k)&&t.textContent.includes(moved.id)))
  &&exceptions.textContent.includes('本行字段相符')&&exceptions.textContent.includes('组件 '+moved.id+' 的记录偏差'),'未区分字段与依赖');
 search.value='SYNTHETIC-WRONG';search.oninput();
 requireState(shown().length===2,'新主机没有关联构建与监控');
 if(inspectFilter)inspectFilter(exceptions);
 dependencyFilter.value='有依赖待核';dependencyFilter.onchange();
 requireState(shown().length===5,'未关联组件及地址和方向待补项');
 clearFilter.click();
 requireState(!dependencyFilter.value,'重置后残留依赖条件');
 const ids=new Set();
 for(;;){
  for(const t of shown())ids.add(t.textContent);
  const forward=exceptions.querySelectorAll('button')[2];
  if(!forward||forward.disabled)break;
  forward.click();
 }
 requireState(ids.size===record.rows.length,'分页漏掉异常行');
 search.value='SYNTHETIC-WRONG';search.oninput();
 dependencyFilter.value='仅依赖待核';dependencyFilter.onchange();
 const isolated=recordStatus.textContent;
 if(readDownload){
  const result=await readDownload('rebuildReport');
  const dependent=result.rows.filter(t=>t.id===moved.id&&['构建','监控'].includes(t.kind));
  requireState(dependent.length===2&&dependent.every(t=>t.status==='待补'&&t.fieldStatus==='相符'&&t.dependencyGaps.length===1),'报告丢失依赖状态');
  requireState(result.rows.length===record.rows.length&&result.counts['偏差']===1&&result.approved===false
    &&result.canDeploy===false&&result.binding.freezeSha256===first,'报告不完整或出现越权结论');
 }
 const inputIndex=g('rebuildIndexFile'),proof=g('rebuildOriginals'),verifyProof=g('rebuildVerify');
 const digestStatus=g('rebuildDigestStatus'),saveProof=g('rebuildDigests');
 const form=readDownload?await readDownload('rebuildIndex'):
  await GoldenDBProjectDelivery.rebuildIndex(original,new TextEncoder().encode(JSON.stringify(record)));
 requireState(form.entries.length===1&&form.entries[0].sha256===''&&form.entries[0].evidenceRef==='TEST-REF','原件模板错误');
 const sha256='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
 Object.assign(form.entries[0],{name:'ref.txt',sha256});
 await upload(inputIndex,JSON.stringify(form),'index.json');
 await upload(proof,'abc','ref.txt');
 requireState(!verifyProof.disabled&&saveProof.disabled,'核对前不应下载摘要报告');
 await verifyProof.onclick();
 requireState(digestStatus.textContent.includes('摘要相符 1 项')&&!saveProof.disabled,digestStatus.textContent);
 const matched=digestStatus.textContent;
 if(readDownload){
  const result=await readDownload('rebuildDigests');
  requireState(result.rows[0].actualSha256===sha256&&result.recordCounts['偏差']===1&&!result.evidenceVerified&&!result.canDeploy,'报告混淆了原件与实装');
 }
 await upload(proof,'abd','ref.txt');
 requireState(saveProof.disabled&&!digestStatus.textContent,'替换原件未撤销原结果');
 await verifyProof.onclick();
 requireState(digestStatus.textContent.includes('摘要不符 1 项')&&recordStatus.textContent===isolated,'未识别原件变化');
 const mismatch=digestStatus.textContent;
 const linked=g('rebuildDigestLinks'),group=linked.querySelector('details');
 requireState(mismatch.includes('关联 14 条')&&group&&group.querySelector('summary').textContent.includes('TEST-REF'),'未显示证据关联');
 group.open=true;
 const [previous,more]=group.querySelectorAll('button');
 requireState(group.querySelectorAll('p').length===10&&previous.disabled&&!more.disabled,'关联记录首页错误');
 more.click();
 requireState(group.querySelectorAll('p').length===4&&group.textContent.includes('本行字段相符')&&more.disabled&&group.textContent.includes('SYNTHETIC-WRONG')
  &&group.textContent.includes('第 '+(record.rows.indexOf(moved)+1)+' 条')&&group.textContent.includes('偏差字段 hostId'),'未找到第二页的组件偏差');
 previous.click();
 requireState(previous.disabled&&!group.textContent.includes('SYNTHETIC-WRONG'),'关联记录翻页后残留旧数据');
 if(readDownload){
  const mismatchReport=await readDownload('rebuildDigests');
  requireState(mismatchReport.affectedRowCount===14&&mismatchReport.rows[0].relatedRows[11].id===moved.id
   &&mismatchReport.rows[0].relatedRows.slice(12).every(r=>r.status==='待补'&&r.fieldStatus==='相符'&&r.dependencyGaps.length===1),'下载报告漏掉第二页记录');
 }
 let releaseRead,started;
 const reading=new Promise(ok=>{started=ok;});
 Object.defineProperty(proof,'files',{configurable:true,value:[{name:'ref.txt',size:3,arrayBuffer:()=>new Promise(ok=>{releaseRead=ok;started();})}]});
 proof.onchange();
 requireState(!linked.textContent,'变更原件后残留关联记录');
 const pending=verifyProof.onclick();
 await Promise.race([reading,pending]);
 requireState(!!releaseRead,'未开始核对');
 await upload(proof,'abc','ref.txt');
 releaseRead(new TextEncoder().encode('abd').buffer);await pending;
 requireState(saveProof.disabled&&!digestStatus.textContent,'迟到的原件覆盖了新选择');
 const bulk=JSON.parse(JSON.stringify(record));
 bulk.rows.slice(0,13).forEach((r,i)=>{r.evidenceRef='REF-'+i;});
 await upload(recordFile,JSON.stringify(bulk),'bulk.json');
 requireState(!exceptions.querySelector('input').value&&exceptions.querySelector('input')!==search,'替换核对记录未清除筛选条件');
 const bulkIndex=await GoldenDBProjectDelivery.rebuildIndex(original,new TextEncoder().encode(JSON.stringify(bulk)));
 bulkIndex.entries=[];
 await upload(inputIndex,JSON.stringify(bulkIndex),'empty.json');
 await verifyProof.onclick();
 const [back,forward]=linked.querySelectorAll('button');
 requireState(linked.querySelectorAll('details').length===12&&back.disabled&&!forward.disabled,'未分页显示缺失清单项');
 forward.click();
 requireState(linked.textContent.includes('REF-12')&&forward.disabled,'异常编号第二页不可查');
 // Recheck both files. This fixture lacks a physical asset mapping, so moving back cannot establish readiness.
 const prior=g('rebuildPrevious'),changes=g('rebuildChanges'),changeStatus=g('rebuildChangeStatus'),changeDownload=g('rebuildChangeReport');
 g('rebuildChangePanel').open=true;
 await upload(recordFile,JSON.stringify(corrected),'corrected.json');
 requireState(!prior.disabled&&changeDownload.disabled&&!changes.textContent,'上次记录入口未重置');
 await upload(prior,JSON.stringify(record),'previous.json');
 requireState(!changeDownload.disabled&&changeStatus.textContent.includes('转为相符 0 条')&&changeStatus.textContent.includes('异常有变 5 条')
  &&changes.textContent.includes('SYNTHETIC-WRONG')&&changes.textContent.includes('实装变动字段 hostId'),changeStatus.textContent);
 requireState(changes.querySelectorAll('strong').length===5&&changes.textContent.includes('本次 · 待补'),'不能把纠正主机当作复建通过');
 const correctionSummary=changeStatus.textContent;
 if(inspectFilter)inspectFilter(g('rebuildChangePanel'),5);
 if(readDownload){
  const result=await readDownload('rebuildChangeReport','initialChange');
  requireState(result.rows.length===5&&result.counts['异常未变']===274&&!result.approved&&!result.canDeploy,'更正报告错误');
 }
 const oldList=g('rebuildPriorIndex'),oldFiles=g('rebuildPriorFiles'),pairButton=g('rebuildCompareFiles');
 const pairStatus=g('rebuildOriginalStatus'),pairLinks=g('rebuildOriginalLinks'),pairSave=g('rebuildOriginalReport');
 const newList=await GoldenDBProjectDelivery.rebuildIndex(original,new TextEncoder().encode(JSON.stringify(corrected)));
 Object.assign(newList.entries[0],{name:'ref.txt',sha256:'a52d159f262b2c6ddb724a61840befc36eb30c88877a4030b65cbe86298449c9'});
 await upload(inputIndex,JSON.stringify(newList),'current.json');
 await upload(proof,'abd','ref.txt');
 await upload(oldList,JSON.stringify(form),'prior.json');
 Object.defineProperty(oldFiles,'files',{configurable:true,value:[]});oldFiles.onchange();
 await pairButton.onclick();
 requireState(pairStatus.textContent.includes('无法比较 1 个')&&pairLinks.textContent.includes('缺原件'),'未选上次原件误判为变化');
 await upload(oldFiles,'abc','ref.txt');
 requireState(pairSave.disabled&&!pairLinks.textContent,'更换上次原件仍可下载');
 await pairButton.onclick();
 requireState(pairStatus.textContent.includes('内容变化 1 个')&&pairStatus.textContent.includes('上次 14 条、本次 14 条')&&
  pairLinks.textContent.includes('摘要相符 → 摘要相符')&&!pairSave.disabled,pairStatus.textContent);
 const item=pairLinks.querySelector('details');
 item.open=true;item.ontoggle();
 requireState(item.textContent.includes(sha256)&&item.textContent.includes(newList.entries[0].sha256),'缺少两次摘要');
 item.querySelectorAll('button')[1].click();
 requireState(item.textContent.includes('SYNTHETIC-WRONG')&&item.textContent.includes(moved.id),'关联第二页缺少变更实例');
 if(readDownload){
  const result=await readDownload('rebuildOriginalReport');
  requireState(result.rows.length===1&&result.rows[0].previous.relatedRows.length===14&&result.rows[0].current.relatedRows.length===14&&
   !result.approved&&!result.canDeploy&&!result.evidenceVerified,'同号报告错误');
 }
 // Keep the evidence file unchanged while the component actually moved.
 const pairChecks=[];
 async function expectPair(label,expected){
  await pairButton.onclick();
  requireState(!pairSave.disabled&&pairStatus.textContent.includes(expected),label+' · '+pairStatus.textContent);
  for(const el of pairLinks.querySelectorAll('details')){el.open=true;el.ontoggle?.();}
  if(!readDownload)return;
  const result=await readDownload('rebuildOriginalReport','pair-'+label);
  const text=pairLinks.textContent;
  requireState(pairStatus.textContent.includes(result.status)&&pairStatus.textContent.includes(result.current.recordStatus)
   &&!result.approved&&!result.canDeploy&&!result.evidenceVerified,'原件报告与页面结论不同');
  for(const r of result.rows){
   requireState(text.includes(r.evidenceRef)&&text.includes(r.status)&&
    [...r.reviewReasons,...r.batchWarnings].every(s=>text.includes(s)),'编号或复核原因不一致');
   for(const change of r.objectChanges){
    requireState(text.includes(change.kind+' · '+change.id+' · 上次第 '+change.previousRow+' 条 → 本次第 '+change.currentRow+' 条')
     &&change.changedFields.every(x=>text.includes(x)),'实装变化定位不一致');
   }
  }
  for(const r of [...result.unpaired.previous,...result.unpaired.current]){
   requireState(text.includes(r.evidenceRef||r.name)&&text.includes(r.status),'单侧缺项或清单外文件丢失');
  }
  pairChecks.push({label,summary:pairStatus.textContent,common:result.rows.length,review:result.reviewCount,
   mixed:result.batchWarningCount,blocked:result.materialsBlocked});
  return result;
 }
 const fixedList=structuredClone(newList);
 fixedList.entries[0].sha256=sha256;
 await upload(inputIndex,JSON.stringify(fixedList),'same-index.json');
 await upload(proof,'abc','ref.txt');
 await expectPair('same-file','需复核 1 个');
 requireState(pairLinks.textContent.includes('内容相同')&&pairLinks.textContent.includes('共同对象实装变化 3 条')
  &&pairLinks.textContent.includes('实装变动字段 hostId'),'相同原件掩盖了实装变化');
 await upload(inputIndex,JSON.stringify(newList),'current.json');
 await expectPair('reused','疑似混用批次的编号 1 个');
 requireState(pairLinks.textContent.includes('本次原件与上次清单相符')&&!pairLinks.textContent.includes('上次原件与本次清单相符'),'误报混用方向');
 await upload(oldFiles,'abd','ref.txt');
 await expectPair('swapped','疑似混用批次的编号 1 个');
 requireState(pairLinks.textContent.includes('上次原件与本次清单相符')&&pairLinks.textContent.includes('本次原件与上次清单相符'),'未定位双向混用');
 await upload(oldFiles,'abc','ref.txt');
 await upload(proof,'abd','extra.txt');
 await expectPair('extra','本次 1 项');
 requireState(pairLinks.textContent.includes('清单外 · extra.txt')&&pairLinks.textContent.includes('本次缺原件')&&
  pairLinks.textContent.includes('无法比较')&&!pairLinks.textContent.includes('疑似混用批次'),'缺件误判为更换或混用');
 await upload(proof,'abd','ref.txt');
 await upload(inputIndex,JSON.stringify({...newList,entries:[]}),'missing-index-item.json');
 await expectPair('missing-entry','阻断');
 requireState(pairLinks.textContent.includes('本次缺清单项')&&pairLinks.textContent.includes('清单外 · ref.txt'),'缺清单项与缺原件未分开');
 await upload(inputIndex,JSON.stringify(newList),'current.json');
 await upload(oldList,JSON.stringify(newList),'wrong.json');
 await pairButton.onclick();
 requireState(pairSave.disabled&&pairStatus.textContent.includes('摘要不一致')&&!changeDownload.disabled,'错用上次清单未阻断');
 await upload(oldList,JSON.stringify(form),'prior.json');
 let finishPair,signalPair;
 const readingPair=new Promise(ok=>{signalPair=ok;});
 Object.defineProperty(oldFiles,'files',{configurable:true,value:[{name:'ref.txt',size:3,arrayBuffer:()=>new Promise(ok=>{finishPair=ok;signalPair();})}]});
 oldFiles.onchange();
 const waiting=pairButton.onclick();
 await Promise.race([readingPair,waiting]);requireState(!!finishPair,'未读取上次原件');
 await upload(proof,'abc','ref.txt');
 finishPair(new TextEncoder().encode('abc').buffer);await waiting;
 requireState(pairSave.disabled&&!pairStatus.textContent&&!pairLinks.textContent,'迟到的对照覆盖本次新选择');
 const currentText=recordStatus.textContent;
 await upload(prior,JSON.stringify({...record,environmentId:'SECOND-LAB'}),'another.json');
 requireState(changeDownload.disabled&&!changes.textContent&&changeStatus.textContent.includes('隔离环境')&&recordStatus.textContent===currentText&&!recordReport.disabled,'跨环境对照未被隔离');
 requireState(oldList.disabled&&pairButton.disabled&&pairSave.disabled&&!pairLinks.textContent,'跨环境材料未清除');
 const many=structuredClone(record);
 for(let i=0;i<13;i++)many.rows.push({...many.rows[0],id:'TEST-EXTRA-'+i});
 await upload(prior,JSON.stringify(many),'many.json');
 const changeFilter=changes.querySelector('select');
 changeFilter.value='计划外未再填报';changeFilter.onchange();
 requireState(changes.querySelectorAll('strong').length===12,'变化筛选首页异常');
 changes.querySelectorAll('button')[1].click();
 requireState(changes.textContent.includes('TEST-EXTRA-12')&&changes.querySelectorAll('strong').length===1,'变化列表第二页丢失');
 await upload(prior,JSON.stringify(corrected),'same.json');
 requireState(changes.textContent.includes('未发现')&&!changeDownload.disabled,'同一份记录出现变化');
 // Replacing a reference must remain visible even when no deployment field changed.
 const changedRef=structuredClone(corrected);
 const changedComponent=changedRef.rows.find(r=>r.kind==='组件'&&r.id===moved.id);
 changedComponent.evidenceRef='TEST-REF-NEW';
 changedComponent.note='PRIVATE-OBSERVATION';
 changedRef.rows.reverse();
 await upload(recordFile,JSON.stringify(changedRef),'reference.json');
 await upload(prior,JSON.stringify(corrected),'prior.json');
 const refPanel=changes.querySelector('section');
 requireState(refPanel&&changeStatus.textContent.includes('证据引用变化 1 条')&&changes.textContent.includes('未发现实装')
  &&refPanel.textContent.includes('更换引用 · 组件 · '+moved.id)&&refPanel.textContent.includes('TEST-REF-NEW')
  &&!changes.textContent.includes('PRIVATE-OBSERVATION'),'仅换编号时未分离部署和引用变化');
 const shared=refPanel.querySelector('details');
 requireState(shared&&shared.textContent.includes('上次 14 条，本次 13 条，继续引用 13 条'),'共用原件关联计数错误');
 shared.open=true;shared.querySelectorAll('button')[1].click();
 requireState(shared.textContent.includes('第 11–13 项')&&shared.textContent.includes(moved.id),'共用编号第二页丢失');
 if(readDownload){
  const report=await readDownload('rebuildChangeReport'),e=report.evidenceChanges;
  requireState(!report.rows.length&&e.counts['更换引用']===1&&e.groups.find(v=>v.evidenceRef==='TEST-REF').retained.length===13
   &&e.rows[0].current.recordRow===changedRef.rows.indexOf(changedComponent)+1
   &&!JSON.stringify(report).includes('PRIVATE-OBSERVATION')&&!report.evidenceVerified&&!report.canDeploy,'引用报告与页面不一致');
 }
 const singleList=await GoldenDBProjectDelivery.rebuildIndex(original,new TextEncoder().encode(JSON.stringify(changedRef)));
 singleList.entries=[{...newList.entries[0]}];
 await upload(oldList,JSON.stringify(newList),'before.json');
 await upload(oldFiles,'abd','ref.txt');
 await upload(inputIndex,JSON.stringify(singleList),'one-sided.json');
 await upload(proof,'abd','ref.txt');
 await expectPair('one-sided','本次 1 项');
 requireState(pairLinks.textContent.includes('缺清单项 · TEST-REF-NEW')&&pairLinks.textContent.includes(moved.id)&&
  !pairLinks.textContent.includes('PRIVATE-OBSERVATION'),'单侧引用缺证或隐私处理错误');
 const split=structuredClone(corrected);
 split.rows.filter(r=>r.evidenceRef).forEach((r,i)=>{r.evidenceRef=i===0?'':'SPLIT-'+i;});
 await upload(recordFile,JSON.stringify(split),'split.json');
 await upload(prior,JSON.stringify(corrected),'prior.json');
 const selector=changes.querySelector('select[aria-label="按证据引用变化筛选"]');
 requireState(selector&&changeStatus.textContent.includes('证据引用变化 14 条')&&!changes.textContent.includes('TEST-REF-NEW'),'批量切换残留上次编号');
 const groups=selector.parentElement.lastElementChild;
 groups.querySelectorAll('button')[1].click();
 requireState(groups.textContent.includes('第 13–14 项'),'批量切换后编号分组翻页错误');
 selector.value='更换引用';selector.onchange();
 const refNext=selector.nextElementSibling.querySelectorAll('button')[1];
 refNext.click();
 requireState(refNext.disabled&&selector.nextElementSibling.textContent.includes('第 13–13 项'),'更换编号翻页错误');
 selector.value='取消引用';selector.onchange();
 requireState(selector.nextElementSibling.textContent.includes('编号留空')&&!selector.nextElementSibling.textContent.includes('SPLIT-'),'取消引用筛选错误');
 const onlyList=await GoldenDBProjectDelivery.rebuildIndex(original,new TextEncoder().encode(JSON.stringify(split)));
 onlyList.entries=[];
 await upload(oldList,JSON.stringify(newList),'before.json');
 await upload(oldFiles,'abd','ref.txt');
 await upload(inputIndex,JSON.stringify(onlyList),'split-list.json');
 Object.defineProperty(proof,'files',{configurable:true,value:[]});proof.onchange();
 await pairButton.onclick();
 requireState(pairStatus.textContent.includes('没有共同证据编号')&&pairStatus.textContent.includes('本次 13 项')&&
  pairLinks.textContent.includes('上次单侧编号')&&!pairSave.disabled,'非共同编号材料被遗漏');
 const currentList=Array.from(pairLinks.querySelectorAll('h4')).find(h=>h.textContent.startsWith('本次单侧编号'))?.nextElementSibling;
 const singleNext=currentList?.querySelector(':scope > button:last-of-type');
 requireState(singleNext?.textContent==='下一页'&&!singleNext.disabled&&currentList.textContent.includes('第 1–12 项'),'本次单侧列表缺少翻页入口');
 const visibleRefs=()=>currentList.textContent.match(/SPLIT-\d+/g)||[];
 const firstPage=visibleRefs();
 singleNext.click();
 const lastPage=visibleRefs(),allRefs=firstPage.concat(lastPage);
 requireState(currentList.textContent.includes('第 13–13 项')&&singleNext.disabled&&firstPage.length===12&&lastPage.length===1&&
  new Set(allRefs).size===13&&Array.from({length:13},(_,i)=>'SPLIT-'+(i+1)).every(ref=>allRefs.includes(ref)),'单侧异常分页不完整');
 if(readDownload){
  const value=await readDownload('rebuildOriginalReport','pair-no-common');
  requireState(value.rows.length===0&&value.materialsBlocked&&value.unpaired.previous.length===1&&
   value.unpaired.current.length===13&&value.unpaired.current.every((r,i)=>r.status==='缺清单项'&&r.evidenceRef===allRefs[i]),'无共同编号时报告漏项');
 }
 // The old number remains inspectable after the final object leaves it.
 if(readDownload)await readDownload('rebuildChangeReport','split-change');
 groups.querySelector('button').click();
 const byRef=(panel,ref)=>Array.from(panel.querySelectorAll('details')).find(el=>el.querySelector('summary').textContent.startsWith(ref+' · '));
 const withdrawn=byRef(groups,'TEST-REF');
 requireState(withdrawn?.textContent.includes('本次 0 条，继续引用 0 条，移出 14 条'),'全部移出后无法回查');
 withdrawn.open=true;
 const departures=withdrawn.querySelector('[data-reference-set=departedRows]');
 departures.querySelectorAll('button')[1].click();
 requireState(departures.textContent.includes('第 11–14 项')&&departures.textContent.includes(moved.id),'全部移出后第二页遗漏');
 await upload(recordFile,JSON.stringify(mixed),'mixed.json');
 await upload(prior,JSON.stringify(record),'previous.json');
 const sharedMix=byRef(changes.querySelector('section'),'TEST-REF');
 requireState(sharedMix?.textContent.includes('上次 14 条，本次 13 条，继续引用 12 条，移出 2 条，转入 1 条'),'换机同时换号计数不符');
 sharedMix.open=true;
 const [beforeScope,afterScope]=sharedMix.querySelectorAll('details');
 requireState(beforeScope.textContent.includes('上次关联 12 台主机、1 个组件')&&beforeScope.textContent.includes('SYNTHETIC-WRONG')&&
  afterScope.textContent.includes('本次关联 10 台主机、1 个组件')&&afterScope.textContent.includes(added.id)&&
  !afterScope.textContent.includes('SYNTHETIC-WRONG')&&!afterScope.textContent.includes(replaced[0].id),'两侧去重范围不符');
 const setText=name=>sharedMix.querySelector('[data-reference-set='+name+']').textContent;
 requireState(replaced.slice(0,2).every(r=>setText('departedRows').includes(r.id))&&setText('joinedRows').includes(added.id),'分组遗漏移出或转入主机');
 const retained=sharedMix.querySelector('[data-reference-set=retained]');
 const firstRetained=retained.textContent;
 retained.querySelectorAll('button')[1].click();
 const pages=firstRetained+retained.textContent;
 for(const kind of ['组件','构建','监控']){
  const index=data=>data.rows.findIndex(r=>r.kind===kind&&r.id===moved.id)+1;
  requireState(pages.includes('异常有变 · '+kind+' · '+moved.id)&&pages.includes('上次第 '+index(record)+' 条')&&
   pages.includes('本次第 '+index(mixed)+' 条'),'继续引用的'+kind+'缺少前后行号');
 }
 requireState(pages.includes('变更字段 hostId')&&pages.split('上次填报主机 SYNTHETIC-WRONG').length===4&&
  pages.includes('本次填报主机 '+moved.expected.hostId),'换机前后位置有遗漏');
 if(readDownload)await readDownload('rebuildChangeReport','shared-change');
 await upload(recordFile,JSON.stringify(corrected),'restore.json');
 requireState(!changes.textContent&&!changeStatus.textContent&&changeDownload.disabled,'切换记录未清除引用对照');
 let finishPrior;
 Object.defineProperty(prior,'files',{configurable:true,value:[{name:'old.json',size:50,arrayBuffer:()=>new Promise(ok=>{finishPrior=ok;})}]});
 const slowPrior=prior.onchange();
 await upload(recordFile,JSON.stringify(record),'replacement.json');
 finishPrior(new TextEncoder().encode(JSON.stringify(corrected)).buffer);await slowPrior;
 requireState(changeDownload.disabled&&!changes.textContent&&!changeStatus.textContent,'迟到的上次记录覆盖新结果');
 let resume;
 Object.defineProperty(recordFile,'files',{configurable:true,value:[{name:'old.json',size:100,arrayBuffer:()=>new Promise(ok=>{resume=ok;})}]});
 const delayed=recordFile.onchange();
 await upload(recordFile,'{"rows":[],"rows":[]}', 'invalid.json');
 resume(new TextEncoder().encode(JSON.stringify(record)).buffer);await delayed;
 requireState(recordReport.disabled&&recordStatus.textContent.includes('核对中止')&&!g('rebuildIssues').textContent,'过期记录覆盖新结果');
 requireState(inputIndex.disabled&&proof.disabled&&saveProof.disabled&&!digestStatus.textContent,'更改复建记录后原件未失效');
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
 requireState(recordFile.disabled&&recordReport.disabled&&!recordFile.value,'回退工单出现复建操作');
 return {pairChecks,correctionSummary,referenceOnly:1,retained:13,splitReferences:14,latePreviousIgnored:true,isolated,matched,mismatch,linkedRecords:14,dependentOnly:2,pagedReferences:true,lateDigestIgnored:true,lateReadIgnored:true,first,expanded,second,same,unchanged,changed,stale,overflow,revoked:true,rollbackIndependent:true};
};
