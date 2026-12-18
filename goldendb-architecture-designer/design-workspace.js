/* Projections only. Never convert a visual recommendation into a computed deployment. */
(function(root){
'use strict';
const node=typeof module==='object'&&module.exports;
const wizard=root.GoldenDBPlanningWizard||(node?require('./planning-wizard'):null);
const layouts={
  local2az:[['本地 A','生产'],['同城 B','接管核查']],
  twoSiteThreeDc:[['本地 A','生产'],['同城 B','接管核查'],['异地 C','灾备核查']],
  twoSiteFourDcDrsp:[['本地 A','集群 1'],['同城 B','集群 1'],['异地 C','集群 2'],['异地 D','集群 2']],
  threeSiteFiveDc:[['中心 1','生产侧'],['中心 2','同城侧'],['中心 3','专项核对'],['中心 4','专项核对'],['中心 5','专项核对']]
};
function preview(result){
  const {valid,data,network,observed}=result;
  const eligible=valid&&['candidate','special'].includes(network.status);
  const confirmed=eligible&&network.candidates.includes(data.topology);
  const key=eligible?network.evaluated:null;
  const customFive=data.siteInventory==='custom'&&key==='threeSiteFiveDc';
  const layout=customFive?[['生产城 A','生产'],['生产城 B','接管核查'],['异地一 C','专项核对'],['异地一 D','专项核对'],['异地二 E','专项核对']]:layouts[key];
  const sites=(layout||[]).map(([name,role])=>({name,role}));
  const machine=data.host==='custom'?data:wizard.referenceMachines[data.host];
  let storage=null;
  if(valid&&result.volumeComplete&&observed.volume>0&&data.raid==='raid10'&&machine?.diskCount>=4&&
     machine.diskCount%2===0&&machine.diskTb>0){
    // Best-case physical ceiling only. Never feed this into the placement engine.
    const ceiling=machine.diskCount/2*machine.diskTb;
    const minimum=Math.ceil(observed.volume/ceiling);
    if(Number.isSafeInteger(minimum)&&minimum>0)storage={minimum,ceiling};
  }
  return {key,sites,confirmed,storage};
}
// The intake mapper canonicalizes property order, so compare semantic content.
function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
}
function bound(file,applied,context){
  if(!applied||!file||!context?.validPlan||context.entry!=='business'||context.applicationRevision!==applied.applicationRevision)return false;
  if(!same(file,applied.file))return false;
  const data=file.inputs;
  if(data.topology==='unknown'||data.topology!==context.inputs.deploymentMode)return false;
  const found=context.tenants.filter(t=>t.tenantId===applied.target);
  if(found.length!==1)return false;
  if(!applied.demand||!Object.keys(applied.demand).every(k=>same(applied.demand[k],found[0][k])))return false;
  const origin=found[0].businessIntakeOrigin;
  return !!origin&&origin.handoffRevision===data.revision&&(origin.project?.id??null)===data.projectId&&
    origin.sourceTenantId===(data.tenantId??'tenant-1');
}
function rollup(data,placement){
  if(!data||!placement?.identityComplete||placement.unassignedHosts!==0||!placement.sites.length)return null;
  const ids=new Set(),models=new Map(),sites=[];
  const totals={cn:0,dn:0,gtm:0,management:0};
  for(const [index,site] of placement.sites.entries()){
    for(const h of site.hosts){
      if(!h.id||h.azIndex!==index||ids.has(h.id))return null;
      ids.add(h.id);
      const m=h.spec;
      const name=m?[m.model||'机型待核',m.cores+' 核',m.memoryGb+' GB',Number.isFinite(m.diskTb)?'裸盘 '+m.diskTb+' TB':'盘容量待核'].join(' / '):'规格待核';
      models.set(name,(models.get(name)||0)+1);
    }
    for(const key of Object.keys(totals)){
      const n=site.actual[key];
      if(!Number.isSafeInteger(n)||n<0)return null;
      if(site.target&&site.target[key]!==n)return null;
      totals[key]+=n;
    }
    sites.push({name:site.name,count:site.hosts.length,...site.actual});
  }
  if(!ids.size||totals.cn!==data.totalCn||totals.dn!==data.dnInstances||totals.gtm!==data.gtmNodes||
     totals.management!==data.managementNodes)return null;
  return {...totals,sites,hosts:ids.size,groups:data.shardCount,specs:[...models].map(([name,count])=>({name,count}))};
}
const api={preview,bound,rollup,same};
root.GoldenDBDesignWorkspace=api;
if(node)module.exports=api;
})(globalThis);
