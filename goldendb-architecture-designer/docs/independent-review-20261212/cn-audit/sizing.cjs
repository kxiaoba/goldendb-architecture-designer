'use strict';
// Synthetic local two-site workload. Check the host ledger independently of the sizing helpers.
module.exports=async function checkTenantSizing(policy,save) {
  const g=id=>document.getElementById(id);
  const trace=[];
  let checks=0;
  function check(ok,msg){if(!ok)throw Error(policy+' '+msg);checks++;}
  resetForm();
  for(const [id,value] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',
    deploymentMode:'local2az',dbShape:'distributed',onlineSizingBasis:'dual',cnReferenceQpsPerCore:1500,
    dnReferenceQps:10000,years:0,businessCnTenantPlacement:policy,businessProductionTenantCnLimit:1}))g(id).value=value;
  g('forceEven').checked=g('forceEvenShards').checked=false;
  for(let i=0;i<4;i++){
    if(i)businessTenantSpecs.push(createBusinessTenantSpec(i+1));
    Object.assign(businessTenantSpecs[i],{name:i<2?'样例'+i:'同名业务',tenantId:'TID90'+i,deploymentStrategy:'shared',
      dataTb:1,qps:46000,transactionTps:1200,dnLocalTxnTps:100,dnLocalQps:i===3?34000:9000,
      cnSizingMode:'manual',cnCores:8,cnMemoryGb:32,cnPerAzManual:false,cnFailurePolicy:i===2?'required':'normal'});
  }
  render();
  const press=(i,key,auto=false)=>document.querySelector('[data-index="'+i+'"][data-action="'+
    (auto?'auto':'adjust')+'-business-'+key+'"]'+(auto?'':'[data-delta="-1"]')).click();
  async function sample(phase,reduceCn,reduceDn) {
    const d=getCurrentPlanForAction();
    check(d?.tenantPlans.length===4,phase+' '+g('planningInputStatus').textContent.slice(0,180));
    const tenants=d.tenantPlans,hosts=getPlanServers(d),full=buildExcelSheets(d),brief=buildConciseExcelSheets(d,full);
    const rows=(s,name)=>s.find(t=>t.name===name).rows.slice(2);
    const cn=reduceCn?24:25,groups=reduceDn?9:10, dn=groups*2;
    check(d.cnRaw===24&&d.totalCn===2*cn&&d.shardCount===groups&&d.dnInstances===dn*2,'合计');
    check(hosts.length===new Set(hosts.map(h=>h.id)).size,'主机 ID');
    const perSite=[0,1].map(i=>hosts.filter(h=>h.azIndex===i));
    check(perSite[0].length===perSite[1].length,'同城主机数量不对等');
    const summary=rows(full,'方案摘要');
    for(const [label,expected] of [['实际服务器',hosts.length],['CN 总实例',cn*2],['DN Group 总数',groups],['DN 副本实例',dn*2]]){
      for(const table of [summary,rows(brief,'规划概览')])check(table.find(r=>r[0]===label)[1]===expected,label);
    }
    for(const id of ['topology','serverTopology']){
      const text=g(id).textContent;
      check(text.split('落位 / 目标：CN '+cn+'/'+cn+' · DN '+dn+'/'+dn).length===3,id+' 实例合计');
      check(text.split('规划主机 '+perSite[0].length+' 台').length===3,id+' 主机数');
    }
    const issues=getTenantPlanningAudits(d).filter(r=>r.sizingGap);
    check(issues.length===Number(reduceCn)+Number(reduceDn),phase+' 缺口 '+JSON.stringify(issues));
    for(const a of issues){
      check(a.tenant==='TID902'?reduceCn&&/42000.*46000 QPS/.test(a.text):a.tenant==='TID903'&&reduceDn&&/QPS.*4 个/.test(a.text),a.text);
      for(const id of ['topology','serverTopology'])check(g(id).textContent.includes(a.text),id+' 缺口');
      check(summary.some(r=>r[1]==='未通过'&&r[2]===a.text),'摘要缺口');
      check(rows(full,'风险水位').some(r=>r[3]===a.text),'风险缺口');
      check(rows(brief,'问题与待办').some(r=>r.includes(a.text)),'精简缺口');
    }
    const actual=getActualCnCapacityAudits(d).filter(a=>a.tenant==='TID902'&&a.unit==='QPS');
    check(actual.length===2&&actual.every(a=>a.withinCapacity&&a.error===reduceCn&&a.failureCapacity===(reduceCn?42000:50400)),'逐机故障');
    for(const [i,t] of tenants.entries()){
      const count=i===2&&!reduceCn?7:6,shards=i===3?(reduceDn?3:4):2;
      check(t.cnRaw===6&&t.cnCountByTps===5&&t.cnCountByQps===6&&t.cnByAz.every(v=>v===count),'单 AZ '+t.tenantId);
      check(t.shardCount===shards&&t.dnInstances===shards*4,'分片 '+t.tenantId);
      for(const site of perSite){
        const roles=site.flatMap(h=>h.roles);
        check(roles.filter(r=>r.startsWith(t.tenantId+'-CN')).length===count,'CN 实例数');
        for(let k=1;k<=shards;k++)check(site.filter(h=>h.roles.some(r=>r.startsWith(t.tenantId+'-DN-G'+k+'-'))).length===2,'副本分散');
      }
      for(const sheet of [full,brief]){
        const r=rows(sheet,'租户资源').find(r=>r[20]===t.tenantId);
        check(r[5]===count&&r[6]===(i===2?7:6)&&r[9]===2*count&&r[10]===shards&&r[11]===(i===3?4:2)&&r[14]===shards*4,'租户导出');
        if((i===2&&reduceCn)||(i===3&&reduceDn))check(r[19]==='未通过','容量结论');
      }
    }
    let shared=0,peak=0;
    for(const h of hosts){
      const owners=h.roles.filter(r=>/-CN\d+$/.test(r)).map(r=>r.split('-')[0]);
      check(new Set(owners).size===owners.length,'同租户 CN 共宿');
      if(owners.length>1)shared++;
      const sum=[0,0,0];
      for(const role of h.roles){
        const t=tenants.find(t=>role.startsWith(t.tenantId+'-'));
        const need=t?(/-CN\d+$/.test(role)?[8,32,0]:[t.dnCores,t.dnMemoryGb,1/t.shardCount]):
          role==='管理节点'?[4,8,0]:[4,16,0];
        need.forEach((v,i)=>sum[i]+=v);
      }
      const r=rows(full,'服务器清单').find(r=>r[0]===h.id);
      const budgets=[h.spec.cores,h.spec.memoryGb,h.spec.diskTb].map(n=>n*(1-d.reserveRatio));
      for(const [i,key] of ['cpu','memory','disk'].entries()){
        check(Math.abs(sum[i]-h.resourceAudit.used[key])<1e-8,h.id+' 用量 '+key);
        check(Math.abs(budgets[i]-h.resourceAudit.usable[key])<1e-8,h.id+' 预算 '+key);
        const percent=Math.round(sum[i]/budgets[i]*1000)/10;
        check(r[17+i]===percent,h.id+' 水位 '+key);
        peak=Math.max(peak,percent);
      }
      check(h.resourceAudit.withinWatermark===sum.every((v,i)=>v<=budgets[i]),h.id+' 水位判断');
    }
    check(policy==='isolated'?shared===0:shared>0,'独占 / 共享');
    check(!getProductionReport(d).canDeploy,'审批');
    trace.push({phase,cnPerSite:cn,dnPerSite:dn,groups,hosts:hosts.length,shared,peak,issues:issues.map(a=>a.kind)});
    if(reduceCn&&reduceDn){
      for(const [name,sheets] of [['full',full],['brief',brief]])await save(policy+'-'+name+'.xlsx',await createExcelWorkbook(sheets).arrayBuffer());
    }
  }
  await sample('自动',false,false);
  press(2,'cn');await sample('调减 CN',true,false);
  press(3,'shards');await sample('同时调减 DN',true,true);
  press(2,'cn',true);await sample('恢复 CN',false,true);
  press(3,'shards',true);await sample('恢复全部',false,false);
  return {policy,checks,trace};
};
