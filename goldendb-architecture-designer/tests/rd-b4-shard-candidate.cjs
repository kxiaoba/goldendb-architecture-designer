const assert=require('node:assert/strict');
const api=require('../shard-candidate-review.js');

const context={binding:'tenant-build',groups:2,distributed:true,plannedTb:4,limitTb:2};
const sample=()=>({
  ...api.template(context),groups:3,
  mapping:{key:'account_id',source:'Synthetic route replay'},
  dataByGroupTb:[1.8,1.2,1],
  table:{name:'ledger',rows:240000000,source:'Synthetic projection',rowsByGroup:[80000000,80000000,80000000],
    limit:{rows:100000000,source:'Synthetic project policy'},keys:{distinct:6,maxRows:40000000,source:'Synthetic key distribution'}}
});
const run=(sample,config=context)=>api.evaluate(JSON.stringify(sample),config);
const good=run(sample());
assert.equal(good.status,'容量和行数必要条件满足');
assert.deepEqual(good.maxData,{group:1,value:1.8});
assert.deepEqual(good.table.max,{group:1,value:80000000});
assert.equal(good.table.rowLowerBound,3);
assert.equal(good.capacityLowerBound,2);
assert.equal(good.canDeploy,false);

const hot=sample();
hot.dataByGroupTb=[2.5,1,.5];
hot.table.rowsByGroup=[120000000,60000000,60000000];
hot.table.keys.maxRows=110000000;
const hotResult=run(hot);
assert.equal(hotResult.status,'候选存在缺口');
assert.match(hotResult.detail,/最大容量 G1 = 2.5 \/ 2 TB/);
assert.match(hotResult.detail,/单个键 110000000 行.*仅加 Group 无法解决/);
assert.equal(hotResult.table.rowLowerBound,3);
const below=sample();
below.groups=2;below.dataByGroupTb=[2,2];below.table.rowsByGroup=[120000000,120000000];
assert.match(run(below).detail,/均摊仍至少需要 3 Group/);
const dataBelow={...api.template(context),groups:1};
assert.match(run(dataBelow).detail,/单份总量至少需要 2 Group/);
assert.match(run(dataBelow).detail,/仅一个 Group/);
assert.match(run(sample(),{...context,distributed:false}).detail,/集中式单 Group/);

for(const [change,pattern] of [
  [s=>s.dataByGroupTb=[2,2,2],/单份容量/],
  [s=>s.dataByGroupTb=[4,-1,1],/单份容量/],
  [s=>s.dataByGroupTb=[4,0],/Group 数/],
  [s=>s.table.rowsByGroup=[0,1,2],/合计/],
  [s=>s.table.rowsByGroup=[0,100000000.1,139999999.9],/合计/],
  [s=>s.table.keys.maxRows=120000000,/不可拆单键/],
  [s=>s.table.keys.distinct=1,/必须与总行数相容/],
  [s=>s.table.keys={distinct:2,maxRows:120000000,source:'source'},/不可拆单键或不同键数/],
  [s=>s.table.limit.source='',/评审出处/],
  [s=>s.mapping.source='',/路由或模拟出处/],
  [s=>s.approved=true,/当前模板/]
]){
  const s=sample();change(s);
  const result=run(s);
  assert.equal(result.status,'资料需修正');
  assert.match(result.detail,pattern);
  assert.equal(result.maxData,undefined);
}

const impossible=sample();
Object.assign(impossible.table,{rows:20,rowsByGroup:[7,7,6],keys:{distinct:5,maxRows:4,source:'Synthetic census'}});
assert.match(run(impossible).detail,/不同键数矛盾/); // Three groups each need at least two keys.
const twoKeys=sample();
Object.assign(twoKeys.table,{rows:20,rowsByGroup:[10,10,0],keys:{distinct:2,maxRows:10,source:'Synthetic census'}});
assert.match(run(twoKeys).detail,/最多占用 2 个 Group/);
const large=sample();
large.table={name:'large',rows:Number.MAX_SAFE_INTEGER,source:'Synthetic boundary',
  limit:{rows:4503599627370495,source:'Synthetic threshold'}};
assert.equal(run(large).table.rowLowerBound,3);
const noPolicy=sample();
noPolicy.table.limit=null;
assert.equal(run(noPolicy).status,'候选待补资料');
assert.equal(run(noPolicy).table.rowLowerBound,null);
assert.match(run(noPolicy).detail,/未采用项目大表行数水位/);
const noMap=sample();
noMap.mapping=null;
assert.equal(run(noMap).maxData,null);
assert.equal(run(noMap).table.max,null);
assert.equal(run(noMap).status,'候选待补资料');
assert.equal(run(sample(),{...context,binding:'new'}).status,'待重新映射');
assert.equal(api.evaluate('',context).status,'未评估');
assert.equal(api.evaluate('{bad',context).status,'资料需修正');
assert.equal(api.evaluate('数'.repeat(23000),context).status,'资料需修正');
console.log('RD-B4 capacity, row conservation and key lower-bound checks passed');
