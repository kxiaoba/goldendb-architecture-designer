(function(){'use strict';const $=id=>document.getElementById(id),api=globalThis.GoldenDBFixed;let current=null;
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const draftLabel='不可采购草稿';
function leaderText(r){const b=r.primaryBalance;if(!b)return '主均衡未评估';if(!b.optimal||!b.applied)return '主均衡未完成（'+escape(b.status)+'），原落位保留';return 'DN 主分布：'+b.after.tenants.map(t=>escape(t.tenantId)+' / '+escape(t.domainId)+'主数差'+t.spread).join('；')+'；各中心全租户主数差 '+b.after.domains.map(d=>d.spread).join(' / ')+'。均衡范围为对应中心全部DN池主机（含该租户0主的主机），保持同Group副本宿主机集合；仅计数，不代表负载均衡。';}
function leaderDetails(r){const b=r.primaryBalance;return '<div class="leader-balance"><p>'+leaderText(r)+'</p>'+(b?.after?'<details><summary>逐租户主分布与计数目标</summary>'+b.after.tenants.map(t=>'<p>'+escape(t.tenantId)+'：'+t.hosts.map(h=>escape(h.hostId)+' '+h.leaders+'主').join('；')+'</p>').join('')+'</details>':'')+'</div>';}
const siteNames = ['本地A', '同城B'];
const roleTypes = ['DN', 'CN', 'GTM', '管理', '运维CN'];

function siteInventory(r) {
  return siteNames.map((name, site) => {
    const hosts = r.hosts.filter(h => h.site === site);
    const components = hosts.flatMap(h => h.components);
    const counts = Object.fromEntries(roleTypes.map(type => [type, components.filter(c => c.type === type).length]));
    const dn = components.filter(c => c.type === 'DN');
    return {
      name, hosts: hosts.length, unused: hosts.filter(h => h.components.length === 0).length,
      components: components.length, counts, dnPrimary: dn.filter(c => c.role === '主').length,
      dnGroups: new Set(dn.map(c => c.group)).size
    };
  });
}

function siteSummary(r) {
  if (!r.audit.passed) return '';
  return '<div class="fixed-site-summary" aria-label="逐机房落位汇总">' + siteInventory(r).map(site => `
    <article data-site-summary>
      <h3>${site.name}</h3>
      <p>规划主机 ${site.hosts} 台 · 无实例落位 ${site.unused} 台 · 组件 ${site.components} 个</p>
      <p>${roleTypes.map(type => type + ' ' + site.counts[type]).join(' · ')}</p>
      <p>DN 主 ${site.dnPrimary} 个 · 覆盖 ${site.dnGroups} Group</p>
    </article>`).join('') + '</div>';
}

function table(r) {
  const rows = r.hosts.map(host => `<tr data-host-id="${escape(host.id)}">
    <td>${escape(host.id)}</td><td>${siteNames[host.site]}</td><td>${escape(host.pool)}</td>
    <td>${host.components.length}</td><td>${host.components.map(component =>
      `<span class="fixed-instance" data-instance-id="${escape(component.id)}">${escape(component.id)} · ${escape(component.role)}</span>`
    ).join('') || '无实例落位'}</td></tr>`).join('');
  const legend = r.config.tenants.map(tenant => `<li><strong>${escape(tenant.id)}</strong> · ${escape(tenant.name)}</li>`).join('');
  return `<p class="fixed-legend-label">租户名称对照（按实例 ID 中的租户编号）</p><ul class="fixed-tenant-legend">${legend}</ul>
    <div class="fixed-host-scroll" tabindex="0" aria-label="可横向滚动的逐机落位">
      <table class="fixed-host-deployment"><thead><tr>${['服务器','机房','组件池','组件数','实例与主从'].map(label =>
        `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
    </div>`;
}

function diagram(r) {
  if (!r.audit.passed) return '<p>无完整可行落位，不生成成功组网图。</p>';
  const sites = siteInventory(r).map((site, index) => {
    const x = 42 + index * 590, text = x + 24;
    return `<g data-site-summary="${site.name}">
      <rect x="${x}" y="160" width="526" height="258" rx="14" fill="white" stroke="#97b6c0"/>
      <text x="${text}" y="203" font-size="24" font-weight="bold">${site.name}</text>
      <text x="${text}" y="243" font-size="18">规划主机 ${site.hosts} 台 · 无实例落位 ${site.unused} 台</text>
      <text x="${text}" y="279" font-size="18">组件 ${site.components} 个 · 业务 CN ${site.counts.CN} · GTM ${site.counts.GTM}</text>
      <text x="${text}" y="315" font-size="18">DN ${site.counts.DN} · 管理 ${site.counts['管理']} · 运维 CN ${site.counts['运维CN']}</text>
      <text x="${text}" y="351" font-size="18">DN 主 ${site.dnPrimary} 个 · 覆盖 ${site.dnGroups} Group</text>
      <text x="${text}" y="387" font-size="16" fill="#526f7a">逐台角色和稳定实例 ID 见部署清单</text>
    </g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 565" role="img" aria-label="GoldenDB双机房逻辑组网">
    <metadata>${escape(JSON.stringify(r.productionReview || {}))}</metadata>
    <rect width="1200" height="565" fill="#f1f6f7"/>
    <g fill="#193744" font-family="sans-serif">
      <text x="42" y="42" font-size="25" font-weight="bold">不可采购草稿 · GoldenDB 双机房逻辑组网</text>
      <rect x="360" y="70" width="480" height="52" rx="10" fill="#193f50"/>
      <text x="600" y="102" text-anchor="middle" fill="white" font-size="19">业务应用 / 访问路由（实际配置待核）</text>
      <path d="M450 122 L305 159 M750 122 L895 159" fill="none" stroke="#087d86" stroke-width="2"/>
      ${sites}
      <path d="M568 302 H632" stroke="#087d86" stroke-dasharray="5 4" stroke-width="3"/>
      <text x="42" y="460" font-size="17">A ↔ B：管理、GTM 与 DN 链路示意。确认策略、仲裁和故障接管待核。</text>
      <text x="42" y="498" font-size="17" fill="#805725">生产设计门禁：${escape(r.productionReview?.status || '未评估')}。实物、性能和恢复待独立验收。</text>
      <text x="42" y="536" font-size="16" fill="#526f7a">规划主机与组件数来自当前逐机目录。实际 IP、端口和网络配置待补。</text>
    </g></svg>`;
}
function read(){return {serverCount:$('serverCount').value,maxComponents:$('maxComponents').value,managementReplicas:$('managementReplicas').value,opsCn:$('opsCn').value,primaryPolicy:$('primaryPolicy').value,shareCn:$('shareCn').checked,mixCnGtm:$('mixCnGtm').checked,tenants:[...$('tenants').children].map(row=>Object.fromEntries([...row.querySelectorAll('input')].map(i=>[i.dataset.key,i.value])))};}
function capabilityFacts(r){
 const placements=types=>r.hosts.flatMap(h=>h.components.filter(c=>types.includes(c.type)).map(c=>({id:c.id,tenant:c.tenant,group:c.group,role:c.role,hostId:h.id,site:h.site})));
 return {
  deployment:{entry:"fixed",mode:"symmetric-two-site",environment:"production-planning",hostCount:r.config.serverCount,sites:2},
  dn:{tenants:r.config.tenants.map(t=>({id:t.id,shards:t.shards,replicas:t.dnReplicas})),placements:placements(["DN"])},
  gtm:{kind:"dedicated",tenants:r.config.tenants.map(t=>({id:t.id,replicas:t.gtmReplicas})),placements:placements(["GTM"])},
  management:{count:r.config.managementReplicas,roleModel:"固定工具抽象一主多从，真实管理子组件与选主待版本核验",placements:placements(["管理"]).map(p=>({...p,tenant:"cluster"}))},
  cn:{tenants:r.config.tenants.map(t=>({id:t.id,count:t.cn})),placements:placements(["CN"])},
  cohosting:{maxComponents:r.config.maxComponents,shareCn:r.config.shareCn,mixCnGtm:r.config.mixCnGtm,hosts:r.hosts.map(h=>({id:h.id,components:h.components.map(c=>c.id).sort()}))},
  operations:{count:r.config.opsCn,scope:"跨租户运维权限与接入方式须专门核验",placements:placements(["运维CN"]).map(p=>({...p,tenant:"cluster-operations"}))}
 };
}
function context(r){const snapshot=JSON.parse(JSON.stringify(r));delete snapshot.productionReview;snapshot.productionStatus="未评估";return {entry:"fixed",structuralStatus:r.audit.passed?"passed":"blocked",replicaGroups:replicaGroups(r),components:api.componentDirectory(r.hosts),capabilityFacts:capabilityFacts(r),hostIds:r.hosts.map(h=>h.id),demands:r.hosts.map(h=>({id:h.id,cpuPhysicalCores:null,memoryValue:null,diskValue:null,diskKnown:false})),hostZones:r.hosts.map(h=>({id:h.id,zone:String(h.site)})),snapshot};}
function replicaGroups(r){
 const groups=[];
 for(const t of r.config.tenants){
  for(let n=1;n<=t.shards;n++)groups.push({id:t.id+"-DN-G"+n,type:"DN",label:t.name+" Group "+n,expectedKeys:Array.from({length:t.dnReplicas},(_,i)=>t.id+"-DN-G"+n+"-R"+(i+1))});
  if(t.gtmReplicas)groups.push({id:t.id+"-GTM",type:"GTM",label:t.name+" GTM",expectedKeys:Array.from({length:t.gtmReplicas},(_,i)=>t.id+"-GTM-R"+(i+1))});
 }
 if(r.config.managementReplicas)groups.push({id:"MGR",type:"MGR",label:"管理平面部署单元",expectedKeys:Array.from({length:r.config.managementReplicas},(_,i)=>"MGR-R"+(i+1))});
 return groups.map(g=>({...g,keyKind:"id"}));
}
function membershipReview(r){const c=context(r),material=GoldenDBProductionView.material(c),parent=GoldenDBProductionView.report(c),report=parent.membershipReport||GoldenDBComponentMembership.evaluate(material?.replicaMembership,c,material);return parent.errorCount?GoldenDBComponentMembership.withdraw(report):report;}
function sharedScopeReview(r){const c=context(r),m=GoldenDBProductionView.material(c),parent=GoldenDBProductionView.report(c),report=parent.sharedScopeReport||GoldenDBSharedFaultScopes.evaluate(m?.sharedFaultScopes,c,m);return parent.errorCount?GoldenDBSharedFaultScopes.withdraw(report):report;}
function faultAudit(r){
 const c=context(r),groups=c.replicaGroups,material=GoldenDBProductionView.material(c);let bound=false;
 try{bound=!!material&&GoldenDBProductionContract.canonical(material.design?.snapshot)===GoldenDBProductionContract.canonical(c.snapshot);}catch{}
 return GoldenDBFaultDomains.evaluate({groups,hosts:c.hostZones.map(h=>({...h,zoneLabel:h.zone==='0'?'本地A':'同城B'})),components:c.components.map(x=>({...x,memberKey:x.id}))},material?.topology,bound);
}
function powerConditionReview(r){const c=context(r),m=GoldenDBProductionView.material(c),parent=GoldenDBProductionView.report(c),report=parent.powerReport||GoldenDBPowerConditions.evaluate(m?.powerConditions,c,m,sharedScopeReview(r));return parent.errorCount?GoldenDBPowerConditions.withdraw(report):report;}
function networkFailureReview(r){const c=context(r),m=GoldenDBProductionView.material(c),parent=GoldenDBProductionView.report(c),report=parent.networkFailureReport||GoldenDBNetworkFailureConditions.evaluate(m?.networkFailureConditions,c,m,sharedScopeReview(r));return parent.errorCount?GoldenDBNetworkFailureConditions.withdraw(report):report;}
function routingSnapshotReview(r){const c=context(r),m=GoldenDBProductionView.material(c),parent=GoldenDBProductionView.report(c),report=parent.routingSnapshotReport||GoldenDBNetworkRoutingSnapshots.evaluate(m?.networkRoutingSnapshots,c,m,networkFailureReview(r));return parent.errorCount?GoldenDBNetworkRoutingSnapshots.withdraw(report):report;}
function controlStorageReview(r){const c=context(r),m=GoldenDBProductionView.material(c),parent=r.productionReview,report=parent.controlStorageReport||GoldenDBControlStorageBom.evaluate(m?.controlStorageBom,c,m,controlBomReview(r));return parent.errorCount?GoldenDBControlStorageBom.withdraw(report):report;}
function controlBomReview(r){const c=context(r),m=GoldenDBProductionView.material(c),parent=GoldenDBProductionView.report(c),report=parent.controlBomReport||GoldenDBControlResourceBom.evaluate(m?.controlResourceBom,c,m,membershipReview(r));return parent.errorCount?GoldenDBControlResourceBom.withdraw(report):report;}
function faultHtml(r){return GoldenDBFaultDomains.html(faultAudit(r))+GoldenDBComponentMembership.html(membershipReview(r))+GoldenDBControlResourceBom.html(controlBomReview(r))+GoldenDBControlStorageBom.html(controlStorageReview(r))+GoldenDBSharedFaultScopes.html(sharedScopeReview(r))+GoldenDBPowerConditions.html(powerConditionReview(r))+GoldenDBNetworkFailureConditions.html(networkFailureReview(r))+GoldenDBNetworkRoutingSnapshots.html(routingSnapshotReview(r));}
function refreshReview(){if(!current)return;GoldenDBProductionView.update(context(current),refreshReview);current.productionReview=GoldenDBProductionView.report(context(current));current.productionStatus=current.productionReview.productionStatus;const status=$("result").querySelector(".status");if(status)status.textContent=(current.audit.passed?current.structuralStatus:"结构约束未通过")+" · 生产准入"+current.productionStatus;$("network").innerHTML=diagram(current);$("faultDiagnostics").innerHTML=faultHtml(current);}
function invalidate(){current=null;GoldenDBProductionView.update(null,render);for(const id of ['downloadJson','downloadReport','downloadNetwork','exportClusterPackage'])$(id).disabled=true;$('result').innerHTML='<p class="warning">参数已修改，旧结果已失效。请重新计算并核对。</p>';$('network').textContent='等待计算';$('hosts').textContent='等待计算';$('faultDiagnostics').textContent='等待有效计算';}
function render(){invalidate();try{const r=api.plan(read());current=r;refreshReview();const fail=!r.audit.passed;$('result').innerHTML=`<p class="status">${fail?'结构约束未通过':escape(r.structuralStatus)} · 生产准入${escape(r.productionStatus)}</p><div class="cards"><div class="card">库存服务器<b>${r.config.serverCount}</b></div><div class="card">约束所需服务器<b>${r.requiredServers}</b></div><div class="card">全部组件<b>${r.total??'未完整落位'}</b></div><div class="card">单机实际上限<b>${r.audit.maxComponents??'-'} / ${r.config.maxComponents}</b></div></div>${fail?'<p class="error">'+r.audit.errors.map(e=>escape(e.detail)).join('<br>')+'</p>':'<p>DN '+r.summary.DN+'；业务CN '+r.summary.CN+'；GTM '+r.summary.GTM+'；管理 '+r.summary['管理']+'；额外运维CN '+r.summary['运维CN']+'。业务 CN 为每租户两侧合计后等分。空闲服务器 '+r.freeHosts+'台。</p>'}<p class="warning">不可采购草稿；${r.config.primaryPolicy==="centerA"?"正常主全部在本地 A，A 失效需要批量提升。":"DN 主按租户跨 A/B 轮换；管理及 GTM 主保留在 A。"} 等分数据副本失去一侧后不构成普通简单多数；实际 GoldenDB 选主未评估。</p>${siteSummary(r)}${leaderDetails(r)}<div class="warning">${r.warnings.map(escape).join('<br>')}</div><details><summary>各机房池数量下界及完整落位核验</summary><pre>${escape(JSON.stringify({requirements:r.requirements,audit:r.audit},null,2))}</pre></details>`;$('network').innerHTML=diagram(r);$('hosts').innerHTML=fail?'库存不足，禁止展示部分落位为成功方案。':table(r);$('downloadJson').disabled=false;$('exportClusterPackage').disabled=false;$('downloadReport').disabled=fail;$('downloadNetwork').disabled=fail;}catch(e){$('result').innerHTML='<p class="error">'+escape(e.message)+'</p>';}}
function download(name,data,type){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function reset(){const c=api.defaults;for(const key of ['serverCount','maxComponents','managementReplicas','opsCn'])$(key).value=c[key];$('primaryPolicy').value=c.primaryPolicy??'centerA';$('shareCn').checked=c.shareCn;$('mixCnGtm').checked=c.mixCnGtm;$('tenants').innerHTML=c.tenants.map(t=>'<tr>'+['name','shards','cn','dnReplicas','gtmReplicas'].map(k=>'<td><input data-key="'+k+'" type="'+(k==='name'?'text':'number')+'" value="'+escape(t[k])+'"></td>').join('')+'</tr>').join('');render();}
$('exportClusterPackage').onclick=()=>{if(current){refreshReview();const c=context(current);download(draftLabel+'-GoldenDB-本集群规划包.json',JSON.stringify(GoldenDBDrspBoundary.createPackage(c,current.hosts.map(h=>({id:h.id,spec:null})),GoldenDBProductionView.material(c),current.productionReview),null,2),'application/json');}};
$('run').onclick=render;$('reset').onclick=reset;document.querySelector('.inputs').addEventListener('input',invalidate);$('primaryPolicy').addEventListener('change',invalidate);$('downloadJson').onclick=()=>{if(current){refreshReview();download(draftLabel+'-GoldenDB-约束诊断.json',JSON.stringify({exportStatus:draftLabel,...current,faultDomainDiagnostics:faultAudit(current),membershipReview:membershipReview(current),membershipFaults:GoldenDBComponentMembership.faultRows(membershipReview(current),faultAudit(current)),controlBomReview:controlBomReview(current),controlStorageReview:controlStorageReview(current),routingSnapshotReview:routingSnapshotReview(current),networkFailureReview:networkFailureReview(current),powerConditionReview:powerConditionReview(current),sharedScopeReview:sharedScopeReview(current),sharedMemberExposure:GoldenDBSharedFaultScopes.projectMembers(sharedScopeReview(current),membershipReview(current))},null,2),'application/json');}};$('downloadNetwork').onclick=()=>{if(current?.audit.passed){refreshReview();download(draftLabel+'-GoldenDB-逻辑组网.svg',diagram(current),'image/svg+xml');}};function deploymentReport(r) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>不可采购草稿 · GoldenDB部署清单</title>
    <style>
      *{box-sizing:border-box}body{font-family:sans-serif;margin:24px;color:#193744}
      p,li,td,th{line-height:1.5;overflow-wrap:anywhere}h1{font-size:24px}
      table{width:100%;border-collapse:collapse}td,th{padding:7px;border:1px solid #ccd8dd;text-align:left;vertical-align:top}
      svg{width:100%;height:auto}.fixed-site-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
      .fixed-site-summary article{border:1px solid #9cb6bf;padding:10px}.fixed-site-summary h3,.fixed-site-summary p{margin:3px 0}
      .fixed-host-scroll,.fault-diagnostics-scroll{max-width:100%;overflow:auto}
      .fixed-host-deployment{min-width:650px}.fixed-instance{display:block}
      .fixed-tenant-legend{padding-left:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere}
      .fault-diagnostics table{min-width:1000px}
      @media(max-width:600px){body{margin:14px}.fixed-site-summary{grid-template-columns:1fr}}
      @media print{
        @page{size:A4 landscape;margin:12mm}
        body{margin:0;font-size:9pt}.fixed-site-summary{grid-template-columns:repeat(2,minmax(0,1fr))}
        .fixed-host-scroll,.fault-diagnostics-scroll{overflow:visible}
        table,.fixed-host-deployment,.fault-diagnostics table{min-width:0;table-layout:fixed}
        thead{display:table-header-group}tr,.fixed-site-summary article,svg{break-inside:avoid}
        th,td{padding:4px}h2,h3{break-after:avoid-page}
        .fixed-instance{display:inline-block;max-width:100%;margin-right:12px}
        .fixed-host-deployment th:nth-child(1),.fixed-host-deployment th:nth-child(2),.fixed-host-deployment th:nth-child(4){width:11%}
        .fixed-host-deployment th:nth-child(3){width:20%}
      }
    </style>
    <h1>不可采购草稿 · GoldenDB固定数量约束清单</h1>
    <p>结构约束通过。生产准入${escape(r.productionStatus)}。组件 ${r.total} 个，规划主机 ${r.hosts.length} 台。</p>
    ${siteSummary(r)}<h2>逐服务器清单</h2>${table(r)}
    <h2>双机房逻辑组网</h2>${diagram(r)}
    <h2>评审与待核事项</h2><p>${r.warnings.map(escape).join('<br>')}</p>
    ${GoldenDBProductionView.html(r.productionReview)}${leaderDetails(r)}${faultHtml(r)}</html>`;
}
$('downloadReport').onclick=()=>{if(current?.audit.passed){refreshReview();download(draftLabel+'-GoldenDB-部署清单.html',deploymentReport(current),'text/html');}};
rootExpose();function rootExpose(){globalThis.GoldenDBFixedView={table,diagram,leaderText,leaderDetails,faultAudit,membershipReview,sharedScopeReview,powerConditionReview,networkFailureReview,routingSnapshotReview,controlBomReview,controlStorageReview,context,getCurrent:()=>current};}reset();
})();
