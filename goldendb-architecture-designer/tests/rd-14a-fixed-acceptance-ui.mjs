import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT || 'test-artifacts/rd-14a');
await fs.mkdir(out,{recursive:true});

// Expectations describe the submitted scenario, without using planner defaults or arithmetic helpers.
const tenantGroups={T1:24,T2:3,T3:1};
const siteCounts={DN:84,CN:9,GTM:9,管理:3,运维CN:1};
const roleCounts={DN:168,CN:18,GTM:18,管理:6,运维CN:2};
const expectedPools={'DN共享池':21,'管理专用池':3,'运维CN专用池':1,'跨租户CN/GTM池':5};
const replicaCounts={'DN':28,'GTM':3,'管理':1};
const indices=n=>Array.from({length:n},(_,i)=>i+1);
const groups=[
  ...Object.entries(tenantGroups).flatMap(([id,count])=>indices(count).map(i=>[id+'-DN-G'+i,'DN'])),
  ...Object.keys(tenantGroups).map(id=>[id+'-GTM','GTM']),['MGR','管理']
];
const expectedSite=id=>Number(id.match(/\d+$/u)[0])>3 ? 1 : 0;
function countBy(rows,key) {
  return rows.reduce((counts,item)=>{
    const name=key(item);
    counts[name]=(counts[name]||0)+1;
    return counts;
  },{});
}
function verifyFixed(result,inventory,leaders) {
  assert(result.audit.passed);
  assert.equal(result.total,212);
  assert.equal(result.requiredServers,60);
  assert.equal(result.freeHosts,inventory-60);
  assert.equal(result.productionReview.canDeploy,false);
  assert.equal(result.productionStatus,'未评估');
  assert.equal(result.exportStatus,'不可采购草稿');
  assert.deepEqual(result.summary,roleCounts);
  assert.deepEqual(result.requiredBySite,[30,30]);
  const hosts=result.hosts;
  const placed=hosts.flatMap(h=>h.components.map(c=>({c,hostId:h.id,site:h.site})));
  assert.equal(new Set(hosts.map(h=>h.id)).size,inventory);
  assert.equal(new Set(placed.map(x=>x.c.id)).size,212);
  assert.deepEqual(countBy(placed,x=>x.c.type),roleCounts);
  for(const site of [0,1]) {
    const local=hosts.filter(h=>h.site===site);
    assert.equal(local.length,inventory/2);
    assert.deepEqual(countBy(local.filter(h=>h.components.length),h=>h.pool),expectedPools);
    assert.deepEqual(countBy(placed.filter(x=>x.site===site),x=>x.c.type),siteCounts);
    assert.equal(placed.filter(x=>x.site===site&&x.c.type==='DN'&&x.c.role==='主').length,leaders[site]);
    for(const host of local) {
      assert(host.components.length<=4,host.id);
      assert.equal(new Set(host.components.map(c=>c.group)).size,host.components.length,host.id);
      if(host.pool==='DN共享池') assert(host.components.every(c=>c.type==='DN'));
      if(host.pool==='跨租户CN/GTM池') assert(host.components.every(c=>c.type==='CN'||c.type==='GTM'));
      if(host.pool==='管理专用池') assert.deepEqual(host.components.map(c=>c.type),['管理']);
      if(host.pool==='运维CN专用池') assert.deepEqual(host.components.map(c=>c.type),['运维CN']);
    }
  }
  for(const id of Object.keys(tenantGroups)) {
    for(const i of indices(6)) {
      const cn=placed.find(x=>x.c.id===id+'-CN'+i);
      assert.deepEqual([cn.site,cn.c.type,cn.c.tenant,cn.c.role],[i>3?1:0,'CN',id,'服务']);
    }
  }
  for(const [site,index] of [[0,1],[1,2]]) {
    const ops=placed.find(x=>x.c.id==='OPS-CN'+index);
    assert.deepEqual([ops.site,ops.c.type,ops.c.role],[site,'运维CN','运维']);
  }
  const report=result.faultDomainDiagnostics;
  assert.deepEqual(countBy(report.groups,g=>g.type),{DN:28,GTM:3,MGR:1});
  assert.equal(report.actualVoters,null);
  assert.equal(report.actualArbitrators,null);
  assert.equal(report.canDeploy,false);
  for(const [id,type] of groups) {
    const members=placed.filter(x=>x.c.group===id);
    assert.deepEqual(members.map(x=>x.c.id).sort(),indices(6).map(n=>id+'-R'+n));
    assert.equal(new Set(members.map(x=>x.hostId)).size,6);
    const primaries=members.filter(x=>x.c.role==='主');
    const groupNumber=id.includes('-DN-')?Number(id.split('-G').at(-1)):1;
    const primarySite=type==='DN'&&leaders[1]>0&&groupNumber%2===0?1:0;
    assert.equal(primaries.length,1);
    assert.equal(primaries[0].site,primarySite);
    for(const m of members) {
      assert.equal(m.site,expectedSite(m.c.id));
      assert.equal(m.c.type,type);
      assert.equal(m.c.role,m.c.id===primaries[0].c.id?'主':'从');
    }
    const fixtureType=type==='管理'?'MGR':type;
    const group=report.groups.find(g=>g.id===id);
    assert(group.complete);
    assert.equal(group.type,fixtureType);
    const failures=report.rows.filter(r=>r.groupId===id);
    assert.equal(failures.filter(r=>r.domainKind==='planned-zone').length,2);
    assert.equal(failures.filter(r=>r.domainKind==='host').length,6);
    for(const row of failures) {
      const remaining=row.domainKind==='planned-zone'?3:5;
      assert.equal(row.remaining,remaining);
      assert.equal(row.referenceMajority,type==='管理'?null:4);
      assert.equal(row.electionStatus,'未评估');
      if(type!=='管理') assert.equal(row.referenceState,remaining===3?'条件下数量不足':'条件下数量足够');
    }
  }
  assert.deepEqual(countBy(placed.filter(x=>x.c.role==='主'),x=>x.c.type),replicaCounts);
  return hosts;
}

function moveComponent(bundle,id,host) {
  const old=bundle.plan.components.find(c=>c.id===id);
  const source=bundle.plan.snapshot.hosts.find(h=>h.id===old.hostId),destination=bundle.plan.snapshot.hosts.find(h=>h.id===host);
  const detail=source.components.splice(source.components.findIndex(c=>c.id===id),1)[0];
  destination.components.push(detail);
  bundle.hosts.find(h=>h.id===source.id).componentIds=source.components.map(c=>c.id);
  bundle.hosts.find(h=>h.id===destination.id).componentIds=destination.components.map(c=>c.id);
  old.hostId=host;
  old.zone=String(destination.site);
}
const cases={
  'density-five'(b){
    const from=b.plan.snapshot.hosts[0];
    const id=from.components.find(c=>c.type==='DN').id;
    const group=from.components.find(c=>c.id===id).group;
    const to=b.plan.snapshot.hosts.find(h=>h.site===0&&h.pool==='DN共享池'&&h.components.every(c=>c.group!==group));
    moveComponent(b,id,to.id);
    assert.equal(to.components.length,5);
  },
  'same-tenant-cn-same-host'(b){
    const rows=b.plan.snapshot.hosts.filter(h=>h.site===0&&h.components.some(c=>c.id.startsWith('T1-CN')));
    const a=rows[0],z=rows.find(h=>h!==a&&h.components.some(c=>c.type==='GTM'&&!a.components.some(x=>x.group===c.group)));
    const cn=a.components.find(c=>c.id.startsWith('T1-CN'));
    const gtm=z.components.find(c=>c.type==='GTM'&&!a.components.some(x=>x.group===c.group));
    moveComponent(b,gtm.id,a.id);
    moveComponent(b,cn.id,z.id);
    assert(z.components.length<=4);
  },
  'projected-primary-role-drift'(b){b.plan.components.find(c=>c.id==='T1-DN-G1-R1').role='从';},
  'false-pool'(b){b.plan.snapshot.hosts[0].pool='空闲';},
  'missing-fixed-config'(b){delete b.plan.snapshot.config;},
  'wrong-site-with-consistent-directories'(b){
    const [a,z]=[b.plan.snapshot.hosts[0],b.plan.snapshot.hosts[30]];
    for(const h of [a,z]){
      h.site=1-h.site;
      const listed=b.hosts.find(v=>v.id===h.id),zone=String(h.site);
      listed.zone=zone;
      b.plan.hostZones.find(v=>v.id===h.id).zone=zone;
      for(const c of b.plan.components.filter(v=>v.hostId===h.id)) c.zone=zone;
    }
  }
};

const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true});
const errors=[],results=[];
page.on('pageerror',error=>errors.push(error.message));
async function check(name,body){
  try { await body(); results.push({name,pass:true}); }
  catch(error){ results.push({name,pass:false,error:error.stack}); console.error(name,error.message); }
}
async function download(button,file) {
  const pending=page.waitForEvent('download',{timeout:5000});
  await page.locator(button).click({timeout:5000});
  const item=await pending;
  assert.match(item.suggestedFilename(),/^不可采购草稿/);
  const target=path.join(out,file);
  await item.saveAs(target);
  return JSON.parse(await fs.readFile(target,'utf8'));
}
async function setInventory(count) {
  await page.locator('#serverCount').fill(String(count));
  await page.locator('#run').click();
}
async function upload(side,bundle){
  await page.locator('#'+side+'File').setInputFiles({name:side+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bundle))});
  await page.waitForFunction(({side,id})=>GoldenDBDrspView.state()[side]?.packageId===id,{side,id:bundle.packageId});
}
let base,extra;
try {
  await page.goto(pathToFileURL(path.resolve('fixed-constraints.html')).href);
  await check('usable draft matches declared60 case and all machine/zone failure counts',async()=>{
    const r=await download('#downloadJson','fixed-60.json');
    const hosts=verifyFixed(r,60,[28,0]);
    assert.equal(hosts.filter(h=>h.pool==='DN共享池'&&h.components.length===4).length,42);
    // Losing any one of 42 DN hosts leaves 20 fixed DN hosts and an 80-slot ceiling for 84 replicas in its centre.
    for(const lost of hosts.filter(h=>h.pool==='DN共享池')) {
      assert.equal(hosts.filter(h=>h.site===lost.site&&h.pool==='DN共享池'&&h.id!==lost.id).length*4,80);
    }
    base=await download('#exportClusterPackage','fixed-60-package.json');
  });
  await check('editing invalidates old output; even shortage and odd inventory stay blocked',async()=>{
    await page.locator('#serverCount').fill('58');
    assert(await page.locator('#downloadReport').isDisabled());
    assert(await page.locator('#downloadJson').isDisabled());
    await page.locator('#run').click();
    const r=await download('#downloadJson','fixed-58.json');
    assert.equal(r.requiredServers,60);
    assert.equal(r.missing.length,212);
    assert(r.hosts.every(h=>!h.components.length));
    assert.equal(r.productionReview.canDeploy,false);
    assert(await page.locator('#downloadReport').isDisabled());
    await setInventory(59);
    assert.match(await page.locator('#result').innerText(),/要求.*偶数/);
    assert(await page.locator('#exportClusterPackage').isDisabled());
  });
  await check('separating CN and GTM needs62 and disallowing cross-tenant cohosting needs68',async()=>{
    await page.locator('#mixCnGtm').uncheck();
    await setInventory(60);
    assert.match(await page.locator('#result').innerText(),/至少需要62台/);
    await setInventory(62);
    assert(await page.locator('#downloadReport').isEnabled());
    await page.locator('#mixCnGtm').check();
    await page.locator('#shareCn').uncheck();
    await setInventory(60);
    assert.match(await page.locator('#result').innerText(),/至少需要68台/);
    await setInventory(68);
    assert(await page.locator('#downloadReport').isEnabled());
  });
  await check('64 hosts and alternate DN policy leave four unused and 15/13 leaders',async()=>{
    await page.locator('#reset').click();
    await page.locator('#primaryPolicy').selectOption('balanced');
    await setInventory(64);
    verifyFixed(await download('#downloadJson','fixed-64-balanced.json'),64,[15,13]);
    extra=await download('#exportClusterPackage','fixed-64-package.json');
  });
  await page.goto(pathToFileURL(path.resolve('drsp-planning.html')).href);
  await check('unmodified packages compare as 124 planned hosts, and deployment stays unknown',async()=>{
    await upload('source',base);
    await upload('target',extra);
    await page.waitForFunction(()=>GoldenDBDrspView.report().logicalHostTotal===124);
    const r=await page.evaluate(()=>GoldenDBDrspView.report());
    assert.equal(r.declaredPhysicalHostTotal,null);
    assert.equal(r.canDeploy,false);
    assert(await page.locator('#downloadCsv').isEnabled());
  });
  for(const [kind,mutate] of Object.entries(cases)) await check('DRSP rejects '+kind,async()=>{
    const changed=structuredClone(base);
    changed.packageId='RD-14a-'+kind;
    mutate(changed);
    await fs.writeFile(path.join(out,kind+'.json'),JSON.stringify(changed,null,2));
    await upload('source',changed);
    const r=await page.evaluate(()=>GoldenDBDrspView.report());
    await fs.writeFile(path.join(out,kind+'-review.json'),JSON.stringify(r,null,2));
    assert.equal(r.status,'阻断');
    assert(r.issues.some(i=>i.code==='drsp-fixed-constraints'||i.code==='drsp-fixed-projection'),JSON.stringify(r.issues));
    assert.equal(r.logicalHostTotal,null);
    assert.equal(await page.locator('#hostRows tr').count(),0);
    assert.equal(await page.locator('#deliverySiteSummary [data-site-summary]').count(),0);
    assert(await page.locator('#downloadCsv').isDisabled());
  });
} finally {
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
