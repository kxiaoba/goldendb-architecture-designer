(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  const api=root.GoldenDBExpansionEvidence;
  const fields={baseline:$('expansionEvidenceBaseline'),candidate:$('expansionEvidenceCandidate')};
  const state={baseline:{},candidate:{}};
  const summary=$('expansionEvidenceStatus'),details=$('expansionEvidenceResult'),save=$('expansionEvidenceSave');
  let report=null;
  function paragraph(text){
    const row=document.createElement('p');row.textContent=text;details.append(row);
  }
  function display(){
    report=null;
    details.replaceChildren();
    save.disabled=true;
    const current=Object.values(state);
    if(current.some(v=>v.pending)){summary.textContent='正在读取冻结记录…';return;}
    if(current.some(v=>v.error)){summary.textContent=current.filter(v=>v.error).map(v=>v.error).join('；');return;}
    if(current.some(v=>!v.data)){summary.textContent='请选择两份门禁检查记录。';return;}
    try{report=api.evaluate(state.baseline.data,state.candidate.data);}
    catch(error){summary.textContent='旧记录无法重新核对：'+error.message;return;}
    summary.textContent=report.status;
    for(const issue of report.issues)paragraph(issue);
    if(!report.inventory)return;
    const d=report.inventory;
    const hosts=d.hosts,groups=d.dnGroups,components=d.components;
    if(report.scopeMatched)paragraph('设计 '+report.baseline.designId+'，修订 '+report.baseline.revision+' → '+report.candidate.revision+'。');
    paragraph('规划台数 '+hosts.before+' → '+hosts.after+'，DN Group '+groups.before+' → '+groups.after+'，组件 '+components.before+' → '+components.after+'。');
    if(d.changedHostDeclarations.length)paragraph('标签对应的物理身份或故障域发生变化：'+d.changedHostDeclarations.join('、')+'。');
    for(const [title,rows]of [['表级行数与热点',report.tables],['同城 DN 复制 RTT',report.metro]]){
      if(!rows.length)continue;
      const group=document.createElement('details'),heading=document.createElement('summary'),items=document.createElement('ul');
      group.open=true;heading.textContent=title+'（'+rows.length+'项）';group.append(heading,items);
      for(const r of rows){
        const item=document.createElement('li'),label=document.createElement('strong');
        label.textContent=r.label+' · '+r.status;
        item.append(label,document.createTextNode('。'+r.detail));items.append(item);
      }
      details.append(group);
    }
    paragraph(report.limitation);
    save.disabled=false;
  }
  async function read(side,file){
    const label=side==='baseline'?'现网基线':'扩容候选';
    const request={pending:!!file};
    state[side]=request;display();
    if(!file)return;
    try{
      if(file.size>api.FILE_LIMIT)throw Error('文件超过 8 MiB 工具限额。');
      const bytes=new Uint8Array(await file.arrayBuffer());
      root.GoldenDBStrictJsonSource.parse(bytes,{bytes:api.FILE_LIMIT,nodes:600000});
      request.data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    }catch(error){request.error=label+'读取失败。'+error.message;}
    finally{request.pending=false;if(state[side]===request)display();}
  }
  function clear(){
    for(const side of Object.keys(fields)){fields[side].value='';state[side]={};}
    display();
  }
  for(const [side,input]of Object.entries(fields))input.addEventListener('change',()=>void read(side,input.files[0]));
  $('expansionEvidenceClear').addEventListener('click',clear);
  save.addEventListener('click',()=>{
    if(!report?.inventory)return;
    const link=document.createElement('a');
    const source=URL.createObjectURL(new Blob([JSON.stringify({exportStatus:'不可采购草稿',...report},null,2)],{type:'application/json'}));
    link.href=source;link.download='不可采购草稿-GoldenDB-扩容证据对照.json';link.click();setTimeout(()=>URL.revokeObjectURL(source),1000);
  });
  root.GoldenDBExpansionEvidenceView={clear};
})(globalThis);
