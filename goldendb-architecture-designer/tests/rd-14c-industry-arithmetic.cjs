const assert=require('node:assert/strict');
const fixture=require('./fixtures/rd-14c-industry.json');
const sum=values=>values.reduce((a,b)=>a+b,0);
const checks=[];
function check(name,run){run();checks.push(name);}

for(const scenario of fixture.scenarios){
  check(scenario.id+' conditional layer arithmetic',()=>{
    const physical=fixture[scenario.basis];
    const shards=scenario.tenants.map(t=>t.kind==='centralized'?1:Math.max(2,
      Math.ceil(t.dataTb/physical.groupTb),Math.ceil((t.tps+(t.overlapExample?.tps??0))/physical.dnTps),
      Math.ceil((t.qps+(t.overlapExample?.qps??0))/physical.dnQps)));
    const cn=scenario.tenants.map(t=>Math.max(2,Math.ceil(t.tps/physical.cnTps),Math.ceil(t.qps/physical.cnQps)));
    const copies=sum(scenario.siteCopies);
    const dn=shards.map(n=>copies*n);
    const cnTotal=2*sum(cn)+(scenario.remoteCnOverride??0)*cn.length;
    const dnTotal=sum(dn);
    const gtm=scenario.tenants.filter(t=>t.kind==='distributed').length*copies;
    const hostFormula=scenario.controlHosts?cnTotal+dnTotal+sum(scenario.controlHosts):null;
    assert.deepEqual({shards,cn,dn,cnTotal,dnTotal,gtm,hostFormula},scenario.expected);
    assert(scenario.gap.length>0);
  });
}
check('T01 project override is distinct from the 50 percent site factor',()=>{
  assert.equal(2*(3+2+2)+(2+1+1),18);
  assert.equal(2*(3+2+2)+(2+2+2),20);
});
check('T02 concentrated 0.8 and 0.9 TB fail the 0.5 TB reference independently of TPS',()=>{
  const tenants=fixture.scenarios[1].tenants;
  assert.deepEqual(tenants.filter(t=>t.kind==='centralized'&&t.dataTb>.5).map(t=>t.id),['risk','statistics']);
});
check('T04 reported batch additions reconstruct totals only under assumptions',()=>{
  const telecom=fixture.scenarios[3];
  assert.deepEqual(telecom.reportedBatchCandidates.map(n=>130+n),[132,138]);
  assert.equal(Math.ceil((20000+15000)/4000),9);
  assert.equal(Math.ceil((300000+200000)/40000),13);
});
check('T05 resource dimensions take max and either can dominate',()=>{
  const cn=(t,q)=>Math.max(2,Math.ceil(t/6000),Math.ceil(q/60000));
  const dn=(t,q)=>Math.max(2,Math.ceil(t/4000),Math.ceil(q/40000));
  assert.deepEqual([cn(24000,240000),dn(24000,240000)],[4,6]);
  assert.deepEqual([cn(24000,60000),cn(6000,240000)],[4,4]);
  assert.deepEqual([dn(24000,40000),dn(4000,240000)],[6,6]);
});
check('T06 RAID10 9.408 TB and counts for different denominators',()=>{
  // All quantities here are integer milli-TB. The reference model uses decimal TB.
  const net=1920*14/2*7/10;
  assert.equal(net,9408);
  assert.equal(Math.ceil(42000/net),5);
  assert.equal(Math.ceil(42000/2000),21);
});
check('T08 100000 QPS on six groups only fits the 16C container tier',()=>{
  assert(6*10000<100000&&6*20000>=100000);
  assert.equal(Math.ceil(100000/10000),10);
});
check('gather sensitivity uses decimal megabytes and does not include CPU, concurrency or a real job claim',()=>{
  const bytes=72_000_000*500;
  const seconds=4*3600;
  assert.deepEqual([5,20,80].map(rate=>Math.ceil(bytes/(seconds*rate*1_000_000))),[1,1,1]);
  assert.deepEqual([5,20,80].map(rate=>Math.max(2,Math.ceil(bytes/(seconds*rate*1_000_000)))),[2,2,2]);
  // Separate synthetic 57600 CPU-seconds over two hours, with 8C and utilization 0.5.
  assert.equal(Math.ceil(57600/(7200*8*.5)),2);
});
console.log(JSON.stringify({passed:checks.length,checks}));
