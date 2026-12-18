'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const wizard=require('../planning-wizard'),desk=require('../design-workspace');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const input={purpose:'replacement',scene:'bankCore',siteInventory:'metro',failureScope:'site',topology:'local2az',
  projectId:'00053',tenantId:'007',tenantName:'核心',capacityBasis:'planned',dataTb:31,host:'lab64',raid:'raid10',revision:4};
const model=patch=>desk.preview(wizard.assess({...input,...patch}));
const handoff=wizard.projectHandoff(wizard.assess(input));
assert.equal(model({}).sites.length,2);
assert.equal(model({}).storage.minimum,3);
assert.equal(model({}).storage.ceiling,15.36);
assert.equal(model({host:'custom',diskCount:4,diskTb:2,dataTb:8}).storage.minimum,2);
for(const patch of [{raid:'unknown'},{host:'unknown'},{dataTb:0},{dataTb:-1},{capacityBasis:'current',growthPercent:0},
  {host:'custom',diskCount:3,diskTb:1},{host:'custom',diskCount:4,diskTb:null}])assert.equal(model(patch).storage,null);
assert.equal(model({capacityBasis:'current',growthPercent:0,indexPercent:0,replicaLog:0,externalBackup:100}).storage.minimum,3);
assert.equal(model({capacityBasis:'current',growthPercent:0,indexPercent:0}).storage,null);
assert.equal(model({failureScope:'city'}).sites.length,0);
assert.equal(model({failureScope:'city',siteInventory:'remote',rpoSeconds:0}).sites.length,0);
for(const [siteInventory,count] of [['remote',3],['dual',4],['five',5]]){
 const p=model({failureScope:'city',siteInventory,topology:'unknown'});
 assert.equal(p.sites.length,count);assert(!p.confirmed);
}
assert(!model({topology:'unknown'}).confirmed);
assert.equal(model({topology:'twoSiteThreeDc'}).sites.length,0);
console.log('PASS candidate diagrams and disk lower bounds');
const stored={project:{id:'00053'},sourceTenantId:'007',handoffRevision:4};
const ctx={validPlan:true,entry:'business',applicationRevision:2,inputs:{deploymentMode:'local2az'},tenants:[{tenantId:'T',businessIntakeOrigin:stored}]};
const applied={file:JSON.parse(require('../dn-capacity-matching').canonical(handoff)),target:'T',applicationRevision:2,demand:{businessIntakeOrigin:stored,qps:undefined}};
assert(!desk.bound(handoff,applied,{...ctx,tenants:[{...ctx.tenants[0],qps:4}]}));
assert(desk.bound(handoff,applied,ctx));
for(const change of [{revision:5},{tenantId:'008'},{projectId:'00054'},{dataTb:32}])
 assert(!desk.bound({...handoff,inputs:{...input,...change}},applied,ctx));
for(const patch of [{validPlan:false},{entry:'reverse'},{applicationRevision:3},{tenants:[]},{inputs:{deploymentMode:'twoSiteThreeDc'}}])
 assert(!desk.bound(handoff,applied,{...ctx,...patch}));
assert(!desk.bound(handoff,null,ctx));
const host=(id,azIndex)=>({id,azIndex,spec:{model:'Z',cores:96,memoryGb:512,diskTb:16}});
const site=(name,h)=>({name,hosts:[h],actual:{cn:1,dn:2,gtm:1,management:1}});
const sites=[site('A',host('S1',0)),site('B',host('S2',1))];
const p={sites,identityComplete:true,unassignedHosts:0};
const data={totalCn:2,dnInstances:4,gtmNodes:2,managementNodes:2,shardCount:2};
const totals=desk.rollup(data,p);
assert.equal(totals.hosts,2);assert.equal(totals.specs[0].count,2);assert.equal(totals.dn,4);
assert.equal(desk.rollup({...data,totalCn:3},p),null);
const shifted=structuredClone(p);
for(const [i,s] of shifted.sites.entries())s.target={...s.actual,cn:i*2};
assert.equal(desk.rollup(data,shifted),null);
assert.equal(desk.rollup(data,{...p,identityComplete:false}),null);
assert.equal(desk.rollup(data,{...p,unassignedHosts:1}),null);
assert.equal(desk.rollup(data,{...p,sites:[sites[0],site('B',host('S1',1))]}),null);
console.log('PASS project revision matching, deployment identity, host deduplication and server totals');
const manifest=read('tools/release-files.txt').split('\n');
for(const [file,assets] of [['wizard.html',['design-workspace.js','quick-workspace.js']],['index.html',['design-workspace.js','expert-workspace.js']]]){
 for(const asset of assets){assert(manifest.includes(asset));assert(read(file).includes('./'+asset));}
}
for(const entry of ['design-workspace.js','quick-workspace.js','expert-workspace.js']){
 assert(!/localStorage|sessionStorage|window\.name|indexedDB/.test(read(entry)));
}
console.log('PASS both offline entries use packaged workspace assets without persistent browser storage');

// Reconcile a synthetic physical directory via the real expert identity and site projection functions.
{
 const app=read('app.js'),vm=require('node:vm');
 const names=['getTenantKey','getTenantResourcePoolKey','getDnReplicaAz','distributeCount','parseCnTenant',
   'getPlanRoleIdentityAudit','getGtmRolePlacements','getAzNames','isCnRole','isGtmRole','getPlanServers',
   'getDeliverySitePlacement','parseDnPlacementRole','getSiteRole','isDisasterSite'];
 const functions=names.map(name=>{
   const start=app.indexOf('function '+name+'('),end=app.indexOf('\n}',start);
   assert(start>=0&&end>start,name);return app.slice(start,end+2);
 }).join('\n');
 const projectSites=vm.runInNewContext(functions+'\ngetDeliverySitePlacement',{
   GoldenDBLeaderBalance:require('../leader-balance'),dnPrimaryLabels:{balanced:true}});
 const serverPlan=[],tenants=['T1','T2','T3','T4'];
 const add=(az,role,component)=>serverPlan.push({...host('S'+(serverPlan.length+1),az),tenantPool:'shared',
    componentKeys:component?[component]:[],roles:role?[role]:[]});
 for(const az of [0,1]){
   for(const t of tenants){
     add(az,t+'-CN'+(az+1),'cn');
     add(az,t+'-DN-G1-'+(az?'Slave1':'Master'),'dn');
   }
   for(const n of [1,3]){
     add(az,'GTM-SYS'+(az+n),'gtm');add(az,'管理节点','management');
   }
   add(az,null,null);
 }
 const plan={mode:'local2az',azCount:2,environment:'production',totalCn:8,dnInstances:8,shardCount:4,
   managementNodes:4,gtmNodes:4,gtmBinding:{kind:'shared',groupCount:1},gtmReplicasPerGroup:4,
   tenantPlans:tenants.map(tenantId=>({tenantId,cnByAz:[1,1],shardCount:1,replicasPerShard:2,isDistributed:true})),
   serverSizing:{serverPlan}};
 const overview=desk.rollup(plan,projectSites(plan));
 assert.equal(overview.hosts,26);assert.equal(overview.specs[0].count,26);
 assert.deepEqual(overview.sites.map(s=>[s.count,s.cn,s.dn,s.gtm,s.management]),[[13,4,4,2,2],[13,4,4,2,2]]);
 // Keep the CN total unchanged but silently replace the fourth tenant with the third.
 serverPlan[6].roles=['T3-CN1'];
 const mismatch=projectSites(plan);
 assert.equal(mismatch.sites[0].actual.cn,4);assert(!mismatch.identityComplete);
 assert.equal(desk.rollup(plan,mismatch),null);
 // One duplicated instance invalidates both copies. Raw totals cannot prove tenant coverage.
 const a=mismatch.sites[0],b=mismatch.sites[1];
 assert.equal(a.missing.cn,2);assert.equal(b.missing.cn,0);
 assert.equal(a.tenants.get('T3').valid.cn,0);assert.equal(a.tenants.get('T4').valid.cn,0);
 serverPlan[6].roles=['T4-CN1'];
 serverPlan[7].roles=['T3-DN-G1-Master'];
 const replaced=projectSites(plan).sites[0];
 assert.equal(replaced.actual.dn,4);assert.equal(replaced.missing.dn,2);assert.equal(replaced.missing.groups,2);
 serverPlan[7].roles=['T4-DN-G1-Master'];
 serverPlan[7].tenantPool='tenant-T3';
 assert.equal(projectSites(plan).sites[0].missing.dn,1);
 serverPlan[7].tenantPool='shared';
 // A second replica in the same center does not create a second Group.
 plan.tenantPlans[0].replicasPerShard=3;
 const partial=projectSites(plan).sites[0];
 assert.equal(partial.missing.dn,1);assert.equal(partial.missing.groups,0);
 assert.equal(partial.tenants.get('T1').target.dn,2);
 add(0,'T1-DN-G1-Slave2','dn');
 const restored=projectSites(plan);
 assert(restored.identityComplete);
 assert(restored.sites.every(s=>Object.values(s.missing).every(n=>n===0)));
 assert.equal(restored.sites[0].tenants.get('T1').valid.groups,1);
 assert.equal(restored.sites[0].tenants.get('T1').valid.dn,2);
 plan.tenantPlans[0].replicasPerShard=1;
 const uncovered=projectSites(plan).sites[1];
 assert.equal(uncovered.targetGroups,3);
 assert.equal(uncovered.missing.groups,0);
 const sparse=uncovered.tenants.get('T1');
 assert.equal(sparse.target.groups,0);assert.equal(sparse.valid.groups,0);
 console.log('PASS per-tenant identity gaps, wrong pool, partial replicas, sparse coverage and recovery');
 console.log('PASS real site projection for four tenants, idle hosts and equal-count duplicate CN identity');
}
