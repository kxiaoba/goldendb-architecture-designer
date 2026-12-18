import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const {chromium} = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const directory = path.resolve(process.env.REMEDIATION_TEST_OUTPUT || 'test-artifacts/rd-12b');
await fs.mkdir(directory, {recursive:true});
const browser = await chromium.launch({channel:'chrome', headless:true});
const page = await browser.newPage({acceptDownloads:true, viewport:{width:1440,height:950}});
const errors = [], results = [];
page.on('pageerror', error => errors.push(error.message));
const project = path.resolve(process.env.GOLDENDB_RELEASE_DIR || '.');
const open = (p, file) => p.goto(pathToFileURL(path.resolve(project,file)).href);
async function check(label, run) {
  try { await run(); results.push({label,pass:true}); }
  catch (error) { results.push({label,pass:false,error:error.stack}); console.error(label, error); }
}
async function download(selector, file) {
  const pending = page.waitForEvent('download', {timeout:6000});
  await page.locator(selector).click({timeout:6000});
  const value = await pending;
  assert.match(value.suggestedFilename(), /^不可采购草稿/);
  await value.saveAs(path.join(directory,file));
  if (file.endsWith('.json')) return JSON.parse(await fs.readFile(path.join(directory,file),'utf8'));
}
async function upload(side, value) {
  await page.locator('#'+side+'File').setInputFiles({name:side+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  await page.waitForFunction(({side,id}) => GoldenDBDrspView.state()[side]?.packageId === id,{side,id:value.packageId});
}
async function assertSummary(p, selector, rows) {
  const cards = p.locator(selector);
  assert.equal(await cards.count(), rows.length);
  for (const [i, expected] of rows.entries()) {
    const value = (await cards.nth(i).innerText()).replace(/\s+/g,' ');
    for (const text of expected) assert(value.includes(text), value);
  }
}
async function layout(p, filename, selector) {
  const hostTable = p.locator(selector);
  for (const width of [390,875,1440]) {
    await p.setViewportSize({width,height:950});
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),filename+' outer width '+width);
    if(width===390) {
      assert(await hostTable.evaluate(table => table.parentElement.scrollWidth > table.parentElement.clientWidth));
      await p.screenshot({path:path.join(directory,filename+'-390.png')});
    }
  }
  await p.screenshot({path:path.join(directory,filename+'-1440.png')});
  await p.emulateMedia({media:'print'});
  assert(await hostTable.evaluate(table => getComputedStyle(table.parentElement).overflow === 'visible' && getComputedStyle(table).minWidth === '0px'));
  await p.pdf({path:path.join(directory,filename+'.pdf'),preferCSSPageSize:true});
}
const fixedExpected = [
  ['本地A','规划主机 30 台 · 无实例落位 0 台 · 组件 106 个','DN 84 · CN 9 · GTM 9 · 管理 3 · 运维CN 1','DN 主 28 个 · 覆盖 28 Group'],
  ['同城B','规划主机 30 台 · 无实例落位 0 台 · 组件 106 个','DN 84 · CN 9 · GTM 9 · 管理 3 · 运维CN 1','DN 主 0 个 · 覆盖 28 Group']
];
const sorted=(value)=>{
  if(Array.isArray(value))return value.map(sorted);
  return value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
};
async function checkEvidence(name,packet,diagnostics){
  const d=await download('#downloadDnRebuildEvidence',name);
  assert.equal(d.schema,'goldendb-fixed-dn-rebuild-evidence-v1');
  const canonical=JSON.stringify(sorted(packet.plan.snapshot));
  assert.equal(d.plan.snapshotSha256,createHash('sha256').update(canonical).digest('hex'));
  assert.equal(d.plan.targetBuild,null);
  assert(Object.values(d.evidence).every(value=>value===null));
  assert.equal(d.cases.length,42);
  assert.equal(d.cases.flatMap(row=>row.copies).length,168);
  const comparable=d.cases.map(({observation,copies,...row})=>{
    assert(Object.values(observation).every(value=>value===null));
    return {...row,copies:copies.map(({observation,...copy})=>{
      assert(Object.values(observation).every(value=>value===null));
      return copy;
    })};
  });
  assert.deepEqual(comparable,diagnostics.cases);
  return d.plan.snapshotSha256;
}
let source, target, rebuild, firstDigest;
try {
  await open(page,'fixed-constraints.html');
  await check('fixed 60: 30+30 hosts, 106+106 components and 28+0 DN leaders',async()=>{
    await assertSummary(page,'#result [data-site-summary]',fixedExpected);
    const sourceJson = await download('#downloadJson','fixed-60-diagnostic.json');
    const kinds = {DN:168,CN:18,GTM:18,管理:6,运维CN:2};
    assert.deepEqual(sourceJson.summary,kinds);
    assert.equal(sourceJson.hosts.length,60);
    assert.equal(sourceJson.audit.maxComponents,4);
    assert.equal(sourceJson.productionReview.canDeploy,false);
    const loss=sourceJson.cnHostLoss;
    assert.equal(loss.canDeploy,false);
    assert(loss.evaluated&&loss.cases.length>0);
    await page.locator('[data-cn-host-loss] summary').click();
    assert.deepEqual(await page.locator('[data-cn-loss]').evaluateAll(rows=>rows.map(r=>r.dataset.cnLoss)),loss.cases.map(c=>c.hostId));
    const reserve=sourceJson.dnReserve;
    assert.equal(reserve.canDeploy,false);
    assert.deepEqual([reserve.gaps,reserve.pending,reserve.decision],[42,0,'阻断']);
    assert.deepEqual(await page.locator('[data-reserve-loss]').evaluateAll(rows=>rows.map(r=>r.dataset.reserveLoss)),
      reserve.cases.map(c=>c.lostHosts[0]));
    rebuild=sourceJson.dnRebuild;
    assert.deepEqual(rebuild.sites.map(site=>[site.existingGapCases,site.maxExistingGap]),[[21,4],[21,4]]);
    const block=page.locator('[data-dn-rebuild]');
    await block.locator('summary').click();
    assert.equal(await block.locator('tbody tr').count(),42);
    assert.match(await block.innerText(),/实际选主、复制恢复、业务接管和 RPO\/RTO 待实测/);
    source = await download('#exportClusterPackage','fixed-60-cluster.json');
    firstDigest=await checkEvidence('fixed-60-rebuild-evidence.json',source,rebuild);
  });
  await check('exported fixed HTML: all 60 hosts and 212 component IDs match JSON; browser print wraps',async()=>{
    await download('#downloadReport','fixed-60.html');
    const doc = await browser.newPage();
    try {
      await open(doc,path.join(directory,'fixed-60.html'));
      await assertSummary(doc,'[data-site-summary]:not(g)',fixedExpected);
      assert.deepEqual(await doc.locator('[data-cn-loss]').evaluateAll(rows=>rows.map(r=>r.dataset.cnLoss)),
        await page.locator('[data-cn-loss]').evaluateAll(rows=>rows.map(r=>r.dataset.cnLoss)));
      assert.deepEqual(await doc.locator('[data-reserve-loss]').evaluateAll(rows=>rows.map(r=>r.dataset.reserveLoss)),
        await page.locator('[data-reserve-loss]').evaluateAll(rows=>rows.map(r=>r.dataset.reserveLoss)));
      const actual = await doc.locator('.fixed-host-deployment tbody tr').evaluateAll(rows => rows.map(row => ({
        id:row.dataset.hostId, ids:[...row.querySelectorAll('[data-instance-id]')].map(el => el.dataset.instanceId)
      })));
      assert.deepEqual(actual,source.hosts.map(host => ({id:host.id,ids:host.componentIds})));
      assert.equal(new Set(actual.flatMap(host => host.ids)).size,212);
      const diagnostic=doc.locator('[data-dn-rebuild]');
      const cells=await diagnostic.locator('tbody tr').evaluateAll(rows=>rows.map(row=>Array.from(row.cells,c=>c.textContent)));
      assert.deepEqual(cells,rebuild.cases.map(row=>[row.site===0?'本地A':'同城B',row.lostHost,...[row.lostCopies,row.existingGap,row.conditionalGap].map(String)]));
      await diagnostic.locator('summary').click();
      await layout(doc,'fixed-60','.fixed-host-deployment');
    } finally { await doc.close(); }
  });
  await check('fixed SVG: visible title, actual center counts and no overflowing center labels',async()=>{
    await download('#downloadNetwork','fixed-60.svg');
    const doc = await browser.newPage();
    try {
      await open(doc,path.join(directory,'fixed-60.svg'));
      const sites = await doc.locator('g[data-site-summary]').evaluateAll(groups => groups.map(group => ({
        text:group.textContent, fits:[...group.querySelectorAll('text')].every(el => el.getBBox().width < 478)
      })));
      assert.equal(sites.length,2);
      for(const site of sites) {
        for(const value of ['规划主机 30 台','组件 106 个','业务 CN 9','GTM 9','DN 84']) assert(site.text.includes(value),site.text);
        assert(site.fits);
      }
      assert(sites[0].text.includes('DN 主 28 个') && sites[1].text.includes('DN 主 0 个'));
    } finally { await doc.close(); }
  });
  await check('edit clears fixed downloads; balanced DN with duplicate long names keeps stable identities',async()=>{
    const longName = '中文租户'.repeat(12)+'<img src=x>';
    for (const input of (await page.locator('#tenants [data-key=name]').all()).slice(0,2)) await input.fill(longName);
    await page.locator('#serverCount').fill('64');
    await page.locator('#primaryPolicy').selectOption('balanced');
    assert(await page.locator('#downloadReport').isDisabled());
    assert(await page.locator('#downloadDnRebuildEvidence').isDisabled());
    assert.equal(await page.locator('#result [data-site-summary]').count(),0);
    await page.locator('#run').click();
    await assertSummary(page,'#result [data-site-summary]',[
      ['规划主机 32 台 · 无实例落位 2 台 · 组件 106 个','DN 主 15 个'],
      ['规划主机 32 台 · 无实例落位 2 台 · 组件 106 个','DN 主 13 个']
    ]);
    const legend = await page.locator('.fixed-tenant-legend li').allTextContents();
    assert.deepEqual(legend.slice(0,2),['T1 · '+longName,'T2 · '+longName]);
    assert.equal(await page.locator('.fixed-host-deployment tbody tr').count(),64);
    assert.equal(await page.locator('.fixed-host-deployment img, .fixed-tenant-legend img').count(),0);
    assert.equal(await page.locator('.fixed-host-deployment td').getByText('无实例落位',{exact:true}).count(),4);
    const report=await download('#downloadJson','fixed-64-diagnostic.json');
    assert.deepEqual(report.dnRebuild.sites.map(site=>[site.unassignedHosts,site.maxExistingGap,site.maxConditionalGap]),[[2,4,0],[2,4,0]]);
    assert.equal(report.productionReview.canDeploy,false);
    target = await download('#exportClusterPackage','fixed-64-cluster.json');
    assert.notEqual(await checkEvidence('fixed-64-rebuild-evidence.json',target,report.dnRebuild),firstDigest);
  });
  await open(page,'drsp-planning.html');
  await check('DRSP: two real bundles keep 124 scoped host records and 424 components',async()=>{
    await upload('source',source);
    assert.equal(await page.locator('#deliverySiteSummary [data-site-summary]').count(),0);
    assert(await page.locator('#downloadCsv').isDisabled());
    await upload('target',target);
    const report = await page.evaluate(() => GoldenDBDrspView.report());
    assert.equal(report.logicalHostTotal,124);
    assert.equal(report.declaredPhysicalHostTotal,null);
    assert.deepEqual(report.roleTotals,{CN:36,DN:336,GTM:36,MGR:12,OPS:4,ARBITER:0});
    assert.equal(report.canDeploy,false);
    assert.equal(await page.locator('#hostRows tr').count(),124);
    const expected = ['生产侧 · 中心 0','生产侧 · 中心 1','灾备侧 · 中心 0','灾备侧 · 中心 1'].map((name,i) => [
      name, i<2 ? '规划主机 30 台 · 无实例落位 0 台 · 组件 106 个' : '规划主机 32 台 · 无实例落位 2 台 · 组件 106 个',
      'CN 9 · DN 84 · GTM 9 · 管理 3 · 运维CN 1 · 仲裁 0'
    ]);
    await assertSummary(page,'#deliverySiteSummary [data-site-summary]',expected);
    await download('#downloadCsv','drsp-124.csv');
    await download('#downloadReport','drsp-124.html');
    const doc = await browser.newPage();
    try {
      await open(doc,path.join(directory,'drsp-124.html'));
      await assertSummary(doc,'[data-site-summary]',expected);
      const rows = await doc.locator('.drsp-host-table tbody tr').evaluateAll(trs => trs.map(row => [...row.cells].map(cell => cell.textContent)));
      assert.deepEqual(rows.map(v => [v[0],v[1],v[2],+v[5],v[6]]), [[source,'生产侧'],[target,'灾备侧']].flatMap(([bundle,side]) => bundle.hosts.map(h => [side,h.id,h.zone,h.componentIds.length,h.componentIds.join(' / ')])));
      await layout(doc,'drsp-124','.drsp-host-table');
    } finally { await doc.close(); }
  });
  await check('DRSP workspace re-import restores both sides and the same CSV',async()=>{
    await download('#saveWorkspace','drsp-workspace.json');
    await page.locator('#clearWorkspace').click();
    assert(await page.locator('#downloadCsv').isDisabled());
    await page.locator('#workspaceFile').setInputFiles(path.join(directory,'drsp-workspace.json'));
    await page.waitForFunction(()=>document.querySelectorAll('#hostRows tr').length===124);
    const restored=await page.evaluate(()=>GoldenDBDrspView.report());
    assert.deepEqual([restored.logicalHostTotal,restored.declaredPhysicalHostTotal,restored.canDeploy],[124,null,false]);
    await download('#downloadCsv','drsp-replayed.csv');
    const [fromReplay,fromOriginal]=await Promise.all(['drsp-replayed.csv','drsp-124.csv'].map(file=>fs.readFile(path.join(directory,file))));
    assert.deepEqual(fromReplay,fromOriginal);
  });
  await check('same-package rejection removes the center rollup, detailed rows and CSV',async()=>{
    await upload('target',source);
    assert.equal(await page.evaluate(() => GoldenDBDrspView.report().status),'阻断');
    assert.equal(await page.locator('#deliverySiteSummary [data-site-summary]').count(),0);
    assert.equal(await page.locator('#hostRows tr').count(),0);
    assert(await page.locator('#downloadCsv').isDisabled());
    await download('#downloadReport','drsp-blocked.html');
    const text = await fs.readFile(path.join(directory,'drsp-blocked.html'),'utf8');
    assert(!text.includes('<article data-site-summary'));
    assert.match(text,/阻断/);
  });
  await check('saved freeze and checklist verify independently of an invalid editable form',async()=>{
    await open(page,'fixed-constraints.html');
    await page.locator('#serverCount').fill('59');
    assert(await page.locator('#downloadJson').isDisabled());
    await page.locator('#frozenDnReview summary').click();
    const pack=page.locator('#frozenDnPackage'),field=page.locator('#frozenDnEvidence');
    const status=page.locator('#frozenDnStatus'),issues=page.locator('#frozenDnIssues');
    const wait=text=>page.waitForFunction(text=>document.getElementById('frozenDnStatus').textContent.includes(text),text);
    const put=(picker,value)=>picker.setInputFiles({name:'renamed.json',mimeType:'application/json',buffer:Buffer.from(value)});
    await field.setInputFiles(path.join(directory,'fixed-60-rebuild-evidence.json'));
    await wait('请选择冻结');
    await pack.setInputFiles(path.join(directory,'fixed-60-cluster.json'));
    await wait('已匹配，仍有缺项');
    assert.match(await issues.innerText(),/60 台主机，212 个组件/);
    assert.match(await issues.innerText(),/42 \/ 42 个单机失效场景/);
    const checklist=JSON.parse(await fs.readFile(path.join(directory,'fixed-60-rebuild-evidence.json'),'utf8'));
    const first=checklist.cases[0];
    for(const key of Object.keys(first.observation)){
      first.observation[key]=key.endsWith('Utc')?'2026-11-01T08:00:00Z':'synthetic-'+key;
    }
    for(const copy of first.copies){
      for(const key of Object.keys(copy.observation))copy.observation[key]='synthetic-'+key;
    }
    await put(field,JSON.stringify(checklist));
    await page.waitForFunction(()=>document.getElementById('frozenDnIssues').textContent.includes('已填 1 / 42'));
    await pack.setInputFiles(path.join(directory,'fixed-64-cluster.json'));
    await wait('阻断');
    assert.match(await issues.innerText(),/冻结方案摘要/);
    assert.doesNotMatch(await issues.innerText(),/场景观测已填/);
    const broken=structuredClone(source);
    broken.hosts[0].componentIds=[];
    await put(pack,JSON.stringify(broken));
    await wait('回读失败');
    assert.equal(await issues.innerText(),'');
    await put(pack,'{"schema":null,"schema":null}');
    await wait('重复键');
    await pack.setInputFiles(path.join(directory,'fixed-60-cluster.json'));
    await wait('已匹配');
    await page.setViewportSize({width:390,height:844});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.locator('#frozenDnReview').screenshot({path:path.join(directory,'frozen-review-390.png')});
    await page.evaluate(()=>{
      const original=GoldenDBDrspEvidenceFiles.hashBytes;
      GoldenDBDrspEvidenceFiles.hashBytes=bytes=>new Promise(resolve=>{
        window.resumeFrozenRead=async()=>{resolve(await original(bytes));};
      });
    });
    await pack.setInputFiles(path.join(directory,'fixed-64-cluster.json'));
    await page.waitForFunction(()=>typeof window.resumeFrozenRead==='function');
    await field.setInputFiles([]);
    await page.evaluate(()=>window.resumeFrozenRead());
    await wait('请选择同一快照');
    assert.equal(await issues.innerText(),'');
    assert.equal(await page.locator('#serverCount').inputValue(),'59');
    assert(await page.locator('#downloadJson').isDisabled());
    await page.setViewportSize({width:1440,height:950});
  });
  await check('four tenants: structural minimum, unconfirmed positions and reset',async()=>{
    await open(page,'fixed-constraints.html');
    await page.locator('#loadReservePreset').click();
    assert.equal(await page.locator('#tenants tr').count(),4);
    await page.locator('#fixedPlanningBuild').fill('6.1.4-P2');
    for(const n of [34,36,38]){
      await page.locator('#serverCount').fill(String(n));
      await page.locator('#run').click();
      const diagnostic=await download('#downloadJson','reserve-'+n+'.json');
      assert.equal(diagnostic.audit.passed,n!==34);
      if(n===34)assert.equal(diagnostic.dnReserve,null);
      else assert.deepEqual([diagnostic.dnReserve.gaps,diagnostic.dnReserve.pending],n===36?[8,0]:[0,8]);
    }
    await page.locator('#reset').click();
    assert.equal(await page.locator('#tenants tr').count(),3);
    assert.equal(await page.locator('#serverCount').inputValue(),'60');
  });
  await check('field handoff binds an explicit build and cancels an in-flight export on edit',async()=>{
    await open(page,'fixed-constraints.html');
    await page.locator('#loadMixedPreset').click();
    await page.locator('#fixedPlanningBuild').fill('6.2.1-test');
    await page.locator('#run').click();
    const report=await download('#downloadDnRebuildEvidence','fixed-v6-rebuild-evidence.json');
    assert.deepEqual([report.plan.product,report.plan.targetBuild],['v6-mixed','6.2.1-test']);
    const built=await download('#exportClusterPackage','fixed-v6-frozen.json');
    const filled=structuredClone(report);
    for(const key of Object.keys(filled.evidence))filled.evidence[key]='synthetic-'+key;
    for(const row of filled.cases){
      for(const key of Object.keys(row.observation))row.observation[key]=key.endsWith('Utc')?'2026-11-01T08:00:00Z':'synthetic-'+key;
      for(const copy of row.copies)for(const key of Object.keys(copy.observation))copy.observation[key]='synthetic-'+key;
    }
    assert.equal(built.review.canDeploy,false);
    await page.locator('#frozenDnPackage').setInputFiles(path.join(directory,'fixed-v6-frozen.json'));
    await page.locator('#frozenDnEvidence').setInputFiles({name:'filled.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(filled))});
    await page.waitForFunction(()=>document.getElementById('frozenDnStatus').textContent==='已填写，待人工复核');
    assert.match(await page.locator('#frozenDnIssues').textContent(),/场景观测已填 42 \/ 42/);
    const future=structuredClone(filled);
    future.cases[0].observation.businessRecoveredAtUtc=new Date(Date.now()+86400000).toISOString();
    await page.locator('#frozenDnEvidence').setInputFiles({name:'future.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(future))});
    await page.waitForFunction(()=>document.getElementById('frozenDnStatus').textContent==='阻断');
    const rejected=await page.locator('#frozenDnIssues').textContent();
    assert.match(rejected,/businessRecoveredAtUtc.*晚于本次回读时间/);
    assert.doesNotMatch(rejected,/申报最长业务恢复耗时/);
    await page.locator('#mapDnSource').locator('xpath=../..').locator('summary').click();
    await page.locator('#mapDnSource').check();
    const mappedSources=await download('#downloadDnRebuildEvidence','fixed-source-mapping-v2.json');
    assert.equal(mappedSources.schema,'goldendb-fixed-dn-rebuild-evidence-v2');
    const first=mappedSources.cases[0].copies[0];
    assert.equal(first.observation.sourcePlanReplicaId,null);
    first.observation.sourceReplicaId='field-r01';
    first.observation.sourcePlanReplicaId=first.id;
    await page.locator('#frozenDnEvidence').setInputFiles({name:'mapped-v2.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(mappedSources))});
    await page.waitForFunction(()=>document.querySelector('#frozenDnIssues').textContent.includes('源副本位于本场景的故障主机'));
    assert.equal(await page.locator('#frozenDnStatus').textContent(),'阻断');
    await page.locator('#mapDnSource').uncheck();
    const readback=page.locator('#dnRebuildEvidenceFile');
    await readback.locator('xpath=..').locator('summary').click();
    const importEvidence=async(data,status)=>{
      await readback.setInputFiles({name:'field.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
      await page.waitForFunction(status=>document.getElementById('dnRebuildReadStatus').textContent===status,status);
    };
    await importEvidence(mappedSources,'阻断');
    const donor=mappedSources.cases.slice(1).flatMap(r=>r.copies).find(c=>c.group===first.group);
    first.observation.sourcePlanReplicaId=donor.id;
    await importEvidence(mappedSources,'已匹配，仍有缺项');
    assert.match(await page.locator('#dnRebuildReadIssues').innerText(),/同组且位于幸存主机 1，空缺 167，冲突 0/);
    const post=await download('#downloadMembers','fixed-post-members.json');
    assert.equal(post.schema,'goldendb-fixed-restored-members-v1');
    assert.equal(post.plan.snapshotSha256,report.plan.snapshotSha256);
    const loadPost=(selector,x)=>page.locator(selector).setInputFiles({name:'post.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(x))});
    post.environmentId=filled.evidence.environmentId;post.assetInventoryRef=filled.evidence.assetInventoryRef;
    post.cases=post.cases.slice(0,1);
    const sample=post.cases[0],row=filled.cases[0],observed=row.copies[0].observation;
    Object.assign(sample,{runRef:row.observation.runRef,sourceRef:'observed-members-01',observedAtUtc:row.observation.replicasRestoredAtUtc});
    sample.members=sample.members.slice(0,1);
    Object.assign(sample.members[0],{group:row.copies[0].group,assetId:observed.targetHostAssetId,memberId:'wrong-member'});
    await importEvidence(filled,'已填写，待人工复核');
    await loadPost('#currentMembers',post);
    await page.waitForFunction(()=>document.querySelector('#dnRebuildReadIssues').textContent.includes('恢复成员编号（成员清单 wrong-member'));
    assert.equal(await page.locator('#dnRebuildReadStatus').textContent(),'阻断');
    await page.locator('#currentMembers').setInputFiles([]);
    await page.waitForFunction(()=>document.querySelector('#dnRebuildReadStatus').textContent==='已填写，待人工复核');
    await loadPost('#frozenDnEvidence',filled);
    sample.members[0].memberId=observed.restoredReplicaId;
    await loadPost('#frozenMembers',post);
    await page.waitForFunction(()=>document.querySelector('#frozenDnIssues').textContent.includes('三项相符 1，待核 167，冲突 0'));
    await page.locator('#includeCheckpoint').check();
    const positions=await download('#downloadMembers','fixed-post-checkpoints.json');
    assert.equal(positions.schema,'goldendb-fixed-restored-members-v2');
    const point=positions.cases[0].members[0].checkpoint;
    Object.assign(point,{sourceReplicaId:observed.sourceReplicaId,sourceStreamEpoch:'channel@2',targetStreamEpoch:'channel@2',
      committedAtUtc:sample.observedAtUtc,committedEndBytes:'9007199254740993',appliedThroughBytes:'9007199254740992',commitLogRef:'source',applyLogRef:'applied'});
    const withPoints={...post,schema:positions.schema,cases:[{...sample,members:[{...sample.members[0],checkpoint:point}]}]};
    await loadPost('#frozenMembers',withPoints);
    await page.waitForFunction(()=>document.querySelector('#frozenDnIssues').textContent.includes('仍差 1 字节'));
    assert.equal(await page.locator('#frozenDnStatus').textContent(),'阻断');
    point.appliedThroughBytes='9007199254740993';
    await loadPost('#currentMembers',withPoints);
    await page.waitForFunction(()=>document.querySelector('#dnRebuildReadIssues').textContent.includes('所选源端提交边界 1，尚未到达 0'));
    await page.locator('#currentMembers').setInputFiles([]);
    await page.waitForFunction(()=>document.querySelector('#dnRebuildReadStatus').textContent==='已填写，待人工复核');
    await page.locator('#frozenMembers').setInputFiles([]);
    await page.waitForFunction(()=>document.querySelector('#frozenDnStatus').textContent==='已填写，待人工复核');
    const zones=['0','1'];
    const topology={clusters:[{id:'C'}],dcs:zones.map(id=>({id})),azs:zones.map(id=>({id,dcId:id})),
      racks:zones.map(id=>({id,azId:id})),hosts:built.plan.hostZones.map(h=>({id:h.id,physicalId:'asset-'+h.id,clusterId:'C',azId:h.zone,rackId:h.zone}))};
    const ref='synthetic-ledger-r1';
    const mapped=structuredClone(built);
    mapped.inventory={configuration:built.plan.snapshot,source:ref,topology};
    const declared=structuredClone(filled);
    declared.evidence.assetInventoryRef=ref;
    for(const row of declared.cases)row.observation.failedHostAssetId='asset-'+row.lostHost;
    const uploadJson=(selector,value)=>page.locator(selector).setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
    await page.locator('#frozenDnReview summary').click();
    await uploadJson('#frozenDnPackage',mapped);
    await uploadJson('#frozenDnEvidence',declared);
    const waitIssue=(id,text)=>page.waitForFunction(([id,text])=>document.getElementById(id).textContent.includes(text),[id,text]);
    await waitIssue('frozenDnIssues','相符 42，冲突 0');
    const misplaced=structuredClone(declared),outage=misplaced.cases[0],copy=outage.copies[0];
    const occupied=built.plan.snapshot.hosts.find(h=>h.site===outage.site&&h.id!==outage.lostHost&&h.components.some(c=>c.group===copy.group));
    copy.observation.targetHostAssetId='asset-'+occupied.id;
    await uploadJson('#frozenDnEvidence',misplaced);
    await waitIssue('frozenDnIssues','已有同组幸存副本');
    assert.equal(await page.locator('#frozenDnStatus').innerText(),'阻断');
    assert.match(await page.locator('#frozenDnIssues').textContent(),/资产未映射 167，冲突 1/);
    declared.cases[0].observation.failedHostAssetId='asset-'+declared.cases[1].lostHost;
    await uploadJson('#frozenDnEvidence',declared);
    await waitIssue('frozenDnIssues','相符 41，冲突 1');
    assert.equal(await page.locator('#frozenDnStatus').innerText(),'阻断');
    const event=page.waitForEvent('download');
    await page.locator('[data-template]').click();
    const template=await event, file=path.join(directory,'synthetic-review-template.json');
    await template.saveAs(file);
    const material=JSON.parse(await fs.readFile(file,'utf8'));
    material.topology=topology;
    material.evidence.find(e=>e.category==='inventory').source=ref;
    await uploadJson('[data-file]',material);
    await page.waitForFunction(ref=>GoldenDBProductionView.material()?.evidence?.some(e=>e.source===ref),ref);
    await importEvidence(misplaced,'阻断');
    assert.match(await page.locator('#dnRebuildReadIssues').innerText(),/已有同组幸存副本/);
    await importEvidence(declared,'阻断');
    assert.match(await page.locator('#dnRebuildReadIssues').innerText(),/相符 41，冲突 1/);
    assert.match(await page.locator('#dnRebuildReadIssues').innerText(),/请修正该宿主的场景填写错误/);
    await page.locator('[data-clear]').click();
    assert.equal(await page.locator('#dnRebuildReadStatus').innerText(),'');
    await importEvidence(declared,'已填写，待人工复核');
    assert.match(await page.locator('#dnRebuildReadIssues').innerText(),/资产待核/);
    await importEvidence(future,'阻断');
    assert.match(await page.locator('#dnRebuildReadIssues').innerText(),/晚于本次回读时间/);
    filled.cases[0].observation.businessRecoveredAtUtc='2026-11-01T08:00:03.250Z';
    filled.cases[0].observation.replicasRestoredAtUtc='2026-11-01T08:00:25Z';
    await importEvidence(filled,'已填写，待人工复核');
    assert.match(await page.locator('#dnRebuildReadIssues').innerText(),/申报最长业务恢复耗时 3.25 秒，最长副本补齐耗时 25 秒/);
    await importEvidence(report,'已匹配，仍有缺项');
    assert.match(await page.locator('#dnRebuildReadIssues').innerText(),/场景观测已填 0 \/ 42/);
    const edited=structuredClone(report);
    edited.cases[0].copies[0].group='changed';
    await importEvidence(edited,'阻断');
    assert.match(await page.locator('#dnRebuildReadIssues').innerText(),/冻结副本身份/);
    await importEvidence(report,'已匹配，仍有缺项');

    const before=page.waitForEvent('download',{timeout:700}).catch(error=>{
      assert.equal(error.name,'TimeoutError');return null;
    });
    await page.evaluate(()=>{
      const original=GoldenDBDrspEvidenceFiles.hashBytes;
      GoldenDBDrspEvidenceFiles.hashBytes=bytes=>new Promise(resolve=>{
        window.releaseRebuildHash=()=>resolve(original(bytes));
      });
    });
    await page.locator('#downloadDnRebuildEvidence').click();
    await page.waitForFunction(()=>typeof window.releaseRebuildHash==='function');
    await page.locator('#serverCount').fill('58');
    await page.evaluate(()=>window.releaseRebuildHash());
    assert.equal(await before,null);
    assert(await page.locator('#downloadDnRebuildEvidence').isDisabled());
    assert.equal(await page.locator('#dnRebuildExportStatus').textContent(),'');
    assert.equal(await page.locator('#dnRebuildReadStatus').textContent(),'');
    assert(await readback.isDisabled());
  });
} finally {
  await fs.writeFile(path.join(directory,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
