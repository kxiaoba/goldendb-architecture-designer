/* Read-only presentation of existing planning results. No sizing or placement mutation. */
(function(root){'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>Number.isFinite(v)?String(Number(v.toFixed(3))):'未评估';
function formula(data,hostCount){
 const lines=[data.demandOnly?'按每个生产 AZ 独立承载目标峰值反推。每核最低需求 = 租户峰值 ÷ 该 AZ 规划 CN 总物理核数。仅按均衡分担计算，不含故障余量。':'口径：线性初算；当前数量含既有冗余、取偶、手工及落位约束，性能和恢复目标须匹配实测。'];
 for(const t of data.tenantPlans){
  const label=(t.name||t.tenantId)+' ['+t.tenantId+']';
  lines.push(label+'：');
  if(data.reverse){
   lines.push('CN当前分布 '+(t.cnByAz||Array(data.azCount).fill(t.cnPerAz)).join(' / ')+'，合计 '+t.totalCn+'；未由库存反推业务吞吐。');
  }else{
   if(t.peakDemand)lines.push(t.cnSpecReason);
   else if(t.cnWorkloads){
    for(const w of t.cnWorkloads){
     lines.push(w.label+'CN：目标 '+num(w.target)+' '+w.unit+'；当前 '+num(w.cores)+'C/'+num(w.memoryGb)+'GB，单实例安全初算 '+num(w.k)+' × '+num(w.water)+' × '+num(w.cores)+' = '+num(w.capacity/w.count)+' '+w.unit+'；各中心 '+w.cnByAz.join(' / ')+'。');
     if(Number.isFinite(w.targetQps))lines.push(w.label+' SQL 目标 '+num(w.targetQps)+' QPS，单 CN '+num(w.safeQpsPerNode)+' QPS。分别计算后取 max('+w.countByTps+', '+w.countByQps+')。');
     if(Number.isFinite(w.recommended))lines.push(w.label+' CN 每个生产 AZ 自动建议 '+w.recommended+' 个，实际采用 '+w.count+' 个（'+(w.manualCount?'手工':'自动')+'）。');
     if(w.windowAudit?.nominalSql)lines.push('窗口内 '+num(w.windowAudit.nominalTransactions)+' 次事务、'+num(w.windowAudit.nominalSql)+' 次 SQL。估计 '+num(w.windowAudit.seconds)+' / '+num(w.windowAudit.windowSeconds)+' 秒，取两维中较长时长。');
     if(w.windowSizing)lines.push('窗口反算目标 '+num(w.sizingTarget)+' '+w.unit+'，预留 '+w.sizingReserve+' CN；窗口/重试详见完整依据。');
    }
   }else if(data.dualSizing)lines.push('CN：MAX(ceil('+num(t.cnTargetTps)+' TPS ÷ 单 CN 标定), ceil('+num(t.cnTargetQps)+' QPS ÷ 单 CN 标定))；原始数量 '+t.cnRaw+'，应用 HA 策略后 '+t.cnPerAz+'/生产 AZ；各中心 '+t.cnByAz.join(' / ')+'。');
   else lines.push('CN 诊断换算：SQL QPS '+num(t.qps)+' ÷ 每事务SQL数 '+num(data.sqlPerTxn)+' = '+num(t.businessTxnTps)+' TPS；增长后目标 '+num(t.cnTargetTps)+' TPS；单实例安全初算 '+num(t.cnSafeTpsPerNode)+' TPS；当前 '+t.cnCores+'C/'+t.cnMemoryGb+'GB，各中心 '+(t.cnByAz||Array(data.azCount).fill(t.cnPerAz)).join(' / ')+'。');
   if(data.dualSizing&&t.cnWorkloads&&!Number.isFinite(t.cnWorkloads[0]?.targetQps))lines.push('联机 SQL QPS 目标 '+num(t.cnTargetQps)+'；单 CN 初算 '+num(t.cnSafeQpsPerNode)+' QPS。');
   lines.push(data.demandOnly?'容量下限 = ceil(目标期单份数据 ÷ 单主 DN 容量水位)。分布式至少两个 Group，手动数量单独核对。':'容量分片取 ceil(目标期单份数据 ÷ 单主DN容量水位)，并与适用性能约束联合核对。');
   lines.push('目标期单份数据 '+num(t.futureDataTb)+'TB；DN容量维度 '+num(t.shardByCapacity)+' Group / 性能维度 '+(t.peakDemand?'待压测':t.dnLocalWorkload?'未评估（本地工作量）':t.dnJointUnknown?'未评估（共享负载未提供）':num(t.shardByTps)+' Group')+'；当前 '+t.dnCores+'C/'+t.dnMemoryGb+'GB。');
   if(t.dnLocalWorkload)lines.push('本地工作量 = Σ(类别数据库TPS × 每事务该Group工作量)；单键负载不按分片数摊薄，DN规格仅资源暂定。');
  }
  lines.push('DN实例 = '+t.shardCount+' Group × '+t.replicasPerShard+' 副本 = '+t.dnInstances+'；实例数不等于主机数。');
 }
 lines.push('GTM实例 = '+data.gtmBinding.groupCount+' Group × '+data.gtmReplicasPerGroup+' 副本 = '+data.gtmNodes+'；管理 '+data.managementNodes+'。');
 lines.push('当前规划物理主机 '+num(hostCount)+' 台（混布主机只计一次）；规格与台数见当前规划服务器清单。');
 lines.push(data.demandOnly?'每核需求不代表实测性能。DN 只按容量规划，跨片访问、热点和故障后容量待压测。':'安全能力口径：原始能力×水位；已含余量的不重复折减。共享DN/GTM、热点、IO与故障后承载仍需验证。');
 return lines.join('\n');
}
function pending(items){return items.filter(i=>i.status!=='pass').slice().sort((a,b)=>(a.status==='error'?0:1)-(b.status==='error'?0:1));}
function actions(items){
 const rows=pending(items),errors=rows.filter(i=>i.status==='error').length;
 const item=i=>'<li class="'+(i.status==='error'?'cn-placement-error':'')+'"><strong>'+esc(i.source)+'：'+(i.status==='error'?'需修正':'待核验')+'</strong><p class="action-advice">'+esc(i.advice)+'</p><details><summary>查看当前检查结果</summary><p>'+esc(i.text)+'</p></details></li>';
 const first=rows.slice(0,5),rest=rows.slice(5);
 return '<div class="placement-actions"><h4>落位与恢复待办</h4><p>需修正 '+errors+' 项；待核验 '+(rows.length-errors)+' 项。结构/算式已通过项见完整依据；规划检查不能替代生产验收。</p>'+(rows.length?'<ol class="placement-priority">'+first.map(item).join('')+'</ol>':'<p>当前未列出待办，仍须核实生产证据。</p>')+(rest.length?'<details class="placement-more"><summary>其余 '+rest.length+' 项待办</summary><ol>'+rest.map(item).join('')+'</ol></details>':'')+'</div>';
}
root.GoldenDBPlanningResultView={formula,pending,actions};
})(globalThis);
