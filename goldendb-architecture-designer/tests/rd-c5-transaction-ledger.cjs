const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const api=require('../transaction-result-ledger.js'),{make,reports}=require('./rd-c5-recovery-fixture.cjs');
const results=[];function check(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});}}
const group=m=>m.input.cases[0].jointRecovery.gtmCohorts[0],run=m=>api.audit(m.input.cases[0],m.context,m.material);
check('seven exact business GTIDs:5 committed2 rolled back, all actual participants/app agree',()=>{const m=make(),r=run(m);assert(r.declarationsMatched,JSON.stringify(r));assert.equal(r.coveredGtids,7);assert.equal(r.rows[0].committed,5);assert.equal(r.rows[0].rolledBack,2);assert(!r.canRecover&&!r.canDeploy&&!r.authenticated);});
check('shared GTM keeps transaction tenant and actual participant identities',()=>{const m=make(true),r=run(m);assert(r.declarationsMatched,JSON.stringify(r));assert.equal(r.coveredGtids,7);assert.equal(new Set(group(m).transactions.map(t=>t.tenantId)).size,2);});
check('recorded external effects compare declared business expectations independently',()=>{const m=make(),g=group(m);g.externalEffects={mode:'recorded',source:'Synthetic external event reconciliation',outcomes:g.beforeGtids.map((gtid,i)=>({gtid,expected:i<5?'present':'absent',actual:i<5?'present':'absent'}))};assert(run(m).declarationsMatched);});
for(const [name,change,code]of[
 ['wrong schema',m=>m.input.cases[0].jointRecovery.schema='other','tx-ledger-schema'],
 ['wrong case',m=>m.input.cases[0].jointRecovery.caseId='other','tx-ledger-schema'],
 ['planned data not observed',m=>m.input.cases[0].jointRecovery.basis='planned','tx-ledger-schema'],
 ['self approve',m=>m.input.cases[0].jointRecovery.approved=true,'tx-ledger-schema'],
 ['null run',m=>m.input.cases[0].jointRecovery.run=null,'tx-ledger-run'],
 ['wrong run',m=>m.input.cases[0].jointRecovery.run.id='another','tx-ledger-run'],
 ['missing top proof',m=>m.input.cases[0].jointRecovery.evidenceIds=null,'tx-ledger-proof'],
 ['wrong group proof',m=>group(m).evidenceIds=['CAP'],'tx-ledger-group-proof'],
 ['missing group',m=>m.input.cases[0].jointRecovery.gtmCohorts=[],'tx-ledger-coverage'],
 ['duplicated group',m=>m.input.cases[0].jointRecovery.gtmCohorts.push(structuredClone(group(m))),'tx-ledger-coverage'],
 ['wrong instance',m=>group(m).instanceId='G2','tx-ledger-identity'],
 ['wrong cohort',m=>group(m).cohortId='other','tx-ledger-identity'],
 ['wrong observation time',m=>group(m).observedAt='2026-10-03T00:00:00Z','tx-ledger-identity'],
 ['missing original source',m=>group(m).dnSource=null,'tx-ledger-source'],
 ['missing original IDs',m=>group(m).beforeGtids=null,'tx-ledger-ids'],
 ['numeric GTID risks precision',m=>group(m).beforeGtids[0]=9007199254740992,'tx-ledger-ids'],
 ['duplicate GTID',m=>group(m).beforeGtids[1]=group(m).beforeGtids[0],'tx-ledger-ids'],
 ['other IDs with identical counts',m=>group(m).committedGtids[0]='GTID-not-in-fixed-set','tx-ledger-partition'],
 ['commit/rollback overlap',m=>group(m).rolledBackGtids[0]=group(m).committedGtids[0],'tx-ledger-partition'],
 ['counter mismatch',m=>m.input.cases[0].jointServices.services.find(s=>s.type==='GTM').transactionState.resolvedCommit=4,'tx-ledger-counts'],
 ['missing transaction',m=>group(m).transactions.pop(),'tx-ledger-transactions'],
 ['duplicate transaction',m=>group(m).transactions[1]=group(m).transactions[0],'tx-ledger-transactions'],
 ['unknown tenant',m=>group(m).transactions[0].tenantId='other','tx-ledger-participants'],
 ['empty participant set',m=>group(m).transactions[0].participantGroupIds=[],'tx-ledger-participants'],
 ['foreign DN group',m=>group(m).transactions[0].participantGroupIds=['other'],'tx-ledger-participants'],
 ['missing participant result',m=>group(m).transactions[0].dnResults=[],'tx-ledger-dn-coverage'],
 ['DN final conflict',m=>group(m).transactions[0].dnResults[0].result='rolled-back','tx-ledger-dn-conflict'],
 ['unknown DN final result',m=>group(m).transactions[0].dnResults[0].result='unknown','tx-ledger-dn-unknown'],
 ['application conflict',m=>group(m).transactions[0].appResult='rolled-back','tx-ledger-app-conflict'],
 ['application indeterminate',m=>group(m).transactions[0].appResult='unknown','tx-ledger-app-unknown'],
 ['external scope unknown',m=>group(m).externalEffects.mode='unknown','tx-ledger-external-unknown'],
 ['external no-effects false claim',m=>group(m).externalEffects.outcomes=[{}],'tx-ledger-external-none'],
 ['external scope missing',m=>group(m).externalEffects=null,'tx-ledger-external'],
 ['failed evidence',m=>m.material.evidence.find(e=>e.id==='HA').result='fail','tx-ledger-proof']
])check(name,()=>{const m=make();change(m);const r=run(m);assert(!r.declarationsMatched);assert.equal(r.coveredGtids,null);assert(r.issues.some(i=>i.code===code),JSON.stringify(r));assert(!r.canRecover&&!r.canDeploy);});
check('external contradiction propagates, does not become absent',()=>{const m=make(),g=group(m);g.externalEffects={mode:'recorded',source:'Synthetic effects',outcomes:g.beforeGtids.map(gtid=>({gtid,expected:'absent',actual:'present'}))};const r=run(m);assert(!r.declarationsMatched);assert(r.issues.some(i=>i.code==='tx-ledger-external-conflict'));});
check('business GTIDs remain opaque strings above JS safe integer precision',()=>{const m=make(),g=group(m),old=g.beforeGtids[0],id='900719925474099312345678901';for(const name of ['beforeGtids','committedGtids'])g[name][g[name].indexOf(old)]=id;g.transactions.find(t=>t.gtid===old).gtid=id;assert(run(m).declarationsMatched);});
check('actual parent pipeline withdraws CN/GTM positive values on a DN conflict',()=>{const m=make();group(m).transactions[0].dnResults[0].result='rolled-back';const {parent,gtm}=reports(m);assert(parent.errorCount>0);assert.equal(parent.cnFailoverReport.cases[0].cnMatched,false);assert.equal(parent.cnFailoverReport.cases[0].transactionReport.declarationsMatched,false);assert.equal(gtm[0].report.safeRate,null);});
check('unknown app result keeps throughput separate but unified recovery incomplete',()=>{const m=make();group(m).transactions[0].appResult='unknown';const {parent,gtm}=reports(m);assert.equal(parent.errorCount,0);assert(gtm[0].report.matched);assert.equal(parent.cnFailoverReport.cases[0].transactionReport.declarationsMatched,false);});
check('whole case GTID budget does not emit partial success',()=>{const m=make();group(m).beforeGtids=Array.from({length:5001},(_,i)=>'G'+i);const r=run(m);assert(!r.declarationsMatched);assert.equal(r.coveredGtids,null);assert(r.issues.some(i=>i.code==='tx-ledger-budget'));});
check('participant budget stops before traversing oversized relations',()=>{const m=make();group(m).transactions[0].participantGroupIds=Array(20001).fill('T1-DN-G1');const r=run(m);assert(!r.declarationsMatched);assert(r.issues.some(i=>i.code==='tx-ledger-participant-budget'));});
check('explicit empty fixed cohort means zero entries, never whole workload recovery',()=>{const m=make(),g=group(m),s=m.input.cases[0].jointServices.services.find(s=>s.type==='GTM');Object.assign(s.transactionState,{before:0,resolvedCommit:0,resolvedRollback:0,after:0});for(const k of ['beforeGtids','committedGtids','rolledBackGtids','unresolvedGtids','transactions'])g[k]=[];g.gtmSource='Synthetic explicit empty cohort';const r=run(m);assert(r.declarationsMatched);assert.equal(r.coveredGtids,0);assert(!r.canRecover);});
check('template does not invent original IDs, participant sets, sources or outcomes',()=>{const m=make(),before=JSON.stringify(m.material),t=api.template(m.context,m.material),g=t.cnEnvelope.failover.cases[0].jointRecovery.gtmCohorts[0];assert.equal(g.beforeGtids,null);assert.equal(g.transactions,null);assert.equal(g.externalEffects.mode,'unknown');assert.equal(g.observedAt,null);assert.equal(JSON.stringify(m.material),before);});
const out=process.env.REMEDIATION_TEST_OUTPUT;if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results},null,2));}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).map(x=>({name:x.name,error:x.error.split('\n').slice(0,3).join(' ')}))}));assert(results.every(x=>x.pass));
