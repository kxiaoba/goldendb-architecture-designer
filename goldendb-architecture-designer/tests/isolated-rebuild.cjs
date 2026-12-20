'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const delivery=require('../project-delivery'),rebuild=require('../project-rebuild');
const encode=v=>Buffer.from(JSON.stringify(v));
const out=process.env.REMEDIATION_TEST_OUTPUT;
const supplied=process.argv[2];
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'goldendb-t15-'));
function observed(t){
 const copy=structuredClone(t);
 copy.environmentId='LAB-SYNTHETIC';copy.operator='TEST-ONLY';
 for(const r of copy.rows){
  r.actual=structuredClone(r.expected);r.evidenceRef='SYN-REF';
 }
 return copy;
}
function fixture(){
 const hosts=['H1','H2'].map((id,i)=>({id,zone:String(i)}));
 const components=hosts.map((h,i)=>({id:'C'+i,type:'DN',group:'G1',role:i?'S1':'M',hostId:h.id,zone:h.zone,tenantId:'T1'}));
 const assets=hosts.map(h=>({...h,physicalId:'P'+h.id,rackId:'R'+h.id}));
 const interfaces=hosts.map((h,i)=>({id:'I'+i,hostId:h.id,networkId:'N'+i,address:'192.0.2.'+(i+1)}));
 const endpoints=components.map((c,i)=>({id:'E'+i,kind:'component',componentId:c.id,interfaceId:'I'+i}));
 const links=[{id:'L',sourceEndpointId:'E0',targetEndpointId:'E1',flowId:'F'}];
 const flows=[{id:'F',port:1234,protocol:'tcp'}];
 const pools=[{id:'P',identity:{namespace:'synthetic',value:'disk1'},hostIds:['H1','H2'],budget:{netGiB:400,basis:'net-before-watermark'}}];
 return {hosts,components,preflight:{assets},material:{infrastructure:{interfaces,flows},connectivity:{endpoints,links},controlStorageBom:{pools}}};
}
function checkEvidenceLinks(plan){
 const record=observed(plan);
 const find=(kind,id)=>record.rows.find(r=>r.kind===kind&&r.id===id);
 find('组件','C0').actual.hostId='NEW';
 find('主机','H1').evidenceRef='H';
 find('主机','H2').evidenceRef='A\u2028B';
 find('地址','E0').actual.hostId='ENDPOINT';
 find('盘组','P').actual.hostIds=['H2'];
 find('监控','C0').note='PRIVATE-NOTE';
 record.rows.push({...find('组件','C0'),id:'EXTRA',expected:{hostId:'FORGED'}});
 record.rows.reverse();
 const comparison=rebuild.compare(plan,record),links=rebuild.evidenceLinks(comparison,record);
 const shared=links.get('SYN-REF');
 assert.equal(links.size,2);assert.equal(comparison.counts['待补'],8);
 assert.deepEqual(comparison.rows.filter(r=>r.status==='待补').map(r=>r.kind),['主机','构建','监控','组件','构建','监控','地址','网络方向']);
 assert.deepEqual(links.get('H')[0].planned.hostIds,['H1']);
 const locate=rebuild.placementIndex(comparison);
 assert.deepEqual(locate(comparison.rows.find(t=>t.status==='计划外')).planned,{hostIds:[],componentIds:[]});
 assert.deepEqual(locate(comparison.rows.find(t=>t.kind==='盘组')).reported.hostIds,['H2']);
 assert(!JSON.stringify(shared).includes('PRIVATE-NOTE'));
 assert(!JSON.stringify(shared).includes('FORGED'));
 assert.deepEqual(shared[0].planned.hostIds,[]);assert.equal(shared[0].status,'计划外');
 for(const row of shared){
  const original=record.rows[row.recordRow-1];
  assert.deepEqual([row.kind,row.id],[original.kind,original.id]);
 }
 const byKind=kind=>shared.find(r=>r.kind===kind);
 assert.deepEqual(byKind('网络方向').planned.componentIds,['C0','C1']);
 assert.deepEqual(byKind('网络方向').reported.hostIds,['ENDPOINT','H2']);
 assert.deepEqual(byKind('盘组').planned.hostIds,['H1','H2']);
 assert.deepEqual(byKind('盘组').reported.hostIds,['H2']);
 const monitoring=shared.find(r=>r.kind==='监控'&&r.id==='C0');
 assert.deepEqual(monitoring.reported.hostIds,['NEW']);assert.equal(monitoring.status,'待补');
 assert.equal(monitoring.fieldStatus,'相符');assert.match(monitoring.dependencyGaps[0],/C0.*偏差/);
 const [source,target]=byKind('网络方向').reported.endpoints;
 assert.deepEqual([source.direction,source.id,source.hostId,source.componentHostId],['来源','E0','ENDPOINT','NEW']);
 assert.deepEqual([target.direction,target.id,target.hostId,target.componentHostId],['目标','E1','H2','H2']);
 record.rows=record.rows.filter(r=>r.kind!=='组件');
 const missing=rebuild.evidenceLinks(rebuild.compare(plan,record),record).get('SYN-REF');
 assert(!missing.some(r=>r.kind==='组件'));
 const build=missing.find(r=>r.kind==='构建'&&r.id==='C0');
 assert.deepEqual(build.planned.hostIds,['H1']);assert.deepEqual(build.reported.hostIds,[]);
}
function checkComponentDependencies(plan){
 const find=(doc,kind,id)=>doc.rows.find(r=>r.kind===kind&&r.id===id);
 for(const issue of ['移机','组件缺行','组件无证据','宿主机柜偏差','构建偏差并移机','监控未填并移机']){
  const record=observed(plan);
  const instance=find(record,'组件','C0');
  if(issue==='组件缺行')record.rows.splice(record.rows.indexOf(instance),1);
  else if(issue==='组件无证据')instance.evidenceRef='';
  else if(issue==='宿主机柜偏差')find(record,'主机','H1').actual.rackId='RX';
  else instance.actual.hostId='H9';
  if(issue==='构建偏差并移机')find(record,'构建','C0').actual.build='another';
  if(issue==='监控未填并移机')find(record,'监控','C0').actual.collection=null;
  record.rows.reverse();
  const before=JSON.stringify(record),report=rebuild.compare(plan,record);
  assert.equal(JSON.stringify(record),before);
  for(const kind of ['构建','监控']){
   const row=find(report,kind,'C0');
   const changed=kind==='构建'&&issue==='构建偏差并移机',empty=kind==='监控'&&issue==='监控未填并移机';
   assert.equal(row.status,changed?'偏差':'待补',issue);
   assert.equal(row.fieldStatus,changed?'偏差':empty?'缺项':'相符');
   assert.deepEqual(row.fields,changed?['build']:[]);
   assert.match(row.dependencyGaps.join(' '),/组件 C0 的记录/);
   assert.equal(find(report,kind,'C1').status,'填报相符');
  }
  const link=find(report,'网络方向','L');
  assert.equal(find(report,'地址','E0').status,'待补');
  assert.equal(link.status,'待补');
  const [from,to]=rebuild.placementIndex(report)(link).reported.endpoints;
  assert.equal(from.hostId,'H1');
  assert.equal(from.componentHostId,issue==='组件缺行'?null:instance.actual.hostId);
  assert.equal(to.componentHostId,'H2');
  if(out&&issue==='移机'){
   fs.mkdirSync(out,{recursive:true});
   fs.writeFileSync(path.join(out,'dependency.json'),JSON.stringify({report,links:rebuild.evidenceLinks(report,record).get('SYN-REF')},null,2));
  }
 }
 const restored=observed(plan);
 const clean=rebuild.compare(plan,restored);
 assert.equal(clean.counts['待补'],0);
 find(restored,'构建','C0').actual.build='different';
 const local=rebuild.compare(plan,restored);
 assert.equal(find(local,'监控','C0').status,'填报相符');
 assert.equal(find(local,'网络方向','L').status,'填报相符');
}
function checkCorrections(){
 const p=fixture(),net=p.material.connectivity;
 net.links.push({id:'RETURN',sourceEndpointId:'E1',targetEndpointId:'E0',flowId:'BACK'});
 p.material.infrastructure.flows.push({id:'BACK',protocol:'tcp',port:2345});
 const plan=rebuild.template(p,{build:'test-build'}),clean=observed(plan);
 const find=(data,kind,id)=>data.rows.find(r=>r.kind===kind&&r.id===id);
 const diff=(a,b)=>rebuild.changes(rebuild.compare(plan,a),rebuild.compare(plan,b));
 const moved=structuredClone(clean);
 find(moved,'组件','C0').actual.hostId='H9';
 find(moved,'监控','C0').actual.alarmDelivery='未送达';
 find(moved,'组件','C0').note='private-observation';
 const partial=structuredClone(moved);
 find(partial,'组件','C0').actual.hostId='H1';
 find(partial,'地址','E0').evidenceRef='';
 partial.rows.reverse();
 const first=diff(moved,partial);
 assert.equal(first.counts['转为相符'],2);
 assert.equal(first.counts['异常有变'],4);
 assert.equal(first.counts['新增异常'],0);
 assert(!JSON.stringify(first).includes('private-observation'));
 assert.equal(find(first,'监控','C0').current.status,'偏差');
 assert.equal(find(first,'构建','C0').change,'转为相符');
 for(const [id,side] of [['L','来源'],['RETURN','目标']]){
  const change=find(first,'网络方向',id);
  assert.equal(change.current.status,'待补');
  assert(change.current.gaps[0].includes(side+'端点 E0'));
  const component=where=>where.reported.endpoints.find(t=>t.id==='E0').componentHostId;
  assert.equal(component(change.previous),'H9');assert.equal(component(change.current),'H1');
 }
 const endpoint=structuredClone(partial);
 find(endpoint,'地址','E0').evidenceRef='REF-NEW';
 const second=diff(partial,endpoint);
 assert.equal(second.counts['转为相符'],3);
 assert.equal(second.counts['异常未变'],1);
 assert.deepEqual(second.rows.map(r=>r.kind),['地址','网络方向','网络方向']);
 const last=diff(endpoint,clean);
 assert.equal(last.counts['转为相符'],1);
 assert.equal(last.rows[0].kind,'监控');
 assert.equal(last.currentStatus,'填报相符，待独立复核');
 assert(!last.canDeploy&&!last.approved&&!last.evidenceVerified);
 const shuffled=structuredClone(partial);
 shuffled.rows.reverse();find(shuffled,'盘组','P').actual.hostIds.reverse();
 assert.deepEqual(diff(shuffled,partial).rows,[]);
 const missing=structuredClone(clean);
 missing.rows=missing.rows.filter(r=>r.kind!=='组件'||r.id!=='C0');
 const gone=diff(clean,missing);
 assert.equal(gone.counts['新增异常'],6);
 assert.equal(find(gone,'组件','C0').current.status,'缺行');
 const extra=structuredClone(clean);
 extra.rows.push({...extra.rows[0],id:'EXTRA'});
 assert.equal(diff(clean,extra).counts['新增异常'],1);
 const absent=diff(extra,clean);
 assert.equal(absent.counts['计划外未再填报'],1);
 assert.equal(absent.counts['转为相符'],0);
 if(out){
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'recovery.json'),JSON.stringify({first,second,last,gone,absent},null,2));
 }
}
function unit(){
 checkCorrections();
 const p=fixture(),plan=rebuild.template(p,{build:'test-build'}),good=observed(plan);
 checkEvidenceLinks(plan);
 checkComponentDependencies(plan);
 const find=(r,kind)=>r.rows.find(x=>x.kind===kind);
 const check=record=>{const report=rebuild.compare(plan,record);assert(!report.approved&&!report.canDeploy&&!report.evidenceVerified);return report;};
 good.rows.reverse();find(good,'盘组').actual.hostIds.reverse();
 assert.equal(check(good).counts['填报相符'],plan.rows.length);
 for(const [kind,values] of [['组件',{hostId:'H1'}],['组件',{role:'M'}],['组件',{tenantId:'T2'}],
   ['主机',{physicalId:'P1'}],['构建',{build:'other'}],['监控',{alarmDelivery:'未送达'}],
   ['地址',{address:'192.0.2.99'}],['网络方向',{from:'E1',to:'E0'}],['网络方向',{port:4567}],
   ['盘组',{value:'disk9'}],['盘组',{hostIds:['H1']}],['盘组',{netGiB:'400'}]]){
  const r=structuredClone(good);Object.assign(find(r,kind).actual,values);
  const diff=check(r);assert.equal(diff.counts['偏差'],1,kind);assert.match(diff.status,/阻断/);
 }
 for(const issue of ['地址偏差','端点缺行','组件迁移','端点无证据']){
  const r=structuredClone(good),endpoint=r.rows.find(t=>t.kind==='地址'&&t.id==='E0');
  if(issue==='地址偏差')endpoint.actual.address='192.0.2.99';
  if(issue==='端点缺行')r.rows.splice(r.rows.indexOf(endpoint),1);
  if(issue==='组件迁移')r.rows.find(t=>t.kind==='组件'&&t.id==='C0').actual.hostId='H2';
  if(issue==='端点无证据')endpoint.evidenceRef='';
  const direction=find(check(r),'网络方向');
  assert.equal(direction.status,'待补',issue);
  assert.match(direction.gaps.join(' '),/来源端点 E0/);
  if(out&&issue==='地址偏差'){
   fs.mkdirSync(out,{recursive:true});
   fs.writeFileSync(path.join(out,'direction.json'),JSON.stringify(check(r),null,2));
  }
 }
 for(const issue of ['主机缺行','机柜偏差','主机证据缺失','组件缺行']){
  const r=structuredClone(good);
  const host=r.rows.find(t=>t.kind==='主机'&&t.id==='H1');
  if(issue==='机柜偏差')host.actual.rackId='R9';
  if(issue==='主机证据缺失')host.evidenceRef='';
  if(issue==='主机缺行')r.rows.splice(r.rows.indexOf(host),1);
  if(issue==='组件缺行')r.rows=r.rows.filter(t=>t.kind!=='组件'||t.id!=='C0');
  const report=check(r),at=(kind,id)=>report.rows.find(t=>t.kind===kind&&t.id===id);
  const locate=rebuild.placementIndex(report);
  assert.deepEqual(locate(at('组件','C0')).planned,{hostIds:['H1'],componentIds:['C0']});
  if(issue==='组件缺行'){
   assert.deepEqual(locate(at('组件','C0')).reported,{hostIds:[],componentIds:[]});
   assert.deepEqual(locate(at('构建','C0')).reported.hostIds,[]);
  }
  if(issue==='主机缺行')assert.deepEqual(locate(at('主机','H1')).reported.hostIds,[]);
  assert.equal(at('组件','C0').status,issue==='组件缺行'?'缺行':'待补',issue);
  assert.equal(at('地址','E0').status,'待补',issue);
  assert.equal(at('地址','E1').status,'填报相符',issue);
  assert.equal(at('网络方向','L').status,'待补',issue);
  assert.equal(at('盘组','P').status,issue==='组件缺行'?'填报相符':'待补',issue);
  if(issue!=='组件缺行')assert.match(at('盘组','P').gaps.join(' '),/主机 H1/);
 }
 const lostTarget=structuredClone(good);
 lostTarget.rows=lostTarget.rows.filter(r=>r.kind!=='地址'||r.id!=='E1');
 assert.match(find(check(lostTarget),'网络方向').gaps[0],/目标端点 E1/);
 const external=fixture();
 external.material.connectivity.endpoints[0]={id:'E0',kind:'external',externalKind:'client',networkId:'N0',address:'192.0.2.8'};
 const externalPlan=rebuild.template(external,plan.binding);
 assert.equal(find(rebuild.compare(externalPlan,observed(externalPlan)),'网络方向').status,'填报相符');
 const lack=structuredClone(good);
 lack.operator='';lack.environmentId='';find(lack,'组件').evidenceRef='';find(lack,'监控').actual.collection=null;
 assert.equal(check(lack).counts['待补'],5);assert.equal(check(lack).missing.length,2);
 const extra=structuredClone(good);extra.rows[0].id='OTHER';
 const changed=check(extra);assert.equal(changed.counts['计划外'],1);assert.equal(changed.counts['缺行'],1);
 const incomplete=fixture();incomplete.material.infrastructure.interfaces[0].hostId='H2';
 const t=rebuild.template(incomplete,plan.binding),r=observed(t);
 find(r,'地址').actual.address='192.0.2.1';
 const partial=rebuild.compare(t,r);
 assert.equal(partial.counts['待补'],2);
 assert.equal(find(partial,'地址').status,'待补');
 assert.match(find(partial,'网络方向').gaps[0],/来源端点 E0/);
 console.log('PASS T15 component, build, monitoring, addresses, direction, storage, identity, order and incomplete evidence');
}
async function checkOriginals(checked,plan,example){
 const sha=v=>require('node:crypto').createHash('sha256').update(v).digest('hex');
 const format=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
 const bytes=format(example);
 await assert.rejects(delivery.rebuildIndex(checked,encode(plan)),/证据编号/);
 await assert.rejects(delivery.rebuildIndex({...checked},bytes),/只读复核/);
 const form=await delivery.rebuildIndex(checked,bytes);
 assert.equal(form.recordSha256,sha(bytes));
 assert.deepEqual(form.entries,[{evidenceRef:'示例编号，仅供测试',name:'',sha256:''}]);
 const source=Buffer.from('SYNTHETIC LAB DATA ONLY\n'),damaged=Buffer.from(source);
 damaged[0]^=1;
 const file=(data=source,name='example.txt')=>new File([data],name);
 const entry={...form.entries[0],name:'example.txt',sha256:sha(source)};
 const index={...form,entries:[entry]};
 const audit=(files=[file()],idx=index,data=bytes)=>delivery.compareOriginals(checked,data,format(idx),files);
 const pass=await audit(),fail=await audit([file(damaged)]);
 assert.equal(pass.indexSha256,sha(format(index)));
 assert.equal(pass.affectedRowCount,0);assert.equal(fail.affectedRowCount,3);
 const linked=fail.rows[0].relatedRows;
 assert.deepEqual(linked,pass.rows[0].relatedRows);
 assert.deepEqual(linked.map(r=>r.kind),['组件','构建','监控']);
 assert.deepEqual(linked.map(r=>r.status),['偏差','偏差','待补']);
 assert.equal(linked[2].fieldStatus,'相符');
 assert(linked[1].dependencyGaps.length&&linked[2].dependencyGaps.length);
 for(const row of linked){
  assert.equal(row.id,example.rows[row.recordRow-1].id);
  assert.deepEqual(row.reported.hostIds,['UNPLANNED']);
  assert.deepEqual(row.planned.hostIds,[example.rows.find(r=>r.kind==='组件').expected.hostId]);
 }
 const reorder=structuredClone(example);reorder.rows.reverse();
 const swapped=format(reorder),swappedIndex={...index,recordSha256:sha(swapped)};
 const missing=(await audit([],swappedIndex,swapped)).rows[0];
 assert.equal(missing.status,'缺原件');
 assert.deepEqual(missing.relatedRows.map(r=>r.recordRow),linked.map(r=>example.rows.length-r.recordRow+1).reverse());
 assert.deepEqual(missing.relatedRows.map(r=>r.kind),['监控','构建','组件']);
 assert.equal(pass.counts['摘要相符'],1);assert.equal(pass.unreferencedRows,plan.rows.length-3);
 assert.equal(pass.recordCounts['偏差'],2);assert.match(pass.recordStatus,/阻断/);
 assert.equal(fail.counts['摘要不符'],1);assert.equal(fail.rows[0].actualSha256,sha(damaged));
 assert(!JSON.stringify(pass).includes('SYNTHETIC LAB DATA'));
 for(const r of [pass,fail])assert(!r.approved&&!r.canDeploy&&!r.evidenceVerified);
 const absent=await audit([file(source,'renamed.txt')]);
 assert.equal(absent.counts['缺原件'],1);assert.equal(absent.counts['清单外'],1);
 assert.equal(absent.affectedRowCount,3);assert.deepEqual(absent.rows[1].relatedRows,[]);
 const incomplete=await audit([],{...form,entries:[]});
 assert.equal(incomplete.counts['缺清单项'],1);assert.deepEqual(incomplete.rows[0].relatedRows,linked);
 for(const entries of [[entry,entry],[{...entry,evidenceRef:'unknown'}],[{...entry,name:'../a'}],
  [{...entry,sha256:'invalid'}],[{...entry,approved:true}]]){
  await assert.rejects(audit([],{...form,entries}),/清单|原件名/);
 }
 await assert.rejects(audit([],{...index,binding:{...form.binding,build:'changed'}}),/摘要不一致/);
 await assert.rejects(audit([],index,encode(example)),/摘要不一致/);
 await assert.rejects(audit([file(),file()]),/重名/);
 await assert.rejects(audit([file(Buffer.alloc(0))]),/非空/);
 await assert.rejects(audit([{name:'x',size:delivery.MAX+1}]),/64 MiB/);
 await assert.rejects(audit(Array(257).fill(file())),/256/);
 await assert.rejects(delivery.compareOriginals(checked,bytes,Buffer.from('{"entries":[],"entries":[]}'),[]),/重复/);
 const many=structuredClone(plan);
 // Extra synthetic rows keep the boundary test independent of the package's host count.
 const extra=i=>({...plan.rows[0],id:'SYN-EXTRA-'+i,evidenceRef:'R'+i});
 for(let i=0;i<256;i++)many.rows.push(extra(i));
 const manyBytes=encode(many),multi=await delivery.rebuildIndex(checked,manyBytes);
 assert.equal(multi.entries.length,256);
 const files=multi.entries.map((e,i)=>{
  e.name='example-'+i;e.sha256=sha(e.name);return file(e.name,e.name);
 });
 multi.entries.reverse();
 const full=await audit(files,multi,manyBytes);
 assert.equal(full.counts['摘要相符'],256);
 assert(full.rows.every(r=>r.relatedRows.length===1&&r.relatedRows[0].status==='计划外'&&
  r.relatedRows[0].id==='SYN-EXTRA-'+r.evidenceRef.slice(1)));
 many.rows.push(extra(256));await assert.rejects(delivery.rebuildIndex(checked,encode(many)),/256/);
 if(out){
  fs.mkdirSync(out,{recursive:true});
  for(const [name,value] of Object.entries({form,index,pass,fail}))fs.writeFileSync(path.join(out,name+'.json'),format(value));
  fs.writeFileSync(path.join(out,'example.txt'),source);fs.writeFileSync(path.join(out,'changed.txt'),damaged);
 }
 console.log('PASS T15 index binding, shared references, changed bytes, missing, extra, limits, reorder and no approval');
}
async function main(){
 unit();
 if(!supplied)execFileSync(process.execPath,['tests/rd-21-frozen-delivery.cjs'],{env:{...process.env,REMEDIATION_TEST_OUTPUT:scratch}});
 const bytes=fs.readFileSync(supplied||path.join(scratch,'synthetic-project.zip'));
 const options={now:'2026-12-20T00:00:00.000Z'};
 const checked=await delivery.inspect(bytes,options),plan=delivery.rebuildTemplate(checked);
 const compare=r=>delivery.compareRebuild(checked,encode(r));
 assert.equal(plan.rows.filter(r=>r.kind==='主机').length,checked.alignment.hosts);
 for(const k of ['组件','构建','监控'])assert.equal(plan.rows.filter(r=>r.kind===k).length,checked.alignment.components);
 assert.equal(compare(plan).counts['待补'],plan.rows.length);
 assert.throws(()=>delivery.rebuildTemplate({...checked}),/只读复核/);
 for(const purpose of ['current','rollback']){
  const wrong=await delivery.inspect(bytes,{...options,purpose,activeFreeze:null});
  assert(!delivery.canRecord(wrong));assert.throws(()=>delivery.rebuildTemplate(wrong),/只读复核/);
 }
 for(const k of Object.keys(plan.binding)){
  const bad=structuredClone(plan);bad.binding[k]='changed';
  assert.throws(()=>compare(bad),/摘要不一致/);
 }
 const changed=structuredClone(plan);changed.rows[0].expected.zone='FORGED';
 assert.throws(()=>compare(changed),/预期值/);
 const dup=structuredClone(plan);dup.rows.push(dup.rows[0]);assert.throws(()=>compare(dup),/重复/);
 assert.throws(()=>compare({...plan,approved:true}),/格式/);
 assert.throws(()=>delivery.compareRebuild(checked,Buffer.from('{"rows":[],"rows":[]}')),/重复/);
 assert.throws(()=>delivery.compareRebuild(checked,new Uint8Array(0)),/非空/);
 checked.manifest.build='CHANGED';checked.manifestSha256='CHANGED';
 assert.deepEqual(delivery.rebuildTemplate(checked),plan);
 const example=structuredClone(plan);
 example.environmentId='LAB-SYNTHETIC';example.operator='TEST-ONLY';
 for(const kind of ['组件','构建','监控']){
  const row=example.rows.find(r=>r.kind===kind);
  row.actual=structuredClone(row.expected);row.evidenceRef='示例编号，仅供测试';
  if(kind==='组件')row.actual.hostId='UNPLANNED';
  if(kind==='构建')row.actual.build='MISMATCH';
 }
 const current=structuredClone(example);
 current.rows.find(r=>r.kind==='组件').actual.hostId=example.rows.find(r=>r.kind==='组件').expected.hostId;
 const previousBytes=encode(example),currentBytes=encode(current);
 const changes=await delivery.compareRebuildChanges(checked,previousBytes,currentBytes);
 const sha=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
 assert.equal(changes.previousSha256,sha(previousBytes));
 assert.equal(changes.currentSha256,sha(currentBytes));
 assert.equal(changes.counts['转为相符'],0);
 assert.equal(changes.rows.find(r=>r.kind==='组件').current.status,'待补');
 for(const environmentId of ['','ANOTHER-LAB']){
  await assert.rejects(delivery.compareRebuildChanges(checked,previousBytes,encode({...current,environmentId})),/隔离环境/);
 }
 await assert.rejects(delivery.compareRebuildChanges(checked,encode({...example,binding:{...plan.binding,build:'changed'}}),currentBytes),/摘要不一致/);
 await assert.rejects(delivery.compareRebuildChanges(checked,encode(compare(example)),currentBytes),/格式/);
 await assert.rejects(delivery.compareRebuildChanges(checked,encode({...example,rows:[...example.rows,example.rows[0]]}),currentBytes),/重复/);
 await assert.rejects(delivery.compareRebuildChanges(checked,new Uint8Array(0),currentBytes),/非空/);
 await checkOriginals(checked,plan,example);
 const report=compare(example);
 assert.equal(report.counts['偏差'],2);assert.equal(report.counts['填报相符'],0);assert(!report.canDeploy);
 if(out){
  fs.mkdirSync(out,{recursive:true});
  for(const [name,doc] of Object.entries({template:plan,synthetic:example,report})){
   fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(doc,null,2)+'\n');
  }
 }
 console.log('PASS T15 verified ZIP, blank template, forged copies, purpose, tampered targets and duplicate keys',plan.rows.length);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(scratch,{recursive:true,force:true}));
