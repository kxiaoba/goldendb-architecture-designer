import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium} = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const directory = path.resolve(process.env.REMEDIATION_TEST_OUTPUT || 'test-artifacts/rd-12b');
await fs.mkdir(directory, {recursive:true});
const browser = await chromium.launch({channel:'chrome', headless:true});
const page = await browser.newPage({acceptDownloads:true, viewport:{width:1440,height:950}});
const errors = [], results = [];
page.on('pageerror', error => errors.push(error.message));
const open = (p, file) => p.goto(pathToFileURL(path.resolve(file)).href);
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
let source, target;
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
    source = await download('#exportClusterPackage','fixed-60-cluster.json');
  });
  await check('exported fixed HTML: all 60 hosts and 212 component IDs match JSON; browser print wraps',async()=>{
    await download('#downloadReport','fixed-60.html');
    const doc = await browser.newPage();
    try {
      await open(doc,path.join(directory,'fixed-60.html'));
      await assertSummary(doc,'[data-site-summary]:not(g)',fixedExpected);
      const actual = await doc.locator('.fixed-host-deployment tbody tr').evaluateAll(rows => rows.map(row => ({
        id:row.dataset.hostId, ids:[...row.querySelectorAll('[data-instance-id]')].map(el => el.dataset.instanceId)
      })));
      assert.deepEqual(actual,source.hosts.map(host => ({id:host.id,ids:host.componentIds})));
      assert.equal(new Set(actual.flatMap(host => host.ids)).size,212);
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
    target = await download('#exportClusterPackage','fixed-64-cluster.json');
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
} finally {
  await fs.writeFile(path.join(directory,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
