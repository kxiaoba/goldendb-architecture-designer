/* A single live expert document per quick project. A new project retires the whole document. */
(function(root){
'use strict';
const $=id=>document.getElementById(id);
const api=root.GoldenDBPlanningWizard,workspace=root.GoldenDBDesignWorkspace;
const format=n=>new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:10}).format(n);
const element=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
let snapshot,frame=null,channel=null,token='',timer,current=null,revision=0,epoch=0,scrollY=0;
let waiting=false,editing=false,returnTarget=null;
const active=()=>!$('professionalDesk').hidden;
function reset(){
  clearTimeout(timer);
  channel?.close();
  channel=null;token='';current=null;waiting=false;editing=false;revision=0;epoch++;
  if(frame)frame.remove();
  frame=null;returnTarget=null;
  $('expertChanges').hidden=true;
  $('proOverview').replaceChildren();
  $('proOverview').hidden=true;
  $('deskStatus').textContent='自动带入当前资料。切换页面时专业参数保留在本窗口。';
}
function allowSwitch(quickWarning=''){
  const warning=quickWarning+(frame?'当前窗口的专业参数和未导出的结果将清除。':'');
  return !warning||root.confirm(warning+'确定继续？');
}
function render(result,locked){
  const {data,valid}=result,p=workspace.preview(result);
  $('openProfessional').disabled=$('proNav').disabled=locked||!valid;
  $('professionalDesk').setAttribute('aria-busy',String(locked));
  if(!locked&&frame&&data.revision!==revision){
    current=null;
    $('proOverview').hidden=true;
    $('deskStatus').textContent='快速输入已变更，旧试算已撤下。再次进入会更新交接，保留专业参数，需重新核对差异。';
  }
  $('openProfessional').textContent=frame?'继续专业设计':'进入专业设计';
  $('quickDiagram').hidden=!p.sites.length;
  $('quickSites').replaceChildren();
  if(p.sites.length){
    $('quickDiagramTitle').textContent=(p.confirmed?'已选组网':'建议组网')+' · '+api.topologies[p.key];
    for(const [i,site] of p.sites.entries()){
      const item=element('div','');
      item.setAttribute('role','listitem');
      const symbol=element('span','');
      symbol.setAttribute('aria-hidden','true');
      symbol.className='site-symbol';
      item.dataset.region=i>1?'remote':'metro';
      item.append(symbol,element('strong',site.name),element('small',site.role));
      $('quickSites').append(item);
    }
    $('diagramScope').textContent=p.key==='local2az'?'两侧分别校核接管能力。示意线不代表实际复制方向或仲裁关系。':
      '站点关系示意，跨城复制、仲裁、带宽及具体落位需专项核对。';
  }
  $('quickStorage').hidden=!valid||data.dataTb===null;
  $('diskMinimum').textContent=p.storage?
    api.hosts[data.host]+' · 单份数据至少需要 '+format(p.storage.minimum)+' 台的盘容量。':'暂不能估算单份数据的存储下限。';
  $('diskNote').textContent=p.storage?
    '按 RAID10 理论上限 '+format(p.storage.ceiling)+' TB/台计算。未扣热备盘、文件系统和水位，未计多副本、性能、反亲和与接管余量。完整台数以专业落位为准。':
    '请填写正数的目标期单份净量，或补全当前表量、索引、日志和增长口径。还需确认机型、RAID10、盘数和单盘容量。';
}
function showSummary(msg){
  $('proOverview').hidden=false;
  const box=$('proOverview');
  box.replaceChildren(element('h3','专业设计回看 · 修订 '+revision));
  box.append(element('p',msg.label));
  $('deskStatus').textContent='专业参数保留在本窗口。刷新或关闭页面将结束本次会话。';
  if(!msg.totals){box.append(element('p',msg.reason));return;}
  const t=msg.totals;
  box.append(element('strong','全方案 '+t.hosts+' 台 · CN '+t.cn+' · DN '+t.dn+' · GTM '+t.gtm+' · 管理 '+t.management));
  const ul=document.createElement('ul');
  for(const site of t.sites)ul.append(element('li',site.name+' · '+site.count+' 台 · CN '+site.cn+' / DN '+site.dn));
  for(const spec of t.specs)ul.append(element('li',spec.name+' × '+spec.count+' 台'));
  box.append(ul,element('small','按当前专业方案全部租户的主机目录汇总，含空闲主机。该结果仅供规划评审。'));
}
function send(){
  if(!channel||!active()||!current)return;
  waiting=true;
  $('deskConnection').textContent='正在核对修订 '+revision+'…';
  channel.postMessage({type:'handoff',file:current,epoch});
}
function receive(event){
  const originOk=location.protocol==='file:'?['null','file://'].includes(event.origin):event.origin===location.origin;
  if(!frame||channel||event.source!==frame.contentWindow||!originOk||
    event.data?.type!=='goldendb-desk-ready'||event.data.token!==token||event.ports.length!==1)return;
  channel=event.ports[0];
  const port=channel;
  port.onmessage=({data:msg})=>{
    if(port!==channel||msg?.epoch!==epoch)return;
    if(msg.type==='ack'){
      clearTimeout(timer);
      waiting=false;
      $('deskConnection').textContent=msg.text;
    }
    if(msg.type==='edited'){
      editing=true;
      $('expertChanges').hidden=false;
    }
    if(msg.type==='overview'&&!active()&&current&&snapshot()?.inputs.revision===revision)showSummary(msg);
  };
  send();
}
function open(trigger){
  const file=snapshot?.();
  if(!file||active())return;
  const d=file.inputs;
  current=file;revision=d.revision;epoch++;
  returnTarget=trigger||document.activeElement;
  scrollY=root.scrollY;
  $('deskProject').textContent=[d.projectId||'未编号项目',d.tenantName||api.scenes[d.scene],'修订 '+revision].join(' · ');
  $('deskProject').title=$('deskProject').textContent;
  $('deskConnection').textContent='正在连接专业设计…';
  $('professionalDesk').hidden=false;
  document.body.classList.add('professional-open');
  $('backToQuick').focus();
  $('openProfessional').textContent='继续专业设计';
  clearTimeout(timer);
  timer=setTimeout(()=>{
    $('deskConnection').textContent='连接未完成，请返回快速设计并下载完整交接，使用独立入口导入。';
  },10000);
  if(frame){send();return;}
  token=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  frame=document.createElement('iframe');
  frame.title='GoldenDB 专业设计工作区';
  frame.src='./index.html?view=expert#workspace-'+token;
  frame.setAttribute('referrerpolicy','no-referrer');
  $('deskFrame').append(frame);
}
function back(){
  if(!active())return;
  clearTimeout(timer);
  $('professionalDesk').hidden=true;
  document.body.classList.remove('professional-open');
  const target=returnTarget?.isConnected&&!returnTarget.disabled?returnTarget:$('openProfessional');
  returnTarget=null;
  target.focus({preventScroll:true});
  root.scrollTo(0,scrollY);
  $('proOverview').hidden=true;
  $('deskStatus').textContent='专业设计尚未完成交接核对，可继续编辑。';
  if(channel&&!waiting)channel.postMessage({type:'overview',epoch});
}
function connect(getFile){
  snapshot=getFile;
  root.addEventListener('message',receive);
  for(const id of ['openProfessional','proNav'])$(id).addEventListener('click',()=>open($(id)));
  $('backToQuick').addEventListener('click',back);
  root.addEventListener('beforeunload',event=>{
    if(editing){event.preventDefault();event.returnValue=true;}
  });
}
root.GoldenDBQuickDesk={render,connect,open,allowSwitch,reset};
})(globalThis);
