const {createHash}=require('node:crypto');
const {complete}=require('./rd-14h-trial-fixture.cjs');
const NOW='2026-11-28T02:00:00Z',ENV='ENV-SYNTHETIC',CHANGE='CHG-SYNTHETIC-104';
const encode=v=>Buffer.from(JSON.stringify(v));
const sha=b=>createHash('sha256').update(b).digest('hex');

function forSharedGtm(){
  const p=complete(),c=p.candidate;
  c.tenants.find(t=>t.id==='T3').gtmGroupId='GTM-SYS';
  c.groups.find(g=>g.id==='GTM-SYS').tenantIds.push('T3');
  c.groups=c.groups.filter(g=>g.id!=='T3-GTM');
  c.instances=c.instances.filter(i=>i.groupId!=='T3-GTM');
  p.additions.groups=p.additions.groups.filter(id=>id!=='T3-GTM');
  p.additions.instances=p.additions.instances.filter(id=>!id.startsWith('T3-GTM'));
  return p;
}
function fill(manifest){
  manifest.binding.changeId=CHANGE;
  const files=[];
  for(const row of manifest.entries){
    const body=Buffer.from('SYNTHETIC EVIDENCE, NOT A SITE RECORD: '+row.id+'\n');
    files.push({id:row.id,body});
    Object.assign(row,{source:'synthetic-record/'+row.id,owner:'synthetic-duty-role',
      collectedAt:'2026-11-27T21:00:00Z',validUntil:'2026-12-01T00:00:00Z',
      sha256:sha(body),result:'pass'});
    row.binding.changeId=CHANGE;
    if(row.id==='change-order')Object.assign(row.details,{state:'approved',approvedAt:'2026-11-27T15:00:00Z',
      startsAt:'2026-11-29T14:00:00Z',endsAt:'2026-11-29T17:00:00Z',rollbackDecisionBy:'2026-11-29T15:45:00Z'});
    if(row.id==='rollback-before')Object.assign(row.details,{runId:'SYN-before',rehearsalEnvironmentId:'LAB-SYNTHETIC',
      startedAt:'2026-11-27T15:10:00Z',decisionAt:'2026-11-27T15:30:00Z',completedAt:'2026-11-27T16:10:00Z',
      procedureRef:'SYNTHETIC-route-only'});
    if(row.id==='rollback-after')Object.assign(row.details,{runId:'SYN-after',rehearsalEnvironmentId:'LAB-SYNTHETIC',
      startedAt:'2026-11-27T17:00:00Z',firstTargetEffectAt:'2026-11-27T17:05:00Z',decisionAt:'2026-11-27T17:12:00Z',
      reconciledAt:'2026-11-27T18:20:00Z',completedAt:'2026-11-27T18:27:00Z',
      resolution:'fix-forward',procedureRef:'SYNTHETIC-fix-forward'});
    if(row.id==='r9-network')for(const group of row.details.groups)group.classification='same-city';
  }
  return {manifest,files};
}
module.exports={NOW,ENV,CHANGE,encode,sha,complete,forSharedGtm,fill};
