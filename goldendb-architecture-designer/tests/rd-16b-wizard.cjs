'use strict';
const assert=require('node:assert/strict');
const api=require('../planning-wizard');
const intake=require('../business-intake');
const ready={...api.empty(),scene:'bankPeripheral',topology:'local2az',dataTb:3,growthPercent:20,qps:30000,tps:1200};
const assess=change=>api.assess({...ready,...change});
const bytes=value=>new TextEncoder().encode(value);
let n=0;
function check(name,run){run();n++;console.log('PASS '+name);}
check('public guide distinguishes high volume from a project comparison',()=>{
  assert.equal(assess().key,'distributed');
  assert.ok(Math.abs(assess().observed.volume-5.184)<1e-10);
  const sample=assess({policy:'comparison'});
  assert.equal(sample.key,'compare');
  assert.equal(sample.policy.source,null);
  assert.equal(sample.productionApproved,false);
});
check('project boundaries at capacity 4/16 TB, QPS 50000/80000 and TPS 2000',()=>{
  for(const [dataTb,qps,tps,expected] of [[3.9,50000,2000,'centralized'],[4,50000,2000,'compare'],
    [16,50000,2000,'compare'],[16.01,50000,2000,'distributed'],[3,50001,2000,'compare'],
    [3,80000,2000,'compare'],[3,80001,2000,'distributed'],[3,50000,2001,'distributed']]){
    assert.equal(assess({years:0,policy:'project',policyRef:'Project approval A-1',dataTb,qps,tps}).key,expected);
  }
  assert.equal(assess({policy:'project'}).valid,false);
});
check('unknown and zero remain distinct and throughput is independent',()=>{
  const result=assess({dataTb:0,growthPercent:null,years:0,qps:0,tps:0,policy:'comparison'});
  assert.deepEqual(result.observed,{volume:0,qps:0,tps:0});
  assert.equal(result.key,'unknown');
  assert.deepEqual(result.candidates,[]);
  assert.match(result.conclusion,/全零/);
  assert.equal(assess({tps:null,dataTb:.1,years:0}).key,'unknown');
  assert.equal(assess({tps:null,dataTb:.1,years:0,qps:60000}).key,'distributed');
  assert.equal(assess({qps:99999,tps:9999,onlineBasis:'unknown',dataTb:.1}).key,'unknown');
  assert.equal(assess({dataTb:1e8,growthPercent:1000,years:100}).valid,false);
});
check('PostgreSQL and topology do not select a supported product',()=>{
  const result=assess({dataTb:.1,years:0,qps:3000,tps:100,topology:'twoSiteFourDcDrsp',compatibility:'postgresql'});
  assert.deepEqual(result.candidates.map(c=>c.id),['v6-centralized','lite-v7']);
  assert.match(result.pending.find(x=>x.field==='compatibility').message,/协议、驱动/);
  assert.equal(result.canDeploy,false);
  assert.equal(assess({topology:'local1az'}).pending.some(row=>row.field==='topology'),true);
});
check('planned capacity is kept once, RAID and invalid numbers reported by field',()=>{
  assert.equal(assess({dataTb:4.5,capacityBasis:'planned',growthPercent:null}).observed.volume,4.5);
  assert.deepEqual(assess({dataTb:-1,host:'custom',raid:'raid10',diskCount:5,capacityBasis:'planned'}).issues
    .map(x=>x.field),['dataTb','diskCount','growthPercent']);
});
check('draft is re-evaluated, rejects duplicate keys, saved decisions and lossy numeric tokens',()=>{
  const result=assess({dataTb:1.5,policy:'comparison'});
  const saved=api.draft(result);
  assert.deepEqual(api.readDraft(bytes(JSON.stringify(saved))),result);
  assert.throws(()=>api.readDraft(bytes('{"schema":"'+api.SCHEMA+'","inputs":{},"inputs":{}}')),/重复键/);
  assert.throws(()=>api.readDraft(bytes('{"schema":"'+api.SCHEMA+'","inputs":{"dataTb":1.000000000000000001}}')),/精度/);
  const forged=api.readDraft(bytes(JSON.stringify({...saved,inputs:{...saved.inputs,canDeploy:true}})));
  assert.equal(forged.valid,false);
  assert.equal(api.draft(forged),null);
});
check('expert handoff keeps unknowns and, for unchanged imports, full survey data',()=>{
  const base=assess({qps:0,tps:null});
  const simple=api.handoff(base);
  assert.equal(intake.evaluate(JSON.stringify(simple)).valid,true);
  assert.equal(simple.tenants[0].shape,'unspecified');
  assert.equal(simple.tenants[0].online.qps,0);
  assert.equal(simple.tenants[0].online.tps,null);
  assert.equal(simple.tenants[0].online.dnLocalQps,null);
  assert.equal(simple.tenants[0].capacity.plannedTotal,null);
  const row=structuredClone(simple.tenants[0]);
  row.tenantId='0001';
  row.name='核心分析';
  row.capacity.basis='planned';
  row.capacity.table=null;
  row.capacity.plannedTotal=10;
  row.capacity.indexPercent=null;
  row.online.dnLocalTps=17;
  const imported=assess(api.fromIntake(row));
  assert.equal(imported.observed.volume,10);
  assert.equal(api.handoff(imported,row).tenants[0].online.dnLocalTps,17);
  assert.equal(api.handoff(assess({...api.fromIntake(row),qps:100}),row).tenants[0].online.dnLocalTps,null);
  assert.throws(()=>api.fromIntake({...row,capacity:{...row.capacity,unit:'TiB'}}),/TiB/);
});
check('six report scenarios reproduce independent three-year volumes and both rule sets',()=>{
  const examples=[
    ['bankCore',20,30,150000,6000,43.94,'distributed','distributed'],
    ['bankPeripheral',3,20,30000,1200,5.184,'distributed','compare'],
    ['governmentCore',6,20,60000,1800,10.368,'distributed','compare'],
    ['carrierCore',40,25,200000,8000,78.125,'distributed','distributed'],
    ['carrierPeripheral',1.5,20,20000,800,2.592,'distributed','centralized'],
    ['financePeripheral',.5,10,5000,200,.6655,'centralized','centralized']
  ];
  for(const [scene,dataTb,growthPercent,qps,tps,expectedTb,expectedGuide,expectedComparison] of examples){
    const common={scene,dataTb,growthPercent,qps,tps};
    const guide=assess(common);
    const comparison=assess({...common,policy:'comparison'});
    assert.ok(Math.abs(guide.observed.volume-expectedTb)<1e-9,scene);
    assert.deepEqual([guide.key,comparison.key],[expectedGuide,expectedComparison],scene);
    assert.equal(guide.observed.qps,qps,scene);
    assert.equal(guide.canDeploy,false,scene);
  }
});
assert.equal(n,8);

{
  const a=require('node:assert/strict'),wiz=require('../planning-wizard.js');
  const scenes=Object.keys(wiz.scenes).filter(x=>x!=='unknown');
  a.equal(scenes.length,8);
  const evidence=[];
  for(const [i,scene] of scenes.entries()){
    const data={scene,purpose:i%2?'expansion':'replacement',compatibility:i%2?'mysql':'oracle',
      topology:i%2?'local2az':'twoSiteThreeDc',capacityBasis:'current',dataTb:3,growthPercent:20+i,
      tps:1200,qps:30000,batch:'present',batchTransactions:0,batchSql:200,batchWindowSeconds:50,
      batchOverlap:'present',rpoSeconds:0,rtoSeconds:120,host:'custom',cores:64,memoryGb:256,
      diskCount:8,diskTb:3.84,raid:'raid10'};
    const r=wiz.assess(data);a.equal(r.valid,true);a.equal(r.profile.id,scene);
    a.deepEqual(r.profile.candidates,[],'industry alone may not infer available sites');
    const metro=wiz.assess({...data,failureScope:'site',siteInventory:'metro',topology:'local2az'});
    a.deepEqual(metro.profile.candidates,['local2az']);
    const remote=wiz.assess({...data,failureScope:'city',siteInventory:'remote',rpoSeconds:30,topology:'twoSiteThreeDc'});
    a.deepEqual(remote.profile.candidates,['twoSiteThreeDc']);
    const e=wiz.projectHandoff(r);
    const restored=wiz.readProjectHandoff(JSON.stringify(e));
    a.deepEqual(restored.result.data,r.data);
    a.deepEqual(restored.result.profile,r.profile);
    a.equal(restored.result.observed.volume,3*1.0*(1+(20+i)/100)**3);
    a.equal(restored.document.tenants[0].batch.transactionTotal,0);
    a.equal(restored.result.canDeploy,false);
    evidence.push({scene,volume:restored.result.observed.volume});
  }
  const original=require('../business-intake').template().tenants[0];
  original.capacity.basis='current';original.capacity.table=3;original.online.dnLocalQps=321;
  const r=wiz.assess({...wiz.fromIntake(original),growthPercent:20,topology:'local2az',rpoSeconds:0,rtoSeconds:60});
  const complete=wiz.projectHandoff(r,original);
  const hydrated=wiz.readProjectHandoff(JSON.stringify(complete));
  a.equal(hydrated.original.online.dnLocalQps,321);
  a.equal(hydrated.document.tenants[0].online.dnLocalQps,321);
  a.throws(()=>wiz.readProjectHandoff(JSON.stringify({...complete,canDeploy:true})),/交接文件/);
  a.throws(()=>wiz.readProjectHandoff(JSON.stringify(complete).replace('"rpoSeconds":0','"rpoSeconds":0,"rpoSeconds":1')),/重复键/);
  a.throws(()=>wiz.readProjectHandoff(JSON.stringify(complete).replace('"rpoSeconds":0','"rpoSeconds":0.0000000000000000000000000000000000000000000000000000000000000001')),/整数|精度/);
  a.throws(()=>wiz.readProjectHandoff(JSON.stringify({...complete,originalTenant:{...original,tenantId:'other'}})),/身份/);
  a.equal(wiz.deliveryStage({reportStatus:'未评估'}),'待现场验证');
  a.equal(wiz.deliveryStage({reportStatus:'未评估',redlines:1}),'阻断');
  a.equal(wiz.deliveryStage({reportStatus:'阻断',special:true}),'阻断');
  a.equal(wiz.deliveryStage({special:true}),'专项评审，仅供参考');
  a.equal(wiz.deliveryStage({rebuildGap:4,requiresRebuild:true}),'阻断');
  a.equal(wiz.assess({rpoSeconds:0,rtoSeconds:0}).valid,false);
  a.equal(wiz.assess({batch:'none',batchTransactions:1}).valid,false);
  console.log('PASS eight industry profiles, exact full handoff, provenance and blocking matrices',JSON.stringify(evidence));
}

(async()=>{
  const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
  const wizard=require('../planning-wizard.js'),intake=require('../business-intake.js'),strict=require('../strict-json-source.js');
  const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
  const index=read('index.html'),quick=read('wizard.html');
  const route=index.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  for(const [search,expected] of [['','./wizard.html'],['?view=expert',null],['?inputs=all',null]]){
    let next=null;vm.runInNewContext(route,{URLSearchParams,location:{search,replace:url=>next=url}});
    assert.equal(next,expected);
  }
  class Element{
    constructor(type=''){this.type=type;this.value='';this.hidden=false;this.children=[];this.style={};this.dataset={};this.validity={badInput:false};this.events={};}
    replaceChildren(...xs){this.children=xs;} append(...xs){this.children.push(...xs);}
    setAttribute(){} removeAttribute(){} toggleAttribute(){} addEventListener(k,fn){this.events[k]=fn;}
    get valueAsNumber(){return Number(this.value);}
    get textContent(){return (this.text??'')+this.children.map(x=>typeof x==='string'?x:x.textContent).join('');}
    set textContent(v){this.text=v;this.children=[];}
  }
  const rig=html=>{
    const nodes=new Map();
    for(const match of html.matchAll(/<([\w-]+)\b([^<>]*\bid="([^"]+)"[^<>]*)>/g)){
      const [,tag,attrs,id]=match;
      assert(!nodes.has(id),'duplicate static id '+id);
      nodes.set(id,new Element(tag==='input'?(attrs.match(/type="([^"]+)"/)?.[1]??'text'):tag));
    }
    return {nodes,document:{getElementById:id=>nodes.get(id),createElement:()=>new Element()}};
  };
  const sandbox={TextEncoder,TextDecoder,Uint8Array,Option:Element,GoldenDBPlanningWizard:wizard,
    GoldenDBBusinessIntake:intake,GoldenDBStrictJsonSource:strict,
    GoldenDBBusinessIntakeMapping:{},getBusinessMappingContext:()=>({tenants:[]})};
  // Keep these fixtures completely in memory; no browser launch or live project state.
  const page=rig(quick);
  vm.runInNewContext(read('planning-wizard-ui.js'),{...sandbox,document:page.document});
  const f=id=>page.nodes.get(id);
  assert.equal(f('capacityBasis').value,'planned');assert.equal(f('growthGroup').hidden,true);
  assert.match(f('capacityHint').textContent,/已含增长、索引和随副本日志/);
  const change=(id,value)=>{f(id).value=value;f('wizardInputs').events.input({target:{id}});};
  change('capacityBasis','unknown');assert.equal(f('growthGroup').hidden,true);
  assert.match(f('capacityHint').textContent,/先确认当前量或目标期量/);
  change('capacityBasis','current');assert.equal(f('growthGroup').hidden,false);
  assert.equal(f('capacityLabel').textContent,'当前业务数据总量（单实例／单租户，TB）');
  assert.match(f('capacityHint').textContent,/汇总全部分片.*所有业务表合计.*不含索引、日志.*不重复累计主备副本/);
  change('scene','carrierCore');change('dataTb','3');change('growthPercent','20');
  change('qps','30000');change('tps','1200');change('topology','twoSiteThreeDc');
  change('rpoSeconds','0');change('rtoSeconds','90');
  assert.equal(f('profileSection').hidden,false);
  assert.equal(f('volume').textContent,'5.184 TB');
  assert.match(f('capacityFormula').textContent,/当前业务数据总量/);
  assert.match(f('profileNotes').textContent,/热点分片/);
  assert.match(f('deploymentReferenceTitle').textContent,/V6 两地三中心/);
  assert.match(f('reviewStage').textContent,/初筛方向／待核验/);
  assert.match(f('deploymentReferenceText').textContent,/不生成可实施清单/);
  change('batch','present');assert.equal(f('batchDetails').hidden,false);
  change('batchTransactions','100');change('batch','none');assert.equal(f('batchDetails').hidden,true);assert.equal(f('batchTransactions').value,'');
  const expert=rig(index);
  vm.runInNewContext(read('business-intake-mapping-ui.js'),{...sandbox,document:expert.document});
  const input=expert.nodes.get('businessMappingFile'),box=expert.nodes.get('projectHandoffContext');
  const file=body=>({name:'review.json',size:body.length,arrayBuffer:async()=>new TextEncoder().encode(body).buffer});
  const project=wizard.projectHandoff(wizard.assess({scene:'governmentCore',topology:'local2az',dataTb:3,
    growthPercent:20,rpoSeconds:0,rtoSeconds:90,purpose:'replacement',compatibility:'oracle'}));
  input.files=[file(JSON.stringify(project))];
  await input.onchange();
  assert.equal(box.hidden,false);
  assert.match(box.textContent,/政务 · 核心/);assert.match(box.textContent,/RPO 0 秒 \/ RTO 90 秒/);
  assert.match(box.textContent,/"growthPercent": 20/);
  assert.equal(expert.nodes.get('previewBusinessMapping').disabled,false);
  expert.nodes.get('clearBusinessMapping').onclick();
  assert.equal(box.hidden,true);assert.equal(expert.nodes.get('previewBusinessMapping').disabled,true);
  input.files=[file(JSON.stringify({...project,canDeploy:true}))];
  await input.onchange();
  assert.equal(box.hidden,true);assert.equal(expert.nodes.get('previewBusinessMapping').disabled,true);
  console.log('PASS entry routing, wizard DOM events and expert handoff flow (in-memory fixture)');
})().catch(error=>{console.error(error);process.exitCode=1;});
