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
const template=$('rebuildTemplate'),record=$('rebuildFile'),report=$('rebuildReport');
const feedback=$('rebuildStatus'),issues=$('rebuildIssues');
let recordGeneration=0,comparison=null;
const indexForm=$('rebuildIndex'),indexFile=$('rebuildIndexFile'),originals=$('rebuildOriginals');
const verifyFiles=$('rebuildVerify'),digestText=$('rebuildDigestStatus'),saveDigests=$('rebuildDigests');
let recordBytes=null,digests=null,digestGeneration=0;
const linkedIssues=$('rebuildDigestLinks');
// Limit the number of DOM nodes, without dropping later references or their rows.
function paged(items,limit,render){
 const panel=document.createElement('div'),body=document.createElement('div');
 const prev=document.createElement('button'),next=document.createElement('button'),position=document.createElement('span');
 let start=0;
 function show(){
  const end=Math.min(start+limit,items.length);
  body.replaceChildren(...items.slice(start,end).map(render));
  position.textContent=' 第 '+(start+1)+'–'+end+' 项，共 '+items.length+' 项 ';
  prev.disabled=start===0;next.disabled=end===items.length;
 }
 if(items.length>limit){
  prev.type=next.type='button';prev.className=next.className='ghost-btn';
  prev.textContent='上一页';next.textContent='下一页';
  prev.onclick=()=>{start-=limit;show();};next.onclick=()=>{start+=limit;show();};
  position.setAttribute('aria-live','polite');
  panel.append(prev,position,next);
 }
 panel.append(body);show();
 return panel;
}
function placementLines(row,planned,reported,line){
 if(row.dependencyGaps?.length){
  line('本行字段'+row.fieldStatus+' · 依赖待核：'+row.dependencyGaps.join('、'));
 }
 placementSide('规划',planned,line,row.id);
 placementSide('填报',reported,line,row.id);
}
function placementSide(label,where,line,id){
 if(where.endpoints?.length){
  for(const endpoint of where.endpoints){
   const name=label+endpoint.direction+'端点 '+endpoint.id;
   if(endpoint.external)line(name+' · 外部端点');
   else line(name+' · 地址主机 '+(endpoint.hostId||'未提供')+
    ' · 组件 '+(endpoint.componentId||'未提供')+' · 组件主机 '+(endpoint.componentHostId||'未提供'));
  }
 }else{
  if(where.hostIds.length)line(label+'主机 '+where.hostIds.join('、'));
  if(where.componentIds.length&&!where.componentIds.includes(id))line(label+'组件 '+where.componentIds.join('、'));
 }
}
function locationMatches(where,text){
 const matches=id=>id?.toLowerCase().includes(text);
 return where.hostIds.some(matches)||where.componentIds.some(matches)||
  where.endpoints?.some(e=>matches(e.id)||matches(e.componentHostId));
}
function linkedRecord(row){
 const card=document.createElement('p');
 const title=document.createElement('strong');
 title.textContent='第 '+row.recordRow+' 条 · '+row.kind+' · '+row.status;
 card.append(title);
 function line(text){card.append(document.createElement('br'),text);}
 if('counterpartRow' in row)line(row.counterpartRow?'另一次对应第 '+row.counterpartRow+' 条':'仅这次引用此编号');
 line('编号 '+row.id);
 placementLines(row,row.planned,row.reported,line);
 if(row.fields.length)line('偏差字段 '+row.fields.join('、'));
 return card;
}
function showRebuildIssues(comparison){
 const order=['偏差','缺行','计划外','待补'];
 const exceptions=order.flatMap(status=>comparison.rows.filter(r=>r.status===status));
 if(!exceptions.length)return;
 const locate=root.GoldenDBProjectRebuild.placementIndex(comparison);
 const panel=document.createElement('section'),controls=document.createElement('div');
 const message=document.createElement('p'),results=document.createElement('div');
 message.setAttribute('role','status');
 controls.style.cssText='display:flex;flex-wrap:wrap;align-items:end;gap:8px';
 function field(tag,label){
  const wrap=document.createElement('label'),input=document.createElement(tag);
  wrap.style.cssText='min-width:0;display:grid;gap:4px';
  wrap.append(label,input);controls.append(wrap);return input;
 }
 const state=field('select','异常状态'),kind=field('select','对象类型');
 const dependency=field('select','依赖核对'),search=field('input','查找编号');
 function options(select,all,values){
  select.add(new Option(all,''));
  for(const text of values)select.add(new Option(text,text));
 }
 options(state,'全部异常',order.filter(s=>comparison.counts[s]));
 options(kind,'全部对象',new Set(exceptions.map(row=>row.kind)));
 options(dependency,'全部原因',['有依赖待核','仅依赖待核']);
 search.type='search';search.placeholder='主机、组件、端点或对象编号';
 search.autocomplete='off';search.parentElement.style.flex='1 1 220px';
 const reset=document.createElement('button');
 reset.type='button';reset.className='ghost-btn';reset.textContent='清除筛选';
 controls.append(reset);panel.append(controls,message,results);issues.append(panel);
 const targets=exceptions.map(row=>({row,...locate(row)}));
 function card({row,planned,reported}){
  const box=document.createElement('div'),title=document.createElement('strong');
  box.style.cssText='padding:10px 0;border-top:1px solid var(--line);overflow-wrap:anywhere';
  title.textContent=[row.status,row.kind,row.id].join(' · ');box.append(title);
  function line(value){const p=document.createElement('div');p.textContent=value;box.append(p);}
  placementLines(row,planned,reported,line);
  for(const key of row.fields)line(key+' 预期 '+JSON.stringify(row.expected[key])+'，实装 '+JSON.stringify(row.actual[key]));
  const gaps=row.gaps?.filter(gap=>!row.dependencyGaps?.includes(gap));
  if(gaps?.length)line('本行待补 '+gaps.join('、'));
  return box;
 }
 function refresh(){
  const text=search.value.trim().toLowerCase();
  const matches=targets.filter(({row,planned,reported})=>{
   if(state.value&&state.value!==row.status||kind.value&&kind.value!==row.kind)return false;
   if(dependency.value&&!row.dependencyGaps?.length)return false;
   if(dependency.value==='仅依赖待核'&&(row.fieldStatus!=='相符'||row.gaps.length!==row.dependencyGaps.length))return false;
   return !text||row.id.toLowerCase().includes(text)||locationMatches(planned,text)||locationMatches(reported,text);
  });
  message.textContent='匹配 '+matches.length+' / '+exceptions.length+' 条异常。筛选仅影响页面，下载报告保留全部记录。';
  results.replaceChildren(matches.length?paged(matches,12,card):'没有匹配项，请调整筛选条件。');
 }
 search.oninput=state.onchange=kind.onchange=dependency.onchange=refresh;
 reset.onclick=()=>{state.value=kind.value=dependency.value=search.value='';refresh();};
 refresh();
}
function evidenceIssue(row){
 const label=[row.status,row.evidenceRef,row.name].filter(Boolean).join(' · ');
 if(!row.relatedRows.length){
  const line=document.createElement('p');
  line.textContent=label+' · 无关联编号';return line;
 }
 const group=document.createElement('details'),summary=document.createElement('summary');
 summary.textContent=label+' · 关联 '+row.relatedRows.length+' 条实装记录';
 group.append(summary,paged(row.relatedRows,10,linkedRecord));
 return group;
}

async function readIndex(file){
 if(!/\.json$/i.test(file.name)||!file.size||file.size>api.MAX_REBUILD)throw Error('请选择非空且不超过 16 MiB 的清单 JSON。');
 return new Uint8Array(await file.arrayBuffer());
}
const priorIndex=$('rebuildPriorIndex'),priorFiles=$('rebuildPriorFiles'),compareFiles=$('rebuildCompareFiles');
const originalStatus=$('rebuildOriginalStatus'),originalLinks=$('rebuildOriginalLinks'),originalReport=$('rebuildOriginalReport');
let previousBytes=null,pairGeneration=0,pairReport=null;
function resetPair(clearPrior=false){
 pairGeneration++;pairReport=null;
 if(!compareFiles)return;
 if(clearPrior){priorIndex.value='';priorFiles.value='';}
 priorIndex.disabled=priorFiles.disabled=!previousBytes;
 compareFiles.disabled=!previousBytes||!recordBytes||!priorIndex.files.length||!indexFile.files.length;
 originalReport.disabled=true;originalLinks.replaceChildren();originalStatus.textContent='';
}
function changedObject(row){
 const line=document.createElement('p');
 line.textContent=row.kind+' · '+row.id+' · 上次第 '+row.previousRow+' 条 → 本次第 '+row.currentRow+' 条 · '+
  row.change+(row.changedFields.length?' · 实装变动字段 '+row.changedFields.join('、'):'');
 return line;
}
function originalCard(row){
 const panel=document.createElement('details'),title=document.createElement('summary');
 title.textContent=[row.evidenceRef,row.status,...row.reviewReasons,
  row.previous.status+' → '+row.current.status,'共同关联 '+row.retained+' 条，仅上次 '+row.previousOnly+' 条，仅本次 '+row.currentOnly+' 条'].join(' · ');
 panel.append(title);
 panel.ontoggle=()=>{
  if(!panel.open||panel.childElementCount>1)return;
  if(row.batchWarnings.length){
   const warning=document.createElement('p');
   warning.textContent=row.batchWarnings.join('。')+'。请按原始工单核对文件批次，勿据此推断采集时间或来源。';
   panel.append(warning);
  }
  for(const [label,side] of [['上次',row.previous],['本次',row.current]]){
   const head=document.createElement('strong');
   head.textContent=label+' · '+(side.name||'无清单项')+' · '+side.status;
   panel.append(head);
   for(const [kind,value] of [['清单',side.expectedSha256],['实算',side.actualSha256]]){
    const line=document.createElement('div');
    line.textContent=kind+' SHA-256  '+(value||'不可用');panel.append(line);
   }
   panel.append(paged(side.relatedRows,10,linkedRecord));
  }
  if(row.objectChanges.length){
   const heading=document.createElement('strong');
   heading.textContent='共同对象的实装变化';
   panel.append(heading,paged(row.objectChanges,10,changedObject));
  }
 };
 return panel;
}
function showOriginalComparison(result){
 const {rows,counts,reviewCount,previousRows,currentRows,unpaired}=result;
 const summary=rows.length?'共同编号 '+rows.length+' 个，'+Object.entries(counts).map(([k,v])=>k+' '+v+' 个').join('，')+
  '。共同编号中需复核 '+reviewCount+' 个，关联上次 '+previousRows+' 条、本次 '+currentRows+' 条记录。':'两次记录没有共同证据编号，无法比较原件。';
 const notice=result.batchWarningCount?'疑似混用批次的编号 '+result.batchWarningCount+' 个，请核对两侧原件。':'';
 originalStatus.textContent='原件对照 · '+result.status+'。'+notice+summary+
  '单侧编号及清单外文件另列，上次 '+unpaired.previous.length+' 项、本次 '+unpaired.current.length+' 项。'+
  '上次实装「'+result.previous.recordStatus+'」，本次实装「'+result.current.recordStatus+'」。'+
  '缺少有效证据编号的记录分别为 '+result.previous.unreferencedRows+' 条、'+result.current.unreferencedRows+' 条。'+
  '原件内容相同不能证明实装未变或原件真实。';
 if(rows.length)originalLinks.append(paged(rows,12,originalCard));
 for(const [label,items] of [['上次',unpaired.previous],['本次',unpaired.current]]){
  if(!items.length)continue;
  const heading=document.createElement('h4');
  heading.textContent=label+'单侧编号与清单外文件（'+items.length+' 项）';
  originalLinks.append(heading,paged(items,12,evidenceIssue));
 }
}
if(compareFiles){
 priorIndex.onchange=priorFiles.onchange=()=>resetPair();
 compareFiles.onclick=async()=>{
  if(compareFiles.disabled)return;
  resetPair();
  const ticket=pairGeneration,context=verified;
  const before={record:previousBytes,files:Array.from(priorFiles.files)};
  const after={record:recordBytes,files:Array.from(originals.files)};
  compareFiles.disabled=true;originalStatus.textContent='正在本机对照两次原件…';
  try{
   [before.index,after.index]=await Promise.all([readIndex(priorIndex.files[0]),readIndex(indexFile.files[0])]);
   if(ticket!==pairGeneration)return;
   const result=await api.compareRebuildOriginals(context,before,after);
   if(ticket!==pairGeneration)return;
   showOriginalComparison(result);
   pairReport=result;originalReport.disabled=false;
  }catch(e){if(ticket===pairGeneration)originalStatus.textContent='同号原件对照中止，'+e.message;}
  finally{if(ticket===pairGeneration)compareFiles.disabled=false;}
 };
 originalReport.onclick=()=>{if(pairReport)downloadRecord('同号原件对照报告',pairReport);};
}
function resetDigests(clearInputs=false){
 digestGeneration++;digests=null;linkedIssues?.replaceChildren();
 if(!indexForm)return;
 if(clearInputs){indexFile.value='';originals.value='';}
 const enabled=!!recordBytes;
 indexForm.disabled=indexFile.disabled=originals.disabled=!enabled;
 verifyFiles.disabled=!enabled||!indexFile.files.length;
 digestText.textContent='';saveDigests.disabled=true;
}
if(indexForm){
 indexFile.onchange=originals.onchange=()=>{resetDigests();resetPair();};
 indexForm.onclick=async()=>{
  if(!recordBytes)return;
  const ticket=recordGeneration;
  try{
   const form=await api.rebuildIndex(verified,recordBytes);
   if(ticket===recordGeneration)downloadRecord('复建证据清单模板',form);
  }catch(e){if(ticket===recordGeneration)digestText.textContent=e.message;}
 };
 verifyFiles.onclick=async()=>{
  resetDigests();
  if(verifyFiles.disabled)return;
  const ticket=digestGeneration,context=verified,bytes=recordBytes;
  const file=indexFile.files[0],selected=Array.from(originals.files);
  verifyFiles.disabled=true;
  digestText.textContent='正在本机核对原件摘要…';
  try{
   const index=await readIndex(file);
   if(ticket!==digestGeneration)return;
   const result=await api.compareOriginals(context,bytes,index,selected);
   if(ticket!==digestGeneration)return;
   digests=result;saveDigests.disabled=false;
   const exceptions=result.rows.filter(r=>r.status!=='摘要相符');
   digestText.textContent=result.status+'。'+Object.entries(result.counts).map(([k,v])=>k+' '+v+' 项').join('，')+
    '。仅覆盖所引编号，未验证真实性。实装核对仍为「'+comparison.status+'」。';
   digestText.append('异常证据关联 '+result.affectedRowCount+' 条实装记录，另有 '+result.unreferencedRows+' 个核对项缺少有效证据编号（含缺行）。');
   if(exceptions.length&&linkedIssues){
    if(result.affectedRowCount)linkedIssues.append('展开异常项查看关联记录。序号从导入文件 rows 的第 1 条开始。');
    linkedIssues.append(paged(exceptions,12,evidenceIssue));
   }
  }catch(e){if(ticket===digestGeneration)digestText.textContent='原件核对中止，'+e.message;}
  finally{if(ticket===digestGeneration)verifyFiles.disabled=false;}
 };
 saveDigests.onclick=()=>{if(digests)downloadRecord('复建原件摘要报告',digests);};
}
const previousFile=$('rebuildPrevious'),changeReport=$('rebuildChangeReport');
const changeStatus=$('rebuildChangeStatus'),changeList=$('rebuildChanges');
let changeAttempt=0,changeResult=null;
function clearChanges(resetFile=false){
 changeAttempt++;changeResult=null;previousBytes=null;resetPair(true);
 if(!previousFile)return;
 if(resetFile)previousFile.value='';
 previousFile.disabled=!recordBytes;
 changeStatus.textContent='';changeList.replaceChildren();changeReport.disabled=true;
}
function showReferenceChanges({counts,rows,groups}){
 if(!rows.length){changeStatus.append(' 有效证据引用未变。');return;}
 changeStatus.append(' 证据引用变化 '+rows.length+' 条，涉及 '+groups.length+' 个编号。');
 const panel=document.createElement('section'),title=document.createElement('h4'),hint=document.createElement('p');
 panel.style.overflowWrap='anywhere';
 title.textContent='证据引用变化';
 hint.textContent='序号按各自文件的记录顺序计算。取消引用仅表示该对象本次未提供有效编号，不能据此判定原件已撤销。';
 const filter=document.createElement('select'),list=document.createElement('div');
 filter.setAttribute('aria-label','按证据引用变化筛选');
 filter.add(new Option('全部引用变化（'+rows.length+'）',''));
 for(const [type,n] of Object.entries(counts))if(n)filter.add(new Option(type+'（'+n+'）',type));
 function describe(box,label,side){
  const line=text=>{const div=document.createElement('div');div.textContent=text;box.append(div);};
  line(label+(side.recordRow?'第 '+side.recordRow+' 条 · '+side.status:'')+
   (side.evidenceRef||side.reason?' · '+(side.evidenceRef||side.reason):''));
  if(side.reported)placementSide(label+'填报',side.reported,line);
 }
 function card(row){
  const box=document.createElement('div');
  box.style.cssText='border-top:1px solid var(--line);padding:8px 0';
  const change=row.change||row.deploymentChange||'继续引用';
  box.textContent=change+' · '+row.kind+' · '+row.id+(row.changedFields?.length?' · 变更字段 '+row.changedFields.join('、'):'');
  describe(box,'上次',row.previous);describe(box,'本次',row.current);
  return box;
 }
 function group(g){
  const box=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent=g.evidenceRef+' · 上次 '+g.previousCount+' 条，本次 '+g.currentCount+' 条，继续引用 '+g.retained.length+
   ' 条，移出 '+g.departedRows.length+' 条，转入 '+g.joinedRows.length+' 条';
  box.append(summary);
  function scope(label,where){
   const {hostIds,componentIds}=where,hasIds=hostIds.length||componentIds.length;
   const line=document.createElement(hasIds?'details':'div');
   const title=document.createElement(hasIds?'summary':'span');
   title.textContent=label+'关联 '+hostIds.length+' 台主机、'+componentIds.length+' 个组件（按填报编号去重）';
   line.append(title);
   for(const [type,ids] of [['主机',hostIds],['组件',componentIds]]){
    if(ids.length)line.append(paged(ids,20,id=>{
     const item=document.createElement('div');item.textContent=type+' · '+id;return item;
    }));
   }
   box.append(line);
  }
  scope('上次',g.previousScope);scope('本次',g.currentScope);
  for(const [field,label] of [['retained','继续引用'],['departedRows','移出此编号'],['joinedRows','转入此编号']]){
   if(!g[field].length)continue;
   const title=document.createElement('h5');
   title.textContent=label+'（'+g[field].length+'）';
   const list=paged(g[field],10,item=>card(field==='retained'?item:rows[item-1]));
   list.setAttribute('data-reference-set',field);
   box.append(title,list);
  }
  return box;
 }
 filter.onchange=()=>list.replaceChildren(paged(rows.filter(r=>!filter.value||r.change===filter.value),12,card));
 const heading=document.createElement('h4');
 heading.textContent='涉及的全部编号 · 展开查看继续引用、移出和转入的对象';
 panel.append(title,hint,filter,list,heading,paged(groups,12,group));
 changeList.append(panel);filter.onchange();
}
function showChanges(result){
 const {counts,rows}=result;
 const total=counts['新增异常']+counts['异常有变']+counts['异常未变'];
 changeStatus.textContent='本次仍有 '+total+' 条异常。'+Object.entries(counts).map(([k,v])=>k+' '+v+' 条').join('，')+
  '。本次结论：'+result.currentStatus+'。转为相符仅表示本次填报通过比对，仍须核验原件。';
 if(!rows.length)changeList.textContent='未发现实装核对状态或字段变化。';
 else showDeploymentChanges(counts,rows);
 showReferenceChanges(result.evidenceChanges);
}
function showDeploymentChanges(counts,rows){
 const filter=document.createElement('select'),list=document.createElement('div');
 filter.setAttribute('aria-label','按变化类型筛选');
 filter.add(new Option('全部变化（'+rows.length+'）',''));
 for(const type of new Set(rows.map(r=>r.change)))filter.add(new Option(type+'（'+counts[type]+'）',type));
 function card(row){
  const box=document.createElement('div'),heading=document.createElement('strong');
  box.style.cssText='border-top:1px solid var(--line);padding:10px 0;overflow-wrap:anywhere';
  heading.textContent=row.change+' · '+row.kind+' · '+row.id;box.append(heading);
  function line(text){const div=document.createElement('div');div.textContent=text;box.append(div);}
  if(row.changedFields.length)line('实装变动字段 '+row.changedFields.join('、'));
  for(const [label,value] of [['上次',row.previous],['本次',row.current]]){
   if(!value){line(label+'未填报该计划外对象');continue;}
   const where=value.reported;
   line(label+' · '+value.status+(where.hostIds.length?' · 主机 '+where.hostIds.join('、'):''));
   for(const e of where.endpoints||[]){
    line(e.direction+'端点 '+e.id+(e.external?' · 外部端点':' · 地址主机 '+(e.hostId||'未提供')+
     ' · 组件 '+(e.componentId||'未提供')+' · 组件主机 '+(e.componentHostId||'未提供')));
   }
   if(value.fields.length)line('偏差字段 '+value.fields.join('、'));
   if(value.gaps.length)line('待核对 '+value.gaps.join('、'));
  }
  return box;
 }
 filter.onchange=()=>list.replaceChildren(paged(rows.filter(r=>!filter.value||r.change===filter.value),12,card));
 changeList.append(filter,list);filter.onchange();
}
if(previousFile)previousFile.onchange=async()=>{
 clearChanges();
 const ticket=changeAttempt,context=verified,file=previousFile.files[0],current=recordBytes;
 if(!file||!current||!context)return;
 changeStatus.textContent='正在对照两次记录…';
 try{
  if(!/\.json$/i.test(file.name)||!file.size||file.size>api.MAX_REBUILD)throw Error('请选择非空且不超过 16 MiB 的上次复建记录 JSON。');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(ticket!==changeAttempt||context!==verified)return;
  const result=await api.compareRebuildChanges(context,bytes,current);
  if(ticket!==changeAttempt||context!==verified)return;
  showChanges(result);changeResult=result;changeReport.disabled=false;
  previousBytes=bytes;resetPair();
 }catch(e){
  if(ticket===changeAttempt&&context===verified)changeStatus.textContent='对照中止：'+e.message;
 }
};
if(changeReport)changeReport.onclick=()=>{
 if(!changeReport.disabled&&changeResult)downloadRecord('实装更正对照',changeResult);
};
function clearComparison(){
 recordBytes=null;clearChanges(true);resetDigests(true);
 recordGeneration++;comparison=null;
 if(report)report.disabled=true;
 if(feedback)feedback.textContent='';
 issues?.replaceChildren();
}
function downloadRecord(name,value){
 const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json;charset=utf-8'}));
 const a=document.createElement('a');
 a.href=url;a.download='GoldenDB-'+name+'-'+value.binding.freezeSha256.slice(0,12)+'.json';
 try{a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),15000);}
}
if(template)template.onclick=()=>{
 if(template.disabled||!verified)return;
 try{downloadRecord('隔离复建核对表',api.rebuildTemplate(verified));}
 catch(e){feedback.textContent='导出中止：'+e.message;}
};
if(report)report.onclick=()=>{
 if(!report.disabled&&comparison)downloadRecord('实装偏差报告',comparison);
};
if(record)record.onchange=async()=>{
 clearComparison();
 const context=verified,attempt=recordGeneration,file=record.files[0];
 if(record.disabled||!context||!file)return;
 feedback.textContent='正在本机核对复建记录…';
 try{
  if(!/\.json$/i.test(file.name)||!file.size||file.size>api.MAX_REBUILD)throw Error('请选择非空且不超过 16 MiB 的 JSON。');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(attempt!==recordGeneration||context!==verified)return;
  const r=api.compareRebuild(context,bytes);
  feedback.textContent=r.status+'。'+Object.entries(r.counts).map(([k,v])=>k+' '+v+' 条').join('，')+'。'
    +(r.missing.length?'请补充隔离环境编号或核验人。':'')+'仅对照所选包，不改变工单状态。';
  showRebuildIssues(r);
  comparison=r;report.disabled=false;
  recordBytes=bytes;clearChanges(true);resetDigests(true);
 }catch(e){if(attempt===recordGeneration&&context===verified)feedback.textContent='核对中止：'+e.message;}
};
function clearWorkbook(){
 clearComparison();if(record)record.value='';
 verified=null;workbookGeneration++;placement?.replaceChildren();
 if(workbook)workbook.value='';
 if(workbookStatus)workbookStatus.textContent='';
}
function sync(){
 baseline.disabled=purpose.value==='history';
 if(form)form.disabled=busy||baseline.disabled;
 if(workbook)workbook.disabled=busy||!verified;
 const allowed=!busy&&api.canRecord?.(verified);
 if(template)template.disabled=!allowed;
 if(record)record.disabled=!allowed;
 if(verified&&!allowed&&feedback)feedback.textContent='请使用新版项目包的历史只读复核，或核对匹配的当前工单。回退工单独立处理。';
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
   if(r.report.drillCoverage)add(v3.coverageText(r.report.drillCoverage));
   for(const text of v3.fieldLoadText(r.report))add(text);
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
