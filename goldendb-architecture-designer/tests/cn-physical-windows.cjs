'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function example() {
  const row = {group:'租户甲 / G1',replicaInstanceId:'R1',diskAssetId:'盘一',pathUseId:'P1',
    cableId:'C1',fromPortId:'A',toPortId:'B',startMs:0,endMs:1000,
    signals:[{domain:'network',unit:'%',value:40},{domain:'storage',unit:'IOPS',value:80}],
    egress:{txDiscards:'6',queues:[{id:'be',droppedPkts:'2',samplePeakBytes:'4096'},
      {id:'priority',droppedPkts:'4',samplePeakBytes:'8192'}]}};
  const other = {...structuredClone(row),group:'租户乙 / G1',replicaInstanceId:'R2',pathUseId:'P2'};
  return {id:'H1 失效',resourceReport:{bottleneckReport:{declarationsMatched:true,issues:[],rows:[row,other]}}};
}
const ctx={escapeAttr:str=>String(str).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
  buildExcelTableSheet:t=>t,getFailoverReview:data=>data};
const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
const source=app.slice(app.indexOf('function cnPhysicalWindows('),app.indexOf('function comparisonAnchorText('));
assert(source.length>0);
vm.runInNewContext(source,ctx);
const raw=c=>c.resourceReport.bottleneckReport.rows;
const make=(fn=()=>{})=>{const c=example();fn(...raw(c),c);return c;};
const run=fn=>ctx.cnPhysicalWindows(make(fn));
const get=(type,fn)=>run(fn).rows.filter(r=>r[3]===type);
const tests=[];
function test(label,fn){fn();tests.push(label);}
test('两个副本共用同一方向、两条队列、一块盘',()=>{
 const x=run();assert.equal(x.assets,4);assert.equal(x.peers,2);assert.equal(x.rows.length,4);
 assert(x.rows.every(r=>r[8]===2&&r[9]===2));assert.equal(get('线缆方向')[0][13],'6');
 assert.equal(get('本地整盘')[0][11],80);
 assert.equal(get('出口队列')[0][11],'2');assert.equal(get('出口队列')[1][11],'4');
});
test('相同副本经多条路径只算一次',()=>assert.equal(run((a,b)=>{b.group=a.group;b.replicaInstanceId=a.replicaInstanceId;}).peers,1));
test('相同副本号跨组隔离',()=>assert.equal(run((a,b)=>b.replicaInstanceId=a.replicaInstanceId).peers,2));
test('重复引用不再累加',()=>assert.equal(run((a,b,c)=>raw(c).push(a,b)).rows.length,4));
test('路径数量不替代副本数量',()=>assert(run((a,b)=>b.pathUseId=a.pathUseId).rows.every(r=>r[8]===2&&r[9]===1)));
test('逆向端口及其同名队列独立',()=>assert.equal(run((a,b)=>{b.fromPortId='B';b.toPortId='A';}).assets,7));
test('线缆隔离',()=>assert.equal(run((a,b)=>b.cableId='C2').assets,7));
test('整盘独立',()=>assert.equal(run((a,b)=>b.diskAssetId='d2').assets,5));
test('相邻区间不合并',()=>{const x=run((a,b)=>{b.startMs=1000;b.endMs=2000;});assert.equal(x.slots,2);assert.equal(x.rows.length,8);assert.equal(x.assets,4);});
test('四租户共享时相差一毫秒不能作为四个独立的已核对窗口',()=>{
 const c=assigned(),rows=raw(c);
 for(let i=2;i<4;i++)rows.push({...rows[0],serviceInstanceId:'S'+i,replicaInstanceId:'R'+i,pathUseId:'P'+i,owner:{tenantId:'T'+i}});
 for(const r of [...rows]){
  r.endMs=r.owner.tenantId==='T3'?1001:1000;
  rows.push({...r,startMs:r.endMs,endMs:2000});
 }
 const x=ctx.cnPhysicalWindows(c);
 assert.equal(x.rows.length,16);
 assert.equal(x.pending,16);
 assert(x.rows.every(r=>r[14].includes('重叠')));
 assert(x.associations.every(a=>a.every(r=>r[6]===''&&r[7].includes('重叠'))));
 assert.match(ctx.renderCnPhysicalWindows(c),/租户数待核/);
 assert.equal(x.rows.find(r=>r[3]==='线缆方向')[11],40);
});
test('重叠只影响同一物理对象，反向端口与独立磁盘分开判断',()=>{
 const x=run((a,b)=>{b.startMs=100;b.diskAssetId='other';});
 assert.equal(x.pending,6);
 assert(x.rows.filter(r=>r[3]==='本地整盘').every(r=>r[14]==='已核对'));
 const separate=run((a,b)=>{b.startMs=100;b.fromPortId='B';b.toPortId='A';});
 assert.equal(separate.pending,2);
});
test('重叠不覆盖同一时间的读数冲突',()=>{
 const x=run((a,b,c)=>raw(c).push({...a,startMs:10},{...b,egress:{...b.egress,txDiscards:'9'}}));
 const r=x.rows.find(r=>r[3]==='线缆方向'&&r[1]===0);
 assert.match(r[14],/冲突/);assert.equal(r[11],'');assert.equal(x.conflicts,1);
});
test('不同情景不合并',()=>{const a=example(),b=example();b.id='H2';assert.equal(ctx.cnPhysicalTable([a,b]).dataRows.length,8);});
test('不同量纲保留一盘两读数',()=>{const [r]=get('本地整盘',(a,b)=>{b.signals[1]={domain:'storage',unit:'MiB/s',value:15};});assert.equal(r[11],80);assert.equal(r[13],15);});
test('冲突只撤下对应队列数值',()=>{const x=run((a,b)=>b.egress.queues[0].droppedPkts='99');assert.equal(x.conflicts,1);const r=x.rows.find(r=>r[7]==='be');assert(r[11]===''&&r[13]==='');assert.equal(x.rows.find(r=>r[7]==='priority')[11],'4');});
test('整盘冲突不选最大值',()=>assert.equal(get('本地整盘',(a,b)=>b.signals[1].value=81)[0][11],''));
test('丢弃零值明确保留',()=>assert.equal(get('线缆方向',(a,b)=>a.egress.txDiscards=b.egress.txDiscards='0')[0][13],'0'));
test('缺测不填零',()=>{const [r]=get('出口队列',(a,b)=>a.egress.queues[0].droppedPkts=b.egress.queues[0].droppedPkts=null);assert.equal(r[11],'');assert.equal(r[14],'采集待补');});
test('无队列材料不产生队列数值',()=>{const x=run((a,b)=>a.egress=b.egress=null);assert.equal(x.assets,2);assert.equal(x.pending,1);});
test('队列目录不一致时网络读数撤下',()=>assert.equal(run((a,b)=>b.egress.queues.pop()).conflicts,3));
test('队列次序不影响结果',()=>assert.equal(run((a,b)=>b.egress.queues.reverse()).conflicts,0));
test('保留64位十进制字符串',()=>assert.equal(get('线缆方向',(a,b)=>a.egress.txDiscards=b.egress.txDiscards='18446744073709551615')[0][13],'18446744073709551615'));
test('上游撤销无明细',()=>assert.equal(ctx.cnPhysicalTable([make((a,b,c)=>raw(c).splice(0))]),null));
test('时间边界无效不出部分汇总',()=>assert.equal(run((a,b)=>b.endMs=0).rows.length,0));
test('重复情景编号拒绝计数',()=>assert(ctx.cnPhysicalTable([example(),example()]).dataRows.every(r=>r[11]===''&&r[14].includes('重复'))));
test('故障门禁和原始证据保持原样',()=>{const c=example(),str=JSON.stringify(c);ctx.cnPhysicalWindows(c);assert.equal(JSON.stringify(c),str);});
test('显示层转义',()=>assert(ctx.renderCnPhysicalWindows(make((a,b)=>a.diskAssetId=b.diskAssetId='<盘>')).includes('&lt;盘&gt;')));
test('页面与导出读取同一份数据',()=>{const a=example(),[t]=ctx.cnPhysicalSheets({cases:[a]});assert.equal(t.headers.length,15);assert(t.dataRows.every(r=>r.length===15));assert.equal(t.dataRows.length,4);assert(ctx.renderCnPhysicalWindows(a).includes('4 个资源对象'));});
test('空队列清单不证明采集齐备',()=>assert.equal(run((a,b)=>a.egress.queues=b.egress.queues=[]).pending,1));
test('无同窗情景不新增表',()=>assert.equal(ctx.cnPhysicalSheets({cases:[{id:'no-report'}]}).length,0));
test('上游出现冲突时撤下明细',()=>assert.equal(run((a,b,c)=>c.resourceReport.bottleneckReport.issues.push({severity:'error'})).rows.length,0));
test('大于无符号64位的计数留空',()=>assert.equal(get('线缆方向',(a,b)=>a.egress.txDiscards=b.egress.txDiscards='18446744073709551616')[0][13],''));
test('队列名称包含特殊字符仍按身份去重',()=>assert.equal(run((a,b)=>a.egress.queues[0].id=b.egress.queues[0].id='[a|b],x').assets,4));
test('受支持的最大队列目录',()=>assert.equal(run((a,b)=>a.egress.queues=b.egress.queues=Array.from({length:128},(_,i)=>({id:'q'+i,droppedPkts:'0',samplePeakBytes:'0'}))).assets,130));
test('队列目录越界则撤下整组',()=>assert.equal(run((a,b)=>b.egress.queues=Array(129).fill(b.egress.queues[0])).rows.length,0));
function assigned(edit=()=>{}) {
 return make((a,b,c)=>{
  for (const [i,r] of [a,b].entries()) Object.assign(r,{serviceInstanceId:'S'+i,pathId:'path',owner:{tenantId:'T'+i}});
  edit(a,b,c);
 });
}
const links=c=>ctx.cnPhysicalTable([c]).associationRows;
test('同名组之外按租户 ID 去重，区分两次路径使用与一条物理路径',()=>{
 const l=links(assigned());assert.equal(l.length,8);
 assert(l.every(r=>r.length===16&&r[12]==='path'&&r[14]===2&&r[15]==='已核对'));
 assert.deepEqual(Array.from(l.slice(0,2),r=>r[11]),['P1','P2']);
});
test('同租户跨组仍为一个租户',()=>assert(links(assigned((a,b)=>b.owner=a.owner)).every(r=>r[14]===1)));
test('重复行不增加关联',()=>assert.equal(links(assigned((a,b,c)=>raw(c).push(a,b))).length,8));
test('关联矛盾时不挑选任一租户',()=>{
 const l=links(assigned((a,b,c)=>raw(c).push({...a,owner:b.owner})));
 assert(l.every(r=>r[14]===''));assert.equal(l[0][13],'');assert.match(l[0][15],/待核/);
});
test('归属缺失时只保留已核对的租户 ID',()=>{
 const c=assigned((a,b)=>delete b.owner);
 const l=links(c);assert.equal(l[0][13],'T0');assert.equal(l[1][13],'');
 assert(l.every(r=>r[14]===''));assert.match(ctx.renderCnPhysicalWindows(c),/租户数待核/);
});
test('旧记录不通过组名推断归属',()=>assert(links(example()).every(r=>!r[13]&&!r[14]&&r[15].includes('待核'))));
test('重复情景或已撤销时不展示关联表',()=>{
 const c=assigned();assert.equal(ctx.cnPhysicalSheets({cases:[c,c]}).length,1);
 c.resourceReport.bottleneckReport.issues.push({severity:'error'});assert.equal(links(c).length,0);
});
test('资源隔离，队列和盘不会串入其他租户',()=>{
 const l=links(assigned((a,b)=>{b.diskAssetId='盘二';b.cableId='C2';}));
 assert(l.every(r=>r[14]===1&&r[13]===(['C2','盘二'].includes(r[4])?'T1':'T0')));
});
test('关联预览转义，导出保留全部关联',()=>{
 const c=assigned((a,b,c)=>{a.owner.tenantId='<img>';for(let i=2;i<=9;i++)raw(c).push({...b,pathUseId:'P-'+i});});
 const page=ctx.renderCnPhysicalWindows(c);
 assert(page.includes('&lt;img&gt;')&&!page.includes('<img>')&&page.includes('第 1–8 条，共 10 条关联')&&page.includes('下一组关联'));
 assert.equal(links(c).length,40);
});
const select=(scenario,tenant)=>ctx.cnPhysicalSelection(ctx.cnPhysicalWindows(scenario),tenant);
test('按 ID 精确筛选，保留整个资源的共享读数和副本数',()=>{
 const c=assigned(), x=select(c,'T1');
 assert.equal(x.items.length,4);assert.equal(x.matches,4);
 assert(x.items.every(i=>i.row[8]===2&&i.links[0][5]==='T1'&&i.links[0][6]===2));
 assert.equal(x.items[0].row[13],'6');assert.equal(select(c,'T').matches,0);
});
test('待核项与已知租户隔离，资源总租户数继续留空',()=>{
 const c=assigned((a,b)=>delete a.owner);
 assert(select(c,'').items.every(i=>i.links.length===1&&i.links[0][2]==='R1'));
 assert(select(c,'T1').items.every(i=>i.links.length===1&&i.links[0][6]===''));
 assert.equal(select(c,null).matches,8);
});
test('特殊租户 ID 不会覆盖全部和待核选项',()=>{
 const c=assigned((a,b)=>{a.owner.tenantId='全部关联';b.owner.tenantId='租户归属待核';});
 assert.equal(select(c,'全部关联').matches,4);assert.equal(select(c,'租户归属待核').matches,4);
 assert.equal(select(c,'').matches,0);
 assert.deepEqual(Array.from(ctx.cnPhysicalFilters(ctx.cnPhysicalWindows(c))),[null,'全部关联','租户归属待核']);
});
test('同租户的多条关联只显示一份读数',()=>{
 const x=select(assigned((a,b)=>b.owner=a.owner),'T0');assert.equal(x.matches,8);assert.equal(x.items.length,4);
});
test('筛选后冲突读数仍然撤下',()=>{
 const x=select(assigned((a,b)=>b.signals[1].value=81),'T0');
 const disk=x.items.find(i=>i.row[3]==='本地整盘').row;
 assert.equal(disk[11],'');assert.match(disk[14],/冲突/);
});
test('筛选先于翻页和每条八个关联的预览限制',()=>{
 const c=assigned((a,b,c)=>{
  for(let i=2;i<=9;i++)raw(c).push({...b,pathUseId:'P-'+i,owner:{tenantId:'T'+i}});
  for(let i=1;i<=3;i++)raw(c).push({...a,startMs:i*1000,endMs:i*1000+1000,owner:{tenantId:'X'+i}});
 });
 const all=select(c,null);
 assert.equal(all.items.length,16);
 assert.equal(ctx.cnPhysicalPage(all).last,false);assert.equal(ctx.cnPhysicalPage(all,12).last,true);
 assert.match(ctx.cnPhysicalPage(select(c,'T9')).html,/P-9/);
 assert.match(ctx.cnPhysicalPage(select(c,'X3')).html,/3000–4000/);
});
test('只读过滤不改变原始报告和 Excel 导出',()=>{
 const c=assigned(), rawBefore=JSON.stringify(c), before=JSON.stringify(ctx.cnPhysicalSheets({cases:[c]}));
 for(const id of ['T0','T1','',null])ctx.cnPhysicalPage(select(c,id));
 assert.equal(JSON.stringify(c),rawBefore);assert.equal(JSON.stringify(ctx.cnPhysicalSheets({cases:[c]})),before);
});
test('重复情景不出现共享资源筛选面板',()=>{
 const c=assigned();
 assert.match(ctx.renderCnPhysicalWindows(c,0,true),/情景编号重复/);
 assert(!ctx.renderCnPhysicalWindows(c,0,true).includes('<select'));
});
function ownerLinks(count) {
 return Array.from({length:count},(_,i)=>['g','S','R','use-'+(i+1),'path','T',1,'已核对']);
}
test('八条以内无需翻页，九条开始翻页',()=>{
 for (const n of [1,7,8,9,16,17]) assert.equal(ctx.renderCnOwners(ownerLinks(n)).includes('cn-owner-pages'),n>8);
});
test('关联明细连续翻页和回退无遗漏',()=>{
 const links=ownerLinks(17);
 const pages=[0,8,16].map(i=>ctx.cnOwnerPage(links,i));
 assert.deepEqual(pages.map(p=>[p.first,p.last,p.previous,p.next]),[[true,false,0,8],[false,false,0,16],[false,true,8,17]]);
 const seen=Array.from(pages.map(p=>p.html).join('').matchAll(/use-(\d+)/g),m=>Number(m[1]));
 assert.deepEqual(seen,Array.from({length:17},(_,i)=>i+1));
 assert.equal(ctx.cnOwnerPage(links,pages[2].previous).html,pages[1].html);
});
test('整页末尾不出现空白页',()=>{
 const last=ctx.cnOwnerPage(ownerLinks(16),8);assert(last.last);assert.match(last.range,/9–16/);
});
test('末页转义路径与租户标识',()=>{
 const links=ownerLinks(9);links[8][3]='<svg>';links[8][5]='<T&>';
 const html=ctx.cnOwnerPage(links,8).html;assert(!html.includes('<svg>'));assert.match(html,/&lt;T&amp;&gt;/);
});
test('相同副本 ID 跨 DN 组精确区分',()=>{
 const c=assigned((a,b)=>b.replicaInstanceId=a.replicaInstanceId);
 const result=ctx.cnPhysicalWindows(c);
 const choices=ctx.cnReplicaChoices(ctx.cnPhysicalSelection(result));
 assert.equal(choices.length,3);
 for(const peer of choices.slice(1)){
  const view=ctx.cnPhysicalSelection(result,null,peer);
  assert.equal(view.matches,4);assert(view.items.every(i=>i.links.length===1&&i.links[0][0]===peer.group&&i.row[8]===2));
 }
});
test('同一副本多条路径只列一个选项，路径引用全部保留',()=>{
 const c=assigned((a,b,c)=>raw(c).push({...a,pathUseId:'third'}));
 const result=ctx.cnPhysicalWindows(c), all=ctx.cnPhysicalSelection(result,'T0');
 const choices=ctx.cnReplicaChoices(all);assert.equal(choices.length,2);
 assert.equal(ctx.cnPhysicalSelection(result,'T0',choices[1]).matches,8);
 assert.equal(ctx.cnPhysicalSelection(result,'T1',choices[1]).matches,0);
});
test('相同起点不同终点与重叠区间分别列出',()=>{
 const c=assigned((a,b,c)=>raw(c).push({...b,endMs:900},{...b,startMs:20,endMs:900}));
 const result=ctx.cnPhysicalWindows(c);
 const slots=ctx.cnIntervalChoices(ctx.cnPhysicalSelection(result));
 assert.deepEqual(Array.from(slots.slice(1),v=>[v.start,v.end]),[[0,900],[0,1000],[20,900]]);
 assert.equal(ctx.cnPhysicalSelection(result,null,null,slots[1]).matches,4);
 assert.equal(ctx.cnPhysicalSelection(result,null,null,slots[2]).matches,8);
 assert.equal(ctx.cnPhysicalSelection(result,null,null,{start:1,end:1000}).matches,0);
});
test('待核副本可定位，不能冒认租户或恢复冲突读数',()=>{
 const c=assigned((a,b)=>{delete b.owner;b.signals[1].value=100;});
 const result=ctx.cnPhysicalWindows(c),peer=ctx.cnReplicaChoices(ctx.cnPhysicalSelection(result,''))[1];
 const x=ctx.cnPhysicalSelection(result,'',peer,{start:0,end:1000});
 assert.equal(x.matches,4);assert(x.items.every(i=>i.links[0][5]===''&&i.links[0][6]===''));
 assert.equal(x.items.find(i=>i.row[3]==='本地整盘').row[11],'');
});
test('副本 ID 和组名中的特殊字符按文本显示',()=>{
 const html=ctx.renderCnPhysicalWindows(assigned((a,b)=>{a.replicaInstanceId='</option><img>';a.group='<group>';b.replicaInstanceId='全部副本';}));
 assert(!html.includes('<img>')&&html.includes('&lt;group&gt;')&&html.includes('全部副本 · DN 组'));
});
test('组合筛选不改变完整工作簿',()=>{
 const c=assigned(), before=JSON.stringify(ctx.cnPhysicalSheets({cases:[c]}));
 const result=ctx.cnPhysicalWindows(c),x=ctx.cnPhysicalSelection(result);
 for(const peer of ctx.cnReplicaChoices(x))for(const slot of ctx.cnIntervalChoices(x))
  ctx.cnPhysicalPage(ctx.cnPhysicalSelection(result,'T0',peer,slot));
 assert.equal(JSON.stringify(ctx.cnPhysicalSheets({cases:[c]})),before);
});
test('四租户共享的上游覆盖不全，页面和导出保留读数并标记待核',()=>{
 const c=assigned((a,b,c)=>{
  for(let i=2;i<4;i++)raw(c).push({...b,group:'G'+i,serviceInstanceId:'S'+i,replicaInstanceId:'R'+i,pathUseId:'P'+i,owner:{tenantId:'T'+i}});
 });
 const report=c.resourceReport.bottleneckReport;
 report.declarationsMatched=false;report.issues.push({severity:'unknown',code:'bottleneck-clock'});
 const r=ctx.cnPhysicalWindows(c);
 assert.equal(r.rows.length,4);
 assert(r.rows.every(v=>v[8]===4&&v[14]==='同窗覆盖待核'));
 assert(r.associations.every(links=>links.every(link=>link[6]==='')));
 assert.equal(r.rows.find(v=>v[3]==='本地整盘')[11],80);
 assert.equal(r.rows.find(v=>v[3]==='线缆方向')[11],40);
 assert.match(ctx.renderCnPhysicalWindows(c),/同窗覆盖待核/);
 assert.match(ctx.renderCnPhysicalWindows(c),/租户数待核/);
 assert(ctx.cnPhysicalSheets({cases:[c]})[0].dataRows.every(v=>v[14]==='同窗覆盖待核'));
 assert.equal(select(c,'T3').items.length,4);
 report.declarationsMatched=true;report.issues=[];
 assert(ctx.cnPhysicalWindows(c).associations.every(links=>links.every(link=>link[6]===4)));
});
test('同一行两种盘指标次序无关，不漏报第二个量纲的冲突',()=>{
 const add=(v,n)=>v.signals.push({domain:'storage',unit:'MiB/s',value:n});
 const [d]=get('本地整盘',(a,b)=>{add(a,15);add(b,15);b.signals.reverse();});
 assert.equal(d[11],80);assert.equal(d[13],15);
 const [bad]=get('本地整盘',(a,b)=>{add(a,15);add(b,16);});
 assert.match(bad[14],/冲突/);assert.equal(bad[11],'');assert.equal(bad[13],'');
});
const out=process.env.REMEDIATION_TEST_OUTPUT;
if(out){
 fs.mkdirSync(out,{recursive:true});
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results:tests.map(name=>({name,pass:true}))},null,2));
}
console.log(tests.length+' shared physical resource tests passed');
