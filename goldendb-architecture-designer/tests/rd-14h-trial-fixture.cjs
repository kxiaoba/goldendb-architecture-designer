require('../fixed-planner.js');
const {makeExample}=require('./incremental-fixture.cjs');

function complete(p=makeExample(globalThis.GoldenDBFixed)){
  for(const snapshot of [p.baseline,p.candidate]){
    snapshot.source={kind:'synthetic',reference:'合成设备和负载声明',databaseVersion:'TEST-BUILD-001'};
    snapshot.hosts.forEach(h=>h.usableResources={cpuCores:8,memoryGb:16,dataTb:2});
    snapshot.instances.forEach(i=>i.resourceDemand={cpuCores:2,memoryGb:4,dataTb:i.component==='DN'?0.5:0});
  }
  p.baselineIdentityMap=Object.fromEntries(Object.keys(p.additions).map(k=>[k,
    p.baseline[k].map(x=>({id:x.id,externalId:'SYN/'+k+'/'+x.id}))]));
  return p;
}
module.exports={complete};
