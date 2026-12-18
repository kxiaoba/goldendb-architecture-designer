(function(){'use strict';const $=id=>document.getElementById(id),api=globalThis.GoldenDBFixed;let current=null;
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const draftLabel='不可采购草稿';
const rebuildEvidence=globalThis.GoldenDBFixedDnRebuildEvidence;
let rebuildReadGeneration=0;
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
  const target=targetLabel(r);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 603" role="img" aria-label="GoldenDB双机房逻辑组网">
    <metadata>${escape(JSON.stringify(r.productionReview || {}))}</metadata>
    <rect width="1200" height="603" fill="#f1f6f7"/>
    <g fill="#193744" font-family="sans-serif">
      <text x="42" y="42" font-size="25" font-weight="bold">不可采购草稿 · GoldenDB 双机房逻辑组网</text>
      <rect x="360" y="70" width="480" height="52" rx="10" fill="#193f50"/>
      <text x="600" y="102" text-anchor="middle" fill="white" font-size="19">业务应用 / 访问路由（实际配置待核）</text>
      <path d="M450 122 L305 159 M750 122 L895 159" fill="none" stroke="#087d86" stroke-width="2"/>
      ${sites}
      <path d="M568 302 H632" stroke="#087d86" stroke-dasharray="5 4" stroke-width="3"/>
      <text x="42" y="460" font-size="17">A ↔ B：管理、${r.summary.GTM?'GTM 与 ':''}DN 链路示意。确认策略、仲裁和故障接管待核。</text>
      <text x="42" y="498" font-size="17" fill="#805725">生产设计门禁：${escape(r.productionReview?.status || '未评估')}。实物、性能和恢复待独立验收。</text>
      <text x="42" y="536" font-size="15" fill="#526f7a">规划主机与组件数来自当前逐机目录。实际 IP、端口和网络配置待补。</text>
      <text x="42" y="574" font-size="15" fill="#526f7a"${target.length>80?' textLength="1100" lengthAdjust="spacingAndGlyphs"':''}>${escape(target)}</text>
    </g></svg>`;
}
function read(){return {serverCount:$('serverCount').value,maxComponents:$('maxComponents').value,managementReplicas:$('managementReplicas').value,opsCn:$('opsCn').value,primaryPolicy:$('primaryPolicy').value,shareCn:$('shareCn').checked,mixCnGtm:$('mixCnGtm').checked,tenants:[...$('tenants').children].map(row=>Object.fromEntries([...row.querySelectorAll('input')].map(i=>[i.dataset.key,i.value])))};}
const fixedTopology='local2az';
function readTarget(){
 const key=$('fixedPlanningProduct').value;
 if(!key)return null;
 const result=GoldenDBVersionCapabilities.assessPlanningDeployment({
  key,rawBuild:$('fixedPlanningBuild').value,carrier:'physical',topology:fixedTopology,entry:'fixed'
 });
 if(!result.canPlan){
  const field=result.field==='planningBuild'?'fixedPlanningBuild':'fixedPlanningProduct';
  $(field).setAttribute('aria-invalid','true');
  $(field).focus();
  throw new Error(result.issue);
 }
 const {productId,targetVersion,mode,label}=result.product;
 return {key,productId,targetVersion,mode,label};
}
function targetLabel(r){
  if(!r.product)return '仅数量结构诊断 · 目标产品和构建未绑定';
 const labels={centralized:'集中式',distributed:'分布式',mixed:'集中式 + 分布式（混合）'};
 return r.product.label+' · '+r.product.targetVersion+' · 实际租户形态 '+labels[r.deploymentShape]+'（构建支持待核）';
}
function updateTargetInputs(){
 $('fixedPlanningBuild').disabled=!$('fixedPlanningProduct').value;
 for(const id of ['fixedPlanningProduct','fixedPlanningBuild'])$(id).removeAttribute('aria-invalid');
}
function capabilityFacts(r){
 const placements=types=>r.hosts.flatMap(h=>h.components.filter(c=>types.includes(c.type)).map(c=>({id:c.id,tenant:c.tenant,group:c.group,role:c.role,hostId:h.id,site:h.site})));
 return {
  deployment:{entry:"fixed",mode:"symmetric-two-site",environment:"production-planning",hostCount:r.config.serverCount,sites:2},
  dn:{tenants:r.config.tenants.map(t=>({id:t.id,shards:t.shards,replicas:t.dnReplicas})),placements:placements(["DN"])},
  gtm:{kind:r.config.tenants.some(t=>t.gtmReplicas>0)?"dedicated":"none",tenants:r.config.tenants.map(t=>({id:t.id,replicas:t.gtmReplicas})),placements:placements(["GTM"])},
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
const rebuildReports=new WeakMap();
const reserveReports=new WeakMap();
function dnReserveHtml(r){
 const v=reserveReports.get(r);
 if(!v)return '';
 const title='<h3>DN 可计入的重建位置</h3>';
 if(!v.evaluated)return title+'<p class="error">'+escape(v.issues.join(' '))+'</p>';
 const hosts=v.hosts.map(h=>'<tr><td>'+escape(h.hostId)+'</td><td>'+escape(h.physicalId??'待绑定')+'</td><td>'+h.free+
   '</td><td>'+h.counted+'</td><td>'+escape(h.reason)+(h.reason==='资料待补'&&v.bound?' · '+escape(h.missing.join('、')):'')+'</td></tr>').join('');
 const rows=v.cases.map(c=>'<tr data-reserve-loss="'+escape(c.lostHosts[0])+'"><td>'+escape(c.lostHosts[0])+'</td><td>'+c.lostCopies+'</td><td>'+c.matched+
   '</td><td>'+c.gap+'</td><td>'+c.assignments.map(a=>escape(a.id)+' → '+escape(a.target??'未落实')).join('<br>')+'</td></tr>').join('');
 const stress=v.powerCases.map(c=>{
  const detail=c.complete?c.rows.map(a=>siteNames[a.site]+'失去 '+a.lostCopies+' 个副本，'+(a.gap===null?a.reason:'按申报余量缺 '+a.gap+' 个位置')).join('。')||'未涉及 DN 宿主机':'范围未齐，缺口未评估';
  return '<li>'+escape(c.id)+' · '+(c.complete?'排除 ':'已知涉及 ')+c.affected.length+' 台。'+escape(detail)+(c.withoutSource?.length?'。无域外源候选的分片数 '+c.withoutSource.length:'')+'</li>';
 }).join('');
 return title+'<p class="'+(v.gaps?'error':'warning')+'">若要求单机失效后在同中心补齐，结论为<strong>'+escape(v.decision)+
   '</strong>。共 '+v.cases.length+' 个情景，明确有缺口 '+v.gaps+' 个，证据不足 '+v.pending+' 个。业务接管未评估。</p>'+
   '<p>只按同一库存中已申报资源、网络和许可的剩余位置试排。'+(v.bound?'已匹配库存 '+escape(v.inventorySource)+'，来源待人工核实。':'尚未导入资格清单，未申报的位置按零计入。')+'</p>'+
   '<details><summary>查看候选主机与逐机重建缺口</summary><div class="fixed-host-scroll">'+
   (hosts?'<table><thead><tr><th>候选主机</th><th>资产</th><th>空位</th><th>计入</th><th>依据</th></tr></thead><tbody>'+hosts+'</tbody></table>':'<p>原 DN 池与空闲主机均无剩余位置。</p>')+
   '<table><thead><tr><th>失效主机</th><th>待补</th><th>已试排</th><th>未落实</th><th>各副本目标</th></tr></thead><tbody>'+rows+'</tbody></table></div></details>'+
   '<h4>共用电源压力情景</h4>'+(stress?'<p>假设所选电源范围内的主机和供电预算不足的主机同时不可用，跨机柜合并去重。实际断电和持续运行能力待验证。</p><ul>'+stress+'</ul>':'<p>未评估。请在高级校验材料中补充电源作用域及对应情景。机柜不同不能证明供电独立。</p>');
}
function dnRebuild(r){
 const key=JSON.stringify([r.config,r.hosts,r.audit.passed]);
 if(rebuildReports.get(r)?.key!==key)rebuildReports.set(r,{key,value:api.assessDnRebuild(r)});
 return rebuildReports.get(r).value;
}
function cnHostLossHtml(r){
 const review=api.assessCnHostLoss(r);
 if(!review.evaluated)return '<p data-cn-host-loss>CN 单机失效未评估。'+escape(review.reason)+'</p>';
 const rows=review.cases.map(c=>{
   const tenants=c.affected.map(t=>escape(t.id+' · '+t.name+'　'+t.before+' → '+t.remaining+(t.remaining===0?'（本中心无剩余 CN）':''))).join('<br>');
   return '<tr data-cn-loss="'+escape(c.hostId)+'"><td>'+siteNames[c.site]+'</td><td>'+escape(c.hostId)+
    '</td><td>'+c.affected.length+'</td><td>'+tenants+'</td><td>'+escape(c.other.join('、')||'无')+'</td></tr>';
 }).join('');
 return '<section data-cn-host-loss><h3>CN 单机失效影响</h3><p>逐台检查 '+review.cases.length+
   ' 台业务 CN 主机。单台失效最多影响 '+review.maxAffected+' 个租户，'+review.noLocalCn+
   ' 种情景下至少一个租户在本中心无剩余 CN。</p><p>只统计本中心已落位的业务 CN。固定数量方案未提供逐机 CPU、内存、净盘、IOPS、链路和吞吐依据，剩余 TPS 与 QPS 未评估。</p>'+
   '<details><summary>查看各主机及受影响租户</summary><div class="fixed-host-scroll"><table><thead><tr><th>中心</th><th>失效主机</th><th>租户数</th><th>租户及本中心 CN 数（失效前 → 失效后）</th><th>同机其他实例</th></tr></thead><tbody>'+
   rows+'</tbody></table></div></details></section>';
}
function dnRebuildHtml(r){
 const report=dnRebuild(r),siteName=site=>site===0?'本地A':'同城B';
 if(!report.evaluated)return '<p data-dn-rebuild>DN 单机重建未评估。'+escape(report.reason)+'</p>';
 const sites=report.sites.map(v=>'<li>'+siteName(v.site)+'：'+v.existingGapCases+' / '+v.cases+
  ' 个单机失效情景有缺口，现有 DN 池最多缺 '+v.maxExistingGap+' 个位置。假设 '+v.unassignedHosts+
  ' 台同中心空闲规划主机符合 DN 条件，最多仍缺 '+v.maxConditionalGap+' 个位置。</li>').join('');
 const rows=report.cases.map(v=>'<tr><td>'+siteName(v.site)+'</td><td>'+escape(v.lostHost)+'</td><td>'+v.lostCopies+
  '</td><td>'+v.existingGap+'</td><td>'+v.conditionalGap+'</td></tr>').join('');
 return '<section data-dn-rebuild><h3>DN 单机失效后的同中心重建位置</h3><ul>'+sites+
  '</ul><p>保留幸存副本的原落位，按单机组件上限和同组反亲和计算。空闲规划主机需另核净盘、资源、网络和许可。结果仅覆盖位置，实际选主、复制恢复、业务接管和 RPO/RTO 待实测。</p>'+
  '<details><summary>逐宿主机检查</summary><div class="fixed-host-scroll"><table><thead><tr><th>中心</th><th>失效主机</th><th>丢失副本</th><th>现有 DN 池缺口</th><th>空闲主机假设下缺口</th></tr></thead><tbody>'+
  rows+'</tbody></table></div></details></section>';
}
function faultHtml(r){return GoldenDBFaultDomains.html(faultAudit(r))+GoldenDBComponentMembership.html(membershipReview(r))+GoldenDBControlResourceBom.html(controlBomReview(r))+GoldenDBControlStorageBom.html(controlStorageReview(r))+GoldenDBSharedFaultScopes.html(sharedScopeReview(r))+GoldenDBPowerConditions.html(powerConditionReview(r))+GoldenDBNetworkFailureConditions.html(networkFailureReview(r))+GoldenDBNetworkRoutingSnapshots.html(routingSnapshotReview(r));}
let reserveInput=null,reserveGeneration=0;
function clearReserve(){
 if(current)reserveReports.delete(current);
 ++reserveGeneration;
 reserveInput=null;
 $('reserveFile').value='';
 $('reserveStatus').textContent='';
 $('dnReserveResult').innerHTML='';
 $('downloadReserveInventory').disabled=$('downloadReserve').disabled=$('reserveFile').disabled=true;
}
function reserveContext(r){
 const c=context(r);
 return {plan:c.snapshot,inventory:GoldenDBDrspBoundary.boundInventory(c,GoldenDBProductionView.material(c))};
}
function paintReserve(r){
 if(!r?.audit.passed)return;
 $('downloadReserveInventory').disabled=false;
 const {plan,inventory}=reserveContext(r);
 const report=rebuildEvidence.reserveReview(plan,inventory,reserveInput,r.productionReview);
 reserveReports.set(r,report);
 $('dnReserveResult').innerHTML=dnReserveHtml(r);
 $('reserveFile').disabled=$('downloadReserve').disabled=!!r.productionReview.errorCount;
}
$('downloadReserveInventory').onclick=()=>{
 if(!current?.audit.passed)return;
 try{
  // Start a blank inventory exercise. Never modify imported claims or bind them to new hardware.
  const blank=GoldenDBProductionContract.template(context(current));
  blank.capabilities=null;
  const data=JSON.stringify(blank,null,2);
  if(new TextEncoder().encode(data).length>GoldenDBProductionContract.LIMIT)throw Error('库存模板超过高级校验材料的容量限制。');
  if(download(draftLabel+'-GoldenDB-DN库存模板.json',data,'application/json'))$('reserveStatus').textContent='已下载独立空白模板。请填写 topology 和 evidence 中 inventory 的 source，再从高级校验材料导入。';
 }catch(error){$('reserveStatus').textContent=error.message;}
};
$('downloadReserve').onclick=()=>{
 try{
  const {plan,inventory}=reserveContext(current);
  const template=rebuildEvidence.reserveTemplate(plan,inventory);
  if(!template.hosts.length)throw Error('无可填写的剩余位置，请先调整主机数量或部署约束。');
  const data=JSON.stringify(template,null,2);
  if(new TextEncoder().encode(data).length>rebuildEvidence.LIMITS.bytes)throw Error('资格清单超过 8 MiB，请缩小核对范围。');
  if(download(draftLabel+'-GoldenDB-DN备用资格.json',data,'application/json'))$('reserveStatus').textContent='已导出，请逐机填写后回读。';
 }catch(error){$('reserveStatus').textContent=error.message;}
};
$('reserveFile').onchange=async()=>{
 const ticket=++reserveGeneration,r=current,file=$('reserveFile').files[0];
 reserveInput=null;
 paintReserve(r);
 $('reserveStatus').textContent=file?'正在核对，旧资格已撤下。':'';
 if(!file||!r?.audit.passed)return;
 try{
  if(file.size>rebuildEvidence.LIMITS.bytes)throw Error('资格清单超过 8 MiB。');
  const bytes=await file.arrayBuffer();
  if(ticket!==reserveGeneration||r!==current)return;
  const value=rebuildEvidence.read(new Uint8Array(bytes));
  if(!value)throw Error('资格清单内容无效。');
  reserveInput=value;
  paintReserve(r);
  const v=reserveReports.get(r);
  $('reserveStatus').textContent=v.bound?'已匹配当前方案和库存。':v.issues.join(' ');
 }catch(error){
  if(ticket!==reserveGeneration||r!==current)return;
  reserveInput=null;
  paintReserve(r);
  $('reserveStatus').textContent='回读失败，旧资格已撤下。'+error.message;
 }
};
function refreshReview(){if(!current)return;GoldenDBProductionView.update(context(current),()=>{clearRebuildRead();clearReserve();refreshReview();});current.productionReview=GoldenDBProductionView.report(context(current));current.productionStatus=current.productionReview.productionStatus;const status=$("result").querySelector(".status");if(status)status.textContent=(current.audit.passed?current.structuralStatus:"结构约束未通过")+" · 生产准入"+current.productionStatus;$("network").innerHTML=diagram(current);$("faultDiagnostics").innerHTML=faultHtml(current);paintReserve(current);}
function invalidate(){clearReserve();updateTargetInputs();current=null;GoldenDBProductionView.update(null,render);for(const id of ['downloadJson','downloadReport','downloadNetwork','exportClusterPackage','downloadDnRebuildEvidence','downloadMembers'])$(id).disabled=true;$('result').innerHTML='<p class="warning">参数已修改，旧结果已失效。请重新计算并核对。</p>';$('network').textContent='等待计算';$('hosts').textContent='等待计算';$('faultDiagnostics').textContent='等待有效计算';$('dnRebuildExportStatus').textContent='';clearRebuildRead();$('dnRebuildEvidenceFile').disabled=true;}
function render(){invalidate();try{const product=readTarget();
 const planned=api.plan({...read(),productMode:product?.mode});
 const tenants=planned.config.tenants;
 const deploymentShape=product?GoldenDBVersionCapabilities.effectiveDeploymentShape(tenants.filter(t=>t.shards>1).length,tenants.length):null;
 const r={...planned,mode:fixedTopology,product,deploymentShape};current=r;refreshReview();const fail=!r.audit.passed;$('result').innerHTML=`<p class="status">${fail?'结构约束未通过':escape(r.structuralStatus)} · 生产准入${escape(r.productionStatus)}</p><p class="planning-target">${escape(targetLabel(r))}</p><div class="cards"><div class="card">库存服务器<b>${r.config.serverCount}</b></div><div class="card">约束所需服务器<b>${r.requiredServers}</b></div><div class="card">全部组件<b>${r.total??'未完整落位'}</b></div><div class="card">单机实际上限<b>${r.audit.maxComponents??'-'} / ${r.config.maxComponents}</b></div></div>${fail?'<p class="error">'+r.audit.errors.map(e=>escape(e.detail)).join('<br>')+'</p>':'<p>DN '+r.summary.DN+'；业务CN '+r.summary.CN+'；GTM '+r.summary.GTM+'；管理 '+r.summary['管理']+'；额外运维CN '+r.summary['运维CN']+'。业务 CN 为每租户两侧合计后等分。空闲服务器 '+r.freeHosts+'台。</p>'}<p class="warning">不可采购草稿；${r.config.primaryPolicy==="centerA"?"正常主全部在本地 A，A 失效需要批量提升。":"DN 主按租户跨 A/B 轮换；管理及 GTM 主保留在 A。"} 等分数据副本失去一侧后不构成普通简单多数；实际 GoldenDB 选主未评估。</p>${siteSummary(r)}${cnHostLossHtml(r)}${dnRebuildHtml(r)}${leaderDetails(r)}<div class="warning">${r.warnings.map(escape).join('<br>')}</div><details><summary>各机房池数量下界及完整落位核验</summary><pre>${escape(JSON.stringify({requirements:r.requirements,audit:r.audit},null,2))}</pre></details>`;$('network').innerHTML=diagram(r);$('hosts').innerHTML=fail?'库存不足，禁止展示部分落位为成功方案。':table(r);$('downloadJson').disabled=false;$('exportClusterPackage').disabled=false;$('downloadReport').disabled=fail;$('downloadNetwork').disabled=fail;$('downloadDnRebuildEvidence').disabled=fail;$('downloadMembers').disabled=fail;$('dnRebuildEvidenceFile').disabled=fail;}catch(e){$('result').innerHTML='<p class="error">'+escape(e.message)+'</p>';}}
function download(name,data,type){
 if(current?.audit.passed&&!api.checkDirectory(current)){
   invalidate();
   $('result').textContent='组件目录与摘要或告警不一致，已停止导出。请重新计算并核对逐机清单。';
   return false;
 }
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 return true;
}
function fillPreset(c){for(const key of ['serverCount','maxComponents','managementReplicas','opsCn'])$(key).value=c[key];$('primaryPolicy').value=c.primaryPolicy??'centerA';$('shareCn').checked=c.shareCn;$('mixCnGtm').checked=c.mixCnGtm;$('tenants').innerHTML=c.tenants.map(t=>'<tr>'+['name','shards','cn','dnReplicas','gtmReplicas'].map(k=>'<td><input data-key="'+k+'" type="'+(k==='name'?'text':'number')+'" value="'+escape(t[k])+'"></td>').join('')+'</tr>').join('');}
function reset(){
 $('fixedPlanningProduct').value='';$('fixedPlanningBuild').value='';
 fillPreset(api.defaults);render();
}
function loadMixedPreset(){
 const c=api.defaults;
 fillPreset({...c,tenants:c.tenants.map(t=>({...t,gtmReplicas:t.shards===1?0:t.gtmReplicas}))});
 $('fixedPlanningProduct').value='v6-mixed';
 if($('fixedPlanningBuild').value.trim())render();
 else{invalidate();$('fixedPlanningBuild').focus();}
}
function loadReservePreset(){
 fillPreset({serverCount:38,maxComponents:4,managementReplicas:4,opsCn:0,shareCn:false,mixCnGtm:false,primaryPolicy:'balanced',
  tenants:['账务','清算','渠道','消息'].map(name=>({name,cn:4,shards:2,dnReplicas:4,gtmReplicas:2}))});
 $('fixedPlanningProduct').value='v6-distributed';
 if($('fixedPlanningBuild').value.trim())render();
 else{
  invalidate();
  $('result').textContent='已加载四租户试算。请填写目标完整构建号后计算，可将总台数改为 34、36 或 38 对照重建缺口。';
  $('fixedPlanningBuild').focus();
 }
}
$('loadReservePreset').onclick=loadReservePreset;
async function snapshotEvidenceTemplate(snapshot,recovery,withSourceMapping=false){
 const canonical=GoldenDBProductionContract.canonical(snapshot);
 const snapshotSha256=await GoldenDBDrspEvidenceFiles.hashBytes(new TextEncoder().encode(canonical));
 const binding={snapshotSha256,targetBuild:snapshot.product?.targetVersion??null,product:snapshot.product?.key??null};
 return rebuildEvidence.template(binding,recovery,withSourceMapping);
}
function rebuildEvidenceTemplate(plan,withSourceMapping=false){
 return snapshotEvidenceTemplate(context(plan).snapshot,dnRebuild(plan),withSourceMapping);
}
async function downloadRebuildTemplate(members){
 const plan=current,withPositions=$('includeCheckpoint').checked;
 if(!plan?.audit.passed)return;
 const status=$('dnRebuildExportStatus'),button=$(members?'downloadMembers':'downloadDnRebuildEvidence');
 button.disabled=true;
 status.textContent='正在生成取证清单。';
 try{
  const template=await rebuildEvidenceTemplate(plan,$('mapDnSource').checked);
  if(current!==plan)return;
  const file=members?rebuildEvidence.memberTemplate(template,withPositions):template;
  if(!download(draftLabel+(members?'-GoldenDB-DN恢复成员清单.json':'-GoldenDB-DN重建取证清单.json'),JSON.stringify(file,null,2),'application/json'))return;
  status.textContent='已生成取证清单。可对照同次集群规划包的冻结快照。';
 }catch(error){
  if(current===plan)status.textContent='生成取证清单失败。'+error.message;
 }finally{
  if(current===plan)button.disabled=false;
 }
}
$('downloadDnRebuildEvidence').onclick=()=>downloadRebuildTemplate(false);
$('downloadMembers').onclick=()=>downloadRebuildTemplate(true);
async function optionalMembers(file){
 if(!file)return undefined;
 if(file.size>rebuildEvidence.LIMITS.bytes)throw Error('恢复成员清单超过 8 MiB 工具保护。');
 return rebuildEvidence.read(new Uint8Array(await file.arrayBuffer()));
}
function clearRebuildRead(){
 rebuildReadGeneration++;
 $('dnRebuildEvidenceFile').value='';
 $('currentMembers').value='';
 $('dnRebuildReadStatus').textContent='';
 $('dnRebuildReadIssues').replaceChildren();
}
$('productionReview').addEventListener('change',event=>{
 if(event.target.matches('[data-file]'))clearRebuildRead();
});
async function reviewCurrentDn(){
 const file=$('dnRebuildEvidenceFile').files[0],plan=current;
 const ticket=++rebuildReadGeneration,status=$('dnRebuildReadStatus');
 status.textContent='';
 $('dnRebuildReadIssues').replaceChildren();
 if(!file||!plan?.audit.passed)return;
 status.textContent='正在本机回读。';
 try{
  if(file.size>rebuildEvidence.LIMITS.bytes)throw Error('文件超过 8 MiB 工具保护。');
  const [buffer,members]=await Promise.all([file.arrayBuffer(),optionalMembers($('currentMembers').files[0])]);
  const bytes=new Uint8Array(buffer);
  const expected=await rebuildEvidenceTemplate(plan);
  if(current!==plan||rebuildReadGeneration!==ticket)return;
  const c=context(plan);
  const inventory=GoldenDBDrspBoundary.boundInventory(c,GoldenDBProductionView.material(c));
  const report=rebuildEvidence.review(rebuildEvidence.read(bytes),expected,undefined,inventory,members);
  showRebuildReview(report,expected,status,$('dnRebuildReadIssues'));
 }catch(error){
  if(current===plan&&rebuildReadGeneration===ticket)status.textContent='回读失败。'+error.message;
 }
}
$('dnRebuildEvidenceFile').onchange=reviewCurrentDn;
$('currentMembers').onchange=reviewCurrentDn;
function showRebuildReview(report,expected,status,list,prefix=[]){
  status.textContent=report.status;
  const items=[...prefix,...report.issues];
  if(report.bound){
   items.push((report.restoredMembers?'场景观测及成员已核对 ':'场景观测已填 ')+report.declaredCases+' / '+report.expectedCases+'；项目原件引用空缺 '+report.missingEvidenceFields+'。');
   const assets=report.failedHostAssets;
   if(assets?.state==='comparable'){
    items.push('故障宿主资产编号对照：相符 '+assets.matched+'，冲突 '+assets.conflicts+'。');
   }else if(assets?.state==='reference-unmatched'){
    items.push('故障宿主资产待核：取证表 assetInventoryRef 与规划资产来源未对应。请核对两份清单的来源和编号口径。');
   }else{
    items.push('故障宿主资产待核：请提供绑定当前快照的完整单集群资产映射和来源。');
   }
   if(report.restoredMembers){
    const {matched,pending,conflicts}=report.restoredMembers;
    items.push('恢复成员对照：三项相符 '+matched+'，待核 '+pending+'，冲突 '+conflicts+'。');
   }
   if(report.checkpoints){
    const {reached,behind,pending,invalid}=report.checkpoints;
    items.push('截至目标采集时刻，已连续应用到所选源端提交边界 '+reached+'，尚未到达 '+behind+'，待核 '+pending+'，口径冲突 '+invalid+'。业务结果另按事务核对。');
   }
   if(report.sourceMappings){
    const {matched,missing,conflicts}=report.sourceMappings;
    items.push('复制源规划编号：同组且位于幸存主机 '+matched+'，空缺 '+missing+'，冲突 '+conflicts+'。实际复制源及可读性请对照演练日志。');
   }
   const targets=report.targetPlacements;
   if(targets?.comparable){
    items.push('已填重建目标按副本核对：符合现有 DN 池槽位 '+targets.existing+'，空闲主机待配置 '+targets.conditional+'，资产未映射 '+targets.unknown+'，冲突 '+targets.conflicts+'。');
    if(targets.unknown)items.push('清单外目标请补对应版本的资产映射和变更记录；空闲主机请核实配置与资源。');
   }else if(targets?.unknown){
    items.push('重建目标待核：请提供与回填引用一致的物理资产映射及冻结主机布局。');
   }
   if(report.observedTiming){
    const {maxBusinessMs,maxReplicasMs}=report.observedTiming;
    items.push('上述已填场景从故障起点计，申报最长业务恢复耗时 '+maxBusinessMs/1000+' 秒，最长副本补齐耗时 '+maxReplicasMs/1000+' 秒。');
   }
   if(!expected.plan.targetBuild)items.push('请登记实际产品和完整构建，再重新导出并确认适用范围。');
   for(const row of report.remainingCases.slice(0,6)){
    if(!row.missingScenarioFields&&!row.incompleteCopies)items.push(row.lostHost+'：请修正该宿主的场景填写错误。');
    else items.push(row.lostHost+'：场景字段空缺 '+row.missingScenarioFields+'，待补或有误的副本记录 '+row.incompleteCopies+'。');
   }
   if(report.remainingCases.length>6)items.push('另有 '+(report.remainingCases.length-6)+' 个场景待处理。');
   items.push('原件内容、实际接管和生产准入仍待人工核验。');
  }
  list.replaceChildren(...items.map(message=>{
   const li=document.createElement('li');li.textContent=message;return li;
  }));
}

// A saved pair is independent of the editable form and its production review.
let frozenReadGeneration=0;
async function reviewFrozenDn(){
 const ticket=++frozenReadGeneration;
 const planFile=$('frozenDnPackage').files[0],fieldFile=$('frozenDnEvidence').files[0];
 const status=$('frozenDnStatus'),list=$('frozenDnIssues');
 list.replaceChildren();
 if(!planFile||!fieldFile){
  status.textContent=planFile?'请选择同一快照的 DN 重建取证清单。':fieldFile?'请选择冻结的本集群规划包。':'';
  return;
 }
 status.textContent='正在本机核对两份文件。';
 try{
  const boundary=GoldenDBDrspBoundary;
  if(planFile.size>boundary.LIMITS.packageBytes)throw Error('规划包超过 4 MiB 工具保护。');
  if(fieldFile.size>rebuildEvidence.LIMITS.bytes)throw Error('取证清单超过 8 MiB 工具保护。');
  const [planBytes,fieldBytes,members]=await Promise.all([planFile.arrayBuffer(),fieldFile.arrayBuffer(),optionalMembers($('frozenMembers').files[0])]);
  if(ticket!==frozenReadGeneration)return;
  const bundle=rebuildEvidence.read(new Uint8Array(planBytes));
  if(bundle?.schema!==boundary.PACKAGE||bundle.plan?.entry!=='fixed'){
   throw Error('请选择由固定台数页导出的本集群规划包。');
  }
  const checked=boundary.auditPackage(bundle);
  if(!checked.valid)throw Error(checked.issues.find(i=>i.severity==='error')?.message||'规划包校验失败。');
  if(bundle.plan.structuralStatus!=='passed')throw Error('冻结方案的结构校验尚未通过。');
  const {snapshot}=bundle.plan;
  // auditPackage has independently checked the frozen host placement against its config.
  const recovery=api.assessDnRebuild({config:snapshot.config,hosts:snapshot.hosts,audit:{passed:true}});
  const expected=await snapshotEvidenceTemplate(snapshot,recovery);
  if(ticket!==frozenReadGeneration)return;
  const report=rebuildEvidence.review(rebuildEvidence.read(new Uint8Array(fieldBytes)),expected,undefined,bundle.inventory,members);
  const notes=['冻结包 '+checked.summary.packageId+'，'+checked.summary.hosts+' 台主机，'+checked.summary.components+' 个组件。'];
  if(report.bound){
   const gaps=recovery.cases.filter(row=>row.existingGap>0).length;
   notes.push('保留幸存副本落位时，现有 DN 池有 '+gaps+' / '+recovery.cases.length+' 个单机失效场景存在槽位缺口。');
   for(const issue of checked.issues)notes.push(issue.message);
  }
  showRebuildReview(report,expected,status,list,notes);
 }catch(error){
  if(ticket===frozenReadGeneration)status.textContent='回读失败。'+error.message;
 }
}
$('frozenDnPackage').onchange=reviewFrozenDn;
$('frozenDnEvidence').onchange=reviewFrozenDn;
$('frozenMembers').onchange=reviewFrozenDn;
$('exportClusterPackage').onclick=()=>{if(current){refreshReview();const c=context(current);download(draftLabel+'-GoldenDB-本集群规划包.json',JSON.stringify(GoldenDBDrspBoundary.createPackage(c,current.hosts.map(h=>({id:h.id,spec:null})),GoldenDBProductionView.material(c),current.productionReview),null,2),'application/json');}};
$('run').onclick=render;$('reset').onclick=reset;$('loadMixedPreset').onclick=loadMixedPreset;document.querySelector('.inputs').addEventListener('input',invalidate);$('primaryPolicy').addEventListener('change',invalidate);$('fixedPlanningProduct').addEventListener('change',invalidate);$('downloadJson').onclick=()=>{if(current){refreshReview();download(draftLabel+'-GoldenDB-约束诊断.json',JSON.stringify({exportStatus:draftLabel,...current,cnHostLoss:api.assessCnHostLoss(current),dnRebuild:dnRebuild(current),dnReserve:reserveReports.get(current)??null,faultDomainDiagnostics:faultAudit(current),membershipReview:membershipReview(current),membershipFaults:GoldenDBComponentMembership.faultRows(membershipReview(current),faultAudit(current)),controlBomReview:controlBomReview(current),controlStorageReview:controlStorageReview(current),routingSnapshotReview:routingSnapshotReview(current),networkFailureReview:networkFailureReview(current),powerConditionReview:powerConditionReview(current),sharedScopeReview:sharedScopeReview(current),sharedMemberExposure:GoldenDBSharedFaultScopes.projectMembers(sharedScopeReview(current),membershipReview(current))},null,2),'application/json');}};$('downloadNetwork').onclick=()=>{if(current?.audit.passed){refreshReview();download(draftLabel+'-GoldenDB-逻辑组网.svg',diagram(current),'image/svg+xml');}};function deploymentReport(r) {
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
    <p class="planning-target">${escape(targetLabel(r))}</p>
    ${siteSummary(r)}<h2>逐服务器清单</h2>${table(r)}
    <h2>双机房逻辑组网</h2>${diagram(r)}
    <h2>评审与待核事项</h2>${cnHostLossHtml(r)}${dnRebuildHtml(r)}${dnReserveHtml(r)}<p>${r.warnings.map(escape).join('<br>')}</p>
    ${GoldenDBProductionView.html(r.productionReview)}${leaderDetails(r)}${faultHtml(r)}</html>`;
}
$('downloadReport').onclick=()=>{if(current?.audit.passed){refreshReview();download(draftLabel+'-GoldenDB-部署清单.html',deploymentReport(current),'text/html');}};
rootExpose();function rootExpose(){globalThis.GoldenDBFixedView={table,diagram,leaderText,leaderDetails,faultAudit,membershipReview,sharedScopeReview,powerConditionReview,networkFailureReview,routingSnapshotReview,controlBomReview,controlStorageReview,context,getCurrent:()=>current};}reset();
})();
