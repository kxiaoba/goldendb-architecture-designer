'use strict';
// Generate a separate browser test page beside a disposable, unpacked release.
const fs=require('node:fs'),path=require('node:path');
const scenario=require('../placement-scenario.cjs');
const dir=path.resolve(process.argv[2]);
if(fs.existsSync(path.join(dir,'.git'))||fs.existsSync(path.join(dir,'AGENTS.md')))throw Error('Use an unpacked ZIP');
async function runReview(){
 // The production freeze action saves a file on each click. Keep test blobs in memory only.
 const click=HTMLAnchorElement.prototype.click;
 HTMLAnchorElement.prototype.click=function(){if(!this.download)return click.call(this);};
 const output=document.createElement('section'),message=document.createElement('p');
 output.style.cssText='position:fixed;inset:0;background:#0d1c18;overflow:auto;padding:24px;z-index:99999;color:white';
 message.style.whiteSpace='pre-wrap';message.textContent='正在复测隔离复建与实装差异。';
 output.append(message);document.body.append(output);
 try{
  document.getElementById('frozenDeliveryReadOnly').open=true;
  document.getElementById('rebuildPanel').open=true;
  const widths=[320,390,875,1440];
  let checked=0;
  const result=await checkPlacementPanel(null,null,(source,expected=2)=>{
   const clone=source.cloneNode(true);
   clone.style.cssText='overflow-wrap:anywhere;line-height:1.6';
   output.append(clone);
   for(const [index,control] of [...source.querySelectorAll('select,input')].entries()){
    const copy=clone.querySelectorAll('select,input')[index];copy.value=control.value;copy.disabled=true;
   }
   clone.querySelectorAll('button').forEach(button=>button.disabled=true);
   for(const width of widths){
    clone.style.width=width+'px';
    if(clone.clientWidth!==width||clone.scrollWidth>width+1)throw Error('筛选区域溢出 '+width);
    if(clone.querySelectorAll('strong').length!==expected)throw Error('记录数量错误');
    checked++;
   }
   clone.style.width='100%';
  });
  if(checked!==8||!result.latePreviousIgnored||result.dependentOnly!==2||result.linkedRecords!==14||!result.lateDigestIgnored)throw Error('复核未完整执行');
  message.textContent='T15 复测通过 · 更正后 5 条变化，0 条转为相符 · 两个面板共 8 组宽度通过 · 旧结果已撤销。下方为模拟记录的只读快照。';
  document.title='T15 复测通过';
 }catch(e){message.textContent='T15 复测失败 '+e.stack;document.title='T15 复测失败';}
 finally{HTMLAnchorElement.prototype.click=click;}
}
const page=fs.readFileSync(path.join(dir,'index.html'),'utf8');
const script='<script>'+scenario.toString()+'\nwindow.addEventListener("load",'+runReview.toString()+');</script>';
fs.writeFileSync(path.join(dir,'check-rebuild.html'),page.replace('</body>',()=>script+'</body>'),{flag:'wx'});
