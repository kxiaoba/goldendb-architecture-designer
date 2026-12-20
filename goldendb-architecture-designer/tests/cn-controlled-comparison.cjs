const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const api=require('../cn-controlled-comparison.js');
const fixture=require('./cn-controlled-comparison-fixture.cjs');
const results=[];
function test(name,predicate) {assert.ok(predicate,name);results.push({name,pass:true});}
const run={id:'joint',start:'2026-10-02T01:00:00Z',end:'2026-10-02T01:00:02Z'};
const anchor={group:'g',replicaInstanceId:'R',diskAssetId:'d',pathUseId:'p',cableId:'wire',fromPortId:'a',toPortId:'b',
  startMs:0,endMs:1000,coincident:true,signals:[
    {domain:'network',value:40,limit:40,atOrAbove:true,unit:'%'},
    {domain:'storage',value:40,limit:40,atOrAbove:true,unit:'IOPS'},
    {domain:'service',value:2,limit:2,atOrAbove:true,unit:'ms'}
  ],totalGrowth:{minBytes:'80',maxBytes:'120'}};
const c={id:'case',scenario:'host-loss',unavailableHostIds:['h2'],bottleneckReview:{run,binding:{base:'case'}},
  jointServices:{sources:[{streamId:'s1'},{streamId:'s2'}]}};
c.controlledComparison=fixture.makeInput(c,anchor,true);
const material=fixture.addComparisonEvidence({design:{targetVersion:'synthetic'},evidence:[{id:'ops',category:'operations'}]});
const parent={bottleneckReport:{declarationsMatched:true,rows:[anchor]}};
function review(change=()=>{},refresh=true) {
  const scenario=structuredClone(c),m=structuredClone(material),p=structuredClone(parent);
  scenario.controlledComparison.binding=api.binding(scenario,m);
  change(scenario.controlledComparison,scenario,m,p);
  if (refresh&&scenario.controlledComparison) scenario.controlledComparison.binding=api.binding(scenario,m);
  return api.audit(scenario,m,p);
}
const good=review();
test('two independent ordered A/B/A rounds with restore checks',good.declarationsMatched&&good.repeatableDeclared&&
  good.matchedRounds===2&&new Set(good.rows.flatMap(row=>row.runIds)).size===6);
test('exact thresholds are inclusive and percent uses more conservative A',good.rows.every(row=>
  row.latencyImprovementPct===20&&row.pressureReliefPct===25));
test('diagnostics do not authenticate measurements, causality, sizing or deployment',!good.experimentVerified&&
  !good.causalValidated&&!good.authenticated&&!good.appliedToSizing&&!good.canDeploy);
test('legacy absence adds no output',review((x,s)=>{delete s.controlledComparison;})===null);
const A=x=>x.rounds[0].phases[0], B=x=>x.rounds[0].phases[1], R=x=>x.rounds[0].phases[2];
function bad(name,code,change,severity='error',refresh=true) {
  const r=review(change,refresh);
  test(name,!r.repeatableDeclared&&r.issues.some(x=>x.code===code&&x.severity===severity)&&
    (severity!=='error'||(!r.rows.length&&!r.matchedRounds)));
}
bad('requires a verified upstream overlap','control-parent',(x,c,m,p)=>{p.bottleneckReport.declarationsMatched=false;},'unknown');
test('expose only the validated scope of the comparison',good.anchor.startMs===0 && good.anchor.endMs===1000 && good.anchor.pathUseId==='p');
bad('adjacent window cannot inherit the control','control-anchor',x=>{x.scope.startMs=1000;x.scope.endMs=2000;});
bad('ambiguous duplicate anchors rejected','control-anchor',(x,c,m,p)=>p.bottleneckReport.rows.push(anchor));
bad('not possible to borrow a different anchor','control-anchor',x=>{x.scope.pathUseId='different';});
bad('selected factor must be under pressure in the anchor','control-anchor',(x,c,m,p)=>{p.bottleneckReport.rows[0].signals[0].atOrAbove=false;},'unknown');
bad('one round cannot prove repetition','control-repeats',x=>{x.rounds.pop();},'unknown');
bad('duplicate round id rejected','control-round',x=>{x.rounds[1].id=x.rounds[0].id;});
bad('cannot reverse phases','control-phase',x=>{x.rounds[0].phases.reverse();});
bad('no unmodeled success field','control-fields',x=>{x.causalValidated=true;});
bad('A captures must share original scope, bucket and values','control-anchor',x=>{A(x).metrics.signals.network=41;});
bad('A captures must preserve original growth bounds','control-anchor',x=>{A(x).metrics.totalGrowth.minBytes='81';});
bad('both phase start and duration checked','control-time',x=>{B(x).run.end='2026-10-02T01:00:12.100Z';});
bad('B cannot overlap the unselected tail of the anchored full run','control-time',x=>{
  B(x).run.start='2026-10-02T01:00:01.500Z';
  B(x).run.end='2026-10-02T01:00:02.500Z';
});
bad('run IDs must be distinct across all rounds','control-time',x=>{x.rounds[1].phases[2].run.id=B(x).run.id;});
bad('measurement files cannot be reused by digest','control-proof',(x,c,m)=>{
  m.evidence.find(e=>e.id===B(x).evidenceId).sha256=m.evidence.find(e=>e.id===A(x).evidenceId).sha256;
});
bad('evidence before measurement end rejected','control-proof',(x,c,m)=>{
  m.evidence.find(e=>e.id===B(x).evidenceId).collectedAt='2026-10-01T01:00:00Z';
});
bad('missing transition evidence rejected','control-change',x=>{R(x).transition.evidenceId='unknown';});
bad('change must operate on the declared factor only','control-change',x=>{B(x).transition.factorId='another';});
bad('clock and settling require effective separation','control-settle',x=>{B(x).transition.at=B(x).run.start;},'unknown');
bad('observations cannot reuse counts as an overflow number','control-ledger',x=>{B(x).streams[0].offered=9007199254741993;});
bad('conservation prevents missing business outcomes','control-ledger',x=>{B(x).streams[0].finalOutstanding='7';});
bad('duplicate flow cannot fill missing flow','control-streams',x=>{B(x).streams[1].streamId=B(x).streams[0].streamId;});
bad('P99 must refer to a known flow','control-streams',x=>{x.outcomeStreamId='unknown';});
bad('other flows cannot supply P99 success samples for the selected flow','control-streams',x=>{
  B(x).streams[0].successful='0';B(x).streams[0].failed=B(x).streams[0].offered;B(x).streams[0].finalOutstanding='0';
});
bad('lower offered workload disqualifies improvement','control-outcome',x=>{
  B(x).streams[0].offered='9007199254741992';B(x).streams[0].successful='9007199254741982';
},'unknown');
bad('more failures disqualify even with latency improvement','control-outcome',x=>{
  B(x).streams[0].failed='3';B(x).streams[0].finalOutstanding='7';
},'unknown');
bad('changed dataset invalidates the declared comparison','control-outcome',x=>{B(x).controls.dataset='f'.repeat(64);},'unknown');
bad('restore latency drift is measured','control-outcome',x=>{R(x).metrics.successP99Ms=11;},'unknown');
bad('restore successful work must repeat','control-outcome',x=>{
  R(x).streams[0].successful='9007199254741982';R(x).streams[0].finalOutstanding='9';
},'unknown');
bad('P99 improvement must clear the prespecified minimum','control-outcome',x=>{B(x).metrics.successP99Ms=8.01;},'unknown');
bad('relief must appear in the selected resource','control-outcome',x=>{B(x).metrics.signals.network=31;},'unknown');
bad('backlog confidence intervals must show strict reduction','control-outcome',x=>{B(x).metrics.totalGrowth.maxBytes='80';},'unknown');
bad('non-target storage deterioration disqualifies','control-outcome',x=>{B(x).metrics.signals.storage=43;},'unknown');
bad('stale material cannot be rebound implicitly','control-binding',(x,c,m)=>{m.evidence.find(e=>e.id===B(x).evidenceId).source='changed';},'error',false);
bad('negative zero and invalid signed growth rejected','control-growth',x=>{B(x).metrics.totalGrowth.maxBytes='-0';});
const partial=review(x=>{x.rounds[1].phases[1].metrics.successP99Ms=9;});
test('passing one round does not conceal failed repetition',partial.matchedRounds===1&&!partial.repeatableDeclared&&
  partial.rows[0].matched&&!partial.rows[1].matched);
api.withdraw(good,'parent');
test('parent withdrawal clears all results',!good.repeatableDeclared&&!good.rows.length&&!good.matchedRounds);

const out=process.env.REMEDIATION_TEST_OUTPUT;
if(out) {
  fs.mkdirSync(out,{recursive:true});
  const sources=['cn-controlled-comparison.js','tests/cn-controlled-comparison.cjs','tests/cn-controlled-comparison-fixture.cjs'];
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,sourceHashes:Object.fromEntries(sources.map(f=>
    [f,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',f))).digest('hex')]))},null,2));
}
console.log(results.length+' controlled comparison checks passed');
