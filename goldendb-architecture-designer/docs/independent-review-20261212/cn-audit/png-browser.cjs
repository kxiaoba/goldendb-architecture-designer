'use strict';
// Run only on a fresh, unpacked test copy. The application itself stays unchanged.
const fs=require('node:fs'),path=require('node:path');
const target=path.resolve(process.argv[2]);
if(fs.existsSync(path.join(target,'AGENTS.md'))||fs.existsSync(path.join(target,'.git')))throw Error('Use an unpacked ZIP');
async function verifyPng(){
 const display=document.createElement('aside');
 display.style.cssText='position:fixed;inset:0;background:#0d1c18;overflow:auto;padding:24px;z-index:99999;color:white';
 document.body.append(display);
 const log=document.createElement('pre');
 log.style.cssText='white-space:pre-wrap;font:15px/1.55 monospace';
 display.append(log);
 const note=s=>{log.textContent+=s+'\n';};
 const check=(value,msg)=>{if(!value)throw Error(msg);};
 try{
  note('GoldenDB  ·  离线组网导出复测');
  const samples=['双机房','五中心','长别名'];
  for(const sample of samples){
   resetForm();
   const mode=sample==='五中心'?'threeSiteFiveDc':'local2az';
   for(const [id,value] of Object.entries({designModule:'business',planningProduct:'v6-distributed',deploymentMode:mode,
    planningBuild:'6.2.1-test',onlineSizingBasis:'converted',sqlPerTxn:20,sqlPerTxnSource:'合成测试数据',
    dbShape:'distributed',businessCnTenantPlacement:'shared'}))$(id).value=value;
   for(let i=0;i<3;i++){
    if(i)businessTenantSpecs.push(createBusinessTenantSpec(i+1));
    Object.assign(businessTenantSpecs[i],{name:sample==='长别名'&&!i?'长别名'.repeat(250):['核心账务','支付清算','客户信息'][i],
     tenantId:'TID90'+i,deploymentStrategy:'shared',dataTb:1,qps:46000,transactionTps:1200,
     dnLocalTxnTps:100,dnLocalQps:9000,cnSizingMode:'manual',cnCores:8,cnMemoryGb:32,cnPerAzManual:false});
   }
   render();
   const plan=getCurrentPlanForAction();
   check(plan?.mode===mode,'未生成 '+sample);
   const hosts=getPlanServers(plan),roles=hosts.reduce((n,h)=>n+h.roles.length,0);
   for(const [id,title] of [['topology','组网'],['serverTopology','服务器']]){
    const source=$(id);
    check(source.querySelectorAll('.deployment-host').length===hosts.length,'主机数量');
    check(source.querySelectorAll('.deployment-instance').length===roles,'实例数量');
    for(const width of [390,875,1600]){
     const wrapper=document.createElement('div');
     wrapper.style.cssText='position:absolute;left:-50000px;width:'+width+'px';
     const clone=source.cloneNode(true);wrapper.append(clone);document.body.append(wrapper);
     try{
      check(clone.clientWidth>0&&clone.clientWidth<=width,'宽度 '+width);
      const cards=clone.querySelectorAll('.deployment-host,.ppt-role-pill,.deployment-instance');
      check([...cards].every(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+2),'卡片溢出 '+width);
     }finally{wrapper.remove();}
    }
    const blob=await renderElementToPng(source);
    const img=new Image();img.src=URL.createObjectURL(blob);await img.decode();
    const w=img.naturalWidth,h=img.naturalHeight;
    check(blob.type==='image/png'&&blob.size>10000&&w>500&&h>200&&w*h<=48000000&&Math.max(w,h)<=16384,'PNG 尺寸 '+w+'x'+h);
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,512,512);
    for(const y of [0,200,450]){
     const pixels=ctx.getImageData(0,y,512,62).data;
     let light=0;for(let i=1;i<pixels.length;i+=4)if(pixels[i]>85)light++;
     check(light>25,'空白图像 '+title+' '+y);
    }
    note([sample,title,hosts.length+' 台',roles+' 实例',w+'×'+h,Math.round(blob.size/1024)+' KiB'].join('  '));
    const details=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent=sample+' · '+title+' PNG';
    img.style.cssText='display:block;width:100%;max-width:1960px';
    details.append(summary,img);display.append(details);
   }
  }
  note('通过 6 张 PNG 和 18 组卡片宽度检查');
  document.title='GoldenDB 组网 PNG 复测完成';
 }catch(error){note('失败 '+error.stack);document.title='GoldenDB 组网 PNG 复测失败';}
}
const html=fs.readFileSync(path.join(target,'index.html'),'utf8');
const script='<script>window.addEventListener("load",'+verifyPng.toString()+');</script>';
fs.writeFileSync(path.join(target,'check-png.html'),html.replace('</body>',script+'</body>'),{flag:'wx'});
