'use strict';
// Embed only the synthetic outputs of tests/rd-21-frozen-delivery.cjs in a disposable test page.
const fs=require('node:fs'),path=require('node:path');
const dir=path.resolve(process.argv[2]),samples=path.resolve(process.argv[3]);
if(fs.existsSync(path.join(dir,'AGENTS.md'))||fs.existsSync(path.join(dir,'.git')))throw Error('Use an extracted release');
const names=['load-complete','load-unbound','load-split','load-gap','load-partial-end','load-multiple','window-cases'];
const archives=Object.fromEntries(names.map(name=>[name,fs.readFileSync(path.join(samples,name+'.zip')).toString('base64')]));
async function checkDrillWindows(files){
 const output=document.createElement('aside'),title=document.createElement('h3');
 output.style.cssText='position:fixed;inset:0;padding:20px;overflow:auto;z-index:99999;background:#102822;color:white';
 output.append(title);document.body.append(output);
 title.textContent='正在核对合成演练包';
 const g=id=>document.getElementById(id),upload=g('deliveryReviewFile'),check=g('checkFrozenDelivery'),box=g('deliveryReviewDetails');
 const NativeDate=window.Date;
 try{
  // Keep the synthetic review within the fixture's validity period.
  window.Date=class extends NativeDate{
   constructor(...args){super(...(args.length?args:['2026-12-01T10:00:00.000Z']));}
   static now(){return NativeDate.parse('2026-12-01T10:00:00.000Z');}
  };
  const expected={
   'load-complete':/一致窗口 2\/2/,
   'load-unbound':/待核验.*一致窗口 0\/2.*采集侧运行编号/,
   'load-split':/仅采集侧缺少.*序号 2.*仅填报侧缺少.*序号 1/,
   'load-gap':/两侧均缺少.*序号 1/,
   'load-partial-end':/阻断.*跑批时间/,
   'load-multiple':/阻断.*数值不符 2 个窗口.*1–2/,
   'window-cases':/首次连续达标为第 4 窗.*RTO 120 \/ 120/
  };
  let checked=0;
  for(const id of [...Object.keys(expected),'load-complete']){
   const transfer=new DataTransfer();
   transfer.items.add(new File([Uint8Array.from(atob(files[id]),v=>v.charCodeAt(0))],id+'.zip'));
   upload.files=transfer.files;upload.onchange();
   if(check.disabled||box.textContent)throw Error(id+' 未清空旧核对结果');
   await check.onclick();
   const prefix=id==='window-cases'?'单宿主机失效':'采集复核 · 峰值与跑批重叠';
   const row=[...box.querySelectorAll('p')].find(p=>p.textContent.startsWith(prefix));
   if(!row||!expected[id].test(row.textContent))throw Error(id+' '+(row?.textContent||g('deliveryReviewStatus').textContent));
   if(id==='load-complete'&&/不符|缺少|待补/.test(row.textContent))throw Error('残留旧问题');
   const panel=box.cloneNode(false);panel.removeAttribute('id');panel.append(row.cloneNode(true));output.append(panel);
   for(const width of [320,390,875,1440]){
    panel.style.width=width+'px';
    if(panel.clientWidth!==width||panel.scrollWidth>width+1)throw Error(id+' 溢出 '+width);
    checked++;
   }
   panel.style.width='100%';
  }
  title.textContent='T16 通过 · 8 次项目切换 · '+checked+' 组宽度核对 · 合成演练';
  document.title='T16 通过';
 }catch(e){document.title='T16 失败';title.textContent=e.stack;}
 finally{window.Date=NativeDate;}
}
const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
const script='<script>window.addEventListener("load",()=>('+checkDrillWindows.toString()+')('+JSON.stringify(archives)+'));</script>';
fs.writeFileSync(path.join(dir,'check-t16.html'),html.replace('</body>',()=>script+'</body>'),{flag:'wx'});
