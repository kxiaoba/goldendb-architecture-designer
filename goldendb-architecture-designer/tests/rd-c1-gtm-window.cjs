const assert=require('node:assert/strict');
const api=require('../gtm-window-ledger.js');

const group={id:'GTM-SYS',binding:'group-binding',complete:true,tenants:['TID1','TID2'],
  instances:['["H1","GTM-SYS1"]','["H2","GTM-SYS2"]','["H3","GTM-SYS3"]'],
  streams:[{tenantId:'TID1',workload:'online'},{tenantId:'TID2',workload:'online'},{tenantId:'TID2',workload:'batch'}]};
const sample=()=>{
  const input=api.template(group);
  Object.assign(input,{operationModelId:'MIX-1',operations:[
    {id:'allocate',definition:'成功分配调用，重试每次计一次'},{id:'release',definition:'成功释放调用，和分配事件分开'}]});
  Object.assign(input.run,{id:'RUN-1',start:'2026-11-11T01:00:00.000Z',seconds:60,
    serviceInstanceId:group.instances[0],serviceRole:'primary',roleSource:'Synthetic current role capture',roleStable:true});
  const numbers=[[[10,2],[2,1]],[[1,12],[1,3]],[[0,5],[0,2]]];
  input.streams.forEach((s,i)=>Object.assign(s,{source:'Synthetic stream '+i,
    values:[{operationId:'allocate',rates:numbers[i][0]},{operationId:'release',rates:numbers[i][1]}]}));
  input.background={state:'recorded',source:'Synthetic maintenance stream',
    values:[{operationId:'allocate',rates:[1,0]},{operationId:'release',rates:[0,1]}]};
  return input;
};
const run=(input,current=group)=>api.evaluate(JSON.stringify(input),current);
const r=run(sample());
assert.equal(r.status,'同窗账本齐备，能力未评估');
assert.equal(r.totals.rate,26);
assert.equal(r.totals.at,'2026-11-11T01:01:00.000Z');
assert.deepEqual(r.totals.byOperation.map(v=>[v.id,v.rate]),[['allocate',19],['release',7]]);
assert.equal(r.canDeploy,false);
assert.equal(r.capacityAssessed,false);
assert.equal(run(sample(),{...group,instances:[...group.instances,'["H4","GTM-SYS4"]']}).totals,null);
assert.equal(run(sample(),{...group,binding:'changed'}).status,'待重新绑定');
assert.equal(run(sample(),{...group,complete:false}).status,'组落位未完整');

for(const [change,pattern] of [
  [m=>m.unit='db-tps',/逻辑 GTM 操作/],
  [m=>m.basis='current',/目标期/],
  [m=>m.streams.pop(),/全部绑定租户/],
  [m=>m.streams[1].tenantId='TID3',/其他组/],
  [m=>m.streams[2]=m.streams[1],/重复/],
  [m=>m.streams[1].source=null,/同次采集出处/],
  [m=>m.streams[2].values.pop(),/全部操作种类/],
  [m=>m.streams[0].values[0].rates=[10],/同一时间桶等长/],
  [m=>m.streams[0].values[0].rates=[-1,2],/非负/],
  [m=>m.streams[0].values[0].rates=[null,2],/缺测不能填零/],
  [m=>m.background={state:'unknown',source:null,values:null},/未知流默认为零/],
  [m=>m.background.values[0].rates=[1],/同一时间桶/],
  [m=>m.run.serviceInstanceId='outside',/组内唯一实例/],
  [m=>m.run.serviceRole='promoted-primary',/主服务角色/],
  [m=>m.run.roleSource=null,/确认出处/],
  [m=>m.run.roleStable=false,/角色稳定/],
  [m=>m.run.start='2026-11-11T09:00:00+08:00',/统一 UTC/],
  [m=>m.run.seconds=0,/桶宽/],
  [m=>m.operations[1].id='allocate',/互不重叠/]
]){
  const input=sample();change(input);
  const x=run(input);
  assert.equal(x.totals,null);
  assert.equal(x.rows.length,0);
  assert.match(x.detail,pattern);
}
const differentPeaks=sample();
differentPeaks.streams[0].values[1].rates=[29,1];
const different=run(differentPeaks);
assert.deepEqual(different.totals.byOperation.map(op=>op.rate),[19,30]);
assert.equal(different.totals.rate,42); // Sum at each time, not sum of independent operation maxima.
assert.equal(different.totals.at,'2026-11-11T01:00:00.000Z');
const none=sample();
none.background={state:'none',source:'Synthetic excludes no logical background calls',values:null};
assert.equal(run(none).totals.rate,25);
const decimal=sample();
decimal.operations=[{id:'a',definition:'Synthetic exact decimal events'}];
decimal.streams.forEach((s,i)=>s.values=[{operationId:'a',rates:[i===0?.1:i===1?.2:0]}]);
decimal.background={state:'none',source:'Synthetic scope',values:null};
assert.equal(run(decimal).totals.rate,.3);
const zero=sample();
zero.streams.forEach(s=>s.values.forEach(op=>op.rates=[0,0]));
zero.background={state:'none',source:'Synthetic scope',values:null};
assert.equal(run(zero).status,'零操作量声明待核验');
assert.equal(api.evaluate('{',group).status,'资料需修正');
assert.equal(api.evaluate('测'.repeat(90000),group).status,'资料需修正');
console.log('RD-C1 GTM membership, event units and exact same-window aggregation checks passed');
