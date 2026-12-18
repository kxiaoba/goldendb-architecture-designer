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

// T09: even two identical strings can describe a build outside the chosen product family.
for(const [productId,build] of [['goldendb-v6','V7.1.4'],['goldendb-v6','6.1'],['goldendb-v6',''],
  ['goldendb-v6',' V6.1.4-P2'],['goldendb-v7','V7.1.4'],['goldendb-lite-v7','GoldenDB Lite V7.1.2'],['other','V6.1.4']]){
  const entry=record();
  Object.assign(entry.measurement,{productId,build});
  assert.equal(run([entry],[{...target,productId,build}]).rows[0].safeRate,null,productId+' '+build);
}
assert.equal(run([record()],[target,{...target,build:'V6.1.5'}]).rows[0].safeRate,null);
assert.equal(run([record()],[{...target,build:'V6.1.5'},target]).rows[0].safeRate,null);
const text=JSON.stringify({schema:'goldendb-physical-calibration-v1',records:[record()]});
const exactGiB=text.replace('"memory":32,"memoryUnit":"GB"','"memory":29.8023223876953125,"memoryUnit":"GiB"');
assert.deepEqual(api.evaluate(exactGiB,[target]).rows[0].safeRate,raw.rows[0].safeRate);
for(const [match,replacement,issue] of [
  ['"build":','"build":"V7.0.1","build":',/重复键/],
  ['"host":','"ho\\u0073t":null,"host":',/重复键/],
  ['"tps":600','"tps":9,"tps":600',/重复键/],
  ['"cores":8','"cores":8.00000000000000001',/精度/],
  ['"tps":600','"tps":9007199254740993',/精度/],
  ['"factor":0.7','"factor":1.00000000000000001',/精度/]
]){
  const bad=api.evaluate(text.replace(match,replacement),[target]);
  assert.equal(bad.status,'资料需修正');assert.equal(bad.rows.length,0);
  assert.match(bad.issues.join(' '),issue);
}
assert.deepEqual(api.evaluate(text.replace('"cores":8','"cores":8.000e0'),[target]).rows[0].safeRate,raw.rows[0].safeRate);
console.log('PASS T09 invalid product, build, duplicate keys, ambiguous targets and unsafe rounding');

// Use the planner's actual host and role projection for a one-site synthetic tenant.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const methods=['getPhysicalCalibrationTargets','getPlanRoleIdentityAudit','getPlanServers','getTenantKey',
 'getTenantResourcePoolKey','getDnReplicaAz','isDisasterSite','getSiteRole','distributeCount','parseCnTenant','parseDnPlacementRole',
 'getGtmRolePlacements','getAzNames','getRoleResourceDemand','getDnGroupDataTb','getServerAuditStatus'];
const source=methods.map(name=>{
  const start=app.indexOf('function '+name+'('),end=app.indexOf('\n}',start);
  assert(start>=0&&end>start,name);return app.slice(start,end+2);
}).join('\n');
const targetsFor=vm.runInNewContext(source+'\ngetPhysicalCalibrationTargets',{
  GoldenDBLeaderBalance:require('../leader-balance'),GoldenDBPhysicalCalibration:api,
  GoldenDBVersionCapabilities:require('../version-capabilities'),dnPrimaryLabels:{balanced:true}
});
const makePlan=()=>({
  product:{key:'v6-centralized',productId:target.productId,targetVersion:target.build},
  mode:'local1az',azCount:1,environment:'production',gtmBinding:{kind:'none',groupCount:0},gtmNodes:0,managementNodes:0,
  tenantPlans:[{name:'演示业务',tenantId:'T1',cnByAz:[1],shardCount:1,replicasPerShard:1,isDistributed:false,
    cnCores:8,cnMemoryGb:32,dnCores:8,dnMemoryGb:32,futureDataTb:1,plannedTxnTps:500,plannedDnQps:1200}],
  serverSizing:{serverPlan:['cn','dn'].map((kind,i)=>({
    id:'S'+i,azIndex:0,tenantPool:'shared',componentKeys:[kind],roles:[i?'T1-DN-G1-Master':'T1-CN1'],
    resourceAudit:{withinWatermark:true,cpuPercent:20,memoryPercent:25,diskPercent:10},
    spec:{...target.host,source:'customer',cores:64,memoryGb:256,sockets:2,systemDisk:'SYS-A',
      dataDiskCount:8,dataDiskTb:1.92,diskTb:15.36,network:'25G',storage:{mode:'legacy'}}
  }))}
});
const basePlan=makePlan(),aligned=targetsFor(basePlan);
assert.equal(aligned.length,2);
const sample=api.template(aligned[0]);
assert.equal(sample.schema,'goldendb-physical-calibration-v2');
assert(Object.values(sample.records[0].measurement.host).every(v=>v===null));
sample.records=aligned.map(t=>({targetId:t.id,binding:t.binding,
  measurement:{...record().measurement,component:t.component,host:{...t.host}}}));
const inspect=(input=sample,plan=basePlan)=>api.evaluate(JSON.stringify(input),targetsFor(plan));
const matches=inspect();
assert.equal(matches.rows.length,2);
for(const r of matches.rows){assert.deepEqual(r.safeRate,{tps:420,qps:1260});assert.match(r.detail,/8 × 1.92 TB/);}
const legacy={...sample,schema:'goldendb-physical-calibration-v1'};
assert(!inspect(legacy).rows.some(r=>r.safeRate));
for(const prop of ['sockets','cores','memoryGb','dataDiskCount','dataDiskTb']){
 const edited=structuredClone(sample);
 edited.records[0].measurement.host[prop]*=2;
 const result=inspect(edited);assert.equal(result.rows[0].safeRate,null,prop);assert(result.rows[1].safeRate);
 delete edited.records[0].measurement.host[prop];
 assert.equal(inspect(edited).rows[0].safeRate,null,prop);
}
for(const patch of [{sockets:4},{dataDiskCount:4,dataDiskTb:3.84},{systemDisk:'SYS-B'},
 {cores:96},{memoryGb:512},{cpuModel:'CPU-B'},{model:'R2'},{storage:{mode:'net',raid:'raid10'}},{network:'10G'}]){
  const plan=makePlan();Object.assign(plan.serverSizing.serverPlan[0].spec,patch);
  const r=inspect(sample,plan);
  assert.match(r.rows[0].detail,/已变化/);assert.equal(r.rows[0].safeRate,null);assert(r.rows[1].safeRate);
}
for(const change of [p=>p.product.key='v6-mixed',p=>p.product.targetVersion='V6.1.4-P3',
 p=>p.environment='poc',p=>p.mode='local2az',p=>p.tenantPlans[0].plannedTxnTps++,
 p=>p.tenantPlans[0].cnByAz=[2],p=>p.tenantPlans[0].shardCount++]) {
 const plan=makePlan();change(plan);assert(!inspect(sample,plan).rows.some(r=>r.safeRate));
}
for(const flag of ['diskDemandUnknown','controlResourceUnknown']){
 const plan=makePlan();plan.serverSizing.serverPlan[0].resourceAudit[flag]=true;
 const changed=targetsFor(plan);
 assert.equal(changed[0].budgetBlocked,true);
 assert(!inspect(sample,plan).rows[0].safeRate);
}
assert.deepEqual(basePlan,makePlan());
assert.equal(targetsFor({...basePlan,reverse:true}).length,0);
console.log('PASS T09 real CN/DN host binding, topology, product mode, budget and equal-total disk changes');

// Exercise the shared projection through both the page renderer and stored XLSX bytes.
const cells=new Map();
const field=id=>{
 if(!cells.has(id))cells.set(id,{value:'',replaceChildren(...children){this.children=children;}});
 return cells.get(id);
};
field('physicalCalibrationPanel').open=true;
const screen={TextEncoder,Blob,Uint8Array,DataView,$:field,getPhysicalCalibrationTargets:targetsFor,
 document:{createElement:()=>({})},Option:function(label,value){this.label=label;this.value=value;},excelStyles:{default:0}};
const fragment=(a,b)=>{const start=app.indexOf(a),end=app.indexOf(b,start);assert(start>=0&&end>start,a);return app.slice(start,end);};
vm.runInNewContext(fragment('function xmlTextError(', '\n}')+'\n}\n'+
 fragment('function getPhysicalCalibrationRows(','function bindPhysicalCalibrationEvents(')+
 fragment('function excelColumnName(','// A read-only delivery view:')+
 '\nfunction excelRows(data){return ['+fragment('...(!data.reverse ? [["CN / DN 物理机标定"','["部署方式"')+'];}',screen);
async function checkOutput(){
 const altered=structuredClone(sample);
 altered.records[0].measurement.host.dataDiskCount=4;
 const mixed=inspect(altered);
 const invalid=api.evaluate('{"schema":"a","schema":"b"}',aligned);
 const zip=require('../project-delivery-zip');
 for(const [report,expected] of [[matches,2],[mixed,1],[invalid,0],[undefined,0]]){
   const data={...basePlan,physicalCalibration:report};
   screen.updatePhysicalCalibrationView(data);
   const visible=field('physicalCalibrationRows').children.map(li=>li.textContent);
   const excel=screen.excelRows(data);
   assert.deepEqual([...visible],Array.from(excel.slice(1),row=>row.join(' · ')));
   const workbook=screen.createExcelWorkbook([{name:'标定核对',rows:excel}]);
   const files=zip.read(new Uint8Array(await workbook.arrayBuffer()),'workbook');
   const xml=new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
   assert.equal((xml.match(/420 TPS \/ 1260 QPS/g)||[]).length,expected);
   assert.equal((xml.match(/8 × 1.92 TB/g)||[]).length,expected);
   if(report===mixed){assert.match(xml,/整机规格未填或不一致/);assert.doesNotMatch(visible[0],/单实例初筛/);}
   if(report===invalid)assert.match(xml,/重复键/);
 }
 const reverse={...basePlan,reverse:true,physicalCalibration:matches};
 screen.updatePhysicalCalibrationView(reverse);
 assert(field('physicalCalibrationPanel').hidden);
 assert.equal(screen.excelRows(reverse).length,0);
 console.log('PASS T09 same calibration rows in page and XLSX, stale values cleared, reverse mode isolated');
}
checkOutput().catch(error=>{console.error(error);process.exitCode=1;});
