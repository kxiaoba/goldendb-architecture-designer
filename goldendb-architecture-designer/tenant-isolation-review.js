/* Read-only governance and peak declarations for one sharing candidate. */
(function(root){
  'use strict';
  const SCHEMA='goldendb-tenant-isolation-v1';
  const LIMIT=128*1024;
  const KINDS=Object.freeze({'host-share':'共享物理机','cluster-share':'共数据库集群','tenant-merge':'合并租户'});
  const CHECKS=Object.freeze({
    authorization:'租户授权和运维访问',transaction:'事务与数据边界',changeWindow:'共同变更与回退窗口',
    resourceIsolation:'资源隔离与故障域',versionCompatibility:'目标构建与兼容支持'
  });
  const CONSTRAINTS=['dedicated-host','dedicated-cluster','separate-tenant'];
  const text=v=>typeof v==='string' && v.length<=240 && v.trim()===v && v.length>0
    && !/[\x00-\x1f\x7f\ud800-\udfff\ufffe\uffff]/u.test(v);
  const token=v=>text(v) && /^[\w.-]{1,80}$/.test(v);
  const mode=v=>text(v) && /^[A-Z0-9_.-]{1,40}$/.test(v);
  const rate=v=>typeof v==='number' && Number.isFinite(v) && v>=0 && v<=Number.MAX_SAFE_INTEGER;
  const object=(v,keys)=>v!==null && typeof v==='object' && !Array.isArray(v)
    && Object.keys(v).every(key=>keys.includes(key));

  function selected(context,ids){
    if (!Array.isArray(ids) || ids.length<2 || ids.length>16 || new Set(ids).size!==ids.length) return null;
    const tenants=new Map(context.tenants.map(t=>[t.id,t]));
    if (ids.some(id=>!tenants.has(id))) return null;
    return [...ids].sort().map(id=>tenants.get(id));
  }

  function binding(context,tenants){
    const hosts=[...new Set(tenants.flatMap(t=>[...t.cnHosts,...t.dnHosts]))].sort();
    return JSON.stringify([context.plan,context.cnPolicy,context.dnPolicy,tenants.map(t=>[
      t.id,t.pool,t.shape,t.groups,t.replicas,t.tps,t.qps,t.scope,t.allocations,t.cnHosts,t.dnHosts
    ]),hosts.map(id=>[id,context.hostFacts?.get(id)??null])]);
  }

  function template(context,ids,kind){
    const tenants=selected(context,ids);
    if (!tenants || typeof kind!=='string' || !Object.hasOwn(KINDS,kind)) return null;
    return {schema:SCHEMA,binding:binding(context,tenants),
      proposal:{kind,component:kind==='host-share'?'DN':null,clusterId:null,tenantId:null},
      members:tenants.map(t=>({tenantId:t.id,businessId:null,sourceClusterId:null,compatibility:null,charset:null,
        constraints:null,approval:null})),
      checks:Object.fromEntries(Object.keys(CHECKS).map(key=>[key,null])),load:null};
  }

  function validProposal(p){
    if (!object(p,['kind','component','clusterId','tenantId']) || typeof p.kind!=='string' || !Object.hasOwn(KINDS,p.kind)) return false;
    if (p.kind==='host-share') return ['CN','DN'].includes(p.component) && p.clusterId===null && p.tenantId===null;
    return p.component===null && token(p.clusterId) && (p.kind==='tenant-merge'?token(p.tenantId):p.tenantId===null);
  }

  function evaluate(raw,context){
    const finish=(status,detail,rows=[],peak=null)=>({status,detail,rows,peak,canDeploy:false});
    if (typeof raw!=='string' || !raw.trim()) return finish('未评估','未提交隔离与合并候选。');
    if (raw.length>LIMIT || new TextEncoder().encode(raw).length>LIMIT) return finish('资料需修正','候选资料超过 128 KiB。');
    let input;
    try{input=JSON.parse(raw);}
    catch{return finish('资料需修正','JSON 无法读取，请用当前方案载入模板。');}
    if (!object(input,['schema','binding','proposal','members','checks','load']) || input.schema!==SCHEMA
      || !Array.isArray(input.members)) return finish('资料需修正','请使用当前模板。');
    const tenants=selected(context,input.members.map(m=>m?.tenantId));
    if (!tenants || input.binding!==binding(context,tenants)) return finish('待重新绑定','租户、构建、落位或联机负载已变化；请重新选择 2 至 16 个不同租户并载入模板。');
    if (!validProposal(input.proposal)) return finish('资料需修正','请明确候选类型和目标 ID。共享物理机须选 CN 或 DN；共集群须填目标集群 ID；合并还须填目标租户 ID。');

    const p=input.proposal, ids=tenants.map(t=>t.id), rows=[], invalid=[], gaps=[], unknown=[];
    const proposal=KINDS[p.kind]+(p.component?' / '+p.component:' / '+p.clusterId+(p.tenantId?' / '+p.tenantId:''));
    rows.push(['候选范围','待评审',proposal+'，涉及租户 '+ids.join('、')]);
    const members=new Map(input.members.map(m=>[m.tenantId,m]));
    const businesses=new Set(), modes=new Set(), charsets=new Set();
    for (const t of tenants) {
      const m=members.get(t.id), label=t.id+' / '+t.name;
      if (!object(m,['tenantId','businessId','sourceClusterId','compatibility','charset','constraints','approval'])) {
        invalid.push(t.id+' 的资料结构无效');continue;
      }
      if (!token(m.businessId) || !token(m.sourceClusterId)) unknown.push(t.id+' 缺业务 ID 或来源集群 ID');
      else if (businesses.has(m.businessId)) invalid.push('业务 ID 重复；请按独立业务边界重新确认成员');
      else businesses.add(m.businessId);
      if (p.kind!=='host-share') {
        if (mode(m.compatibility)) modes.add(m.compatibility);else unknown.push(t.id+' 兼容模式未知');
        if (mode(m.charset)) charsets.add(m.charset);else unknown.push(t.id+' 字符集未知');
      }
      if (m.constraints==null) unknown.push(t.id+' 未声明隔离要求');
      else if (!Array.isArray(m.constraints) || m.constraints.some(c=>!CONSTRAINTS.includes(c))
        || new Set(m.constraints).size!==m.constraints.length) invalid.push(t.id+' 隔离约束无效或重复');
      else {
        if (m.constraints.includes('dedicated-cluster')) gaps.push(t.id+' 要求独立集群，应分别规划管理面、资源和故障域');
        if (m.constraints.includes('dedicated-host') && (p.kind!=='cluster-share' || t.pool==='shared')) {
          gaps.push(t.id+' 的独占宿主要求与候选或当前共享资源池冲突');
        }
        if (p.kind==='tenant-merge' && m.constraints.includes('separate-tenant')) gaps.push(t.id+' 要求独立租户边界');
      }
      checkApproval(m.approval,p,t.id,ids,context.plan.build,rows,invalid,gaps,unknown);
      rows.push(['成员 '+label,t.pool==='shared'?'共享资源池':'独立服务器资源池',
        [m.businessId,m.sourceClusterId,m.compatibility,m.charset].map(v=>text(v)?v:'待确认').join(' / ')]);
    }
    if (p.kind==='tenant-merge' && (modes.size>1 || charsets.size>1)) gaps.push('兼容模式或字符集不同，先完成目标统一及迁移验证，再审计合并');
    if (p.kind==='cluster-share' && (modes.size>1 || charsets.size>1)) {
      rows.push(['兼容与字符集','需精确构建支持','成员配置不同，按保留各租户边界的共集群候选核对版本支持']);
    }
    if (p.kind==='host-share') {
      if ((p.component==='CN'?context.cnPolicy:context.dnPolicy)!=='shared' || tenants.some(t=>t.pool!=='shared')) {
        gaps.push(p.component+' 共宿与当前跨租户放置策略或独立资源池冲突');
      }
      const hosts=p.component==='CN'?'cnHosts':'dnHosts';
      const counts=new Map();
      for (const t of tenants) for (const h of t[hosts]) counts.set(h,(counts.get(h)??0)+1);
      const overlaps=[...counts.values()];
      const shared=overlaps.filter(count=>count>=2).length, all=overlaps.filter(count=>count===tenants.length).length;
      rows.push(['当前跨租户共同落位','结构事实',p.component+' 跨成员共宿 '+shared+' 台，全部成员共宿 '+all+' 台；仅统计当前有效落位']);
    }
    checkEvidence(input.checks,rows,invalid,gaps,unknown);
    const peak=checkLoad(input.load,tenants,invalid,unknown);
    if (invalid.length) return finish('资料需修正',invalid.join('；')+'。');
    if (gaps.length) return finish('候选存在冲突',gaps.join('；')+(unknown.length?'；另待补 '+unknown.join('、'):'')+'。',rows);
    if (unknown.length) return finish('候选待补资料',unknown.join('；')+'。',rows);
    const basis=peak.basis==='aligned'?'同窗联机峰值':'联机独立峰值保守相加';
    rows.push(['联机 CN 需求',basis,`${peak.tps} TPS / ${peak.qps} QPS；${peak.detail}`]);
    return finish('声明条件齐备，待项目复核','候选仅供评审。跑批、共享 DN/GTM、资源争用、SLO 与故障容量仍需验证。',rows,peak);
  }

  function checkApproval(approval,p,id,ids,build,rows,invalid,gaps,unknown){
    if (approval==null) {unknown.push(id+' 缺范围明确的同意记录');return;}
    if (!object(approval,['kind','component','clusterId','tenantId','members','build','decision','source'])
      || !['approved','denied'].includes(approval.decision) || !text(approval.source)) {
      invalid.push(id+' 同意记录须填写决定及出处');return;
    }
    if (['kind','component','clusterId','tenantId'].some(key=>approval[key]!==p[key])
      || approval.build!==build || !Array.isArray(approval.members)
      || approval.members.length!==ids.length || !approval.members.every(token) || [...approval.members].sort().some((member,i)=>member!==ids[i])) {
      gaps.push(id+' 的同意记录与候选范围不一致');return;
    }
    if (approval.decision==='denied') gaps.push(id+' 的负责人明确拒绝此候选');
    rows.push([id+' 同意记录',approval.decision==='approved'?'项目声明同意':'项目声明拒绝',approval.source]);
  }

  function checkEvidence(checks,rows,invalid,gaps,unknown){
    if (checks!=null && !object(checks,Object.keys(CHECKS))) {invalid.push('证据清单含未知条件');return;}
    for (const [key,label] of Object.entries(CHECKS)) {
      const item=checks?.[key];
      if (item==null) {unknown.push(label+'待核验');continue;}
      if (!object(item,['decision','source']) || !['supported','blocked'].includes(item.decision) || !text(item.source)) {
        invalid.push(label+'须填写判断及可定位出处');continue;
      }
      if (item.decision==='blocked') gaps.push(label+'存在阻断');
      rows.push([label,item.decision==='supported'?'项目声明支持':'项目声明阻断',item.source]);
    }
  }

  function checkLoad(load,tenants,invalid,unknown){
    if (load==null) {unknown.push('缺目标期同窗联机序列或保守峰值');return null;}
    if (!object(load,['basis','source','start','seconds','members']) || !['aligned','conservative'].includes(load.basis)
      || !text(load.source) || !Array.isArray(load.members) || load.members.length!==tenants.length) {
      invalid.push('联机负载须声明方法、来源并覆盖全部成员');return null;
    }
    const aligned=load.basis==='aligned', start=typeof load.start==='string'?Date.parse(load.start):NaN;
    const series=new Map();
    let length=aligned?null:1;
    if (aligned) {
      if (!/^\d{4}-/.test(load.start) || !Number.isFinite(start) || new Date(start).toISOString()!==load.start
        || !Number.isInteger(load.seconds) || load.seconds<1 || load.seconds>86400) {
        invalid.push('同窗模式须统一 UTC 起点（含毫秒）及 1 至 86400 秒桶宽');return null;
      }
    } else if (load.start!=null || load.seconds!=null) {
      invalid.push('保守相加口径不声明同窗起点或桶宽');return null;
    }
    for (const m of load.members) {
      if (!object(m,['tenantId','tps','qps']) || series.has(m.tenantId)) {invalid.push('负载成员重复或结构无效');return null;}
      const values=aligned?[m.tps,m.qps]:[[m.tps],[m.qps]];
      if (aligned && length===null && Array.isArray(values[0])) length=values[0].length;
      if (!(length>0 && length<=288) || values.some(v=>!Array.isArray(v) || v.length!==length || !v.every(rate))) {
        invalid.push('联机 TPS/QPS 必须为合法非负数，按同一时间桶等长完整覆盖（最多 288 桶）');return null;
      }
      series.set(m.tenantId,values);
    }
    if (tenants.some(t=>!series.has(t.id))) {invalid.push('负载成员与候选租户身份不一致');return null;}
    for (const t of tenants) {
      const [tps,qps]=series.get(t.id).map(values=>Math.max(...values));
      if (!rate(t.tps) || !rate(t.qps) || !(t.tps>0 && t.qps>0)) unknown.push(t.id+' 缺独立联机 TPS/QPS 目标');
      else if (tps<t.tps || qps<t.qps) unknown.push(t.id+' 的申报峰值未覆盖当前联机 TPS/QPS 目标');
    }
    const totals=[0,1].map(metric=>Array.from({length},(_,i)=>tenants.reduce((sum,t)=>sum+series.get(t.id)[metric][i],0)));
    const [tps,qps]=totals.map(values=>Math.max(...values));
    if (!rate(tps) || !rate(qps)) {invalid.push('合计吞吐超出本工具数值范围');return null;}
    const at=(values,peak)=>new Date(start+values.indexOf(peak)*load.seconds*1000).toISOString();
    const period=aligned
      ? `；${load.start} 起，每桶 ${load.seconds} 秒，共 ${length} 桶；TPS 峰值桶 ${at(totals[0],tps)}，QPS 峰值桶 ${at(totals[1],qps)}`
      : '；保守估算，不假定各成员峰值同一时刻';
    return {basis:load.basis,tps,qps,detail:'来源 '+load.source+period};
  }

  const api={template,evaluate};
  root.GoldenDBTenantIsolationReview=api;
  if (typeof module==='object' && module.exports) module.exports=api;
})(globalThis);
