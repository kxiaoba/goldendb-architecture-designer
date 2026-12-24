'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const {resolveObjectURL}=require('node:buffer');
const reviewFourTenantCuts=require('./four-tenants.cjs');
const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');
const {pathToFileURL}=require('node:url');
const base=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]);
fs.mkdirSync(out);
const read=name=>fs.readFileSync(path.join(base,name),'utf8');
const dom=new JSDOM(read('index.html'),{url:pathToFileURL(path.join(base,'index.html')).href+(['--handoff','--demand'].includes(process.argv[4])?'?view=expert':'?inputs=all'),runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window, doc=w.document,ctx=dom.getInternalVMContext();
const run=(src,filename)=>vm.runInContext(src,ctx,{filename});
const errors=[];
w.addEventListener('error',event=>errors.push(event.message));
w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
Object.assign(w,{TextEncoder,TextDecoder,Blob,structuredClone,alert:s=>errors.push(s),confirm:()=>true});
Object.defineProperty(w,'crypto',{value:crypto});
w.URL.createObjectURL=URL.createObjectURL;
w.URL.revokeObjectURL=URL.revokeObjectURL;
doc.addEventListener('click',e=>{if(e.target.closest('a[download]'))e.preventDefault()},true);
function checkPagination(){
 const sizes=[0,1,79,80,81,160,161];
 for(const total of sizes){
  const labels=Array.from({length:total},(_,i)=>['<b>&'+i+'</b>']);
  const review={summary:'边界检查',tables:[{name:'测试',title:'分页',headers:['值'],dataRows:labels}]};
  const root=doc.createElement('div');
  root.innerHTML=w.renderCnHostLossReview(null,review);
  w.bindCnLossPages(root,review);
  const buttons=root.querySelectorAll('button');
  assert.equal(buttons.length,total>80?2:0);
  const [prev,next]=buttons;
  const read=()=>Array.from(root.querySelectorAll('tbody tr'),r=>[r.textContent]);
  const actual=read();
  for(let offset=80;offset<total;offset+=80){
   assert.equal(next.disabled,false);
   next.click();
   actual.push(...read());
   assert.equal(root.querySelector('span').textContent,'第 '+(offset+1)+'–'+Math.min(total,offset+80)+' 条，共 '+total+' 条');
  }
  assert.deepEqual(actual,labels);
  if(next){
   assert.ok(next.disabled);
   for(let offset=80;offset<total;offset+=80)prev.click();
   assert.ok(prev.disabled);
   assert.deepEqual(read(),labels.slice(0,80));
  }
  assert.equal(root.querySelector('b'),null);
 }
 return sizes;
}

async function checkHistory(dir){
 const g=id=>doc.getElementById(id);
 const file=g('deliveryReviewWorkbook'), upload=g('deliveryReviewFile'), purpose=g('deliveryReviewPurpose');
 const status=g('deliveryReviewStatus'), message=g('deliveryReviewWorkbookStatus');
 const select=async(el,name,alias=name)=>{
  const bytes=fs.readFileSync(path.join(dir,name));
  Object.defineProperty(el,'files',{configurable:true,value:[new File([bytes],alias)]});
  await el.onchange();
 };
 assert.ok(file.disabled);
 assert.equal(purpose.value,'history');
 await select(upload,'synthetic-project.zip');
 assert.ok(file.disabled);
 await g('checkFrozenDelivery').onclick();
 assert.match(status.textContent,/历史只读/);
 assert.ok(!file.disabled);
 const original=status.textContent;
 const checks=[];
 for(const [name,alias,expected] of [
  ['synthetic-full.xlsx','renamed.xlsx','完整工作簿副本'],
  ['synthetic-concise.xlsx','concise.xlsx','精简工作簿副本'],
  ['edited-full.xlsx','synthetic-full.xlsx','不能替代冻结包']
 ]){
  await select(file,name,alias);
  assert.ok(message.textContent.includes(expected),message.textContent);
  assert.equal(status.textContent,original);
  checks.push(message.textContent);
 }
 purpose.value='current';
 purpose.onchange();
 assert.ok(file.disabled&&!message.textContent&&!status.textContent&&g('checkFrozenDelivery').disabled);
 assert.equal(g('implementationCriteria').value,'');
 return {original,checks,invalidated:true};
}

(async()=>{
 let port;
 if(process.argv[4]==='--handoff'){
  w.location.hash='#workspace-'+'a'.repeat(32);
  Object.defineProperty(w,'parent',{value:{postMessage(){}}});
  w.MessageChannel=class {constructor(){this.port1=port={postMessage(){}};this.port2={};}};
 }
 run(doc.querySelector('head script').textContent,'index.html');
 for(const el of doc.getElementById('expertRuntime').content.querySelectorAll('script[src]')){
  const name=el.getAttribute('src');
  run(read(name),name);
 }
 if(process.argv[4]==='--handoff'){
  const result=await require('./quick-topology.cjs')(w,port.onmessage,
    url=>resolveObjectURL(url).arrayBuffer(),(name,bytes)=>fs.writeFileSync(path.join(out,name),new Uint8Array(bytes)));
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'handoff.json'),JSON.stringify(result,null,2));
  return;
 }
 if(process.argv[4]==='--demand'){
  run(require('./professional-demand.cjs').toString(),'professional-demand.cjs');
  const result=w.checkPeakDemand();
  for(const [id,link,name] of [['downloadExcelBtn','preparedFullExcel','full'],['downloadConciseExcelBtn','preparedConciseExcel','brief']]){
   const button=doc.getElementById(id),anchor=doc.getElementById(link);
   assert(!button.disabled);
   button.click();
   assert(anchor.download.startsWith('不可采购草稿'),errors.join(' '));
   const bytes=await resolveObjectURL(anchor.href).arrayBuffer();
   fs.writeFileSync(path.join(out,name+'.xlsx'),new Uint8Array(bytes));
  }
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'demand.json'),JSON.stringify(result,null,2));
  return;
 }
 if(process.argv[4]==='--matrix'){
  for(const [width,height] of [[700,400],[2400,14000],[1400,80000],[50000,20000],[8192,8192]]){
   const dim=w.topologyRasterSize(width,height);
   assert(dim.width>0&&dim.height>0&&Math.max(dim.width,dim.height)<=16384&&dim.width*dim.height<=48000000);
   assert(Math.abs(dim.width/width-dim.height/height)<=1/Math.min(width,height));
  }
  for(const value of [0,-1,NaN,Infinity])assert.throws(()=>w.topologyRasterSize(value,500),/尺寸无效/);
  run(require('./deployment-matrix.cjs').toString(),'deployment-matrix.cjs');
  const report=await w.checkDeploymentMatrix((name,bytes)=>fs.writeFileSync(path.join(out,name),new Uint8Array(bytes)));
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'matrix.json'),JSON.stringify(report,null,2));
  return;
 }
 if(process.argv[4]==='--sizing'){
  run(require('./sizing.cjs').toString(),'sizing.cjs');
  const sizing=[];
  for(const policy of ['isolated','shared']){
   sizing.push(await w.checkTenantSizing(policy,(name,bytes)=>fs.writeFileSync(path.join(out,name),new Uint8Array(bytes))));
  }
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'sizing.json'),JSON.stringify(sizing,null,2));
  return;
 }
 if(process.argv[4]==='--locator'){
  const review=JSON.parse(fs.readFileSync(process.argv[5],'utf8'));
  const root=doc.createElement('section');
  doc.body.append(root);
  root.innerHTML=w.renderCnHostLossReview(null,review);
  w.bindCnLossPages(root,review);
  const snapshot={};
  for(const region of root.querySelectorAll('.cn-loss-scroll')){
   const name=region.getAttribute('aria-label');
   const nav=region.previousElementSibling;
   const buttons=nav.matches('[data-cn-loss-page]')?nav.querySelectorAll('button'):[];
   const readRows=selector=>Array.from(region.querySelectorAll(selector),tr=>Array.from(tr.cells,td=>td.textContent));
   const rows=readRows('thead tr');
   for(;;){
    rows.push(...readRows('tbody tr'));
    if(!buttons.length||buttons[1].disabled)break;
    const before=nav.querySelector('span').textContent;
    buttons[1].click();
    assert.notEqual(before,nav.querySelector('span').textContent);
   }
   if(buttons.length){
    while(!buttons[0].disabled){
     const before=nav.querySelector('span').textContent;
     buttons[0].click();
     assert.notEqual(nav.querySelector('span').textContent,before);
    }
    assert.deepEqual(readRows('tbody tr')[0],rows[1]);
   }
   snapshot[name]=rows;
  }
  assert.equal(Object.keys(snapshot).length,6);
  assert(snapshot['CN设备核对'].length>81);
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'locator.json'),JSON.stringify(snapshot,null,2));
  return;
 }
 if(process.argv[4]==='--host-grid'){
  const {cases,rows,links}=JSON.parse(fs.readFileSync(process.argv[5],'utf8'));
  const root=doc.createElement('section');
  doc.body.append(root);
  root.innerHTML=w.renderCnBottlenecks(cases);
  w.bindCnPhysicalFilters(root,cases);
  const panels=[...root.querySelectorAll('.cn-physical-windows')];
  assert.equal(panels.length,cases.length);
  const summary=[];
  for(const [i,panel] of panels.entries()){
   const id=cases[i].id, expected=rows.filter(r=>r[0]===id);
   const countLabel=['同窗','四租户共用一路径'].includes(id)?'4 个租户':'租户数待核';
   const next=panel.querySelectorAll('.cn-physical-tools button')[1];
   let n=0,associations=0;
   panel.parentElement.open=panel.open=true;
   for(;;){
    for(const line of panel.querySelectorAll('.cn-physical-list p')){
     const r=expected[n++],owners=line.nextElementSibling;
     for(const value of [r[1]+'–'+r[2]+' ms',r[3]+' '+r[4],r[8]+' 个副本',r[9]+' 条路径引用',r[14]])
      assert(line.textContent.includes(value),value);
     for(const k of [10,12])if(r[k+1]!=='')assert(line.textContent.includes(r[k]+' '+r[k+1]));
     const ref=links.filter(a=>a.slice(0,8).every((v,k)=>r[k]===v));
     assert(owners.querySelector('summary').textContent.includes(countLabel));
     const items=owners.querySelectorAll('li');
     assert.equal(items.length,ref.length);
     for(const [j,a] of ref.entries()){
      assert.equal(a[14],countLabel==='租户数待核'?'':4);
      assert(items[j].textContent.includes('租户 '+a[13]+' ·'));
      assert(items[j].textContent.endsWith(a[15]));
     }
     associations+=items.length;
    }
    assert(n<=expected.length);
    if(!next||next.disabled)break;
    next.click();
   }
   assert.equal(n,expected.length);
   const select=panel.querySelector('select');
   select.selectedIndex=[...select.options].findIndex(o=>o.textContent.endsWith('T4'));
   assert(select.selectedIndex>0);
   select.dispatchEvent(new w.Event('change',{bubbles:true}));
   const targets=[...panel.querySelectorAll('.cn-resource-owners')];
   assert(targets.length&&targets.every(box=>box.textContent.includes('租户 T4 ·')&&
    box.textContent.includes(countLabel)));
   summary.push({id,rows:n,associations,filtered:targets.length});
  }
  const table=w.cnPhysicalTable(cases);
  assert.equal(JSON.stringify(table.dataRows),JSON.stringify(rows));
  assert.equal(JSON.stringify(table.associationRows),JSON.stringify(links));
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'host-grid.json'),JSON.stringify(summary,null,2));
  return;
 }
 if(process.argv[4]==='--physical'){
  const {cases}=JSON.parse(fs.readFileSync(process.argv[5],'utf8'));
  const root=doc.createElement('section');
  doc.body.append(root);
  root.innerHTML=w.renderCnBottlenecks(cases);
  w.bindCnPhysicalFilters(root,cases);
  const groups=[...root.querySelectorAll('.cn-physical-windows')];
  assert.equal(groups.length,3);
  const table=w.cnPhysicalTable(cases);
  const audit=[];
  for(const [i,group] of groups.entries()){
   group.parentElement.open=true;
   group.querySelector('summary').click();
   assert(group.open);
   const rows=table.dataRows.filter(r=>r[0]===cases[i].id);
   const lines=[...group.querySelectorAll('p')].slice(1);
   assert.equal(lines.length,8);
   assert.equal(rows.length,lines.length);
   assert.match(group.querySelector('summary').textContent,/4 个资源对象 · 2 个关联副本/);
   for(const [j,r] of rows.entries()){
    const line=lines[j].textContent;
    const box=lines[j].nextElementSibling;
    assert(box.classList.contains('cn-resource-owners'));
    box.querySelector('summary').click();
    assert(box.open);
    const items=[...box.querySelectorAll('li')];
    assert.equal(items.length,2);
    const links=table.associationRows.filter(a=>a.slice(0,8).every((v,k)=>r[k]===v));
    assert.equal(links.length,2);
    assert(box.querySelector('summary').textContent.includes(i===2?'租户数待核':'2 个租户'));
    for(const [k,a] of links.entries()){
     const expected=['租户 '+(a[13]||'待核'),'DN 组 '+a[8],'服务 DN '+a[9],'副本 '+a[10],
       '路径使用 '+a[11],'物理路径 '+a[12],a[15]].join(' · ');
     assert.equal(items[k].textContent,expected);
    }
    for(const value of [r[1]+'–'+r[2]+' ms',r[3]+' '+r[4],r[8]+' 个副本',r[9]+' 条路径引用',r[14]])assert(line.includes(value));
    for(const col of [10,12])assert.equal(line.includes(r[col]+' '+r[col+1]),r[col+1]!=='');
   }
   audit.push({scenario:cases[i].id,checkedRows:lines.length,summary:group.querySelector('p').textContent});
  }
  const choose=(panel,index)=>{
   const select=panel.querySelector('.cn-physical-tools select');
   select.selectedIndex=index;
   select.dispatchEvent(new w.Event('change',{bubbles:true}));
   return panel.querySelector('.cn-physical-list');
  };
  groups[0].querySelectorAll('.cn-resource-owners').forEach(box=>box.open=false);
  const original=groups[0].querySelector('.cn-physical-list').innerHTML;
  const other=groups[1].innerHTML;
  const selected=choose(groups[0],2);
  assert.equal(selected.querySelectorAll('li').length,8);
  assert([...selected.querySelectorAll('li')].every(li=>li.textContent.includes('租户 T2 ·')));
  assert.match(selected.textContent,/资源共 2 个副本/);
  assert.match(selected.textContent,/发送端丢弃 包 6/);
  assert.equal(groups[1].innerHTML,other);
  assert.equal(choose(groups[0],0).innerHTML,original);
  const pending=choose(groups[2],1);
  assert.equal(pending.querySelectorAll('li').length,8);
  assert([...pending.querySelectorAll('li')].every(li=>li.textContent.includes('租户待核')||li.textContent.includes('租户 待核')));
  assert.match(pending.textContent,/读数冲突/);
  assert(!choose(groups[2],2).textContent.includes('副本 R2'));
  assert.deepEqual(w.cnPhysicalTable(cases),table);
  const extended=structuredClone(cases[0]);
  const dynamic=extended.resourceReport.bottleneckReport.rows;
  for (const row of [...dynamic]) dynamic.push({...row,startMs:row.startMs+2000,endMs:row.endMs+2000,
   owner:{tenantId:row.startMs===1000?'<末页租户>':'T1',reason:''}});
  const extra=[{id:'无同窗'},extended];
  root.innerHTML=w.renderCnBottlenecks(extra);
  w.bindCnPhysicalFilters(root,extra);
  const panel=root.querySelector('.cn-physical-windows');
  const [prev,next]=panel.querySelectorAll('button');
  const status=panel.querySelector('[role=status]');
  assert(prev.disabled&&!next.disabled);
  next.click();assert(next.disabled&&!prev.disabled);assert.match(status.textContent,/13–16/);
  const narrow=choose(panel,1);
  assert(prev.disabled&&next.disabled);assert.match(status.textContent,/1–4/);
  assert.equal(narrow.querySelectorAll('p').length,4);
  assert.match(narrow.textContent,/3000–4000/);
  assert(narrow.innerHTML.includes('&lt;末页租户&gt;'));
  choose(panel,0);assert.match(status.textContent,/1–12/);
  next.click();prev.click();assert(prev.disabled&&!next.disabled);
  assert(!w.renderCnBottlenecks([extended,extended]).includes('cn-physical-tools'));
  // Two groups share a replica label. Only the first group has 17 route references per interval.
  const many=structuredClone(extended);
  const records=many.resourceReport.bottleneckReport.rows;
  for(const row of [...records]){
   if(row.group==='g2') {row.replicaInstanceId='R';continue;}
   for(let k=2;k<=17;k++)records.push({...row,pathUseId:'use-'+row.startMs+'-'+k});
  }
  const scoped=[many,cases[1]];
  const frozen=JSON.stringify(w.cnPhysicalTable(scoped));
  root.innerHTML=w.renderCnBottlenecks(scoped);
  w.bindCnPhysicalFilters(root,scoped);
  const [active,untouched]=root.querySelectorAll('.cn-physical-windows');
  const originalOther=untouched.innerHTML;
  const [tenant,peer,slot]=active.querySelectorAll('.cn-physical-tools select');
  const resourceButtons=active.querySelectorAll('.cn-physical-tools button');
  const owners=()=>[...active.querySelectorAll('.cn-resource-owners')];
  const trigger=(field,i)=>{
   field.selectedIndex=i;
   field.dispatchEvent(new w.Event('change',{bubbles:true}));
  };
  const turn=(box,i)=>box.querySelectorAll('.cn-owner-pages button')[i].click();
  const first=owners()[0],neighbor=owners()[1];
  first.querySelector('summary').click();
  const neighborBefore=neighbor.innerHTML;
  turn(first,1);
  assert(first.open&&first.querySelector('span').textContent.includes('9–16'));
  assert.equal(first.querySelectorAll('li').length,8);
  assert.equal(neighbor.innerHTML,neighborBefore);
  turn(first,1);
  assert.equal(first.querySelectorAll('li').length,2);
  assert.match(first.textContent,/use-0-17/);
  assert(first.querySelectorAll('button')[1].disabled);
  turn(first,0);turn(first,0);
  assert(first.querySelector('button').disabled);
  resourceButtons[1].click();
  assert.equal(owners().length,4);
  turn(owners()[0],1);turn(owners()[0],1);
  assert.match(owners()[0].textContent,/use-3000-17/);
  assert(!owners()[0].textContent.includes('use-0-17'));
  assert.deepEqual([...peer.options].map(o=>o.textContent),['全部副本','R · DN 组 g','R · DN 组 g2']);
  trigger(peer,1);
  assert.equal(owners().length,12);
  assert(!owners().some(box=>box.textContent.includes('DN 组 g2')));
  trigger(slot,2);
  assert.equal(owners().length,4);
  assert([...active.querySelectorAll('.cn-physical-list > p')].every(p=>p.textContent.includes('1000–2000 ms')));
  turn(owners()[0],1);turn(owners()[0],1);
  assert.equal(owners()[0].querySelectorAll('li').length,1);
  assert.match(owners()[0].textContent,/use-1000-17/);
  trigger(slot,1);
  assert.match(owners()[0].querySelector('span').textContent,/1–8/);
  assert(!owners()[0].textContent.includes('use-1000-'));
  trigger(peer,2);
  assert.equal(slot.selectedIndex,0);
  assert.equal(active.querySelectorAll('.cn-owner-pages').length,0);
  assert(owners().every(box=>box.textContent.includes('DN 组 g2')));
  trigger(slot,1);
  trigger(tenant,[...tenant.options].findIndex(o=>o.textContent.endsWith('T2')));
  assert.equal(peer.selectedIndex,0);assert.equal(slot.selectedIndex,0);
  assert.equal(peer.options.length,2);
  assert.equal(slot.options.length,3);
  assert.equal(owners().length,8);
  assert(owners().every(box=>box.textContent.includes('租户 T2 ·')));
  assert.equal(untouched.innerHTML,originalOther);
  assert.equal(JSON.stringify(w.cnPhysicalTable(scoped)),frozen);
  const navigation={associationPages:3,unfilteredLinks:18,selectedLinks:17,distinctGroups:2,
   intervalReset:true,tenantReset:true,lastResourcePage:true,isolated:true,exportUnchanged:true};
  const filters={perTenant:8,pending:8,matchedOnLastPage:4,pagedRows:16,isolated:true,restored:true};
  assert.equal(w.cnPhysicalTable([]),null);
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'physical.json'),JSON.stringify({audit,rows:table.dataRows,links:table.associationRows,filters,navigation},null,2));
  return;
 }
 if(process.argv[4]==='--drills'){
  // Keep the synthetic verification time inside the fixture validity window.
  const NativeDate=w.Date;
  w.Date=class extends NativeDate{
   constructor(...args){super(...(args.length?args:['2026-12-01T10:00:00.000Z']));}
   static now(){return NativeDate.parse('2026-12-01T10:00:00.000Z');}
  };
  const g=id=>doc.getElementById(id);
  const upload=g('deliveryReviewFile'),details=g('deliveryReviewDetails'),check=g('checkFrozenDelivery');
  const log=[];
  for(const name of ['synthetic-project.zip','conflicting-run.zip','window-cases.zip','reconciliation-cases.zip','isolation-cases.zip','expanded.zip','missing.zip','load-complete.zip','load-gap.zip','load-blocked.zip','load-missing.zip','load-conflict.zip','load-unbound.zip','load-split.zip','load-partial-end.zip','load-multiple.zip','load-complete.zip','synthetic-project.zip']){
   const file=new File([fs.readFileSync(path.join(process.argv[5],name))],name);
   Object.defineProperty(upload,'files',{configurable:true,value:[file]});upload.onchange();
   assert.equal(details.textContent,'');assert(!check.disabled);
   await check.onclick();
   const status=g('deliveryReviewStatus').textContent;
   assert.match(status,/历史只读/);
   const lines=Array.from(details.querySelectorAll('p'),p=>p.textContent);
   const first=lines.find(t=>t.startsWith('单宿主机失效'));
   const second=lines.find(t=>t.startsWith('本地生产中心失效'));
   assert.match(second,/运行 run-site-a-loss.*构建 6.2.1-fixture/);
   if(name==='window-cases.zip'){
    assert.match(first,/RTO 120 \/ 120/);
    assert.match(second,/待核验.*第 4 个探针窗口.*连续覆盖 90 秒/);
    assert.match(details.textContent,/同城生产中心失效：阻断.*连续覆盖 120 秒/);
    assert.match(details.textContent,/第 2 个探针窗口与前一窗口重叠/);
    assert.match(details.textContent,/业务效果重复/);
    assert.match(details.textContent,/备份恢复：阻断.*首次达标 150 秒/);
   }else if(name==='isolation-cases.zip'){
    const saved=JSON.parse(fs.readFileSync(path.join(process.argv[5],'isolation-review.json'),'utf8'));
    for(const row of saved.measurements)assert(lines.includes(w.GoldenDBProjectReleaseReview.measurementText(row)),row.label);
    assert.match(first,/待核验.*外部流水缺运行编号，未计入/);
    assert.doesNotMatch(first,/外部入账摘录相符|共同请求|RPO/);
    assert.match(second,/阻断.*应用摘录运行编号不符.*协调器摘录运行编号不符.*外部流水运行编号不符/);
    const third=lines.find(t=>t.startsWith('同城生产中心失效：'));
    assert.match(third,/阻断.*恢复记录重复 1 行（首例为第 2、3 行）/);
    assert.doesNotMatch(third,/RTO|RPO/);
    assert.match(details.textContent,/恢复记录缺 1 笔（首例见确认清单第 2 行）.*外部流水缺 1 笔（首例见确认清单第 1 行）/);
   }else if(name==='reconciliation-cases.zip'){
    const result=JSON.parse(fs.readFileSync(path.join(process.argv[5],'reconciliation-review.json'),'utf8'));
    for(const row of result.measurements){
     const actual=lines.find(line=>line.startsWith(row.label+'：'));
     assert(actual&&actual.includes(row.status)&&actual.includes('RTO 30 / 120'),row.label);
     assert(actual.includes('确认清单 '+row.reconciliation.confirmed+'/2'));
     if(row.id!=='host-loss')assert.doesNotMatch(actual,/外部入账摘录相符|RPO/);
     if(row.id==='backup-restore'){
      assert.match(actual,/外部流水运行编号不符，未计入/);
      assert.doesNotMatch(actual,/外部流水 [0-9]|共同请求/);
     }
    }
    assert.match(first,/共同请求 2\/2.*外部入账摘录相符 2 笔/);
    assert.match(second,/待核验.*确认清单 1\/2/);
    assert.match(details.textContent,/同城生产中心失效：阻断.*恢复记录重复 1 行/);
    assert.match(details.textContent,/首次目标写入前回退：待核验.*共同请求 0\/2/);
    assert.match(details.textContent,/外部入账笔数与恢复记录冲突/);
   }else if(name==='conflicting-run.zip'){
    assert.match(first,/阻断/);assert.doesNotMatch(first,/RTO|RPO|run-host-loss/);
    assert.match(details.textContent,/运行编号无效或不一致/);
   }else{
    assert.match(first,/运行 run-host-loss.*构建 6.2.1-fixture.*RTO 30 .*120/);
    assert.doesNotMatch(details.textContent,/运行编号无效或不一致|连续覆盖|业务效果重复/);
   }
   if(!['reconciliation-cases.zip','isolation-cases.zip'].includes(name))assert.doesNotMatch(first,/外部流水|协调器摘录|恢复记录重复/);
   const coverage=lines.find(t=>t.startsWith('T16 恢复演练'));
   const load=lines.filter(t=>/^(现场压测|正常业务|峰值与跑批重叠)：/.test(t));
   if(name.startsWith('load-')){
    assert.match(coverage,/9\/9.*现场压测单独核对/);
    assert.equal(load.length,3);
    assert.match(load[1],/正常业务：测量符合.*33 次.*10‰.*200 ms/);
    if(name==='load-complete.zip')assert.match(load[0],/测量符合/);
    if(name==='load-gap.zip')assert.match(load[2],/待核验.*缺少第 1 个窗口/);
    if(name==='load-blocked.zip')assert.match(load[2],/阻断.*第 2 个窗口P99 超限/);
   }else{
    assert.match(coverage,/正常业务、峰值与跑批重叠待现场核验/);
    assert.equal(load.length,1);assert.match(load[0],/旧冻结/);
   }
   if(name==='expanded.zip'||name==='missing.zip'||name.startsWith('load-')){
    assert.doesNotMatch(coverage,/未纳入冻结/);
    if(name==='missing.zip')assert.match(coverage,/8\/9.*误操作恢复（待补原件）/);
    else assert.match(coverage,/9\/9/);
    assert.match(details.textContent,/同城回切：测量符合/);
   }else{
    assert.match(coverage,/误操作恢复（未纳入冻结）.*同城回切（未纳入冻结）/);
    if(name==='synthetic-project.zip')assert.match(coverage,/7\/9/);
   }
   const trace=lines.filter(t=>t.startsWith('容量采集复核')||t.startsWith('采集复核 · '));
   if(name==='load-complete.zip')assert.match(trace[0],/窗口一致/);
   if(name==='load-missing.zip')assert.match(trace[2],/待核验.*一致窗口 1\/2/);
   if(name==='load-conflict.zip')assert.match(trace[2],/阻断.*第 2 个窗口P99.*采集值 179，填报值 180/);
   if(name==='load-unbound.zip')assert.match(trace[2],/待核验.*一致窗口 0\/2.*采集侧运行编号/);
   if(name==='load-split.zip')assert.match(trace[2],/一致窗口 0\/2.*仅采集侧缺少.*序号 2.*仅填报侧缺少.*序号 1/);
   if(name==='load-partial-end.zip')assert.match(trace[2],/阻断.*跑批时间/);
   if(name==='load-multiple.zip')assert.match(trace[2],/阻断.*数值不符 2 个窗口.*1–2/);
   if(name==='load-complete.zip')assert.doesNotMatch(trace[2],/缺少|待补|数值不符/);
   if(name==='window-cases.zip')assert.match(first,/首次连续达标为第 4 窗/);
   if(!name.startsWith('load-'))assert.equal(trace.length,0);
   log.push({name,status,first,second,coverage,load,trace});
  }
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'drills.json'),JSON.stringify(log,null,2));
  return;
 }
 if(process.argv[4]==='--placement'){
  const scenario=require('../placement-scenario.cjs');
  Object.assign(w,{File,Uint8Array});
  w.fetch=async url=>resolveObjectURL(url);
  // Release downloads use detached anchors. jsdom cannot navigate to Blob URLs.
  const click=w.HTMLAnchorElement.prototype.click;
  let captured=null;
  w.HTMLAnchorElement.prototype.click=function(){
   if(!this.download)return click.call(this);
   captured=resolveObjectURL(this.href);
  };
  const readDownload=async (id,filename=id)=>{
   captured=null;
   const button=doc.getElementById(id);
   assert(!button.disabled);
   await button.onclick();
   assert(captured&&captured.type.startsWith('application/json'));
   const source=await captured.text();
   fs.writeFileSync(path.join(out,filename+'.json'),source);
   return JSON.parse(source);
  };
  run(scenario.toString(),'placement-scenario.cjs');
  const result=await w.checkPlacementPanel(readDownload,(zip,record,corrected,mixed)=>{
   fs.writeFileSync(path.join(out,'mixed-instance.json'),mixed);
   fs.writeFileSync(path.join(out,'corrected-instance.json'),corrected);
   fs.writeFileSync(path.join(out,'synthetic-project.zip'),zip);
   fs.writeFileSync(path.join(out,'moved-instance.json'),record);
  });
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'placement.json'),JSON.stringify(result,null,2));
  return;
 }
 const pagination=checkPagination();
 const history=process.argv[4]?await checkHistory(process.argv[4]):null;
 fs.writeFileSync(path.join(out,'controls.json'),JSON.stringify({pagination,history},null,2));
 run(reviewFourTenantCuts.toString(),'four-tenants.cjs');
 const actions=[['downloadExcelBtn','preparedFullExcel','full'],['downloadConciseExcelBtn','preparedConciseExcel','brief']];
 for(const policy of ['isolated','shared']){
  const result=await w.reviewFourTenantCuts(policy,false);
  if(errors.length)throw Error(errors.join('\n'));
  console.log(JSON.stringify({...result,rows:undefined}));
  result.runner='jsdom';
  fs.writeFileSync(path.join(out,policy+'.json'),JSON.stringify(result,null,2));
  for(const [id,link,kind] of actions){
   const button=doc.getElementById(id),anchor=doc.getElementById(link);
   assert.equal(button.disabled,false,id+' disabled before export');
   button.click();
   const url=anchor.getAttribute('href');
   assert.ok(!anchor.hidden&&url?.startsWith('blob:')&&anchor.download.startsWith('不可采购草稿'),kind);
   assert.equal(button.disabled,true);
   const bytes=await resolveObjectURL(url).arrayBuffer();
   fs.writeFileSync(path.join(out,policy+'-'+kind+'.xlsx'),new Uint8Array(bytes));
  }
  doc.querySelector('[data-index="2"][data-action="auto-business-cn"]').click();
  assert.equal(w.getCurrentPlanForAction().tenantPlans[2].cnPerAz,6);
  for(const [id,link] of actions){
   const button=doc.getElementById(id),anchor=doc.getElementById(link);
   assert.ok(anchor.hidden&&!anchor.hasAttribute('href')&&!anchor.hasAttribute('download'));
   assert.equal(button.disabled,false,id+' disabled after plan changed');
   assert.equal(button.dataset.busy,undefined);
   assert.ok(!button.textContent.includes('已生成'));
  }
  if(errors.length)throw Error(errors.join('\n'));
 }
})().catch(e=>{console.error(e.stack,errors);process.exitCode=1}).finally(()=>w.close());
