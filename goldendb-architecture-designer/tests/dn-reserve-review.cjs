'use strict';
// T12. Synthetic placements and declarations only. No deployment or failover evidence.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const fixed=require('../fixed-planner.js'),evidence=require('../fixed-dn-rebuild-evidence.js');
const boundary=require('../drsp-boundary.js');
const clone=structuredClone;
const take=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+a.length);assert(start>=0&&end>start,a);return s.slice(start,end)+'\n';};
const config={productMode:'distributed',maxComponents:4,managementReplicas:4,opsCn:0,shareCn:false,
 mixCnGtm:false,primaryPolicy:'balanced',tenants:['账务','清算','渠道','消息'].map(name=>({name,cn:4,shards:2,dnReplicas:4,gtmReplicas:2}))};
const plan=n=>fixed.plan({...config,serverCount:n});
const samples=[];
for(const n of [34,36,38]){
 const p=plan(n),old=fixed.assessDnRebuild(p),report=evidence.reserveReview(p,null,null);
 assert.equal(p.requiredServers,36);assert.equal(p.audit.passed,n!==34);
 assert.equal(report.evaluated,n!==34);assert.equal(report.canDeploy,false);
 assert.equal(old.cases.length,n===34?0:8);
 assert(old.cases.every(row=>row.existingGap===4&&row.conditionalGap===(n===36?4:0)));
 assert.equal(report.decision,n===38?'待补证，不能放行':'阻断');
 if(n!==34)assert.deepEqual([report.gaps,report.pending],n===36?[8,0]:[0,8]);
 samples.push({n,structural:p.audit.passed,ideal:old.sites,declared:report});
}
console.log('PASS T12 34/36/38 structural minimum, 8 independent host failures, no implicit spares');
const p=JSON.parse(JSON.stringify(plan(38))),before=JSON.stringify(p);
const idle=p.hosts.filter(h=>h.pool==='空闲');
const dn=p.hosts.filter(h=>h.pool==='DN共享池');
const topology={clusters:[{id:'C'}],dcs:[{id:'D0'},{id:'D1'}],azs:[0,1].map(i=>({id:'Z'+i,dcId:'D'+i})),
 racks:p.hosts.map(h=>({id:'K'+h.id,azId:'Z'+h.site,powerDomain:[dn[0],idle[0]].includes(h)?'UPS-A':'feed-'+h.id})),
 hosts:p.hosts.map(h=>({id:h.id,physicalId:'P-'+h.id,clusterId:'C',azId:'Z'+h.site,rackId:'K'+h.id}))};
const inventory=boundary.boundInventory({snapshot:p,hostZones:p.hosts.map(h=>({id:h.id,zone:String(h.site)}))},
 {design:{snapshot:p},topology,evidence:[{category:'inventory',source:'synthetic-inventory'}]});
const template=evidence.reserveTemplate(p,inventory);
assert.equal(template.hosts.length,2);
const sheet=clone(template);
for(const h of sheet.hosts)Object.assign(h,{available:true,cpuSlots:4,memorySlots:4,netDiskSlots:4,ioSlots:4,
 budgetRef:'synthetic-budget',networkRef:'synthetic-link',licenseRef:'synthetic-license'});
const test=(patch={},prod={})=>{const input=clone(sheet);Object.assign(input.hosts[0],patch);return evidence.reserveReview(p,inventory,input,prod);};
const ok=test();
assert(ok.bound&&ok.evaluated&&!ok.gaps&&!ok.pending&&!ok.canDeploy);
assert(ok.cases.every(c=>c.gap===0&&c.assignments.every(a=>a.target===idle[c.site].id)));
for(const patch of [{available:false},{netDiskSlots:0},{cpuSlots:0},{memorySlots:0},{ioSlots:0}]){
 const r=test(patch);
 assert.equal(r.gaps,4);assert.equal(r.decision,'阻断');
 assert(r.cases.every(c=>c.gap===(c.site===0?4:0)));
}
for(const patch of [{available:null},{networkRef:null},{licenseRef:null},{budgetRef:null},{ioSlots:null}]){
 const r=test(patch);assert.deepEqual([r.gaps,r.pending,r.hosts[0].counted],[0,4,0]);
}
assert.equal(test({ioSlots:2}).cases[0].gap,2);
assert.equal(test({cpuSlots:1,networkRef:null}).cases[0].unavoidableGap,3);
for(const patch of [{cpuSlots:1.5},{netDiskSlots:-1},{ioSlots:'4'},{available:'true'},{unknown:true},
 {hostId:sheet.hosts[1].hostId},{physicalId:'changed'},{free:100},{networkRef:' '}]){
 const r=test(patch);assert(!r.bound&&!r.evaluated&&!r.cases.length&&!r.canDeploy);
}
for(const change of [i=>i.source='different',i=>i.configuration.config.tenants[0].name='stale',
 i=>i.topology.hosts[0].physicalId=i.topology.hosts[1].physicalId,i=>i.topology.azs[1].dcId='D0']){
 const other=clone(inventory);change(other);
 assert(!evidence.reserveReview(p,other,sheet).bound);
}
assert(!test({},{errorCount:1}).evaluated);
const tampered=clone(p);tampered.hosts[0].components.pop();assert(!fixed.assessDnRebuild(tampered).evaluated);
const field=evidence.template({snapshotSha256:'c'.repeat(64)},fixed.assessDnRebuild(p),true);
const changed=clone(field);changed.cases[0].conditionalGap=4;
assert(!evidence.review(changed,field).bound);
assert.equal(JSON.stringify(p),before);
console.log('PASS T12 idle qualification, partial capacity, rejection of stale inventories, changed copies, invalid and duplicate identities');
const stress=ok.powerCases[0];
assert.deepEqual(new Set(stress.affected),new Set([dn[0].id,idle[0].id]));
assert.equal(stress.rows[0].gap,4);assert.deepEqual(stress.withoutSource,[]);
const production={sharedScopeReport:{cases:[
 {id:'UPS',complete:true,byKind:{power:[dn[0].id,dn[1].id],city:[],network:[]}},
 {id:'missing',complete:false,byKind:{power:[dn[1].id],city:[],network:[]}},
 {id:'mixed',complete:true,byKind:{power:[dn[1].id],city:[],network:['H']}}]},
 powerReport:{hostRows:[dn[0],idle[0]].map(h=>({caseId:'UPS',hostId:h.id,shortfall:true}))}};
const combined=test({},production);
assert.equal(combined.powerCases.length,3);
assert.equal(combined.powerCases[0].affected.length,3);
assert.equal(combined.powerCases[0].rows[0].gap,8);assert(!combined.powerCases[1].rows.length);
const totalOutage=fixed.matchDnReserve(p,new Map(),[{id:'all',affected:dn.map(h=>h.id),complete:true}]).powerCases[0];
assert.equal(totalOutage.withoutSource.length,8);
const two=plan(40),spares=two.hosts.filter(h=>h.site===0&&h.pool==='空闲');
const split=fixed.matchDnReserve(two,new Map(spares.map(h=>[h.id,2])),[]).cases[0];
assert.equal(split.gap,0);assert.equal(new Set(split.assignments.map(a=>a.target)).size,2);
console.log('PASS T12 two racks on one feed, overlapping exposure, upstream shortfall, missing scope, no surviving source, split targets');

const app=read('app.js');
const methods=['getTenantKey','displayTenantKey','displayRole','getPlanRoleIdentityAudit','getPlanServers','getTenantResourcePoolKey',
 'getGtmRolePlacements','getAzNames','distributeCount','parseCnTenant','isCnRole','getServerAuditStatus','getDnReplicaHostViolations',
 'isDnRole','parseDnPlacementRole','getDnReplicaAz','isDisasterSite','getServerResourceAudit','getRoleResourceDemand','getDnGroupDataTb',
 'getDiskCapacity','getUsableServerResources','xmlTextError','numericInputError','workloadNumber','workloadField','withinResourceBudget','canPlaceRoleWithinWatermark',
 'getServerDnTenants','countTenantDnRoles','hasDnGroupRole','isGtmRole'];
const source=methods.map(name=>take(app,'function '+name+'(','\n}')+'}\n').join('')+
 take(app,'const dnPrimaryLabels =','function getDnReplicaAz(')+take(app,'const controlResourceFallback=','const inputs =')+
 take(app,'class PlanningInputError','function xmlTextError(')+take(app,'function resourceUsagePercent(','function getServerResourceAudit(')+
 take(app,'const dnRebuildCache =','function renderDnRebuildAudit(');
const ctx={GoldenDBLeaderBalance:require('../leader-balance.js'),structuredClone,tenantFieldTarget:()=>null,withInputTargets:(_,fn)=>fn()};
const prior=take(read('tests/remediation-host-rebuild.mjs'),'  const r=[],c=','  const current=latestDesignData');
vm.runInNewContext(source+'function exercise(){'+prior+'return {r,fixture};} const tested=exercise();this.result=tested;',ctx);
const {r:checks,fixture}=ctx.result;
assert.deepEqual(Array.from(checks.filter(c=>!c.pass),c=>c.name),[]);
assert(checks.length>=25);
const f=fixture(),target=f.serverPlan.find(h=>h.id==='TARGET0');
const first=()=>ctx.getDnRebuildAudits(f).find(c=>c.host==='FAILED');
const audit=target.resourceAudit;
for(const wrong of [null,{...audit,used:{...audit.used,cpu:1}},{...audit,issues:['conflict']},{...audit,controlResourceUnknown:true}]){
 target.resourceAudit=wrong;assert.equal(first().placementStatus,'未评估');assert(!first().assignments.length);
}
target.resourceAudit={...audit,withinWatermark:false};assert.equal(first().placementError,true);
target.resourceAudit=audit;assert.equal(first().assignments.length,2);
target.id=' ';assert.equal(ctx.getDnRebuildSummary(f).unknown,1);
console.log('PASS T12 professional ledger, '+checks.length+' prior host rebuild cases and missing/contradictory idle audits');

// Exercise the actual event callbacks and exported HTML without requiring a browser.
async function exercisePanel(){
 const ui=read('fixed-constraints-ui.js'),html=read('fixed-constraints.html');
 const controls={downloadJson:{}},data={},production=require('../production-contract.js'),version=require('../version-capabilities.js');
 for(const id of ['loadReservePreset','dnReserveResult','downloadReserveInventory','downloadReserve','reserveFile','reserveStatus','fixedPlanningProduct','fixedPlanningBuild']){
  assert.equal(html.split('id="'+id+'"').length,2);
  controls[id]={value:'',files:[]};
 }
 controls.fixedPlanningProduct.value='v6-distributed';
 controls.fixedPlanningBuild.value='6.1.4-P2';
 const box={api:fixed,GoldenDBProductionContract:production,GoldenDBFixedDnRebuildEvidence:evidence,GoldenDBDrspBoundary:boundary,GoldenDBVersionCapabilities:version,
  GoldenDBProductionView:{material:()=>data.material,html:()=>''},$:id=>controls[id],TextEncoder,TextDecoder,
  faultHtml:()=>'',download:(_,value)=>{data.template=JSON.parse(value);return true;}};
 vm.runInNewContext(take(ui,'const escape=','function read()')+take(ui,'const fixedTopology=','function membershipReview(')+
  take(ui,'const rebuildReports=','function faultHtml(')+take(ui,'let reserveInput=','function refreshReview(')+
  take(ui,'function deploymentReport(',"$('downloadReport').onclick")+
  'this.view={paintReserve,clearReserve,readTarget,context,review:r=>reserveReports.get(r),deploymentReport}',box);
 box.fillPreset=c=>{data.preset=c;};
 box.render=()=>{data.calculated=true;};
 vm.runInNewContext(take(ui,'function loadReservePreset(','async function snapshotEvidenceTemplate('),box);
 controls.fixedPlanningProduct.value='';
 controls.loadReservePreset.onclick();
 assert(data.calculated);
 const view=box.view,product=view.readTarget();
 assert.equal(production.canonical(fixed.plan({...data.preset,productMode:product.mode})),production.canonical(p));
 assert.equal(version.effectiveDeploymentShape(4,4),'distributed');
 // Invoke the production download handler. Only unrelated audit panels are stubbed.
 Object.assign(box,{refreshReview:()=>view.paintReserve(box.current),GoldenDBComponentMembership:{faultRows:()=>[]},
  GoldenDBSharedFaultScopes:{projectMembers:()=>[]}});
 for(const name of ['faultAudit','membershipReview','controlBomReview','controlStorageReview','routingSnapshotReview',
   'networkFailureReview','powerConditionReview','sharedScopeReview'])box[name]=()=>({});
 vm.runInNewContext(take(ui,"$('downloadJson').onclick=","$('downloadNetwork').onclick="),box);
 const r=box.current={...p,mode:'local2az',product,deploymentShape:'distributed'};
 controls.downloadReserveInventory.onclick();
 const c=view.context(r),material=data.material=data.template;
 assert.equal(material.capabilities,null);
 assert.equal(production.canonical(material.design.snapshot),production.canonical(c.snapshot));

 material.topology=clone(topology);

 material.evidence.find(x=>x.category==='inventory').source=inventory.source;
 r.productionReview=production.evaluate(material,c);
 assert.equal(r.productionReview.errorCount,0,JSON.stringify(r.productionReview.issues.filter(i=>i.severity==='error').slice(0,3)));
 view.paintReserve(r);
 assert.equal(view.review(r).pending,8);
 controls.downloadReserve.onclick();
 assert(data.template,controls.reserveStatus.textContent);
 const qualified=clone(data.template);qualified.hosts=sheet.hosts;
 const asFile=value=>({size:JSON.stringify(value).length,arrayBuffer:async()=>new TextEncoder().encode(JSON.stringify(value)).buffer});
 const upload=async value=>{controls.reserveFile.files=[asFile(value)];await controls.reserveFile.onchange();};
 await upload(qualified);
 assert.equal(view.review(r).pending,0);assert(view.review(r).bound);
 controls.downloadJson.onclick();
 const diagnostic=data.template;
 assert.equal(production.canonical(diagnostic.dnReserve),production.canonical(view.review(r)));
 assert.equal(diagnostic.dnReserve.inventorySource,inventory.source);
 assert.equal(production.canonical(diagnostic.dnRebuild),production.canonical(fixed.assessDnRebuild(p)));
 const rendered=view.deploymentReport(r);
 assert.equal((rendered.match(/data-reserve-loss=/g)||[]).length,diagnostic.dnReserve.cases.length);
 assert(rendered.includes(controls.dnReserveResult.innerHTML));
 assert.match(rendered,/跨机柜同名电源假设 · UPS-A/);assert.match(rendered,/按申报余量缺 4 个位置/);
 const invalid=clone(qualified);invalid.hosts[0].available=false;
 await upload(invalid);assert.equal(view.review(r).gaps,4);assert.match(controls.dnReserveResult.innerHTML,/明确有缺口 4 个/);
 const bad=clone(qualified);bad.inventory.source='stale';
 await upload(bad);assert(!view.review(r).bound&&!view.review(r).cases.length);assert(!controls.dnReserveResult.innerHTML.includes('申报位置可排'));
 let resolve;
 controls.reserveFile.files=[{size:1,arrayBuffer:()=>new Promise(done=>resolve=done)}];
 const late=controls.reserveFile.onchange();
 await upload(invalid);
 resolve(await asFile(qualified).arrayBuffer());await late;
 assert.equal(view.review(r).gaps,4);
 const dir=process.env.REMEDIATION_TEST_OUTPUT;
 if(dir){
  fs.mkdirSync(dir,{recursive:true});
  for(const [name,value] of Object.entries({material,qualified,invalid,diagnostic,summary:{samples,ok,ineligible:test({available:false}),checks}}))
   fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(value,null,2));
  fs.writeFileSync(path.join(dir,'qualified.html'),rendered);
  fs.writeFileSync(path.join(dir,'invalid.html'),view.deploymentReport(r));
 }
 view.clearReserve();assert.equal(controls.dnReserveResult.innerHTML,'');assert(controls.reserveFile.disabled);
 assert(ui.includes('dnReserve:reserveReports.get(current)'));
 console.log('PASS T12 runtime material, template round-trip, status, HTML, stale reads, out-of-order input and reset');
}
exercisePanel().catch(error=>{console.error(error);process.exitCode=1;});
