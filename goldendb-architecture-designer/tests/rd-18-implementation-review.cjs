'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const api=require('../project-release-review.js');
const now='2026-11-30T14:00:00Z';
const bytes=value=>new TextEncoder().encode(value);
const sha=v=>createHash('sha256').update(v).digest('hex');
function criteria(mode,scope){
 if(!['local2az','twoSiteThreeDc'].includes(mode))return null;
 const value=api.criteriaTemplate(mode,scope);
 Object.assign(value,{changeId:'TEST-2026',approvalRecord:'APPROVAL-2026-01',
  approvalSha256:sha(bytes('Synthetic test-only original: recovery-targets')),requireSameCenterDnRebuild:true});
 for(const row of value.targets){row.rpoTargetSeconds=0;row.rtoTargetSeconds=120;}
 return value;
}
const fixture=(mode='local2az',scope='new')=>({scope,criteria:criteria(mode,scope),
 context:{entry:'business',structuralStatus:'passed',snapshot:{environment:'production',mode,product:{productId:'goldendb-v6',targetVersion:'6.2.1-test'},reserved:0.35},
 hostZones:[{id:'A1',zone:'0'},{id:'B1',zone:'1'}],components:[{id:'dn/1',zone:'0',hostId:'A1'},{id:'dn/2',zone:'1',hostId:'B1'}]},
 hosts:[{id:'A1',spec:{cores:64}},{id:'B1',spec:{cores:64}}],material:{testOnly:true},
 production:{status:'待独立核验',materialsComplete:true},redlines:0,rebuild:{gaps:0,unknown:0}
});
function fill(frozen){
 const input=api.template(frozen),files=[];
 for(const row of input.records){
  const data=bytes('Synthetic test-only original: '+row.id);
  Object.assign(row,{fileName:row.id+'.txt',sha256:sha(data),owner:'负责人',source:'TEST 原始材料',
    observedAt:'2026-11-29T10:00:00Z',validUntil:'2026-12-15T00:00:00Z'});
  files.push({name:row.fileName,bytes:data});
 }
 for(const row of input.measurements)Object.assign(row,{rpoObservedSeconds:0,
  rtoObservedSeconds:120,businessVerified:true,transactionsReconciled:true});
 return {input,files};
}
(async()=>{
 const f=await api.freeze(fixture()),second=await api.freeze(fixture());
 assert.equal(f.sha256,second.sha256);
 assert.equal(f.canDeploy,false);
 const {input,files}=fill(f);
 assert(!input.measurements.some(m=>m.id.startsWith('remote')));
 assert.equal(input.measurements.length,5);
 const report=await api.review(f,api.read(bytes(JSON.stringify(input))),files,now);
 assert.equal(report.status,'资料齐备，待独立签审');
 assert.equal(report.canDeploy,false);
 assert.equal(report.authenticated,false);
 assert.equal(report.records.length,10);
 assert.equal(report.records[0].sha256,input.records[0].sha256);
 assert.equal(report.checkedAt,now);
 const check=async (modify,expected)=>{
  const data=structuredClone(input),orig=structuredClone(files);
  modify(data,orig);
  const r=await api.review(f,data,orig,now);assert.equal(r.status,expected,JSON.stringify(r.issues));assert.equal(r.canDeploy,false);
 };
 await check((d,fs)=>fs.pop(),'待补材料');
 await check((d,fs)=>fs[0].bytes=bytes('changed'),'阻断');
 await check(d=>d.records[0].validUntil=now,'阻断');
 await check(d=>d.records[0].observedAt='2026-12-01T00:00:00Z','阻断');
 await check(d=>d.measurements[0].rpoObservedSeconds=1,'阻断');
 await check(d=>d.measurements[0].transactionsReconciled=false,'阻断');
 await check(d=>d.records.push(d.records[0]),'阻断');
 await check((d,fs)=>fs.push(fs[0]),'阻断');
 await check(d=>d.approved=true,'阻断');
 await check(d=>d.requireSameCenterDnRebuild=false,'阻断');
 await check(d=>{d.measurements[0].rtoObservedSeconds=121;d.measurements[0].rtoTargetSeconds=121;},'阻断');
 await check(d=>{d.records.find(r=>r.id==='recovery-targets').sha256='0'.repeat(64);},'阻断');
 await check(d=>d.scope='expansion','阻断');
 const changed=fixture();changed.context.snapshot.reserved=0.4;
 assert.equal((await api.review(await api.freeze(changed),input,files,now)).status,'阻断');
 const changedMaterial=fixture();changedMaterial.material={revision:2};
 assert.notEqual((await api.freeze(changedMaterial)).sha256,f.sha256);
 const blocked=fixture();blocked.rebuild.gaps=4;
 const blocker=await api.freeze(blocked),b=fill(blocker);
 const r=await api.review(blocker,b.input,b.files,now);
 assert(r.issues.some(i=>i.id==='rebuild'&&i.severity==='error'));
 const loosened=structuredClone(blocked);
 loosened.criteria.requireSameCenterDnRebuild=false;
 loosened.criteria.targets[0].rtoTargetSeconds=240;
 const revision=await api.freeze(loosened);
 assert.notEqual(revision.sha256,blocker.sha256);
 assert.equal((await api.review(revision,b.input,b.files,now)).status,'阻断');
 // Presenting a forged replacement target document with a self-consistent index still fails.
 const forged=fill(f),target=forged.input.records.find(v=>v.id==='recovery-targets');
 const forgedOriginal=forged.files.find(v=>v.name===target.fileName);
 forgedOriginal.bytes=bytes('changed approval document');target.sha256=sha(forgedOriginal.bytes);
 assert((await api.review(f,forged.input,forged.files,now)).issues.some(v=>v.id==='recovery-targets'&&v.severity==='error'));
 const damaged=fixture();damaged.criteria.targets.pop();
 await assert.rejects(api.freeze(damaged),/全部目标/);
 const old={...input,schema:'goldendb-implementation-evidence-v1'};
 assert.equal((await api.review(f,old,files,now)).status,'阻断');
 const unaudited=fixture();unaudited.production={status:'未评估',materialsComplete:false};
 const q=await api.freeze(unaudited),proof=fill(q);
 assert.equal((await api.review(q,proof.input,proof.files,now)).status,'待补材料');
 const metro=await api.freeze(fixture('twoSiteThreeDc','replacement')),replacement=fill(metro);
 assert(replacement.input.measurements.some(m=>m.id==='remote-failback'));
 assert(replacement.input.measurements.some(m=>m.id==='rollback-after-write'));
 const wrongScope={...replacement.input,scope:'new'};
 assert.equal((await api.review(metro,wrongScope,replacement.files,now)).status,'阻断');
 assert.equal((await api.review(metro,replacement.input,replacement.files,now)).status,'资料齐备，待独立签审');
 replacement.input.measurements.pop();
 assert.equal((await api.review(metro,replacement.input,replacement.files,now)).status,'待补材料');
 const broken=fixture();broken.context.components[0].hostId='absent';
 await assert.rejects(api.freeze(broken),/目录不一致/);
 await assert.rejects(api.freeze(fixture('threeSiteFiveDc')),/专项/);
 assert.throws(()=>api.read(bytes('{"x":1,"x":2}')),/重复键/);
 assert.throws(()=>api.read(bytes('{"x":0.99999999999999999999}')),/无损/);
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const source=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
 const html=source('index.html');
 const ids=['implementationReview','freezeImplementation','implementationScope','implementationCriteria','loadImplementationCriteria','saveEvidenceTemplate','implementationEvidenceIndex','implementationEvidenceFiles','checkImplementation','saveImplementationAssessment','implementationReviewStatus','implementationReviewDetails'];
 const elements=new Map(ids.map(id=>{
  assert(html.includes('id="'+id+'"'));
  return [id,{files:[],value:'',textContent:'',children:[],append(v){this.children.push(v);},prepend(v){this.children.unshift(v);},replaceChildren(){this.children=[];}}];
 }));
 let blob,lastDownload;
 const sandbox={Uint8Array,TextEncoder,Blob,GoldenDBProjectReleaseReview:api,
  URL:{createObjectURL(v){blob=v;return 'blob:sim';},revokeObjectURL(){}},setTimeout:()=>0,
  document:{getElementById:id=>elements.get(id),createElement:()=>({textContent:'',children:[],append(v){this.children.push(v);},click(){lastDownload=this.download;}})}};
 vm.runInNewContext(source('project-release-review-ui.js'),sandbox);
 const ui=sandbox.GoldenDBProjectReleaseView,el=id=>elements.get(id);
 const simulation=fixture();
 ui.update(simulation.context.snapshot,()=>simulation);
 assert.equal(el('freezeImplementation').disabled,true);
 el('implementationScope').value='new';el('implementationScope').onchange();
 assert.equal(el('freezeImplementation').disabled,true);
 el('loadImplementationCriteria').onclick();
 assert.equal(JSON.parse(el('implementationCriteria').value).approvalRecord,null);
 el('implementationCriteria').value=JSON.stringify(simulation.criteria);
 el('implementationCriteria').oninput();
 assert.equal(el('freezeImplementation').disabled,false);
 await el('freezeImplementation').onclick();
 assert.match(lastDownload,/实施评审冻结/);
 assert.equal(JSON.parse(await blob.text()).sha256,f.sha256);
 el('saveEvidenceTemplate').onclick();
 assert.equal(JSON.parse(await blob.text()).freezeSha256,f.sha256);
 const live=structuredClone(input);
 const yesterday=new Date(Date.now()-86400000).toISOString(),tomorrow=new Date(Date.now()+86400000).toISOString();
 for(const record of live.records){record.observedAt=yesterday;record.validUntil=tomorrow;}
 const idx=bytes(JSON.stringify(live));
 el('implementationEvidenceIndex').files=[{size:idx.length,arrayBuffer:async()=>idx.buffer}];
 el('implementationEvidenceFiles').files=files.map(file=>({name:file.name,size:file.bytes.length,arrayBuffer:async()=>file.bytes.buffer}));
 el('implementationEvidenceIndex').onchange();
 await el('checkImplementation').onclick();
 assert.match(el('implementationReviewStatus').textContent,/待独立签审/);
 assert.equal(el('saveImplementationAssessment').disabled,false);
 el('saveImplementationAssessment').onclick();
 assert.equal(JSON.parse(await blob.text()).canDeploy,false);
 el('implementationCriteria').oninput();
 assert.equal(el('saveImplementationAssessment').disabled,true);
 await el('freezeImplementation').onclick();
 simulation.production={status:'未评估',materialsComplete:false};
 await el('checkImplementation').onclick();
 assert.match(el('implementationReviewStatus').textContent,/重新冻结/);
 assert.equal(el('saveImplementationAssessment').disabled,true);
 ui.update(null);
 assert.equal(el('freezeImplementation').disabled,true);
 console.log('PASS DOM freeze/download, manifest + original selection, stale-gate rollback and report download (in-memory)');
 console.log('PASS implementation freeze, metro and remote evidence, rollback branches, stale/expired originals and no automatic approval');
})().catch(error=>{console.error(error);process.exitCode=1;});
