const assert=require('node:assert/strict');
const api=require('../physical-calibration.js');

const target={id:'T1',binding:'current-binding',label:'租户1 CN',component:'online-cn',
  productId:'goldendb-v6',build:'V6.1.4-P2',cores:8,memory:32,hostDeclared:true,
  host:{model:'Test-R1',cpuModel:'CPU-A',arch:'x86_64',os:'kylin'}};
const record=()=>({
  targetId:'T1',binding:'current-binding',
  measurement:{
    productId:'goldendb-v6',build:'V6.1.4-P2',carrier:'physical',
    host:{...target.host},cores:8,cpuUnit:'physicalCores',memory:32,memoryUnit:'GB',
    component:'online-cn',scope:'single-instance',scenario:'normal',
    sqlModelId:'CN-SQL-A',dataValue:2,dataUnit:'TB',concurrency:100,durationSeconds:600,
    rate:{tps:600,qps:1800,basis:'raw',factor:.7},source:'Synthetic report p.7'
  }
});
const run=(records,targets=[target])=>api.evaluate(JSON.stringify({schema:'goldendb-physical-calibration-v1',records}),targets);
const raw=run([record()]);
assert.deepEqual(raw.rows[0].safeRate,{tps:420,qps:1260});
assert.equal(raw.canDeploy,false);
const safe=record();
safe.measurement.rate={tps:600,qps:1800,basis:'safe',factor:null};
assert.deepEqual(run([safe]).rows[0].safeRate,{tps:600,qps:1800});
const equivalent=record();
equivalent.measurement.memory=29.8023223876953125;
equivalent.measurement.memoryUnit='GiB';
assert.deepEqual(run([equivalent]).rows[0].safeRate,{tps:420,qps:1260});

for(const [modify,expected] of [
  [r=>r.measurement.rate.factor=.7,'已含水位'],
  [r=>r.measurement.carrier='container','容器'],
  [r=>r.measurement.cpuUnit='vCPU','物理核'],
  [r=>r.measurement.build='6.1.4-P2','完整构建'],
  [r=>r.measurement.host.cpuModel='CPU-B','CPU 型号'],
  [r=>r.measurement.memoryUnit='GiB','内存字节'],
  [r=>r.measurement.cores=16,'物理核或内存'],
  [r=>r.measurement.rate.qps=null,'独立吞吐'],
  [r=>r.measurement.source='','报告出处'],
  [r=>r.measurement.component='batch-cn','同角色'],
  [r=>r.measurement.scenario='host-loss','正常场景'],
  [r=>r.measurement.scope='whole-design','单实例'],
  [r=>r.binding='old','已变化'],
  [r=>r.targetId='absent','不存在'],
  [r=>r.measurement.verified=true,'未支持字段']
]){
  const r=structuredClone(safe);
  modify(r);
  const x=run([r]).rows[0];
  assert.equal(x.safeRate,null);
  assert(x.detail.includes(expected),x.detail);
}
assert.equal(run([record(),record()]).rows.filter(r=>r.safeRate).length,0);
assert.equal(run([record()],[{...target,hostDeclared:false}]).rows[0].safeRate,null);
assert.equal(run([record()],[{...target,sqlModelId:'expected-id'}]).rows[0].safeRate,null);
assert.equal(api.evaluate(JSON.stringify(api.template(target)),[target]).rows[0].safeRate,null);
assert.equal(api.evaluate('',[target]).status,'未评估');
assert.equal(api.evaluate(null,[target]).status,'资料需修正');
assert.equal(run([record()],[{...target,budgetBlocked:true}]).rows[0].safeRate,null);
assert.equal(api.evaluate('{',[target]).status,'资料需修正');
assert.equal(api.evaluate('测'.repeat(50000),[target]).status,'资料需修正');
console.log('RD-B3 calibration contract checks passed');
