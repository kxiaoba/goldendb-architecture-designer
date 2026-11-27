import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const output = process.env.REMEDIATION_TEST_OUTPUT;
const fixtures = path.join(output, '..', 'fixtures');
const legacy = process.env.GOLDENDB_LEGACY_SURVEY;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
await context.setOffline(true);
const page = await context.newPage();
const pageURL = pathToFileURL(path.resolve('business-intake.html')).href;
const results = [], errors = [];
page.on('pageerror', e => errors.push(e.message));
const report = () => page.evaluate(() => GoldenDBBusinessIntakeView.report());
async function load(input) {
  await page.locator('#intakeFile').setInputFiles(input);
  await page.waitForFunction(() => !GoldenDBBusinessIntakeView.pending());
  return report();
}
const book = name => path.join(fixtures, name + '.xlsx');
async function check(name, fn) {
  try { await fn(); results.push({ name, pass: true }); }
  catch (e) { results.push({ name, pass: false, error: e.stack }); console.error(name, e.message); }
}
try {
  await page.goto(pageURL);
  await check('common custom grouping and fixed decimals preserve the stored value', async () => {
    const previousParser = process.env.GOLDENDB_PREVIOUS_XLSX_PARSER;
    if (previousParser) {
      await page.addScriptTag({ content: await fs.readFile(previousParser, 'utf8') });
      const old = await load(book('plain-fixed'));
      assert(!old.valid);
      assert.equal(old.issues[0].location, '业务调研!J2');
      await fs.writeFile(path.join(output,'previous-rejection.json'),JSON.stringify(old,null,2));
      await page.reload();
    }
    const r = await load(book('plain-fixed'));
    assert(r.valid,JSON.stringify(r.issues));
    assert.equal(r.document.project.id,'000027');
    const [a,b] = r.document.tenants;
    assert.equal(a.tenantId,'000001');
    assert.equal(a.online.tps,1250.125);
    assert.equal(a.capacity.externalBackup,0);
    assert.equal(b.capacity.externalBackup,undefined);
    assert.equal(b.capacity.unit,'TiB');
    assert.equal(b.tenantId,'000002');
    await fs.writeFile(path.join(output,'accepted.json'),JSON.stringify(r,null,2));
  });
  for (const [tag, location] of [['percentage','G2'],['date','N2'],['scaled','N2'],['unit-label','N2'],['currency','N2']]) {
    await check(tag+' is rejected at '+location, async () => {
      const r = await load(book(tag));
      assert(!r.valid);
      assert.equal(r.document,null);
      assert.equal(r.issues[0].location,'业务调研!'+location);
      assert.match(r.issues[0].message,/常规或普通数字格式/);
      assert(await page.locator('#saveIntake').isDisabled());
    });
  }
  await check('legacy system survey explains its migration and is not used as a demand candidate', async () => {
    const r = await load(legacy);
    assert(!r.valid);
    assert.equal(r.document,null);
    assert.match(await page.locator('#intakeIssues').innerText(),/旧版《系统调研表》请按迁移说明转填/);
    assert.equal(await page.locator('a[href$="#legacy-survey"]').count(),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: path.join(output,'legacy-diagnostic-390.png'), fullPage: true });
  });
} finally {
  await fs.writeFile(path.join(output,'results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
