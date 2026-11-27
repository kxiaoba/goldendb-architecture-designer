/* A read-only DN candidate audit. No topology selection or product-limit inference. */
(function(root) {
  'use strict';
  const SCHEMA='goldendb-shard-candidate-v1';
  const MAX_GROUPS=2000;
  const BYTE_LIMIT=64*1024;
  const object=(value,keys)=>value!==null && typeof value==='object' && !Array.isArray(value)
    && Object.keys(value).every(key=>keys.includes(key));
  const text=value=>typeof value==='string' && value.length<=240 && value.trim().length>0
    && !/[\x00-\x1f\x7f\ud800-\udfff\ufffe\uffff]/u.test(value);
  const positiveInt=value=>Number.isSafeInteger(value) && value>0;
  const ceilRatio=(a,b)=>Number((BigInt(a)+BigInt(b)-1n)/BigInt(b));
  const show=value=>Number(value.toPrecision(12));
  const largest=values=>{
    const max=Math.max(...values);
    return {group:values.indexOf(max)+1,value:max};
  };

  function capacityFits(usedTb,limitTb) {
    // Decimal inputs and growth arithmetic may leave a few representable ticks above an exact boundary.
    if (![usedTb,limitTb].every(value=>Number.isFinite(value)&&value>=0)) return false;
    return usedTb<=limitTb || usedTb-limitTb<=8*Number.EPSILON*Math.max(usedTb,limitTb);
  }

  function capacityLowerBound(plannedTb,limitTb) {
    const ratio=plannedTb/limitTb;
    const floor=Math.floor(ratio);
    return floor>0&&Number.isSafeInteger(floor)&&capacityFits(plannedTb,floor*limitTb)?floor:Math.ceil(ratio);
  }

  function template(context) {
    return {schema:SCHEMA,binding:context.binding,groups:context.groups,
      dataByGroupTb:null,mapping:null,table:null};
  }

  function auditTable(table,groups,hasMapping,invalid,gaps,unknown) {
    if (table==null) {
      unknown.push('未提供重点大表的目标期行数、行数水位与热点键资料');
      return null;
    }
    if (!object(table,['name','rows','source','rowsByGroup','limit','keys'])
      || !text(table.name) || !text(table.source) || !positiveInt(table.rows)) {
      invalid.push('重点大表须填写表名、目标期正整数行数和采集出处');
      return null;
    }
    const {rows,limit,keys}=table;
    let rowLowerBound=null, max=null;
    if (limit==null) unknown.push('未采用项目大表行数水位，行数缺口未评估');
    else if (!object(limit,['rows','source']) || !positiveInt(limit.rows) || !text(limit.source)) {
      invalid.push('项目行数水位须同时填写每组正整数行数和评审出处');
    } else {
      rowLowerBound=ceilRatio(rows,limit.rows);
      if (groups<rowLowerBound) gaps.push(`均摊仍至少需要 ${rowLowerBound} Group，当前候选不足`);
    }
    if (table.rowsByGroup==null) unknown.push('重点大表缺少候选逐组行数');
    else {
      const counts=table.rowsByGroup;
      if (!Array.isArray(counts) || counts.length!==groups
        || !counts.every(count=>Number.isSafeInteger(count) && count>=0)
        || counts.reduce((left,count)=>left<0 || count>left ? -1 : left-count,rows)!==0) {
        invalid.push('逐组行数须与候选 Group 数一致，且合计等于同一张表的目标期总行数');
      } else if (!hasMapping) unknown.push('逐组行数缺少候选键映射出处，暂不用于判断');
      else {
        max=largest(counts);
        if (rowLowerBound!==null && max.value>limit.rows) gaps.push(`G${max.group} 有 ${max.value} 行，超过项目水位 ${limit.rows} 行`);
      }
    }
    if (keys==null) unknown.push('缺少同分片键的不同值数量和最大单键行数，无法判断可拆性');
    else if (!object(keys,['distinct','maxRows','source']) || !positiveInt(keys.distinct)
      || keys.distinct>rows || !positiveInt(keys.maxRows) || !text(keys.source)
      || keys.maxRows<ceilRatio(rows,keys.distinct) || keys.maxRows>rows-keys.distinct+1) {
      invalid.push('热点键须提供同一范围的不同键数、最大单键行数及出处；两项必须与总行数相容');
    } else if (!hasMapping) unknown.push('热点键未绑定候选分片键，暂不判断可拆性');
    else {
      if (max) {
        const minKeys=table.rowsByGroup.reduce((total,count)=>total+ceilRatio(count,keys.maxRows),0);
        if (max.value<keys.maxRows || minKeys>keys.distinct) {
          invalid.push('候选逐组行数与不可拆单键或不同键数矛盾，请复核路由和行数');
        }
      }
      if (rowLowerBound!==null && keys.maxRows>limit.rows) {
        gaps.push(`单个键 ${keys.maxRows} 行，已超过项目水位 ${limit.rows} 行。按单键同组规则，仅加 Group 无法解决`);
      }
    }
    return {name:table.name,rows,source:table.source,rowLowerBound,max,
      limit:rowLowerBound===null?null:limit,keys:keys&&hasMapping?keys:null};
  }

  function evaluate(raw,context) {
    const result=(status,detail,values={})=>({status,detail,...values,canDeploy:false});
    if (typeof raw!=='string' || !raw.trim()) return result('未评估','未提交候选。');
    if (raw.length>BYTE_LIMIT || new TextEncoder().encode(raw).length>BYTE_LIMIT) {
      return result('资料需修正','资料超过 64 KiB，请缩小候选范围。');
    }
    let input;
    try { input=JSON.parse(raw); }
    catch { return result('资料需修正','JSON 无法读取，请从当前候选模板开始。'); }
    if (!object(input,['schema','binding','groups','dataByGroupTb','mapping','table']) || input.schema!==SCHEMA
      || !positiveInt(input.groups) || input.groups>MAX_GROUPS) {
      return result('资料需修正','须使用当前模板，候选 Group 数为 1 至 2000 的整数（工具规模保护）。');
    }
    if (input.binding!==context.binding) return result('待重新映射','当前租户、产品、构建、容量水位或负载已变化，请用新模板重新映射。');

    const {groups,mapping,dataByGroupTb}=input;
    const invalid=[],gaps=[],unknown=[];
    const hasMapping=object(mapping,['key','source']) && text(mapping.key) && text(mapping.source);
    if (mapping!=null && !hasMapping) invalid.push('分片键映射须填写键及逐组路由或模拟出处');
    if (!hasMapping) unknown.push('缺少候选分片键的逐组映射出处');
    if (!context.distributed && groups!==1) gaps.push('当前为集中式单 Group 模板，多分片候选须先完成形态及迁移评审');
    if (context.distributed && groups===1) unknown.push('分布式模板仅一个 Group，未产生跨 Group 的数据分布');
    const requiredGroups=capacityLowerBound(context.plannedTb,context.limitTb);
    if (groups<requiredGroups) gaps.push(`单份总量至少需要 ${requiredGroups} Group，当前候选不足`);
    let maxData=null;
    if (dataByGroupTb==null) unknown.push('缺少候选逐组容量，最重组容量待评估');
    else if (!Array.isArray(dataByGroupTb) || dataByGroupTb.length!==groups
      || !dataByGroupTb.every(value=>typeof value==='number' && Number.isFinite(value) && value>=0)
      || Math.abs(dataByGroupTb.reduce((sum,value)=>sum+value,0)-context.plannedTb)>Math.max(1e-9,context.plannedTb*1e-9)) {
      invalid.push('逐组容量须与候选 Group 数一致，且合计等于目标期单份容量 TB');
    } else if (hasMapping) {
      maxData=largest(dataByGroupTb);
      if (!capacityFits(maxData.value,context.limitTb)) gaps.push(`G${maxData.group} 为 ${show(maxData.value)} TB，超过项目容量水位 ${context.limitTb} TB`);
    }
    const table=auditTable(input.table,groups,hasMapping,invalid,gaps,unknown);
    if (invalid.length) return result('资料需修正',invalid.join('；')+'。');
    const details=[
      `${groups} Group，容量下界 ${requiredGroups} Group`,
      ...(maxData ? [`最大容量 G${maxData.group} = ${show(maxData.value)} / ${context.limitTb} TB`] : []),
      ...(hasMapping ? [`分片键 ${mapping.key}，映射出处 ${mapping.source}`] : []),
      ...(table ? [`表 ${table.name}，目标期 ${table.rows} 行（${table.source}）`] : []),
      ...(table?.limit ? [`行数均摊下界 ${table.rowLowerBound} Group（项目每组 ${table.limit.rows} 行，${table.limit.source}）`] : []),
      ...(table?.max ? [`最多行数 G${table.max.group} = ${table.max.value} 行`] : []),
      ...(table?.keys ? [`不同键 ${table.keys.distinct} 个，最大单键 ${table.keys.maxRows} 行（${table.keys.source}）`] : []),
      ...(table?.keys && table.keys.distinct<groups ? [`按单键同组规则，该表最多占用 ${table.keys.distinct} 个 Group`] : []),
      ...gaps,...unknown,'候选性能、完整逐表路由及迁移影响待核验'
    ];
    return result(gaps.length?'候选存在缺口':unknown.length?'候选待补资料':'容量和行数必要条件满足',
      details.join('；')+'。',{groups,capacityLowerBound:requiredGroups,maxData,table,issues:[...gaps,...unknown]});
  }

  const api={template,evaluate,capacityFits,capacityLowerBound};
  root.GoldenDBShardCandidateReview=api;
  if (typeof module==='object' && module.exports) module.exports=api;
})(globalThis);
