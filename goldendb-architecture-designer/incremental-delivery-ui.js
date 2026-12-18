(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  const api=root.GoldenDBIncrementalDelivery;
  const panel=$('incrementalDeliveryPanel'),save=$('incrementalDeliverySave'),file=$('incrementalDeliveryFile');
  const output=$('incrementalDeliveryResult'),status=$('incrementalDeliveryStatus'),windowPanel=$('incrementalWindowPanel');
  const windowStatus=$('incrementalWindowStatus'),windowFields={
    approvedStart:$('incrementalWindowStart'),approvedEnd:$('incrementalWindowEnd'),
    rollbackDecisionBy:$('incrementalWindowDecision'),rehearsedRollbackMinutes:$('incrementalWindowMinutes')
  };
  let original=null,trial=null,sequence=0;
  const ready=()=>!!original&&trial?.status==='declared-feasible';

  function resetOutput(message){
    root.GoldenDBExpansionChangeEvidenceView.clear();
    output.replaceChildren();
    windowPanel.hidden=true;
    windowPanel.open=false;
    for(const input of Object.values(windowFields))input.value='';
    windowStatus.textContent='';
    status.textContent=message;
  }
  function clear(){
    sequence++;
    original=trial=null;
    file.value='';
    save.disabled=true;
    panel.hidden=true;
    resetOutput('');
  }
  function setOriginal(bytes){
    clear();
    original=bytes;
    panel.hidden=false;
    resetOutput('可选择既有评审包回读，或先试排再下载新包。');
  }
  function setTrial(report){
    trial=report;
    save.disabled=!ready();
  }

  function line(parent,tag,text){
    const node=document.createElement(tag);
    node.textContent=text;parent.append(node);return node;
  }
  function list(title,rows){
    const details=document.createElement('details');
    line(details,'summary',title);
    const items=line(details,'ul','');
    for(const row of rows)line(items,'li',row);
    output.append(details);
  }
  function updateWindow(){
    const data=Object.fromEntries(Object.entries(windowFields).map(([key,input])=>[key,
      input.type==='number'?(input.value===''?null:input.valueAsNumber):input.value.trim()]));
    const result=api.assessWindow(data);
    windowStatus.textContent=(result.availableMinutes==null?'':'决策后可用 '+(Math.floor(result.availableMinutes*100)/100)+' 分钟。')+result.detail;
  }
  function render(packet,message){
    resetOutput(message);
    const d=packet.difference,instances=d.counts.instances,hosts=d.counts.hosts;
    const newRows=d.instances.filter(i=>i.disposition!=='locked');
    line(output,'p','主机 '+hosts.before+' → '+hosts.after+'，实例 '+instances.before+' → '+instances.after+'。锁定 '+instances.before+' 个既有实例，新增 '+instances.added+' 个。');
    line(output,'p','原约束文件 SHA-256 '+packet.original.sha256);
    const preview=newRows.slice(0,12).map(i=>i.id+' → '+i.afterHostId+'（'+i.siteId+' / '+i.poolId+'，'+
      (i.disposition==='new-trial'?'本次试排':'原件已指定')+'）');
    if(newRows.length>preview.length)preview.push('其余 '+(newRows.length-preview.length)+' 项见评审包。');
    if(preview.length)list('新增实例落位（'+newRows.length+'项）',preview);
    if(d.renamedTenants.length)list('既有租户显示名变化',d.renamedTenants.map(r=>r.id+' · '+r.before+' → '+r.after));
    if(d.reusedGtm.length)list('复用既有 GTM',d.reusedGtm.map(g=>g.id+' 新增成员 '+g.addedTenants.join('、')));
    list('变更评审待办',packet.changeControl.items.map(r=>r.title+'（'+r.ownerRole+'）。'+r.acceptance));
    list('按首次目标业务写入判断回退路径',packet.changeControl.rollback.map(r=>r.when+'。'+r.action));
    windowPanel.hidden=false;
    updateWindow();
    root.GoldenDBExpansionChangeEvidenceView.show(packet);
  }

  async function create(){
    if(!ready())return;
    const token=++sequence;
    file.value='';
    save.disabled=true;
    resetOutput('正在复算并生成评审包…');
    try{
      const packet=await api.create(original,trial);
      if(token!==sequence)return;
      render(packet,'已生成扩容评审包。变更条件待审批与演练。');
      const link=document.createElement('a');
      const url=URL.createObjectURL(new Blob([JSON.stringify(packet)],{type:'application/json'}));
      link.href=url;
      link.download='不可采购草稿-GoldenDB-新增租户扩容评审包.json';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){
      if(token===sequence)resetOutput(error.message);
    }finally{
      if(token===sequence)save.disabled=!ready();
    }
  }
  async function reread(selected){
    if(!original)return;
    const token=++sequence;
    save.disabled=!ready();
    resetOutput(selected?'正在核对原件摘要与候选…':'请选择评审包。');
    if(!selected)return;
    try{
      if(selected.size>api.LIMITS.packet)throw Error('评审包超过 8 MiB 工具限额。');
      const bytes=new Uint8Array(await selected.arrayBuffer());
      if(token!==sequence)return;
      const review=await api.verify(original,bytes);
      if(token!==sequence)return;
      if(review.valid)render(review.packet,review.detail);
      else resetOutput(review.detail);
    }catch(error){
      if(token===sequence)resetOutput(error.message);
    }
  }
  save.addEventListener('click',()=>void create());
  file.addEventListener('change',()=>void reread(file.files[0]));
  for(const input of Object.values(windowFields))input.addEventListener('input',updateWindow);
  root.GoldenDBIncrementalDeliveryView={clear,setOriginal,setTrial};
})(globalThis);
