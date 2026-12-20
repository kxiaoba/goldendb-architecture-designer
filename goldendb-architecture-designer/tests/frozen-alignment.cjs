'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const read=x=>fs.readFileSync(x,'utf8'),index=read('index.html'),app=read('app.js');
const fields=new Map();
function el(id){
 if(!fields.has(id))fields.set(id,{id,value:'',checked:false,textContent:'',dataset:{},style:{},validity:{},files:[],options:[],selectedOptions:[],children:[],
 get valueAsNumber(){return Number(this.value);},getAttribute(){return null;},closest(){return null;},addEventListener(){},querySelectorAll(){return [];},querySelector:el,removeAttribute(){},setAttribute(){},classList:{toggle(){},contains(){return false;},add(){},remove(){}}});
 return fields.get(id);
}
const box={console,document:{getElementById:el,querySelectorAll:()=>[],querySelector:el,createElement:el},
 TextDecoder,TextEncoder,URL,URLSearchParams,Uint8Array,Blob,DataView,crypto:require('node:crypto').webcrypto,structuredClone,location:{search:'',href:'file:///index.html'}};
box.window=box;
const realm=vm.createContext(box),run=(source,filename='sample.js')=>vm.runInContext(source,realm,{filename});
for(const [,name] of index.matchAll(/<script src="\.\/([^"]+)"/g)){
 if(name==='app.js')break;
 if(!name.endsWith('-ui.js')||name==='production-contract-ui.js')run(read(name),name);
}
run(app.slice(0,app.indexOf('$("copyBtn").addEventListener'))+app.slice(app.indexOf('// V2 G0/R1:')), 'app.js');
run(`
for(const [k,v] of Object.entries({...defaults,designModule:'reverse',planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',
 reverseDeploymentMode:'local2az',reverseServerCount:32,reverseStorageMode:'legacy',businessHostModelSource:'component'})){
 const f=$(k);if(typeof v==='boolean')f.checked=v;else f.value=String(v);
}
this.plan=latestDesignData=calculateReverse();
this.context=getProductionContext(plan);
`);
const review=box.GoldenDBProjectReleaseReview, delivery=box.GoldenDBProjectDelivery, zip=box.GoldenDBProjectDeliveryZip;
const {createHash}=require('node:crypto');
const digest=b=>createHash('sha256').update(b).digest('hex');
const bytes=async blob=>new Uint8Array(await blob.arrayBuffer());
const archive=parts=>bytes(box.createZipBlob(parts,'application/zip'));
const enc=x=>new TextEncoder().encode(x),decode=x=>new TextDecoder().decode(x);
const out=process.env.REMEDIATION_TEST_OUTPUT;
function save(name,value){
 if(!out)return;
 fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,name),value);
}
const at='2026-12-12T08:00:00.000Z';
function input(plan){
 const context=box.getProductionContext(plan),{gaps,unknown}=box.getDnRebuildSummary(plan);
 const criteria=review.fieldCriteriaTemplate(plan.mode,'replacement');
 Object.assign(criteria,{changeId:'T13-SYNTHETIC',approvalRecord:'TEST-ONLY',approvalSha256:'1'.repeat(64),requireSameCenterDnRebuild:true});
 Object.assign(criteria.pilot,{deployment:'physical-v6-rowstore',buildSupportRef:'SYNTHETIC',buildSupportSha256:'2'.repeat(64)});
 for(const [i,t] of (criteria.loadTargets||[]).entries())Object.assign(t,{probeId:'business',intervalSeconds:30,
  startAt:'2026-12-01T07:0'+i+':00Z',endAt:'2026-12-01T07:0'+(i+1)+':00Z',
  minGoodPerSecond:33,maxErrorsPermille:10,maxP99Ms:200});
 for(const t of criteria.targets){
  Object.assign(t,{rpoTargetSeconds:0,rtoTargetSeconds:120});
  Object.assign(t.method,{probeId:'synthetic',intervalSeconds:30,steadyWindows:1,minRequests:4,minGoodPerSecond:1,maxP99Ms:200,maxErrorsPermille:10,confirmationWindowSeconds:300});
 }
 return {scope:'replacement',criteria,context,hosts:box.getPlanServers(plan),material:null,production:box.getProductionReport(plan),
  redlines:box.getResourceReductionRedlines(plan).length,rebuild:{gaps,unknown}};
}
async function build(plan){
 const frozen=await review.freeze(input(plan));
 const wb=box.buildFrozenDeliveryWorkbooks(plan,frozen);
 const workbooks={concise:await bytes(wb.concise),full:await bytes(wb.full)};
 const pack=await delivery.build({frozen,workbooks,at}),raw=await archive(pack.parts);
 const history=await delivery.inspect(raw,{now:at});
 return {frozen,workbooks,pack,raw,history};
}
// Modify one real inline cell, keeping valid ZIP records and CRCs.
async function editWorkbook(original,tab,search,replacement){
 const files=zip.read(original,'workbook');
 const sheets=[...decode(files.get('xl/workbook.xml')).matchAll(/<sheet name="([^"]+)" sheetId="(\d+)"/g)];
 const key=tab?'xl/worksheets/sheet'+sheets.find(m=>m[1]===tab)[2]+'.xml':'xl/_rels/workbook.xml.rels';
 const xml=decode(files.get(key));
 assert(search instanceof RegExp?search.test(xml):xml.includes(search),tab+' missing '+search);
 files.set(key,enc(xml.replace(search,replacement)));
 return archive([...files].map(([path,content])=>({path,content})));
}
async function test(){
 const plan=box.plan,model=JSON.stringify(plan);
 const {frozen,workbooks,pack,raw,history}=await build(plan);
 assert.equal(model,JSON.stringify(plan));
 assert.equal(history.canDeploy,false);assert.equal(history.manifest.stage,'draft');
 assert.deepEqual({...history.alignment},{hosts:32,components:43,idleHosts:4,project:'未关联调研项目'});
 const get=role=>decode(pack.parts.find(x=>x.path===delivery.types[role]).content);
 const list=JSON.parse(get('implementation'));
 assert.equal(list.freezeSha256,frozen.sha256);
 assert.deepEqual(list.components,JSON.parse(JSON.stringify(frozen.payload.components)));
 for(const role of ['logical','physical']){
  const svg=get(role);
  assert(svg.includes(frozen.sha256));
  const tuples=[...svg.matchAll(/data-component-id="([^"]+)" data-host-id="([^"]+)" data-zone="([^"]+)"/g)]
   .map(([,id,host,zone])=>[id.replace(/&quot;/g,'"'),host,zone]);
  assert.deepEqual(tuples.sort(),list.components.map(c=>[c.id,c.hostId,c.zone]).sort());
  if(role==='physical')assert.deepEqual([...svg.matchAll(/data-planning-host="([^"]+)"/g)].map(m=>m[1]).sort(),list.hosts.map(h=>h.id).sort());
 }
 const baseline={...delivery.baselineTemplate('current'),approvedOrder:list.changeId,packageChangeId:list.changeId,
   freezeSha256:frozen.sha256,manifestSha256:pack.manifestSha256};
 const check=activeFreeze=>delivery.inspect(raw,{now:at,purpose:'current',baseline,activeFreeze});
 assert((await check(frozen.sha256)).baselineMatched);
 assert((await check(undefined)).baselineMatched);
 // Model just one move between shared hosts in the same AZ. All counts are unchanged.
 const moved=JSON.parse(model),from=moved.serverPlan[0],to=moved.serverPlan[28];
 assert.equal(from.azIndex,to.azIndex);assert.equal(to.roles.length,0);assert.equal(from.roles.length,1);
 const role=from.roles[0];
 for(const key of ['roles','cnCount','componentKeys','hostGroup','spec','resourceAudit']){
  [from[key],to[key]]=[to[key],from[key]];
 }
 const other=await review.freeze(input(moved));
 assert.notEqual(other.sha256,frozen.sha256);
 assert.equal(other.payload.hosts.length,list.hosts.length);assert.equal(other.payload.components.length,list.components.length);
 assert(other.payload.components.some(c=>c.id===JSON.stringify([to.id,role])));
 assert.equal(other.payload.components.filter(c=>!list.components.some(x=>x.id===c.id)).length,1);
 assert.throws(()=>box.buildFrozenDeliveryWorkbooks(plan,other),/方案已改变/);
 for(const active of [other.sha256,null]){
  const result=await check(active);
  assert(!result.baselineMatched&&!result.canDeploy&&result.integrityMatched);
  assert.match(result.status,/仅历史只读/);
 }
 // Same counts must not hide a different host. Never infer a move from a role name.
 const delta=delivery.comparePlacement(history,other);
 assert.equal(delta.common,42);
 assert.deepEqual(delta.packageOnly.map(c=>c.hostId).join(),from.id);
 assert.deepEqual(delta.currentOnly.map(c=>c.hostId).join(),to.id);
 assert.equal(delta.packageOnly[0].role,role);
 assert.equal(delta.currentOnly[0].role,role);
 assert.equal(delta.sameFreeze,false);
 assert.equal(delta.canDeploy,false);
 assert.throws(()=>delivery.comparePlacement({...history},other),/复核/);
 const identical=delivery.comparePlacement(history,frozen);
 assert.equal(identical.common,43);assert.equal(identical.sameFreeze,true);
 assert.equal(identical.packageOnly.length+identical.currentOnly.length,0);
 const revised=input(plan);
 revised.criteria.approvalRecord='REVISED';
 const unchanged=delivery.comparePlacement(history,await review.freeze(revised));
 assert.equal(unchanged.common,43);assert.equal(unchanged.sameFreeze,false);
 const different=input(plan);
 different.criteria.changeId='OTHER';
 assert.equal(delivery.comparePlacement(history,await review.freeze(different)).comparable,false);
 box.moved=moved;
 run('latestDesignData=moved');
 const rebuilt=await build(moved);
 assert.equal(rebuilt.frozen.sha256,other.sha256);
 assert.equal(rebuilt.history.alignment.components,list.components.length);
 assert.equal(rebuilt.history.alignment.hosts,list.hosts.length);
 assert.equal((await delivery.compareWorkbook(history,rebuilt.workbooks.full)).classification,'unbound');
 run('latestDesignData=plan');
 save('moved-project.zip',rebuilt.raw);
 save('placement-delta.json',JSON.stringify(delta,null,2));
 save('edited-full.xlsx',await editWorkbook(workbooks.full,'冻结落位对照','>Server-01<','>Server-03<'));
 const rollback=await delivery.inspect(raw,{now:at,activeFreeze:other.sha256,purpose:'rollback',
   baseline:{...baseline,purpose:'rollback',approvedOrder:'T13-SEPARATE-ROLLBACK'}});
 assert(rollback.baselineMatched&&!rollback.canDeploy);
 for(const role of ['concise','full'])assert.equal((await delivery.compareWorkbook(history,workbooks[role])).role,role);
 const reject=(role,b,reason)=>assert.rejects(()=>delivery.build({frozen,workbooks:{...workbooks,[role]:b},at}),reason);
 // A shortage of replicas is not a loss of all coverage for the affected Group.
 for(const [mode,n,instances] of [['local2az',24,37],['twoSiteThreeDc',48,49]]){
  el('reverseDeploymentMode').value=mode;
  el('reverseServerCount').value=String(n);
  run('this.limited=latestDesignData=calculateReverse()');
  const candidate=await build(box.limited);
  const sites=box.getDeliverySitePlacement(box.limited).sites;
  assert.equal(candidate.history.alignment.hosts,n);
  assert.equal(candidate.history.alignment.components,instances);
  assert.equal(candidate.history.canDeploy,false);
  assert.equal(sites.length,n===24?2:3);
  for(const site of sites)assert.deepEqual({...site.missing},{cn:0,dn:n===24?2:0,groups:0});
  const old=await check(candidate.frozen.sha256);
  assert(!old.baselineMatched&&!old.canDeploy);
  assert.match(old.status,/仅历史只读/);
  save(n===24?'shortfall-project.zip':'three-site-project.zip',candidate.raw);
 }
 el('reverseDeploymentMode').value='local2az';
 el('reverseServerCount').value='32';
 run('latestDesignData=plan');
 for(const [kind,tab] of [['full','方案摘要'],['concise','规划概览']]){
  const edit=(sheet,search,value)=>editWorkbook(workbooks[kind],sheet,search,value);
  const wrongCount=await edit(tab,/(>实际服务器<[^]*?<v>)32(<\/v>)/,(_,a,b)=>a+'99'+b);
  await reject(kind,wrongCount,/实际服务器/);
  const wrongRecovery=await edit(tab,/(>(?:DN整机重建必要条件|接管与恢复)<[^]*?存在缺口)0、未评估12/,(_,a)=>a+'12、未评估0');
  await reject(kind,wrongRecovery,/重建缺口/);
  const falseTracked=await edit(tab,/(>(?:DN整机重建必要条件|接管与恢复)<[^]*?DN整机重建必要条件：)\d+个单机失效场景，预算内可排布\d+/,(_,a)=>a+'99个单机失效场景，预算内可排布87');
  await reject(kind,falseTracked,/重建场景/);
  const falsePlaced=await edit(tab,/(>(?:DN整机重建必要条件|接管与恢复)<[^]*?预算内可排布)\d+/,(_,a)=>a+'88');
  await reject(kind,falsePlaced,/重建场景/);
  const falseUnscheduled=await edit('组网规划',/有效落位缺口：CN 0 · DN 副本 0 · Group 0/,
    '有效落位缺口：CN 0 · DN 副本 0 · Group 0\n本中心未安排副本：1 个 Group');
  await reject(kind,falseUnscheduled,/未安排副本/);

  await reject(kind,await edit('租户资源','>TID2<','>TID3<'),/租户资源/);
  await reject(kind,await edit('租户资源','DN 副本 8/8','DN 副本 0/8'),/租户资源|组网规划/);
  await reject(kind,await edit('组网规划','GTM 4/4','GTM 4/5'),/组网规划/);
  await reject(kind,await edit('组网规划','有效落位缺口：CN 0','有效落位缺口：CN 1'),/组网规划/);
  await reject(kind,await edit('租户资源','>数据需求未评估<','>通过<'),/两版 Excel/);
  // A manifest can be regenerated independently of the producer.
  for(const [changed,reason] of [[wrongCount,/实际服务器/],[falseTracked,/重建场景/],
   [falsePlaced,/重建场景/],[falseUnscheduled,/未安排副本/]]){
   const manifest=structuredClone(pack.manifest),target=manifest.entries.find(e=>e.role===kind);
   Object.assign(target,{bytes:changed.length,sha256:digest(changed)});
   const badZip=await archive(pack.parts.map(part=>({path:part.path,content:part.path===target.path?changed:
    part.path==='manifest.json'?enc(JSON.stringify(manifest,null,2)+'\n'):part.content})));
   await assert.rejects(()=>delivery.inspect(badZip,{now:at}),reason);
  }
 }
 const edited=await editWorkbook(workbooks.full,'冻结落位对照','>Server-01<','>Server-03<');
 await reject('full',edited,/冻结落位对照/);
 const detached=await delivery.compareWorkbook(history,edited);
 assert.equal(detached.role,null);assert.equal(detached.classification,'unbound');
 // Rehash the altered workbook in a fresh manifest. The row mismatch must still fail.
 const m=structuredClone(pack.manifest),entry=m.entries.find(e=>e.role==='full');
 Object.assign(entry,{bytes:edited.length,sha256:digest(edited)});
 const rewritten=await archive(pack.parts.map(part=>({path:part.path,content:part.path===entry.path?edited:
    part.path==='manifest.json'?enc(JSON.stringify(m,null,2)+'\n'):part.content})));
 await assert.rejects(()=>delivery.inspect(rewritten,{now:at}),/冻结落位对照/);
 await reject('concise',await editWorkbook(workbooks.concise,'服务器清单','>Server-01<','>Server-03<'),/服务器清单/);
 for(const [a,b] of [['>TID2-CN1<','>TID2-CN2<'],['&quot;Server-01&quot;','&quot;Server-03&quot;'],['>中心A<','>中心B<']]){
  await reject('full',await editWorkbook(workbooks.full,'组件实例',a,b),/组件实例/);
 }
 await reject('full',await editWorkbook(workbooks.full,null,'worksheets/sheet2.xml','worksheets/sheet1.xml'),/指向错误/);
 assert.equal(JSON.stringify(plan),model);
 save('synthetic-project.zip',raw);
 for(const part of pack.parts)if(['logical.svg','physical.svg','planning-full.xlsx','planning-concise.xlsx','implementation.json'].includes(path.basename(part.path)))save(path.basename(part.path),part.content);
 save('alignment.json',JSON.stringify({freeze:frozen.sha256,afterMove:other.sha256,manifest:pack.manifestSha256,
   component:role,from:from.id,to:to.id,...history.alignment,canDeploy:history.canDeploy},null,2));
 // The business path also has to carry the project revision without the intake record.
 run(`$('designModule').value='business';$('deploymentMode').value='local2az';
for(const key of ["cn","dn","gtm","management"])$(storageInputId(key,"Mode")).value="legacy";
$("cnReferenceQpsPerCore").value="1000";$("dnReferenceQps").value="10000";
Object.assign(businessTenantSpecs[0],{dnLocalTxnTps:1000,transactionTps:1000,dnLocalQps:2000,qps:2000});
businessTenantSpecs[0].businessIntakeOrigin={project:{id:'00053'},handoffRevision:4,record:{name:"private-data"}};
this.business=latestDesignData=calculate();`);
 const business=await build(box.business);
 assert.equal(business.history.alignment.project,'00053 / 修订 4');
 assert(!decode(business.raw).includes('private-data'));
 for(const key of ['logical','physical','implementation']){
  const view=business.pack.parts.find(x=>x.path===delivery.types[key]);
  assert(decode(view.content).includes('00053'));
 }
 for(const data of Object.values(business.workbooks)){
  assert(decode(zip.read(data,'workbook').get('xl/worksheets/sheet1.xml')).includes('00053 / 修订 4'));
 }
 assert.equal(delivery.comparePlacement(history,business.frozen).comparable,false);
 const otherProject=structuredClone(box.business);
 otherProject.tenantPlans[0].businessIntakeOrigin.project.id='00054';
 assert.equal(delivery.comparePlacement(business.history,await review.freeze(input(otherProject))).comparable,false);
 otherProject.tenantPlans[0].businessIntakeOrigin.project.id='00053';
 otherProject.tenantPlans[0].businessIntakeOrigin.handoffRevision=5;
 assert.equal(delivery.comparePlacement(business.history,await review.freeze(input(otherProject))).common,business.history.alignment.components);
 save('business-alignment.json',JSON.stringify(business.history.alignment,null,2));
 console.log('PASS 32/24/48 hosts, per-site shortfalls, 22 workbook rejections, single CN move, current/rollback, changed sheets and rehashed bundle');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
