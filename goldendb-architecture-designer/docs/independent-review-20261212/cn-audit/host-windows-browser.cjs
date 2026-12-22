'use strict';
// Generate a disposable browser smoke test from the matching synthetic test output.
const fs=require('node:fs'),path=require('node:path');
const dir=path.resolve(process.argv[2]);
if(fs.existsSync(path.join(dir,'AGENTS.md'))||fs.existsSync(path.join(dir,'.git')))throw Error('Use an extracted release');
const test=require('./four-tenants.cjs');
const data=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
if(data.windows?.length!==10)throw Error('Expected ten synthetic host windows');
const headers=['情景','失效主机','幸存主机','运行 ID','运行开始 UTC','运行结束 UTC','起始秒','结束秒','CPU %','可用内存 GiB','IOPS','吞吐 MiB/s','IO P99 ms','TX Gbps','RX Gbps','规划净盘 TB','受影响租户 ID'];
async function checkCn(){
 const out=document.createElement('aside');
 out.style.cssText='position:fixed;inset:0;overflow:auto;padding:20px;background:#0d1c18;color:white;z-index:99999';
 document.body.append(out);
 out.innerText='正在复测四租户独占、共享和分段读数';
 try{
  const isolated=await reviewFourTenantCuts('isolated',false);
  const shared=await reviewFourTenantCuts('shared',false);
  const title=document.createElement('p');
  out.replaceChildren(title);
  const panel=document.createElement('div');out.append(panel);
  const source=getCnHostLossReview(getCurrentPlanForAction());
  const sheet=source.tables.find(t=>t.name==='CN同窗明细');
  if(!sheet||sheet.headers.join()!==headers.join())throw Error('明细表头不符');
  sheet.dataRows=data.windows;
  panel.innerHTML=renderCnHostLossReview(null,{summary:'合成样例',tables:[sheet]});
  panel.querySelector('details').open=true;
  const rows=[...panel.querySelectorAll('tbody tr')].map(r=>[...r.cells].map(c=>c.innerText));
  if(JSON.stringify(rows)!==JSON.stringify(data.windows.map(row=>row.map(String))))throw Error('内容不符');
  const scroll=panel.querySelector('.cn-loss-scroll');
  for(const width of [320,390,875,1440]){
   panel.style.width=width+'px';
   if(panel.clientWidth!==width || panel.scrollWidth>width+1 || !scroll.clientWidth)throw Error('布局异常 '+width);
   scroll.scrollLeft=scroll.scrollWidth;
   if(scroll.scrollLeft+scroll.clientWidth<scroll.scrollWidth-1)throw Error('末列不可达 '+width);
   scroll.scrollLeft=0;
  }
  panel.style.width='100%';
  title.innerText='T11 通过 · 独占和共享逐行核对 '+(isolated.checks+shared.checks)+' 项 · 10 条同窗读数 · 320 / 390 / 875 / 1440 宽度通过';
  document.title='T11 通过';
 }catch(e){document.title='T11 失败';out.innerText=e.stack}
}
const page=fs.readFileSync(dir+'/index.html','utf8');
const script='<script>const data='+JSON.stringify({windows:data.windows}).replaceAll('<','\\u003c')+',headers='+JSON.stringify(headers)+';'+test.toString()+'\nwindow.addEventListener("load",'+checkCn.toString()+');</script>';
fs.writeFileSync(dir+'/check-cn.html',page.replace('</body>',()=>script+'</body>'),{flag:'wx'});
