'use strict';
module.exports = async function reviewFourTenantCuts(policy, layout=true) {
  const g=id=>document.getElementById(id);
  let checks=0;
  const check=(ok,msg)=>{if(!ok)throw Error(policy+' '+msg);checks++;};
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  resetForm();
  for(const [k,v] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',deploymentMode:'local2az',
    dbShape:'distributed',onlineSizingBasis:'dual',cnReferenceQpsPerCore:1500,dnReferenceQps:10000,years:0,
    businessCnTenantPlacement:policy,businessProductionTenantCnLimit:1}))g(k).value=v;
  g('forceEven').checked=false;
  for(let i=0;i<4;i++){
    if(i)businessTenantSpecs.push(createBusinessTenantSpec(i+1));
    Object.assign(businessTenantSpecs[i],{name:i<2?'样例'+i:'同名业务',tenantId:'TID90'+i,deploymentStrategy:'shared',
      dataTb:1,qps:46000,transactionTps:1200,dnLocalTxnTps:100,dnLocalQps:9000,cnSizingMode:'manual',cnCores:8,
      cnMemoryGb:32,cnPerAzManual:false});
  }
  render();
  const trace=[];
  function sample(phase){
    const data=getCurrentPlanForAction();
    check(data?.tenantPlans.length===4,g('planningInputStatus').textContent.slice(0,140));
    const full=buildExcelSheets(data);
    const hosts=getPlanServers(data), root=document.querySelector('.cn-host-loss');
    const rowsByName={};
    for(const section of root.querySelectorAll('details')){
      section.open=true;
      const name=section.querySelector('summary').textContent.split('（')[0];
      const expected=full.find(t=>t.name===name).rows.slice(2);
      const buttons=section.querySelectorAll('button');
      const read=()=>Array.from(section.querySelectorAll('tbody tr'),r=>Array.from(r.cells,c=>c.textContent));
      const first=read(),rows=first.slice();
      if(expected.length>80){
        check(buttons.length===2&&buttons[0].disabled&&!buttons[1].disabled&&first.length===80,name+' 分页');
        for(let j=80;j<expected.length;j+=80){
          buttons[1].click();
          rows.push(...read());
        }
        check(buttons[1].disabled,name+' 末页');
        for(let j=80;j<expected.length;j+=80)buttons[0].click();
        check(buttons[0].disabled&&same(first,read()),name+' 首页');
      }
      check(same(rows,expected.map(r=>r.map(String))),phase+' '+name+' 网页/Excel');
      rowsByName[name]=rows;
    }
    const cuts=rowsByName['CN逐机失效'],budgets=rowsByName['主机资源复核'];
    check(cuts.length>80&&budgets.length===hosts.length&&rowsByName['CN失效观测'].length===0,'规模 '+cuts.length);
    const members=h=>h.roles.filter(r=>/-CN\d+$/.test(r)).map(r=>r.split('-')[0]);
    let shared=0,count=0,metrics=0;
    for(const h of hosts){
      const ids=members(h),b=budgets.find(r=>r[1]===h.id);
      check(b&&+b[2]===ids.length&&+b[3]===ids.length&&b[9]===(ids.length?'未评估':'—'),h.id+' 计入容量 '+b);
      if(!ids.length)continue;
      count++;
      if(ids.length>1)shared++;
      check(new Set(ids).size===ids.length,h.id+' 同租户重复');
      const rows=cuts.filter(r=>r[1]===h.id);
      check(rows.length===ids.length*2&&rows.every(r=>r[0]===h.az&&+r[2]===ids.length&&r[14]==='未评估'),h.id+' 影响数');
      for(const id of ids){
        const t=data.tenantPlans.find(t=>t.tenantId===id), w=t.cnWorkloads?.[0];
        const n=hosts.filter(s=>s!==h&&s.azIndex===h.azIndex&&members(s).includes(id)).length;
        check(n+1===t.cnByAz[h.azIndex],id+' 计划数');
        const rates=[['TPS',w?w.cores*w.k*w.water:t.cnSafeTpsPerNode,w?w.target:t.cnTargetTps],
          ['QPS',w?.safeQpsPerNode??t.cnSafeQpsPerNode,w?.targetQps??t.cnTargetQps]];
        for(const [unit,rate,target] of rates){
          const r=rows.find(r=>r[13]===id&&r[8]===unit);
          check(r&&+r[5]===n+1&&+r[6]===1&&+r[7]===n&&+r[9]===rate*n&&+r[10]===target&&
            Math.abs(+r[11]-Math.max(0,target-rate*n))<1e-6&&r[12]===(rate*n>=target?'算式满足':'不足'),
            id+' '+unit+' '+r+' '+JSON.stringify([rate,n,target]));
          metrics++;
        }
      }
    }
    check(rowsByName['CN设备核对'].length===0,'无失效情景时不应产生设备数据');
    const coverage=rowsByName['CN观测核对'];
    const expectedHosts=hosts.filter(h=>members(h).length).map(h=>h.id).sort();
    check(same(coverage.map(r=>r[1]).sort(),expectedHosts),'未覆盖全部 CN 主机');
    check(coverage.every(r=>r[0]==='—'&&+r[2]===hosts.length-1&&r[3]==='0'&&r[4]==='缺少情景'&&r[5]==='—'),'无实测时不应出现匹配');
    check(metrics===cuts.length&&(policy==='isolated'?shared===0:shared>0),'策略 '+shared+' / '+count);
    if(layout)check(document.documentElement.scrollWidth===document.documentElement.clientWidth,'溢出');
    check(!getProductionReport(data).canDeploy,'门禁');
    const cn=data.tenantPlans.map(t=>t.cnPerAz);
    trace.push({phase,cn,count,shared,metrics,shortage:cuts.filter(r=>r[12]==='不足').length});
    return {cn,rowsByName};
  }
  const action=(i,delta)=>document.querySelector('[data-index="'+i+'"][data-action="'+(delta?'adjust':'auto')+'-business-cn"]'+(delta?'[data-delta="'+delta+'"]':'')).click();
  const first=sample('自动');
  action(2,-1);
  const reduced=sample('调减三');
  action(3,1);
  const edited=sample('调增四');
  const [a,b,c,d]=first.cn;
  check(same(reduced.cn,[a,b,c-1,d])&&same(edited.cn,[a,b,c-1,d+1]),'第三、四租户联动');
  check(same(edited.cn,[6,6,5,7]),'每中心 CN 数量');
  action(2);action(3);
  check(same(first,sample('恢复')),'恢复');
  action(2,-1);action(3,1);
  check(same(edited,sample('重新调整')),'导出前复核');
  return {policy,checks,trace,rows:edited.rowsByName,overflow:layout?document.documentElement.scrollWidth-document.documentElement.clientWidth:null};
};
