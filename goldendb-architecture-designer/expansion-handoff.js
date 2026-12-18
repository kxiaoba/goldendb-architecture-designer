/* Offline change handoff derived from the replayed candidate and its current evidence. */
(function(root){
  'use strict';
  const node=typeof module==='object'&&module.exports;
  const evidence=root.GoldenDBExpansionChangeEvidence||(node?require('./expansion-change-evidence.js'):null);
  const LABELS={CN:'业务 CN',DN:'DN',GTM:'GTM',MGMT:'管理',OPS_CN:'运维 CN'};
  const ROLES={primary:'主',replica:'从',service:'服务'};
  const ESC={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
  const e=value=>String(value??'').replace(/[&<>"']/g,c=>ESC[c]);
  const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
  const table=(name,label,head,rows)=>`<div class="scroll" tabindex="0" role="region" aria-label="${e(label)}">
    <table id="${name}"><thead><tr>${head.map(x=>`<th scope="col">${e(x)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const cells=xs=>xs.map(x=>'<td>'+e(x)+'</td>').join('');

  function html(packet,assessment,now=new Date().toISOString()){
    const review=evidence.currentMatch(packet,assessment,now);
    if(!review)throw Error('请重新核对当前候选和材料。资料未匹配或已到最晚回退决策时间。');
    const d=packet.difference,c=packet.candidate,b=review.binding,w=review.window;
    const added=d.instances.filter(i=>i.disposition!=='locked'),reusedGroups=new Set(d.reusedGtm.map(g=>g.id));
    const newHostIds=new Set(d.addedIds.hosts);
    const byHost=new Map(c.hosts.map(h=>[h.id,[]]));
    for(const i of d.instances)byHost.get(i.afterHostId).push(i);
    const affected=c.hosts.filter(h=>newHostIds.has(h.id)||byHost.get(h.id).some(i=>i.disposition!=='locked'||reusedGroups.has(i.groupId))).sort(order);
    const sites=c.sites.slice().sort(order).map(site=>{
      const hosts=c.hosts.filter(h=>h.siteId===site.id);
      const all=hosts.flatMap(h=>byHost.get(h.id)),newRows=all.filter(i=>i.disposition!=='locked');
      const summary=Object.entries(LABELS).filter(([type])=>newRows.some(i=>i.component===type))
        .map(([type,label])=>label+' '+newRows.filter(i=>i.component===type).length).join('、');
      return `<tr data-site="${e(site.id)}">${cells([(typeof site.name==='string'&&site.name?site.name+' / ':'')+site.id,hosts.length,
        hosts.filter(h=>newHostIds.has(h.id)).length,all.length-newRows.length,newRows.length,summary||'无'])}</tr>`;
    });
    const layouts=added.map(i=>`<tr data-instance="${e(i.id)}" data-host="${e(i.afterHostId)}">${cells([
      i.id,LABELS[i.component]||i.component,ROLES[i.role]||i.role,i.tenantId||'—',i.groupId||'—',i.siteId,i.poolId,i.afterHostId,
      i.disposition==='new-preassigned'?'原件已指定':'本次试排'])}</tr>`);
    const labels=instances=>instances.map(i=>i.id).join('、')||'—';
    const hostRows=affected.map(h=>{
      const assigned=byHost.get(h.id),old=assigned.filter(i=>i.disposition==='locked'),newRows=assigned.filter(i=>i.disposition!=='locked');
      const reuse=old.some(i=>reusedGroups.has(i.groupId));
      const operations=[newHostIds.has(h.id)?'新增库存':null,newRows.length?'新增落位':null,reuse?'复核共享 GTM 负载':null].filter(Boolean);
      return `<tr data-host="${e(h.id)}">${cells([h.id,h.siteId,h.poolId,operations.join('、'),labels(newRows),labels(old)])}</tr>`;
    });
    const gtm=d.reusedGtm.map(g=>`<tr data-group="${e(g.id)}">${cells([g.id,g.existingTenants.join('、'),
      g.addedTenants.join('、'),labels(d.instances.filter(i=>i.groupId===g.id&&i.disposition==='locked')),'复核新旧租户联合负载与接管余量'])}</tr>`);
    const evidenceRows=review.rows.map(r=>`<tr data-evidence="${e(r.id)}">${cells([r.label,r.status,r.scope.tenantIds.join('、')||'—',
      r.scope.groupIds.join('、')||'—',r.scope.instanceIds.length,r.reference.owner,r.reference.source,r.reference.validUntil,r.reference.sha256])}</tr>`);
    const rollback=packet.changeControl.rollback.map(r=>`<li data-branch="${e(r.id)}"><strong>${e(r.when)}</strong><br>${e(r.action)}</li>`).join('');
    const checks=packet.changeControl.items.map(r=>`<tr>${cells([r.title,r.ownerRole,r.acceptance])}<td>待独立核验</td></tr>`).join('');
    const counts=d.counts;
    return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>不可采购草稿 · GoldenDB 扩容交付核对清单</title>
<style>
*{box-sizing:border-box}
body{margin:24px auto;padding:0 20px;max-width:1260px;color:#192b35;font:15px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
h1{font-size:25px;margin:12px 0;color:#103f40}h2{font-size:19px;margin:24px 0 8px}
p{margin:6px 0 12px}.banner{background:#edf6f3;border-left:4px solid #216954;padding:10px 12px}
dt{font-weight:650}dd{margin:0 0 8px}.scroll{overflow-x:auto;max-width:100%}
table{width:100%;min-width:580px;border-collapse:collapse;text-align:left;font-size:13px}
th,td{border:1px solid #becfcd;padding:6px 8px;vertical-align:top;overflow-wrap:anywhere}
th{background:#edf3f2}li{margin:5px 0}code{word-break:break-all}
@media(max-width:520px){body{margin:12px auto;padding:0 12px}h1{font-size:21px}}
@page{size:A4 landscape;margin:12mm}
@media print{
 body{margin:0;padding:0;font-size:10pt}.scroll{overflow:visible}table{min-width:0;table-layout:fixed;font-size:8pt}
 thead{display:table-header-group}tr{break-inside:avoid}h2{break-after:avoid-page}
}
</style></head>
<body data-production-status="未评估">
<h1>不可采购草稿 · GoldenDB 扩容交付核对清单</h1>
<p class="banner">生产状态未评估。变更执行须取得正式 Go／No-Go 决议。本清单用于交接复核。</p>
<h2>变更与候选</h2>
<dl>
<dt>变更编号 / 环境 / 构建</dt><dd>${e(b.changeId)} / ${e(b.environmentId)} / ${e(b.targetVersion)}</dd>
<dt>原约束 SHA-256</dt><dd><code>${e(b.originalSha256)}</code></dd>
<dt>候选 SHA-256</dt><dd><code>${e(b.candidateSha256)}</code></dd>
<dt>文件核对时间 / 最晚回退决策（UTC）</dt><dd>${e(review.checkedAt)} / ${e(w.cutoffUtc)}</dd>
<dt>声明的变更窗口（UTC）</dt><dd>${e(w.startUtc)} 至 ${e(w.endUtc)}</dd>
</dl>
<p id="rollup">主机 ${counts.hosts.before} → ${counts.hosts.after} 台，实例 ${counts.instances.before} → ${counts.instances.after} 个。新增实例 ${added.length} 个，既有实例 ${counts.instances.before} 个。</p>
<h2>站点与新增落位</h2>
${table('site-summary','站点汇总',['站点','候选主机','新增主机','既有实例','新增实例','新增组件'],sites)}
<h2>新增实例清单</h2>
${table('new-instances','新增实例',['实例','组件','角色','租户','组','站点','资源池','宿主机','落位来源'],layouts)}
<h2>涉及主机</h2>
${table('affected-hosts','涉及主机',['宿主机','站点','资源池','涉及事项','新增实例','既有同机实例'],hostRows)}
${gtm.length?'<h2>复用既有 GTM</h2>'+table('shared-gtm','共享 GTM',['组','原有租户','新增租户','保留的实例','待办'],gtm):''}
<h2>证据对照</h2>
<p>原件字节匹配 ${review.originals.matched} / ${review.rows.length}。正文、来源身份及实际环境须独立核验。</p>
${review.issues.map(issue=>'<p>'+e(issue)+'</p>').join('')}
${table('evidence','证据对照',['材料','状态','租户','组','实例数','负责人','原始出处','UTC 有效截止','SHA-256'],evidenceRows)}
<h2>回退与 Go／No-Go 待办</h2>
<p>从最晚决策到窗口结束可用 ${e(w.availableMinutes)} 分钟，较长的演练路径需要 ${e(w.requiredMinutes)} 分钟。等于时应另核实施缓冲。</p>
<ul id="rollback">${rollback}</ul>
${table('go-no-go','Go／No-Go 待办',['项目','责任角色','核验内容','状态'],[checks])}
</body></html>`;
  }

  const api={html};
  root.GoldenDBExpansionHandoff=api;
  if(node)module.exports=api;
})(globalThis);
