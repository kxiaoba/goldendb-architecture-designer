const assert = require('node:assert/strict');
const {assessBuild,resolvePlanningProduct} = require('../version-capabilities.js');
const {productVersionIssues} = require('../capacity-profiles.js');

const v6 = 'goldendb-v6';
const exact = ['6.1.4','V6.1.02','6.2-P1','6.2.1.P3P4','6.1.2+Build.01','6.1.2.3.4.5','GoldenDB V6.1.03'];
for (const build of exact) {
  assert.equal(assessBuild(v6,build).targetVersion,build);
  assert.equal(resolvePlanningProduct('v6-distributed',build).targetVersion,build);
  assert.deepEqual(productVersionIssues(v6,build),[]);
}
for (const raw of ['614','61205P3P4','project-build','6.1.2.3.4.5.6']) {
  assert.deepEqual(assessBuild(v6,raw),{raw,status:'opaque'});
  assert.equal(resolvePlanningProduct('v6-distributed',raw).field,'planningBuild');
  assert.equal(productVersionIssues(v6,raw)[0].severity,'unknown');
}
for (const raw of ['6','V6','6.2','GoldenDB V6.2']) {
  assert.equal(assessBuild(v6,raw).status,'incomplete');
  assert.equal(productVersionIssues(v6,raw)[0].code,'profile-version-format');
}
for (const raw of ['7.1.3','V5.2.1','GoldenDB Lite V6.1.4','goldendb lite V7.2.1']) {
  assert.equal(assessBuild(v6,raw).status,'conflict');
  assert.equal(productVersionIssues(v6,raw)[0].code,'profile-product-version');
}
assert.equal(assessBuild('goldendb-v7','GoldenDB Lite V7.2.1').status,'conflict');
assert.equal(assessBuild('goldendb-lite-v7','GoldenDB Lite V7.2.1').status,'exact');
for (const raw of ['GoldenDB V7.2.1','goldendb   v7.2.1','GoldenDB 7.2.1-P3']) {
  assert.equal(assessBuild('goldendb-lite-v7',raw).status,'conflict');
  assert.equal(assessBuild('goldendb-v7',raw).targetVersion,raw);
}
assert.equal(assessBuild('goldendb-lite-v7','V7.2.1').targetVersion,'V7.2.1');
assert.equal(assessBuild('goldendb-lite-v7','L712',[{alias:'L712',productId:'goldendb-lite-v7',
  targetVersion:'GoldenDB V7.1.2',source:'synthetic release'}]).status,'alias-conflict');
assert.equal(assessBuild({toString:null},'6.1.4').status,'unknown-product');
assert.equal(assessBuild(v6,null).status,'missing');
assert.equal(assessBuild(v6,614).status,'invalid');
assert.equal(assessBuild(v6,'6.1.4\n').status,'invalid');
const max = '6.1.4-'+'a'.repeat(90);
assert.equal(max.length,96);
assert.equal(assessBuild(v6,max).status,'exact');
assert.equal(assessBuild(v6,max+'a').status,'invalid');
assert.equal(assessBuild(v6,' 6.1.4 ').raw,' 6.1.4 ');
assert.equal(resolvePlanningProduct('v6-distributed',' 6.1.4 ').targetVersion,'6.1.4');
assert.equal(productVersionIssues(v6,' 6.1.4 ')[0].severity,'error');

const entry = {alias:'614',productId:v6,targetVersion:'6.1.4-P2',source:'synthetic project manifest'};
assert.deepEqual(assessBuild(v6,' 614 ',[entry]),{
  raw:' 614 ',status:'alias',targetVersion:'6.1.4-P2',source:'synthetic project manifest'
});
assert.equal(assessBuild(v6,'6.1.4',[entry]).targetVersion,'6.1.4');
assert.equal(assessBuild('goldendb-v7','614',[entry]).status,'opaque');
assert.equal(assessBuild(v6,'614',[entry,entry]).status,'alias-conflict');
for (const invalid of [{source:''},{targetVersion:'7.1.4'},{targetVersion:'6.1'},{targetVersion:'614'},{targetVersion:' 6.1.4'}]) {
  assert.equal(assessBuild(v6,'614',[{...entry,...invalid}]).status,'alias-conflict');
}
assert.equal(assessBuild(v6,'7.1.4',[{...entry,alias:'7.1.4'}]).status,'conflict');
assert.equal(productVersionIssues(v6,'614')[0].code,'profile-version-format');
console.log('RD-B2 version and alias contract checks passed');
