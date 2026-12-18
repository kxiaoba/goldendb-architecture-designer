/* Counts over aligned intervals. Never use these diagnostics as per-node capacity. */
(function(root){
'use strict';
const format=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:6}).format;
const interval=p=>p.start+'–'+p.end+' 秒';
const perSecond=p=>(p.value>0&&p.value<.000001?p.value.toExponential(4):format(p.value));
function parseSamples(text,limit){
  if(typeof text!=='string'||!text.trim()||text.length>32768)throw Error('请输入采样明细，最多 32768 个字符。');
  const rows=text.trim().split(/\r?\n/);
  if(rows.length>500)throw Error('单次支持最多 500 个采样区间，请按作业窗口拆分。');
  let end=0,transactions=0,sql=0,continuous=true,overlapSeconds=0,groups=null,groupMatch=true;
  const together={},local={},online={},batch={},segments=[];
  function peak(out,key,count,start,stop,group){
    const value=count/(stop-start);
    if(!out[key]||value>out[key].value)out[key]={value,start,end:stop,...(group?{group}:{})};
  }
  for(const [i,line] of rows.entries()){
    const fail=message=>{throw Error('采样第 '+(i+1)+' 行，'+message);};
    const integer=s=>{
      if(!/^\d+$/.test(s)||!Number.isSafeInteger(Number(s)))fail('请输入非负安全整数，不加千分位。');
      return Number(s);
    };
    const fields=line.split(/[,\t，]/).map(v=>v.trim());
    if(fields.length<6)fail('请给出起止秒数和四项计数。');
    const [from,to,ot,oq,bt,bq]=fields.slice(0,6).map(integer);
    if(from>=to||to>31536000||limit!==null&&to>limit)fail('区间须为正时长，终点不能晚于完整窗口。跨截止点请拆分采样。');
    if(from<end)fail('区间倒序或重复覆盖，不能重复计数。');
    if(from!==end)continuous=false;
    end=to;
    transactions+=bt;sql+=bq;
    if(![transactions,sql,ot+bt,oq+bq].every(Number.isSafeInteger))fail('合计超出安全整数范围，请拆分。');
    peak(online,'tps',ot,from,to);peak(online,'qps',oq,from,to);
    peak(batch,'tps',bt,from,to);peak(batch,'qps',bq,from,to);
    const overlap=!!((ot||oq)&&(bt||bq));
    segments.push({start:from,end:to,ot,oq,bt,bq,overlap});
    if(overlap){
      overlapSeconds+=to-from;
      peak(together,'tps',ot+bt,from,to);peak(together,'qps',oq+bq,from,to);
    }
    const seen=new Set();
    for(const item of fields.slice(6)){
      const parts=item.split(':').map(p=>p.trim());
      if(parts.length!==3||!/^[a-zA-Z0-9_.-]{1,48}$/.test(parts[0]))fail('分片明细请用编号:本地事务数:本地SQL数。');
      const id=parts[0];
      if(seen.has(id))fail('同一采样段内分片编号重复。');
      seen.add(id);
      peak(local,'tps',integer(parts[1]),from,to,id);
      peak(local,'qps',integer(parts[2]),from,to,id);
    }
    const key=[...seen].sort().join(',');
    if(groups===null)groups=key;
    if(key!==groups)groupMatch=false;
  }
  return {segments,continuous:continuous&&end===limit,transactions,sql,overlapSeconds,together,online,batch,
    groups:groups&&groupMatch?groups.split(',').length:0,local,rows:rows.length};
}
// A verified batch count can expose an unmet deadline even when concurrency is unknown.
function deadline(samples,tx,sql,seconds,lines){
  const {transactions,sql:completed}=samples;
  const gap={transactions:Math.max(0,tx-transactions),sql:Math.max(0,sql-completed)};
  const excess={transactions:Math.max(0,transactions-tx),sql:Math.max(0,completed-sql)};
  const missing=gap.transactions||gap.sql,extra=excess.transactions||excess.sql;
  lines.push('截止 '+seconds+' 秒，共 '+samples.rows+' 段。跑批完成 '+format(transactions)+' / '+format(tx)+' 笔事务，'+format(completed)+' / '+format(sql)+' 条 SQL。');
  if(missing)lines.push('窗口缺口为 '+format(gap.transactions)+' 笔事务、'+format(gap.sql)+' 条 SQL。');
  if(extra)lines.push('超出申报量 '+format(excess.transactions)+' 笔事务、'+format(excess.sql)+' 条 SQL。请核查重试、重复统计和作业范围。');
  return {transactions,sql:completed,gap,excess,status:missing?'shortfall':extra?'mismatch':'matched',
    title:missing?'截止时仍有缺口':extra?'计数超出申报量':'窗口计数与申报量一致'};
}
function describeSegment(row,allowJoint){
  const {ot,oq,bt,bq,start,end}=row;
  const rate=n=>perSecond({value:n/(end-start)});
  return interval(row)+'　联机 '+format(ot)+' 笔事务、'+format(oq)+' 条 SQL，跑批 '+format(bt)+' 笔事务、'+format(bq)+' 条 SQL。'+
    (allowJoint&&row.overlap?'同窗合计 '+rate(ot+bt)+' TPS、'+rate(oq+bq)+' SQL QPS。':'');
}
function evaluate(d){
  if(d.batch!=='present')return null;
  const {batchTransactions:tx,batchSql:sql,batchWindowSeconds:seconds}=d;
  const ready=[tx,sql,seconds].every(Number.isSafeInteger)&&tx>=0&&sql>=0&&seconds>0;
  const rates=ready?{tps:tx/seconds,qps:sql/seconds}:null;
  const result={rates,status:'pending',lines:[],deadline:null,timeline:[],combined:null,overlapSeconds:null,gap:null,hot:null,canDeploy:false};
  const finish=(title,note)=>{
    if(result.deadline){
      result.timeline=samples.segments.map(row=>describeSegment(row,!!result.combined));
      if(result.status==='pending')title=result.deadline.title+'，'+title;
    }
    result.title=title;
    if(note)result.lines.push(note);
    return result;
  };
  const samples=d.batchSamples===null?null:parseSamples(d.batchSamples,seconds);
  if(!ready)return finish('跑批总量待补','请分别填写数据库事务数、SQL 执行总数和完整窗口。');
  if(tx===0&&sql===0)return finish('跑批总量为零','请确认是否有跑批，不能按零负载定型。');
  if(!samples)return finish('待补采样',d.batchOverlap==='none'?'独立跑批需单独核对截止时间，不与联机峰值叠加。':
    d.batchOverlap==='unknown'?'请先确认跑批与联机是否重叠。':'缺少同一时段的计数，不能合并两个窗口的峰值。');
  if(!samples.continuous)return finish('采样未覆盖完整窗口','请从第 0 秒连续采集到第 '+seconds+' 秒。停顿时段也要填实际计数。');
  if(!d.batchSource)return finish('采样来源待核','请填写作业或报告编号、起始时间及统计口径。');
  if(d.batchBasis==='unknown')return finish('跑批时点待核','确认该批次工作量是当前量还是目标期量。');
  const a=samples,lines=result.lines;
  result.deadline=deadline(a,tx,sql,seconds,lines);
  lines.push('跑批最高段均值 '+perSecond(a.batch.tps)+' TPS（'+interval(a.batch.tps)+'），'+perSecond(a.batch.qps)+' SQL QPS（'+interval(a.batch.qps)+'）。');
  if(d.batchOverlap==='unknown')return finish('重叠情况待核','核实采样时联机与跑批是否并行。');
  const shared=d.batchOverlap==='present';
  if(shared&&(d.onlineBasis==='unknown'||d.onlineBasis!==d.batchBasis))
    return finish('时点不一致','请把联机和跑批数据核对到同一时期后再比较。');
  if(shared!==(samples.overlapSeconds>0))return finish('重叠声明与采样不符',
    shared?'未找到联机与跑批均有计数的采样段，请复核重叠时段。':'同一段内两类计数都大于零，若未重叠，请按实际边界拆分。');
  result.overlapSeconds=a.overlapSeconds;
  result.gap=result.deadline.gap;
  result.status=result.deadline.status;
  if(shared){
    result.combined=a.together;
    const {tps,qps}=a.together;
    lines.push('两类业务均有计数的采样段共 '+a.overlapSeconds+' 秒。仅合并同一段内的独立计数。');
    lines.push('同窗最高段均值 '+perSecond(tps)+' TPS（'+interval(tps)+'），'+perSecond(qps)+' SQL QPS（'+interval(qps)+'）。');
    if((d.tps!=null&&a.online.tps.value>d.tps)||(d.qps!=null&&a.online.qps.value>d.qps))
      lines.push('采样中的联机速率高于申报峰值，请核对监控范围和采样粒度。');
  }else lines.push('独立跑批，不与联机相加。');
  if(a.groups){
    result.hot=a.local;
    const {tps,qps}=a.local;
    lines.push('已报 '+a.groups+' 个分片。最高本地事务速率 '+tps.group+' '+perSecond(tps)+' 次/秒（'+interval(tps)+'），最高本地 SQL 速率 '+qps.group+' '+perSecond(qps)+' 条/秒（'+interval(qps)+'）。');
  }else lines.push('缺少逐段一致的分片清单，暂不判断热点。');
  return finish(result.deadline.title,
    '段均值不能代表瞬时峰值。仍需核验原始采样、业务对账、资源水位和故障接管。');
}
const api={evaluate};
root.GoldenDBBatchWindowReview=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
