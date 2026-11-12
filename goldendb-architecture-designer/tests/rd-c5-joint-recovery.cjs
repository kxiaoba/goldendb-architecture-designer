const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const api=require('../joint-recovery-review.js'),{make,reports}=require('./rd-c5-recovery-fixture.cjs');
const results=[];function check(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});}}
function fixture(){const m=make(),{parent,gtm}=reports(m);return {...m,parent,gtm};}
const run=m=>api.evaluate(m.context,m.material,m.parent,m.gtm);
// Boolean-conjunction fixture only. Resource/clearance flags below are hypothetical computed reports,
// not fabricated imports or physical test evidence; the real UI fixture intentionally stays incomplete.
function complete(){const m=fixture(),c=m.parent.cnFailoverReport.cases[0];c.cnMatched=true;c.jointReport.jointMatched=true;
 c.recoveryRows.forEach(x=>{x.modelPassed=true;x.observation={observationMatched:true};});
 c.resourceReport={declarationsMatched:true,issues:[]};for(const [key]of api.RESOURCES)c.resourceReport[key]={declarationsMatched:true,issues:[]};return m;}
check('real existing reports remain pending even with valid GTM capacity and exact GTID ledger',()=>{const m=fixture(),r=run(m),c=r.cases[0];assert(!c.modeledDeclarationsComplete);assert(c.pending.some(x=>x.label==='联机积压实际清空'));assert(c.pending.some(x=>x.label==='幸存主机及服务DN资源'));assert(c.checks.find(x=>x.label==='全部GTM故障操作模型').matched);assert(c.checks.find(x=>x.label==='固定GTID逐项最终对账').matched);assert(!c.canRecover&&!c.canDeploy&&!r.authenticated);});
check('all modeled flags conjunction never grants recovery, original evidence or RPO/RTO approval',()=>{const m=complete(),r=run(m);assert(r.modeledDeclarationsComplete);assert.equal(r.cases[0].checks.length,16);assert.equal(r.cases[0].pending.length,0);assert.match(r.cases[0].status,/真实恢复未认证/);assert(!r.canRecover&&!r.canDeploy&&!r.authenticated);});
for(const [name,change]of[
 ['parent error',m=>m.parent.errorCount=1],
 ['parent structure blocked',m=>m.context.structuralStatus='blocked'],
 ['CN case not ready',m=>m.parent.cnFailoverReport.cases[0].cnMatched=false],
 ['CN row missing',m=>m.parent.cnFailoverReport.rows.pop()],
 ['joint not ready',m=>m.parent.cnFailoverReport.cases[0].jointReport.jointMatched=false],
 ['joint service omitted',m=>m.parent.cnFailoverReport.cases[0].jointReport.rows.pop()],
 ['different case GTM result',m=>m.gtm[0].caseId='OTHER'],
 ['GTM result missing',m=>m.gtm=[]],
 ['GTM duplicate',m=>m.gtm.push(structuredClone(m.gtm[0]))],
 ['GTM capability false',m=>m.gtm[0].report.matched=false],
 ['GTM profile substitution',m=>m.gtm[0].report.profileId='another'],
 ['online model only',m=>m.parent.cnFailoverReport.cases[0].recoveryRows[0].observation.observationMatched=false],
 ['online model failed',m=>m.parent.cnFailoverReport.cases[0].recoveryRows[0].modelPassed=false],
 ['online missing pool',m=>m.parent.cnFailoverReport.cases[0].recoveryRows.pop()],
 ['base resources false',m=>m.parent.cnFailoverReport.cases[0].resourceReport.declarationsMatched=false],
 ['GTID result ledger unknown',m=>m.parent.cnFailoverReport.cases[0].transactionReport.declarationsMatched=false]
])check(name,()=>{const m=complete();change(m);const r=run(m);assert(!r.modeledDeclarationsComplete);assert(r.cases[0].pending.length>0);assert(!r.canRecover&&!r.canDeploy);});
for(const [key,label]of api.RESOURCES)check('required resource '+label,()=>{const m=complete();m.parent.cnFailoverReport.cases[0].resourceReport[key].declarationsMatched=false;const c=run(m).cases[0];assert(!c.modeledDeclarationsComplete);assert(c.pending.some(x=>x.label===label));});
check('no batch has explicit N/A derived from pool identity',()=>{const c=run(complete()).cases[0],row=c.checks.find(x=>x.label==='跑批全窗口完成');assert(row.matched);assert.equal(row.status,'不适用');});
check('batch can never be skipped by a stale N/A string',()=>{const m=complete();m.context.cnPools.forEach(p=>p.workloadKey='batch');const c=m.parent.cnFailoverReport.cases[0];c.batchReport={status:'不适用',observationsMatched:false,rows:[]};assert(!run(m).cases[0].checks.find(x=>x.label==='跑批全窗口完成').matched);});
check('full batch observations require every actual receiver row',()=>{const m=complete();m.context.cnPools.forEach(p=>p.workloadKey='batch');const c=m.parent.cnFailoverReport.cases[0];c.batchReport={observationsMatched:true,rows:[{poolId:'A',matched:true},{poolId:'B',matched:true}]};assert(run(m).modeledDeclarationsComplete);c.batchReport.rows.pop();assert(!run(m).modeledDeclarationsComplete);});
check('scenario ID remains independent across multiple cases',()=>{const m=complete(),raw=structuredClone(m.material.cnEnvelope.failover.cases[0]),r=structuredClone(m.parent.cnFailoverReport.cases[0]);raw.id=r.id='OTHER';m.material.cnEnvelope.failover.cases.push(raw);m.parent.cnFailoverReport.cases.push(r);m.parent.cnFailoverReport.rows.push(...m.parent.cnFailoverReport.rows.map(row=>({...row,caseId:'OTHER'})));const result=run(m);assert(result.cases[0].modeledDeclarationsComplete);assert(!result.cases[1].modeledDeclarationsComplete);assert(!result.modeledDeclarationsComplete);});
check('no imported cases produces no fabricated recovery results',()=>{assert.equal(api.evaluate({},null,null).cases.length,0);});
check('invalid imported scenario IDs cannot throw or retain positive results',()=>{const m=complete();m.material.cnEnvelope.failover.cases[0].id={toString:null};m.parent.errorCount=1;const r=run(m);assert.equal(r.cases[0].caseId,'?');assert(!r.cases[0].modeledDeclarationsComplete);});
check('evaluation preserves raw material and reports',()=>{const m=complete(),before=JSON.stringify(m);run(m);assert.equal(JSON.stringify(m),before);});
const out=process.env.REMEDIATION_TEST_OUTPUT;if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results},null,2));}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).map(x=>({name:x.name,error:x.error.split('\n').slice(0,3).join(' ')}))}));assert(results.every(x=>x.pass));
