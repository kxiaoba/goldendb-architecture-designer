(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  const api=root.GoldenDBExpansionChangeEvidence,panel=$('expansionChangeEvidencePanel');
  const env=$('expansionChangeEnvironment'),manifest=$('expansionChangeManifest'),originals=$('expansionChangeOriginals');
  const template=$('expansionChangeTemplate'),checklist=$('expansionFieldChecklist'),run=$('expansionChangeRun');
  const save=$('expansionChangeSave'),handoff=$('expansionHandoffSave');
  const status=$('expansionChangeStatus'),output=$('expansionChangeResult');
  let packet=null,report=null,sequence=0;
  const environment=()=>env.value.trim();
  const ready=()=>!!packet&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(environment());

  function resetView(message){
    report=null;
    output.replaceChildren();
    status.textContent=message;
    template.disabled=!ready();
    checklist.disabled=template.disabled;
    run.disabled=!ready()||!manifest.files.length;
    save.disabled=true;
    handoff.disabled=true;
  }
  function clear(){
    sequence++;
    packet=null;
    env.value=manifest.value=originals.value='';
    panel.open=false;
    panel.hidden=true;
    resetView('');
  }
  function show(verified){
    clear();
    packet=verified;
    panel.hidden=false;
    resetView('填写登记的目标环境 ID 后下载或回读清单。');
  }
  function changed(){
    sequence++;
    resetView(ready()?'选择已填写的清单与原件后核对。':'目标环境 ID 允许字母、数字、点、下划线、冒号和短横线。');
  }
  function download(name,data,type='application/json'){
    const content=type==='application/json'?JSON.stringify(data,null,2):data;
    const url=URL.createObjectURL(new Blob([content],{type}));
    const link=document.createElement('a');
    link.download=name;link.href=url;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function line(parent,tag,text){
    const node=document.createElement(tag);
    node.textContent=text;parent.append(node);return node;
  }
  function render(data){
    report=data;
    status.textContent=data.status+'。';
    line(output,'p','核对时间 '+data.checkedAt+'（UTC）。');
    for(const issue of data.issues)line(output,'p',issue);
    if(data.rows.length){
      line(output,'p','原件匹配 '+data.originals.matched+' / '+data.rows.length+' 个证据项。');
      if(data.window)line(output,'p','最晚决策后可用 '+data.window.availableMinutes+' 分钟，较长演练耗时 '+data.window.requiredMinutes+' 分钟。');
      const items=line(output,'ul','');
      for(const row of data.rows){
        const item=line(items,'li',row.label+' · '+row.status);
        for(const message of [...row.errors,...row.unknowns])line(item,'p',message);
      }
    }
    line(output,'p',data.limitation);
    save.disabled=false;
    handoff.disabled=!api.currentMatch(packet,data);
  }

  async function check(exportHandoff=false){
    const file=manifest.files[0];
    if(!ready()||!file)return;
    const token=++sequence,current=packet,expectedEnv=environment(),files=Array.from(originals.files);
    resetView(exportHandoff?'正在重新核对当前材料…':'正在核对清单与原件…');
    run.disabled=true;
    try{
      if(file.size>api.LIMITS.manifest)throw Error('证据清单超过 2 MiB。');
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(token!==sequence)return;
      const result=await api.evaluate(current,expectedEnv,bytes,files);
      if(token!==sequence)return;
      render(result);
      if(exportHandoff&&!handoff.disabled){
        const html=root.GoldenDBExpansionHandoff.html(current,result);
        download('不可采购草稿-GoldenDB-扩容交付核对清单.html',html,'text/html;charset=utf-8');
      }
    }catch(error){
      if(token===sequence)resetView('读取失败。'+error.message);
    }finally{
      if(token===sequence)run.disabled=!ready()||!manifest.files.length;
    }
  }
  env.addEventListener('input',changed);
  manifest.addEventListener('change',changed);
  originals.addEventListener('change',changed);
  template.addEventListener('click',()=>{
    if(ready())download('GoldenDB-扩容证据清单模板.json',api.template(packet,environment()));
  });
  checklist.addEventListener('click',()=>{
    if(ready())download('GoldenDB-扩容现场验收取证清单.md',root.GoldenDBExpansionFieldChecklist.markdown(packet,environment()),
      'text/markdown;charset=utf-8');
  });
  run.addEventListener('click',()=>void check());
  save.addEventListener('click',()=>{if(report)download('不可采购草稿-GoldenDB-扩容证据核对.json',report);});
  handoff.addEventListener('click',()=>void check(true));
  root.GoldenDBExpansionChangeEvidenceView={clear,show};
})(globalThis);
