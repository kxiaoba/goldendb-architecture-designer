const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const api=require('../fault-domain-diagnostics.js'),results=[];
function check(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});}}
function make(type='DN',distribution=[2,1,1]){
 const hosts=distribution.flatMap((n,z)=>Array.from({length:n},(_,i)=>({id:`H${z}-${i}`,zone:String(z)})));
 const expectedKeys=hosts.map((h,i)=>'R'+i);
 return {hosts,groups:[{id:'G',label:'Group <G>',type,expectedKeys}],components:hosts.map((h,i)=>({id:'I'+i,memberKey:'R'+i,hostId:h.id,group:'G',type}))};
}
const centres=r=>r.rows.filter(x=>x.domainKind==='planned-zone');
function physical(m){return {clusters:[{id:'C'}],dcs:[{id:'D0',region:'R'},{id:'D1',region:'R'}],azs:[{id:'A0',dcId:'D0'},{id:'A1',dcId:'D0'},{id:'A2',dcId:'D1'}],racks:[0,1,2].map(i=>({id:'K'+i,azId:'A'+i})),hosts:m.hosts.map(h=>({id:h.id,physicalId:'P'+h.id,clusterId:'C',azId:'A'+h.zone,rackId:'K'+h.zone}))};}
check('4 members 2+1+1: centre losses leave 2/3/3, threshold3 only under stated hypothesis',()=>{const r=api.evaluate(make());assert.deepEqual(centres(r).map(x=>x.remaining),[2,3,3]);assert.deepEqual(centres(r).map(x=>x.referenceMajority),[3,3,3]);assert.equal(centres(r)[0].referenceState,'条件下数量不足');assert.equal(centres(r)[1].referenceState,'条件下数量足够');assert(r.rows.every(x=>x.electionStatus==='未评估'&&x.actualVoters===null&&x.actualArbitrators===null));assert(!r.canDeploy&&!r.authenticated);assert.match(r.hypothesis,/成员不变/);});
check('5 data replicas 2+2+1: survivor3/3/4 does not certify GoldenDB writes',()=>{const r=api.evaluate(make('DN',[2,2,1]));assert.deepEqual(centres(r).map(x=>x.remaining),[3,3,4]);assert(centres(r).every(x=>x.referenceMajority===3));assert(centres(r).every(x=>x.electionStatus==='未评估'));});
check('6 members 3+3: survivor3, hypothetical threshold4',()=>{const r=api.evaluate(make('GTM',[3,3]));assert.deepEqual(centres(r).map(x=>x.remaining),[3,3]);assert(centres(r).every(x=>x.referenceMajority===4&&x.referenceState==='条件下数量不足'));assert.equal(r.groups[0].unit,'GTM部署实例');});
check('management units never become voters or apply majority threshold',()=>{const r=api.evaluate(make('MGR',[3,3]));assert(centres(r).every(x=>x.remaining===3&&x.referenceMajority===null&&x.referenceState==='不适用（非投票成员模型）'));assert.equal(r.groups[0].unit,'管理部署单元');});
check('single-member single-site loses all; threshold remains1',()=>{const r=api.evaluate(make('DN',[1]));assert.equal(centres(r)[0].remaining,0);assert.equal(centres(r)[0].referenceMajority,1);assert.equal(r.rows.filter(x=>x.domainKind==='host')[0].remaining,0);});
check('hosts not used by a group omitted only for host failures; all planned centres retained',()=>{const m=make('DN',[1,1]);m.hosts.push({id:'UNUSED',zone:'2'});const r=api.evaluate(m);assert.equal(r.rows.length,5);assert.equal(centres(r)[2].lost,0);assert.equal(centres(r)[2].remaining,2);});
check('missing member never shrinks expected threshold or becomes complete',()=>{const m=make();m.components.pop();const r=api.evaluate(m);assert.equal(r.groups[0].expected,4);assert.equal(r.groups[0].placed,3);assert(centres(r).every(x=>!x.complete&&x.referenceMajority===3&&x.referenceState==='不可对照（落位未齐）'));});
for(const [name,change]of [
 ['same-count wrong member',m=>m.components[0].memberKey='OTHER'],
 ['duplicate component ID',m=>m.components[1].id=m.components[0].id],
 ['two group members on same host',m=>m.components[1].hostId=m.components[0].hostId],
 ['missing host reference',m=>m.components[0].hostId='OTHER'],
 ['unexpected group',m=>m.components[0].group='OTHER'],
 ['wrong component type',m=>m.components[0].type='GTM']
])check(name,()=>{const m=make();change(m);const r=api.evaluate(m);assert(!r.groups[0].complete);assert(r.rows.every(x=>x.referenceState!=='条件下数量足够'));});
for(const [name,change]of [
 ['duplicate host catalogue',m=>m.hosts.push(m.hosts[0])],
 ['missing planned zone',m=>delete m.hosts[0].zone],
 ['duplicate group catalogue',m=>m.groups.push(m.groups[0])],
 ['duplicate expected DN member',m=>m.groups[0].expectedKeys[1]='R0'],
 ['empty expected member catalogue',m=>m.groups[0].expectedKeys=[]],
 ['null group catalogue',m=>m.groups=null]
])check(name,()=>{const m=make();change(m);const r=api.evaluate(m);assert.equal(r.rows.length,0);assert.equal(r.status,'输入目录异常');});
check('unknown input is not treated as an empty verified plan',()=>{assert.equal(api.evaluate(null).status,'输入目录异常');});
check('physical hierarchy keeps two AZs in one DC; no city inferred from shared Region',()=>{const m=make(),r=api.evaluate(m,physical(m)),d=r.rows.filter(x=>x.domainKind==='dc');assert.deepEqual(d.map(x=>x.remaining),[1,3]);assert(r.rows.some(x=>x.domainKind==='rack'));assert(r.rows.some(x=>x.domainKind==='az'));assert(!r.rows.some(x=>['city','power','partition'].includes(x.domainKind)));assert(r.rows.filter(x=>x.domainKind==='dc').every(x=>x.basis.includes('未认证')));});
check('unchanged host IDs cannot reuse a mapping declared for a different planning snapshot',()=>{const m=make(),r=api.evaluate(m,physical(m),false);assert.equal(r.materialPlanBound,false);assert.equal(r.physicalStatus,'材料未绑定当前规划');assert(!r.rows.some(x=>['rack','az','dc'].includes(x.domainKind)));assert.equal(centres(r).length,3);});
for(const [name,change]of[
 ['partial physical mapping',p=>p.hosts.pop()],
 ['duplicate physical asset',p=>p.hosts[1].physicalId=p.hosts[0].physicalId],
 ['unknown cluster reference',p=>p.hosts[0].clusterId='X'],
 ['rack and AZ disagree',p=>p.hosts[0].rackId='K1'],
 ['planning centre maps multiple physical AZs',p=>Object.assign(p.hosts[1],{azId:'A1',rackId:'K1'})],
 ['missing DC reference',p=>p.azs[0].dcId='X'],
 ['old extra host',p=>p.hosts.push({...p.hosts[0],id:'OLD',physicalId:'OLD'})]
])check(name,()=>{const m=make(),p=physical(m);change(p);const r=api.evaluate(m,p);assert.equal(r.physicalStatus,'物理映射异常');assert(!r.rows.some(x=>['rack','az','dc'].includes(x.domainKind)));assert.equal(centres(r).length,3);});
check('logical group across independent declared clusters is not a DRSP quorum',()=>{const m=make(),p=physical(m);p.clusters.push({id:'C2'});p.hosts[0].clusterId='C2';const r=api.evaluate(m,p);assert(r.issues.some(x=>x.code==='cross-cluster-group'));assert(r.rows.every(x=>!x.complete&&x.referenceState==='不可对照（落位未齐）'));});
check('CN and arbiters are not data replicas, actual arbiter membership remains unknown',()=>{const m=make();m.components.push({id:'A',type:'ARBITER',group:'G',hostId:m.hosts[0].id},{id:'CN',type:'CN',group:'G',hostId:m.hosts[0].id});const r=api.evaluate(m);assert.equal(r.groups[0].placed,4);assert.equal(r.actualArbitrators,null);assert.match(r.pending.join(' '),/仲裁/);});
check('shared and dedicated GTM groups stay separate with identical local member keys',()=>{const m=make('GTM',[1,1]);m.groups.push({id:'G2',type:'GTM',expectedKeys:['R0','R1']});m.components.push(...m.components.map(c=>({...c,id:c.id+'X',group:'G2'})));const r=api.evaluate(m);assert.equal(r.groups.length,2);assert(r.groups.every(g=>g.complete&&g.placed===2));});
check('duplicate instance identity across groups invalidates both groups, regardless of input order',()=>{const m=make('GTM',[1,1]);m.groups.push({id:'G2',type:'GTM',expectedKeys:['R0','R1']});m.components.push(...m.components.map(c=>({...c,group:'G2'})));const r=api.evaluate(m);assert(r.groups.every(g=>!g.complete));assert(!r.rows.some(x=>x.referenceState==='条件下数量足够'));});
check('tool input budget fails explicitly without partial rows',()=>{const m=make();m.hosts=Array.from({length:2001},(_,i)=>({id:String(i),zone:'0'}));const r=api.evaluate(m);assert.equal(r.status,'工具规模保护');assert.equal(r.rows.length,0);assert.match(r.issues[0].detail,/非产品上限/);});
check('expected-member budget fails before expanding missing groups',()=>{const m=make();m.groups=Array.from({length:2},(_,i)=>({id:'G'+i,type:'MGR',expectedKeys:Array(6000).fill('M')}));assert.equal(api.evaluate(m).status,'工具规模保护');});
check('scenario budget never returns a successful partial row set',()=>{const m={hosts:[],groups:[],components:[]};for(let i=0;i<200;i++){m.hosts.push({id:'H'+i,zone:'Z'+i});m.groups.push({id:'G'+i,type:'DN',expectedKeys:['M']});m.components.push({id:'I'+i,memberKey:'M',type:'DN',group:'G'+i,hostId:'H'+i});}const r=api.evaluate(m);assert.equal(r.status,'工具规模保护');assert.equal(r.rows.length,0);assert.match(r.issues.at(-1).detail,/30000/);});
check('HTML escapes identities and labels, table output has13 well-defined columns',()=>{const r=api.evaluate(make()),h=api.html(r);assert(h.includes('Group &lt;G&gt;'));assert(!h.includes('Group <G>'));assert.equal(api.headers.length,13);assert(api.tableRows(r).every(row=>row.length===13));});
check('fixed60 expected212 and28DNgroups;6-member GTM and management use distinct units',()=>{require('../leader-balance.js');require('../fixed-planner.js');const r=GoldenDBFixed.plan(GoldenDBFixed.defaults);assert.equal(r.total,212);assert.equal(r.summary.DN,168);assert.equal(r.summary.CN,18);assert.equal(r.summary.GTM,18);assert.equal(r.summary['管理'],6);assert.equal(r.replicaSiteAudit.filter(x=>x.type==='DN').length,28);assert(r.replicaSiteAudit.filter(x=>x.type==='管理').every(x=>x.referenceMajority===null));});
const out=process.env.REMEDIATION_TEST_OUTPUT;if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass)}));assert(results.every(x=>x.pass));
