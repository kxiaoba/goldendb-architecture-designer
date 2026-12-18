const assert=require('node:assert/strict');
const {assessPlanningDeployment}=require('../version-capabilities.js');
const {evaluate}=require('../production-contract.js');

const input={key:'v6-distributed',rawBuild:'6.1.4-P2',carrier:'physical',topology:'twoSiteThreeDc'};
const assess=patch=>assessPlanningDeployment({...input,...patch});
for (const key of ['v6-distributed','v6-centralized','v6-mixed']) {
  for(const topology of ['local1az','local2az','twoSiteThreeDc','threeSiteFiveDc']){
    const row=assess({key,topology});
    assert.equal(row.canPlan,true);
    assert.equal(row.status,'诊断草稿');
    assert.equal(row.canDeploy,false);
    assert(row.rows.some(r=>r[0]==='构建与支持证据'&&r[1]==='完整构建已填写'));
  }
}
assert.match(assess({key:'v6-centralized'}).rows[0][2],/保留 CN.*无 GTM/);
const lite=assess({key:'lite-v7',rawBuild:'GoldenDB Lite V7.1.2'});
assert.equal(lite.canPlan,false);
assert.match(lite.rows[0][2],/直连 DN，无 CN\/GTM/);
assert.match(lite.issue,/没有 CN\/GTM/);
assert.match(lite.sources[0].label,/Lite V7/);
const v7=assess({key:'v7-distributed',rawBuild:'7.1.2'});
assert.equal(v7.canPlan,false);
assert.match(v7.issue,/不能套用 V6/);
assert.match(v7.rows[1][2],/待核对/);
assert.equal(assess({rawBuild:'614'}).status,'待补输入');
assert.equal(assess({rawBuild:'6.2'}).field,'planningBuild');
assert.equal(assess({rawBuild:'7.1.2'}).rows.at(-1)[1],'产品与版本冲突');
for(const [key,rawBuild] of [['lite-v7','GoldenDB V7.1.2'],['v7-distributed','GoldenDB Lite V7.1.2']]){
  const row=assess({key,rawBuild});
  assert.equal(row.field,'planningBuild');assert.equal(row.canPlan,false);
  assert.equal(row.rows.at(-1)[1],'产品与版本冲突');
  assert(row.rows.some(([category,status])=>category==='操作系统适配'&&status==='公开清单（产品族）'));
  assert(row.sources.some(source=>source.url.includes('opencloudos.org')));
}
const container=assess({carrier:'container'});
assert.equal(container.field,'planningCarrier');
assert.equal(container.canPlan,false);
assert.match(container.rows[1][2],/V6 白皮书描述容器化/);
assert.match(assess({key:'lite-v7',rawBuild:'7.1.2',carrier:'container'}).rows[1][2],/未核验/);
assert.equal(assess({carrier:'unknown'}).status,'待补输入');
const four=assess({topology:'twoSiteFourDc'});
const drsp=assess({topology:'twoSiteFourDcDrsp'});
assert.equal(four.canPlan,false);
assert.equal(drsp.canPlan,false);
assert.equal(four.field,'topology');
assert.match(four.rows[2][2],/单集群跨四个 AZ/);
assert.match(drsp.rows[2][2],/独立灾备集群.*接管路由、回切与实测 RPO\/RTO/);
assert.equal(drsp.sources.length,2);
assert.equal(four.sources.length,1);
assert.equal(assess({topology:'unrecognized'}).field,'topology');

const context={entry:'business',hostIds:['H1'],hostZones:[{id:'H1',zone:'0'}],structuralStatus:'passed',
  snapshot:{product:{key:'v6-distributed',productId:'goldendb-v6',targetVersion:'6.1.4-P2'},mode:'twoSiteThreeDc'}};
const check=patch=>evaluate(null,{...context,snapshot:{...context.snapshot,...patch}},'2026-11-11T00:00:00.000Z');
assert(!check({}).issues.some(i=>i.code==='planning-deployment-matrix'));
assert(check({mode:'twoSiteFourDcDrsp'}).issues.some(i=>i.code==='planning-deployment-matrix'));
assert(check({product:{key:'lite-v7',productId:'goldendb-lite-v7',targetVersion:'7.1.2'}}).issues.some(i=>i.code==='planning-deployment-matrix'));
assert(check({product:{...context.snapshot.product,productId:'goldendb-v7'}}).issues.some(i=>i.code==='planning-deployment-matrix'));
assert.equal(check({}).canDeploy,false);
console.log('RD-B6 product, build, carrier, topology and snapshot checks passed');
