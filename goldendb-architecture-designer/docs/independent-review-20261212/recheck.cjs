'use strict';
// Independent observations. No browser, database connection, historical test data, or changes to application files.
// Run with Node 22 from any path. Stdout is JSON. A reproduced flaw is an observation, not a passed acceptance test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const hash = data => require('node:crypto').createHash('sha256').update(data).digest('hex');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const mod = name => require(path.join(root, name + '.js'));
const wiz = mod('planning-wizard'), ver = mod('version-capabilities'), intake = mod('business-intake');
const fixed = mod('fixed-planner'), gate = mod('implementation-preflight');
const result = {scriptSha256:hash(fs.readFileSync(__filename)),scope:'合成输入，模块级观测。未测试真实浏览器、实库或生产。', node:process.version};
result.sha256 = Object.fromEntries(['index.html','styles.css','wizard.html','planning-wizard.js','planning-wizard-ui.js','app.js',
  'fixed-constraints-ui.js','fixed-constraints.html','fixed-dn-rebuild-evidence.js','fixed-planner.js','version-capabilities.js','implementation-preflight.js',
  'business-intake.js','business-intake-mapping.js','business-intake-trial.js','business-intake-apply.js','business-intake-apply-ui.js','project-delivery.js','project-release-review.js']
  .map(name => [name,hash(read(name))]));
function section(body, start, end){
  const a=body.indexOf(start), b=body.indexOf(end,a+start.length);
  assert(a>=0 && b>a,'Module layout changed. Recheck extraction for '+start);
  return body.slice(a,b)+'\n';
}
const form=section(read('wizard.html'), 'id="baseFields"', '<details id="advancedFields"');
// Count the visible editor once, under its project field. The hidden select holds the committed key.
const controls=Array.from(form.matchAll(/<(?:input|select)\b[^>]*\bid="([^"]+)"[^>]*>/g))
  .filter(r=>!(/\shidden\b/.test(r[0]))).map(r=>r[1]==='sceneSearch'?'scene':r[1]);
const folded=form.indexOf('<details id="targetFields"');
const siteGroup=section(form,'<fieldset id="customSites" hidden','</fieldset>');
assert(folded>0&&form.indexOf(siteGroup)<folded);
const conditional=controls.filter(id=>siteGroup.includes('id="'+id+'"')||form.indexOf('id="'+id+'"')>=folded);
result.inputInventory={default:controls.filter(id=>!conditional.includes(id)),conditional:controls.filter(id=>conditional.includes(id)),
  expertStaticTags:(read('index.html').match(/<(input|select|textarea)\b/g)||[]).length};
const base={purpose:'new',compatibility:'mysql',scene:'bankCore',capacityBasis:'planned',dataTb:0.5,
  years:3,onlineBasis:'planned',tps:200,qps:5000,topology:'local2az',rtoSeconds:90,rpoSeconds:0,
  batch:'none',host:'lab64',raid:'raid10',capacitySource:'SYN-CAP',onlineSource:'SYN-LOAD'};
result.base=base;
const assess=patch=>wiz.assess({...base,...patch});
function view(r){
  return {valid:r.valid,stage:r.stage,shape:r.key,products:r.candidates.map(c=>c.id),
    order:r.profile?.candidates,volume:r.observed.volume,issues:r.issues.map(x=>x.field),
    pending:r.pending.map(x=>x.message),canDeploy:r.canDeploy};
}
const scenes=['bankCore','bankPeripheral','financeCore','financePeripheral','governmentCore','governmentPeripheral','carrierCore','carrierPeripheral'];
const modes=['local1az','local2az','twoSiteThreeDc','threeSiteFiveDc','twoSiteFourDcDrsp'];
const objectives=[[0,90],[30,3600]];
const matrix=[];
for(const scene of scenes) for(const topology of modes) for(const [rpoSeconds,rtoSeconds] of objectives){
  const r=assess({scene,topology,rpoSeconds,rtoSeconds});
  assert(r.valid && !r.canDeploy && !r.productionApproved);
  const file=wiz.projectHandoff(r), restored=wiz.readProjectHandoff(JSON.stringify(file));
  assert.deepEqual(restored.result.data,r.data);
  matrix.push({scene,topology,rpoSeconds,rtoSeconds,stage:r.stage,order:r.profile.candidates.join('+'),
    shape:r.key,policy:r.policy.mode,pending:r.pending.length,canDeploy:r.canDeploy});
}
const hist=k=>matrix.reduce((x,v)=>{x[v[k]]=(x[v[k]]||0)+1;return x;},{});
result.crossCheck={count:matrix.length,fullHandoffChecks:matrix.length,shape:hist('shape'),orders:hist('order'),
  stages:hist('stage'),policy:hist('policy'),deployable:matrix.filter(x=>x.canDeploy).length,rows:matrix};
const flags={light:{},overlap:{batch:'present',batchTransactions:600000,batchSql:6000000,batchWindowSeconds:60,batchOverlap:'present'},
  dataOnly:{dataTb:2.01,tps:null,qps:null},unknown:{dataTb:null,tps:null,qps:null},zeros:{dataTb:0,tps:0,qps:0},
  negative:{dataTb:-1},invalidRto:{rtoSeconds:0},noRpo:{rpoSeconds:null},unknownYears:{years:null},
  tinyHost:{host:'custom',cores:1,memoryGb:1,diskCount:4,diskTb:0.001},currentTable:{capacityBasis:'current',dataTb:0.9,years:0,growthPercent:null},
  plannedWithExtras:{dataTb:2.1,years:0},remoteZero:{topology:'twoSiteThreeDc'},peripheralLocal:{scene:'carrierPeripheral',topology:'local1az'},
  ceiling:{dataTb:2,qps:40000,tps:4000},overCeiling:{dataTb:2.001},unapproved:{policy:'project',policyRef:null}};
result.probes=Object.fromEntries(Object.entries(flags).map(([k,patch])=>[k,{patch,...view(assess(patch))}]));
if(wiz.failureScopes){
 const cases=[
  ['site','metro',0,'candidate','local2az'],['site','single',30,'gap',null],
  ['city','metro',30,'gap',null],['city','remote',30,'candidate','twoSiteThreeDc'],
  ['city','remote',0,'review',null],['city','dual',30,'special','twoSiteFourDcDrsp'],
  ['city','five',30,'special','threeSiteFiveDc'],['unknown','unknown',null,'unknown',null]
 ];
 const outcomes=[];
 for(const scene of scenes)for(const [failureScope,siteInventory,rpoSeconds,status,recommended] of cases){
   const r=assess({scene,failureScope,siteInventory,rpoSeconds,topology:'unknown'});
   assert.equal(r.valid,true);
   assert.equal(r.network.status,status);assert.equal(r.network.recommended,recommended);
   assert.equal(r.data.topology,'unknown');assert.equal(r.canDeploy,false);
   assert.deepEqual(wiz.readProjectHandoff(JSON.stringify(wiz.projectHandoff(r))).result.network,r.network);
   outcomes.push({scene,failureScope,siteInventory,rpoSeconds,status,recommended});
 }
 result.networkDecisions={count:outcomes.length,rows:outcomes};
}
{
 const cases=[
  ['city',null,1,30,'review',null],['city',2,null,30,'review',null],['city',2,0,0,'gap',null],
  ['city',2,1,0,'review',null],['city',2,1,30,'candidate','twoSiteThreeDc'],
  ['city',2,2,30,'review',null],['city',2,3,30,'review',null],['site',2,0,30,'candidate','local2az'],
  ['city',0,1,30,'gap',null],['site',1,0,30,'gap',null],['host',1,0,30,'review',null],
  ['unknown',2,1,30,'review',null]
 ];
 const rows=[];
 for(const scene of scenes)for(const [failureScope,localSiteCount,remoteSiteCount,rpoSeconds,status,recommended] of cases){
   const r=assess({scene,failureScope,localSiteCount,remoteSiteCount,plannedSiteCount:2,rpoSeconds,topology:'unknown',siteInventory:'custom'});
   assert(r.valid&&!r.canDeploy);assert.equal(r.network.status,status);assert.equal(r.network.recommended,recommended);
   assert.deepEqual(wiz.readProjectHandoff(JSON.stringify(wiz.projectHandoff(r))).result.network,r.network);
   assert.deepEqual(wiz.readDraft(new TextEncoder().encode(JSON.stringify(wiz.draft(r)))).data,r.data);
   rows.push({scene,failureScope,localSiteCount,remoteSiteCount,rpoSeconds,status,recommended});
 }
 result.customSiteDecisions={count:rows.length,plannedSiteCount:2,rows};
}
{
 const rows=[];
 for(const scene of scenes)for(const rpoSeconds of [0,30]){
   for(const [remoteSiteCount,remoteCityCount,drspPair,match] of [
     [2,null,null,null],[2,1,null,null],[2,1,'no',null],[2,1,'yes','twoSiteFourDcDrsp'],
     [2,2,null,null],[3,1,null,null],[3,2,null,'threeSiteFiveDc'],[3,3,null,null]]){
     const r=assess({scene,failureScope:'city',localSiteCount:2,remoteSiteCount,remoteCityCount,drspPair,
       plannedSiteCount:1,siteInventory:'custom',topology:'unknown',rpoSeconds});
     const expected=rpoSeconds===0?null:match;
     assert(r.valid&&!r.canDeploy);assert.equal(r.network.recommended,expected);
     assert.equal(r.network.status,expected?'special':'review');
     if(rpoSeconds===0)assert.match(r.network.reason,/异步/);
     assert.deepEqual(wiz.readProjectHandoff(JSON.stringify(wiz.projectHandoff(r))).result.network,r.network);
     assert.deepEqual(wiz.readDraft(new TextEncoder().encode(JSON.stringify(wiz.draft(r)))).data,r.data);
     rows.push({scene,remoteSiteCount,remoteCityCount,drspPair,rpoSeconds,decision:r.network.status,recommended:r.network.recommended});
   }
 }
 result.cityDecisions={count:rows.length,rows};
}
{
 const rows=[],preview=mod('design-workspace').preview;
 for(const scene of scenes)for(const failureScope of ['site','city']){
  for(const [preset,topology,n,custom] of [
    ['dual','twoSiteFourDcDrsp',4,{remoteSiteCount:2,remoteCityCount:1,drspPair:'yes'}],
    ['five','threeSiteFiveDc',5,{remoteSiteCount:3,remoteCityCount:2}]]){
   for(const site of [{siteInventory:preset},{siteInventory:'custom',localSiteCount:2,...custom}]){
    const input={scene,failureScope,topology,...site,rpoSeconds:30};
    const r=assess(input),net=r.network,view=preview(r);
    assert(r.valid&&!r.canDeploy&&!r.productionApproved);assert.equal(net.status,'special');
    assert.equal(net.recommended,failureScope==='site'?'local2az':topology);
    assert.match(net.title,n===5?/专项.*三地五中心/:/专项.*两地四中心/);
    assert.match(net.specialReview,/组网适配.*现场验收/);
    assert(view.confirmed);assert.equal(view.key,topology);assert.equal(view.sites.length,n);
    assert.deepEqual(wiz.readProjectHandoff(JSON.stringify(wiz.projectHandoff(r))).result.network,net);
    const alt=assess({...input,topology:'local2az'});
    assert.equal(alt.network.status,failureScope==='site'?'candidate':'conflict');
    assert(!alt.network.specialReview);
    rows.push({scene,failureScope,siteInventory:site.siteInventory,topology,title:net.title,sites:n,recommended:net.recommended});
   }
  }
 }
 result.specialDecisions={count:rows.length,rows};
}
{
 const review={GoldenDBPlanningWizard:wiz};
 vm.runInNewContext(section(read('app.js'),'function getPlanReviewSummary(', 'function renderPlanReview('),review);
 const rows=[];
 for(const mode of ['local1az','local2az','twoSiteThreeDc','threeSiteFiveDc']){
  for(const reverse of [false,true])for(const status of ['阻断','未评估'])for(const lines of [[],['主机冲突','磁盘缺口']]){
   const summary=review.getPlanReviewSummary({mode,reverse},{status},lines);
   const special=mode==='threeSiteFiveDc',blocked=lines.length>0||status==='阻断';
   assert.equal(summary.stage,blocked?'阻断':special?'专项评审，仅供参考':'待现场验证');
   assert.equal(summary.scopeRows.length,special?1:0);assert.equal(summary.count,lines.length);
   assert.equal(summary.redlineRow[2],lines[0]||'当前落位未触发硬红线');
   if(special)assert.match(summary.notice,/三地五中心.*仲裁位置.*现场验收/);
   else assert(!summary.notice);
   rows.push({mode,reverse,status,redlines:lines.length,stage:summary.stage,special});
  }
 }
 result.reviewSummaries={count:rows.length,rows};
}
const businessCases=[
  ['bankCore','核心账务',12,6200,76000,'twoSiteThreeDc',0,90],
  ['bankPeripheral','手机银行登录',0.45,650,12400,'local2az',0,120],
  ['financeCore','证券清算',0.5,200,5000,'local2az',0,90],
  ['financePeripheral','保单查询',1.8,320,36000,'local1az',3600,14400],
  ['governmentCore','统一受理',3.5,2400,38500,'twoSiteThreeDc',60,900],
  ['governmentPeripheral','信息公开',0.6,60,4800,'local1az',7200,28800],
  ['carrierCore','在线计费',18,9000,180000,'threeSiteFiveDc',0,60],
  ['carrierPeripheral','客服工单',1.6,500,21500,'twoSiteFourDcDrsp',600,1800]
];
result.business=businessCases.map(([scene,name,dataTb,tps,qps,topology,rpoSeconds,rtoSeconds])=>{
 const patch={scene,name,dataTb,tps,qps,topology,rpoSeconds,rtoSeconds};
 const {name:label,...input}=patch;
 if(scene==='financeCore')Object.assign(input,flags.overlap);
 const r=assess(input);
 const again=wiz.readProjectHandoff(JSON.stringify(wiz.projectHandoff(r)));
 assert.deepEqual(r.data,again.result.data);
 return {name:label,input,...view(r),reference:r.deploymentReference?.title??null};
});
result.peripheralLocalExpert=ver.productionSiteIssue({environment:'production',mode:'local1az'});
result.routing=[['v6-distributed','6.2.1-test'],['v6-centralized','6.2.1-test'],['lite-v7','GoldenDB Lite V7.1.2'],['v7-distributed','7.1.2']]
 .flatMap(([key,rawBuild])=>modes.map(topology=>{
   const r=ver.assessPlanningDeployment({key,rawBuild,carrier:'physical',topology,entry:'business'});
   return {key,rawBuild,topology,canPlan:r.canPlan,canDeploy:r.canDeploy,issue:r.issue??null};
 }));
// Pure function calls to the actual tenant engine. Collaborators for forms, input checks and non-applicable modes are test doubles.
const source=read('app.js');
const helper=section(source,'function buildBusinessTenantPlans(','function readReverseDataTime(')+
  section(source,'function getCnCountsBySite(','const layoutFeasibilityCache')+
  section(source,'function recommendCnNodeSpec(','function applyGtmLabels(')+
  section(source,'function maybeEven(','function getResourceReductionConfig(');
function tenantPlan(mode,overrides={}){
 const ctx={GoldenDBVersionCapabilities:ver,GoldenDBShardCandidateReview:mod('shard-candidate-review'),
   GoldenDBBusinessIntakeMapping:mod('business-intake-mapping'),instanceCoreTiers:[8,16,32,64,96,128,256],cnMemoryPerCoreGb:4,
   ensureTenantIdentities(){},numericInputError(){},getTenantDeploymentStrategy:()=> 'shared',
   tenantDeploymentStrategyLabels:{shared:'synthetic'},normalizeTenantName:x=>x,workloadNumber:Number,round:v=>v,
   hasWorkloadSettings:()=>false,tenantFieldTarget:()=>null,withInputTargets:(_,fn)=>fn(),
   parseDnGroupData:()=>null,parseDnGroupTps:()=>null,assertPlanningScale(){}};
 const specs=[{tenantId:'A',name:'缴费',type:'distributed',qps:24500,transactionTps:2300,dnLocalQps:30500,
   dnLocalTxnTps:4500,businessPlannedDataTb:4.1,businessDataBasis:'planned',businessOnlineLoadBasis:'planned',
   followReplicaRecommendation:true,...overrides}];
 if(specs[0].businessDataBasis==='current')delete specs[0].businessPlannedDataTb;
 ctx.inputs={specs,mode,shape:'distributed',environment:'production',dualSizing:true,cnCoreSafeQps:1250,cpuCores:8,
   singleCoreTps:250,cpuLimit:.5,cnSingleNodeTps:1000,dnSafeQps:10000,safeShardTps:1500,dnReferenceTps:1500,
   dnReferenceCores:16,dnReferenceMemoryGb:64,growthPower:1,transactionGrowthPower:1,maxShardTb:2,forceEven:false,forceEvenShards:false};
 const row=vm.runInNewContext(helper+'inputs.siteCapacityFactors=getSiteCapacityFactors(inputs.mode,0.5);buildBusinessTenantPlans(inputs)[0]',ctx);
 return {inputs:ctx.inputs,cn:row.cnByAz,cnBelow:row.cnBelowMinimum,groups:row.shardCount,shardBelow:row.shardBelowMinimum,
   dn:row.dnInstances,shapeAdvice:row.shapeAdvice.result,volume:row.futureDataTb};
}
result.tenant=[tenantPlan('local2az'),tenantPlan('twoSiteThreeDc'),tenantPlan('threeSiteFiveDc'),
 tenantPlan('local2az',{cnPerAzManual:true,cnPerAz:2,minShardsManual:true,minShards:3}),
 tenantPlan('local2az',{businessDataBasis:'current',dataTb:.9,dnIndexPercent:100,dnTenantLogTb:.3,
   qps:5000,transactionTps:200,dnLocalQps:5000,dnLocalTxnTps:200})];
// Manual sizing must change each site's target independently of whether hosts were supplied.
{
 const names=['getPlanRoleIdentityAudit','getTenantKey','getTenantResourcePoolKey','getDnReplicaAz',
   'getGtmRolePlacements','getPlanServers','getDeliverySitePlacement','getAzNames','getSiteRole',
   'isDisasterSite','distributeCount','parseDnPlacementRole','parseCnTenant','isCnRole','isGtmRole',
   'deliverySiteLines','tenantSitePlacementLines','round'];
 const context={GoldenDBLeaderBalance:mod('leader-balance'),dnPrimaryLabels:{balanced:true}};
 vm.runInNewContext(names.map(n=>section(source,'function '+n+'(','\n}')+'}\n').join(''),context);
 const rows=[];
 for(const mode of ['local2az','twoSiteThreeDc','threeSiteFiveDc']){
   const count={local2az:2,twoSiteThreeDc:3,threeSiteFiveDc:5}[mode];
   const lowered={cnPerAzManual:true,cnPerAz:2,minShardsManual:true,minShards:3};
   for(const [phase,patch] of [['auto',{}],['lower',lowered],['restore',{...lowered,cnPerAzManual:false,minShardsManual:false}]]){
     const calc=tenantPlan(mode,patch),groups=phase==='lower'?3:4;
     assert.equal(calc.groups,groups);
     const tenant={tenantId:'A',isDistributed:true,cnByAz:calc.cn,shardCount:calc.groups,replicasPerShard:calc.dn/groups};
     const data={mode,azCount:count,environment:'production',tenantPlans:[tenant],shardCount:groups,
       gtmBinding:{kind:'shared',groupCount:1},gtmNodes:3,gtmReplicasPerGroup:3,managementNodes:0,
       serverSizing:{serverPlan:[]},siteCapacityFactors:calc.inputs.siteCapacityFactors};
     const empty=context.getDeliverySitePlacement(data);
     const summary=Array.from(empty.sites,site=>{
       const i=site.index,cn=i<2?(phase==='lower'?2:3):(phase==='lower'?1:2);
       const dn=groups*(count<5&&i<2?2:1);
       assert.equal(site.missing.cn,cn);assert.equal(site.missing.dn,dn);assert.equal(site.missing.groups,groups);
       assert.equal(context.deliverySiteLines(data,site)[5],'有效落位缺口：CN '+cn+' · DN 副本 '+dn+' · Group '+groups);
       return [cn,dn,groups];
     });
     const lines=Array.from(context.tenantSitePlacementLines(empty,'A'));
     summary.forEach(([cn,dn,g],i)=>assert(lines[i].endsWith('CN 0/'+cn+' · DN 副本 0/'+dn+' · Group 0/'+g)));
     rows.push({mode,phase,summary});
   }
 }
 result.manualSites={count:rows.reduce((n,r)=>n+r.summary.length,0),rows};
}
// Four new tenants. The host counts here are for structural tests only.
const fixture={productMode:'distributed',maxComponents:4,managementReplicas:4,opsCn:0,shareCn:false,
 mixCnGtm:false,primaryPolicy:'balanced',tenants:['账务','清算','渠道','消息'].map(name=>({name,cn:4,shards:2,dnReplicas:4,gtmReplicas:2}))};
result.fixedInput=fixture;
function placement(serverCount,patch={}){
 const plan=fixed.plan({...fixture,serverCount,...patch}), h=plan.hosts;
 const sites=fixed.assessDnRebuild(plan).sites;
 const review=mod('fixed-dn-rebuild-evidence').reserveReview(plan,null,null);
 const reserve={decision:review.decision,confirmedGaps:review.gaps??null,pending:review.pending??null,canDeploy:review.canDeploy};
 const perHost=h.map(host=>({host:host.id,ids:host.components.map(x=>x.id)}));
 if(plan.audit.passed){
   const ids=perHost.flatMap(x=>x.ids);
   assert.equal(new Set(ids).size,ids.length);
   for(const host of h){
      assert(host.components.length<=fixture.maxComponents);
      const groups=host.components.map(x=>x.group);
      assert.equal(groups.length,new Set(groups).size);
   }
 }
 return {serverCount,patch,reserve,required:plan.requiredServers,structuralStatus:plan.structuralStatus,
   productionStatus:plan.productionStatus,summary:plan.summary??null,sites,perHost};
}
result.fixed=[placement(34),placement(36),placement(38),placement(36,{shareCn:true}),placement(38,{opsCn:2})];
assert.deepEqual(result.fixed.slice(0,3).map(r=>[r.reserve.confirmedGaps,r.reserve.pending,r.reserve.canDeploy]),[[null,null,false],[8,0,false],[0,8,false]]);
// Render the real HTML summary, table, diagram and warning text. Two unrelated diagnostic panels are deliberately omitted.
const ui=read('fixed-constraints-ui.js');
const renderSource=section(ui,'const escape=', 'function read()')+section(ui,'function targetLabel(', 'function updateTargetInputs(')+
 section(ui,'const rebuildReports=', 'function faultHtml(')+section(ui,'function deploymentReport(', "$('downloadReport').onclick");
const plan=fixed.plan({...fixture,serverCount:36});
Object.assign(plan,{product:{label:'GoldenDB V6 分布式',targetVersion:'6.2.1-test'},deploymentShape:'distributed'});
const report=vm.runInNewContext(renderSource+'deploymentReport(plan)',{plan,api:fixed,faultHtml:()=>'',GoldenDBProductionView:{html:()=>''}});
result.html={summary:plan.summary,rows:(report.match(/data-host-id=/g)||[]).length,instances:(report.match(/data-instance-id=/g)||[]).length,
   managerText:report.match(/管理(?:副本共 |\d+副本)[^<]*/)?.[0]??null,opsText:report.match(/(?:未独立部署运维 CN|独立运维 CN 共 |业务CN是否)[^<]*/)?.[0]??null,
   warnings:plan.warnings,sha256:hash(report)};
const scenarios=mod('project-release-review').criteriaTemplate('local2az','replacement',true);
Object.assign(scenarios.pilot,{deployment:'physical-v6-rowstore',buildSupportRef:null});
result.replacementTargets=scenarios.targets.map(t=>t.id);
function preflight(mode){
 const input={context:{snapshot:{mode,product:{productId:'goldendb-v6'},tenantPlans:[{isDistributed:true}]},
   components:fixed.componentDirectory(plan.hosts),hostZones:plan.hosts.map(h=>({id:h.id,zone:String(h.site)})),structuralStatus:'passed'},
   hosts:plan.hosts,production:{rows:[]},criteria:{...scenarios,requireSameCenterDnRebuild:true},
   scope:'replacement',rebuild:{gaps:result.fixed[1].sites.reduce((n,z)=>n+z.existingGapCases,0),unknown:0}};
 const r=gate.build(input);
 return {mode,staticStatus:r.staticStatus,issues:[...new Set(r.issues.map(x=>x.id))],canDeploy:r.canDeploy};
}
result.missingEvidenceControl=preflight('local2az');

// In-memory event adapter. Captures serialized handoff values, without launching or controlling a browser.
class Field{
 closest(){return null;}
 focus(){this.focused=true;}
 scrollIntoView(options){this.position=options.block;}
 constructor(kind){this.type=kind;this.style={};this.dataset={};this.validity={badInput:false};this.children=[];this.events={};this.v='';}
 get value(){return this.v;}
 set value(v){this.v=String(v);}
 get valueAsNumber(){return Number(this.v);}
 set textContent(v){this.text=v;this.children=[];}
 get textContent(){return (this.text||'')+this.children.map(c=>typeof c==='string'?c:c.textContent).join('');}
 replaceChildren(...v){this.children=v;}
 append(...v){this.children.push(...v);}
 setAttribute(){} removeAttribute(){} toggleAttribute(){} click(){}
 addEventListener(k,fn){this.events[k]=fn;}
}
async function inputObservations(){
 const fields=new Map();
 for(const t of read('wizard.html').matchAll(/<(\w+)\b([^<>]*\bid="([^"]+)"[^<>]*)>/g)){
  const element=new Field(t[2].match(/type="([^"]+)"/)?.[1]??t[1]);
  element.id=t[3];
  fields.set(element.id,element);
 }
 const get=id=>fields.get(id);
 let blob;
 const pageReference=(project,file)=>({id:project.id,tenants:file.tenants.map(t=>t.tenantId)});
 const recorder={document:{getElementById:get,createElement:n=>new Field(n)},Option:Field,TextEncoder,TextDecoder,Uint8Array,
   GoldenDBPlanningWizard:wiz,GoldenDBBusinessIntake:intake,GoldenDBStrictJsonSource:mod('strict-json-source'),
   Blob,URL:{createObjectURL:b=>{blob=b;return 'test';},revokeObjectURL(){}},setTimeout(){}};
 vm.runInNewContext(read('planning-wizard-ui.js'),recorder);
 const change=(id,val)=>{get(id).value=val;get('wizardInputs').events.input({target:get(id)});};
 const snapshot=async()=>{
   const out={message:get('fileStatus').textContent,disabled:get('saveProject').disabled,stage:get('reviewStage').textContent};
   if(out.disabled)return out;
   blob=null;get('saveProject').events.click();assert(blob);
   const p=JSON.parse(await blob.text()), d=p.inputs;
   if(!get('handoffConfirm').hidden)get('handoffConfirm').events.click();
   const projectCodes=JSON.stringify(p).match(/PRJ-[A-Z]+/g)||[];
   out.projectCodes=projectCodes;
   return {...out,originalProjectId:p.project?.id??d.projectId??p.originalTenant?.project?.id??null,tenantId:d.tenantId,scene:d.scene,topology:d.topology,rpo:d.rpoSeconds,rto:d.rtoSeconds,
     basis:d.capacityBasis,dataTb:d.dataTb,capacitySource:d.capacitySource,onlineSource:d.onlineSource,qps:d.qps,policy:d.policy,policyRef:d.policyRef};
 };
 async function load(doc){
   const buffer=new TextEncoder().encode(JSON.stringify(doc));
   get('wizardFile').files=[{name:'synthetic.json',size:buffer.length,arrayBuffer:async()=>buffer.buffer}];
   await get('wizardFile').events.change();
 }
 const states={};
 for(const [id,v] of Object.entries(base))change(id,v);
 states.start=await snapshot();
 assert.equal(states.start.dataTb,0.5);assert.equal(states.start.capacitySource,base.capacitySource);
 assert.equal(states.start.onlineSource,base.onlineSource);assert.equal(states.start.qps,5000);
 change('capacityBasis','current');change('dataTb',9);change('qps',65000);
 states.changed=await snapshot();
 assert.equal(states.changed.dataTb,9);assert.equal(states.changed.qps,65000);assert.equal(states.changed.basis,'current');
 change('capacityBasis','planned');
 states.relabelled=await snapshot();
 const t=id=>{
    const a=intake.template().tenants[0];
    a.tenantId=id;a.name='合成-'+id;a.shape='distributed';
    Object.assign(a.capacity,{basis:'planned',plannedTotal:id==='X'?4:1,plannedYears:3,source:'SYN-'+id});
    Object.assign(a.online,{basis:'planned',qps:1900,tps:100,source:'SYN-'+id});a.batch.state='none';return a;
 };
 const doc=(...ids)=>({...intake.template(),project:{id:'PRJ-'+ids.join(''),name:'合成项目'+ids.join('')},tenants:ids.map(t)});
 get('resetWizard').events.click();
 states.sourceFiles=['X','YZ','Y'].map(ids=>{
   const d=doc(...ids.split('')),v=intake.evaluate(JSON.stringify(d));
   assert(v.valid);assert.equal(v.document.project.id,d.project.id);
   return pageReference(v.document.project,v.document);
 });
 await load(doc('X'));change('scene','bankCore');change('topology','twoSiteThreeDc');
 change('rpoSeconds',0);change('rtoSeconds',90);change('policy','project');change('policyRef','SYN-X-ONLY');
 states.projectX=await snapshot();
 assert.equal(states.projectX.tenantId,'X');assert.equal(states.projectX.policyRef,'SYN-X-ONLY');
 assert.equal(states.projectX.scene,'bankCore');assert.equal(states.projectX.rpo,0);
 await load(doc('Y','Z'));
 assert(get('intakeTenant').focused&&get('intakeTenant').position==='center');
 assert(get('clearImportText').disabled);
 states.beforeSelection=await snapshot();
 get('intakeTenant').value='1';get('intakeTenant').events.change();
 assert(!get('clearImportText').disabled);
 states.afterSelectingZ=await snapshot();
 assert.equal(states.afterSelectingZ.tenantId,'Z');assert.equal(states.afterSelectingZ.capacitySource,'SYN-Z');
 await load(doc('Y'));states.newFileY=await snapshot();
 return states;
}
inputObservations().then(states=>{
 result.handoff=states;
 result.observations={
   oldExportWhileAwaitingSelection:!states.beforeSelection.disabled&&states.beforeSelection.tenantId==='X',
   lostProjectId:states.projectX.originalProjectId!=='PRJ-X',
   previousScopeOnZ:states.afterSelectingZ.tenantId==='Z'&&states.afterSelectingZ.policyRef==='SYN-X-ONLY',
   previousSourceAfterChange:states.changed.capacitySource===base.capacitySource&&states.changed.onlineSource===base.onlineSource,
   staleNumbersInHtml:plan.summary['管理']===4&&plan.summary['运维CN']===0&&report.includes('管理6副本')&&report.includes('仅预留2个独立实例'),
   largeBatchNoPending:result.probes.overlap.shape===result.probes.light.shape&&result.probes.overlap.pending.length===0,
   allZeroCandidate:result.probes.zeros.stage==='规划候选'
 };
 console.log(JSON.stringify(result,null,2));
}).catch(e=>{console.error(e);process.exitCode=1;});
