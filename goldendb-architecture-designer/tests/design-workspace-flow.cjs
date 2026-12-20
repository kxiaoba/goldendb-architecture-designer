'use strict';
// Exercise the actual two scripts and the intake reader in isolated JS contexts.
// Layout, navigation and downloads have a separate Chrome suite.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const wizard=require('../planning-wizard'),workspace=require('../design-workspace');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
class Element {
 constructor(tag='div',id='',classes=''){
  this.tagName=tag.toUpperCase();this.id=id;this.children=[];this.dataset={};this.style={};this.attrs={};
  this.listeners={};this.value='';this.text='';this.hidden=false;
  const set=new Set(classes.split(' '));
  this.classList={contains:k=>set.has(k),add:k=>set.add(k),remove:k=>set.delete(k),toggle:(k,v)=>v?set.add(k):set.delete(k)};
  if(tag==='iframe')this.contentWindow={};
 }
 get selectedOptions(){return [{textContent:wizard.topologies[this.value]}];}
 set textContent(v){this.text=v;this.children=[];}
 get textContent(){return this.text+this.children.map(n=>n.textContent).join('');}
 matches(sel){return sel.split(',').some(x=>x==='#'+this.id||x.startsWith('.')&&this.classList.contains(x.slice(1)));}
 contains(n){return n===this||this.children.some(c=>c.contains(n));}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(key,fn){this.listeners[key]=fn;}
 emit(key,target=this){return this.listeners[key]?.({target});}
 dispatchEvent(e){this.emit(e.type);}
 append(...nodes){this.children.push(...nodes);for(const n of nodes)n.container=this;}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 remove(){this.container.children=this.container.children.filter(n=>n!==this);}
 focus(){this.focused=true;}
 scrollIntoView(){this.scrolled=true;}
}
function environment(html){
 const markup=read(html),nodes={};
 for(const [,tag,attrs,id] of markup.matchAll(/<([\w-]+)\b([^<>]*\bid="([^"]+)"[^<>]*)>/g)){
  const n=nodes[id]=new Element(tag,id,attrs.match(/class="([^"]+)"/)?.[1]);n.hidden=/\bhidden\b/.test(attrs);
 }
 const panel=new Element('aside'),document={body:new Element('body'),getElementById:id=>nodes[id],
  querySelector:sel=>sel==='.input-panel'?panel:null,querySelectorAll:()=>[],createElement:tag=>new Element(tag)};
 const events={};
 const win={document,location:{protocol:'file:',origin:'null',hash:''},addEventListener:(k,fn)=>events[k]=fn,
  crypto,Event,TextEncoder,TextDecoder,Uint8Array,Option:class extends Element{},setTimeout:()=>1,clearTimeout(){},
  scrollY:0,scrollTo(){},confirm:()=>false,GoldenDBPlanningWizard:wizard,GoldenDBDesignWorkspace:workspace};
 return {win,events,panel,n:nodes,markup,run:file=>vm.runInNewContext(read(file),win,{filename:file})};
}
function checkStandaloneGuard(){
 const warnings=e=>{
  const event={preventDefault(){this.warned=true;}};
  e.events.beforeunload?.(event);
  return Boolean(event.warned&&event.returnValue);
 };
 for(const [type,id,action] of [['input','planningBuild'],['change','deploymentMode'],['click','addReverseTenantBtn'],
   ['click','','adjust-business-cn'],['click','','remove-business-tenant'],['click','','auto-business-shards']]){
  const e=environment('index.html');
  e.n.expertSteps.querySelectorAll=()=>[];
  e.run('expert-workspace.js');
  assert(!warnings(e));
  const click=(id,action)=>{
   const button=new Element('button',id);button.dataset.action=action;button.closest=()=>button;
   e.panel.emit('click',button);
  };
  click('goReview');click('','download-dn-local-template');
  assert(!warnings(e),'navigation and downloads must not mark a page as edited');
  if(type==='click')click(id,action);
  else e.panel.emit(type,e.n[id]);
  assert(warnings(e)&&warnings(e),'refresh protection missing after '+(id||action));
 }
 console.log('PASS T14 standalone edits, tenant actions and repeated cancelled unloads');
}
async function main(){
 checkStandaloneGuard();

 const q=environment('wizard.html'),e=environment('index.html'),{n,panel}=e;
 const input={purpose:'replacement',scene:'bankCore',siteInventory:'metro',failureScope:'site',topology:'local2az',
   projectId:'00053',tenantId:'007',tenantName:'核心',capacityBasis:'planned',dataTb:31,host:'lab64',raid:'raid10',revision:4};
 let file=wizard.projectHandoff(wizard.assess(input));
 q.run('quick-workspace.js');
 const desk=q.win.GoldenDBQuickDesk;
 const prompts=[];q.win.confirm=message=>{prompts.push(message);return false;};
 assert(desk.allowSwitch());assert.equal(prompts.length,0);
 assert(!desk.allowSwitch('快速设计未导出。'));assert.equal(prompts.length,1);
 assert.doesNotMatch(prompts[0],/专业参数/);
 desk.connect(()=>file);desk.render(wizard.assess(input),false);
 assert.equal(q.n.quickSites.children.length,2);
 q.n.proNav.isConnected=true;q.n.proNav.emit('click');
 assert(q.n.expertChanges.hidden);
 const frame=q.n.deskFrame.children[0];
 assert.match(frame.src,/^\.\/index\.html\?view=expert#workspace-[a-f0-9]{32}$/);
 e.win.location.hash=frame.src.slice(frame.src.indexOf('#'));
 const buttons=[...e.markup.matchAll(/data-step="(\w+)"/g)].map(([,step])=>({dataset:{step},setAttribute(k,v){this[k]=v;}}));
 n.expertSteps.querySelectorAll=()=>buttons;
 const step=name=>n.expertSteps.emit('click',buttons.find(b=>b.dataset.step===name));
 const isStep=name=>assert.equal(buttons.find(b=>b['aria-pressed']==='true')?.dataset.step,name);
 const visible=node=>!node.hidden&&!node.classList.contains('step-folded');
 const section=new Element('div','','tenant-editor-section');section.append(n.businessMappingPanel);
 panel.append(n.expertSteps,n.expertStepHint,n.verifyActions,n.planningInputStatus,n.designModule,n.businessParams,n.reverseParams,n.controlResourceFields);
 n.businessParams.append(n.deploymentMode,section,n.businessProductionTenantCnLimit,n.businessHostStart,n.businessServerProfile);
 n.designModule.value='business';n.deploymentMode.value='twoSiteThreeDc';
 const tenant={tenantId:'T',name:'源业务'},state={validPlan:true,entry:'business',applicationRevision:0,tenants:[tenant]};
 const calls=[];
 function pair(){
  const a={},b={close(){this.closed=true;}};
  a.postMessage=m=>{calls.push(m);b.onmessage?.({data:structuredClone(m)});};
  b.postMessage=m=>a.onmessage({data:structuredClone(m)});
  return {port1:a,port2:b};
 }
 let channel,ready;
 Object.assign(e.win,{MessageChannel:pair,parent:{postMessage(data,origin,ports){
     ready={data,origin:'null',ports,source:frame.contentWindow};channel=ports[0];
   }},GoldenDBBusinessIntake:require('../business-intake'),GoldenDBStrictJsonSource:require('../strict-json-source'),
   GoldenDBBusinessIntakeMapping:require('../business-intake-mapping'),GoldenDBBusinessDemandApply:require('../business-intake-apply'),
   getBusinessMappingContext:()=>structuredClone({...state,inputs:{deploymentMode:n.deploymentMode.value}}),
   latestDesignData:{totalCn:2,dnInstances:4,gtmNodes:2,managementNodes:2,shardCount:2},
   getDeliverySitePlacement:()=>({identityComplete:true,unassignedHosts:0,sites:['A','B'].map((name,azIndex)=>({
    name,hosts:[{id:'S'+azIndex,azIndex}],actual:{cn:1,dn:2,gtm:1,management:1}}))})});
 e.run('business-intake-mapping-ui.js');e.run('expert-workspace.js');
 assert(!e.events.beforeunload,'embedded view delegates the warning to its parent');
 const tick=()=>new Promise(done=>setImmediate(done));
 const back=async()=>{q.n.backToQuick.emit('click');await tick();assert.equal(q.n.proOverview.hidden,false);};
 for(const patch of [{source:{}},{origin:'https://invalid.example'},{data:{...ready.data,token:'wrong'}}])q.events.message({...ready,...patch});
 await tick();assert.equal(calls.length,0);
 q.events.message(ready);await tick();
 assert.equal(calls.at(-1)?.type,'ack');assert.match(q.n.deskConnection.textContent,/已带入/);
 assert.match(n.projectHandoffContext.textContent,/00053/);assert.match(n.briefDemand.textContent,/31 TB/);
 assert.equal(n.deploymentMode.value,'twoSiteThreeDc');assert.equal(tenant.name,'源业务');
 assert.equal(e.win.GoldenDBBusinessMappingView.report(),null);isStep('project');
 assert(!n.alignMode.hidden);n.alignMode.onclick();assert.equal(n.deploymentMode.value,'local2az');
 n.planningBuild.value='6.2.1-test';panel.emit('input',n.planningBuild);
 assert(!q.n.expertChanges.hidden);
 n.viewHandoff.onclick();isStep('tenant');assert(n.businessMappingPanel.open);assert(visible(section));
 step('load');assert(visible(n.businessProductionTenantCnLimit));assert(!visible(n.businessServerProfile));
 step('host');assert(visible(n.businessServerProfile));assert(!visible(n.businessProductionTenantCnLimit));
 step('verify');assert(visible(n.verifyActions),'delivery shortcuts must not be folded with project inputs');
 for(const [button,target] of [['goDrawing','placementHeading'],['goRisks','riskHeading'],['goReview','implementationReview']]){
   n[button].onclick();assert(n[target].scrolled);
 }
 assert(n.implementationReview.open);
 e.win.GoldenDBProfessionalView.reveal(n.businessServerProfile);isStep('host');assert(!visible(n.verifyActions));
 n.designModule.value='reverse';n.designModule.emit('change');isStep('all');
 assert(buttons.every(b=>b.disabled===(b.dataset.step!=='all')));
 n.designModule.value='business';n.designModule.emit('change');step('tenant');
 console.log('PASS isolated handshake, validated handoff, explicit alignment, all five steps and three delivery links');
 await back();assert(q.n.proNav.focused&&!q.n.openProfessional.focused);assert.match(q.n.proOverview.textContent,/6\.2\.1-test/);assert.doesNotMatch(q.n.proOverview.textContent,/全方案/);
 desk.open();await tick();isStep('tenant');
 // Only this callback is simulated. The intake parser and both views are real.
 tenant.businessIntakeOrigin={sourceTenantId:'007',project:{id:'00053'},handoffRevision:4};tenant.qps=7000;
 state.applicationRevision=1;
 e.win.GoldenDBProfessionalView.applied({handoff:{file:JSON.parse(require('../dn-capacity-matching').canonical(file))},bindings:[{targetTenantId:'T'}]},1);
 await back();assert.match(q.n.proOverview.textContent,/全方案 2 台 · CN 2 · DN 4/);
 desk.open();await tick();tenant.qps=7100;panel.emit('input',n.businessParams);
 await back();assert.doesNotMatch(q.n.proOverview.textContent,/全方案/);
 const updated=wizard.assess({...input,revision:5,dataTb:32});
 file=wizard.projectHandoff(updated);desk.render(updated,false);
 assert(q.n.proOverview.hidden);
 desk.open();await tick();
 assert.equal(q.n.deskFrame.children[0],frame);assert.equal(n.planningBuild.value,'6.2.1-test');isStep('tenant');
 assert.match(n.briefDemand.textContent,/32 TB/);assert.equal(n.deploymentMode.value,'local2az');
 await channel.postMessage({epoch:1,type:'handoff',file:wizard.projectHandoff(wizard.assess(input))});
 assert.match(n.briefDemand.textContent,/32 TB/);
 n.deploymentMode.value='twoSiteThreeDc';
 panel.emit('change',n.deploymentMode);assert(!n.alignMode.hidden);
 n.clearBusinessMapping.onclick();panel.emit('change',n.clearBusinessMapping);
 assert(n.alignMode.hidden);n.alignMode.onclick();assert.equal(n.deploymentMode.value,'twoSiteThreeDc');
 await back();assert.doesNotMatch(q.n.proOverview.textContent,/全方案/);
 assert(!desk.allowSwitch());assert.equal(q.n.deskFrame.children.length,1);
 assert(!desk.allowSwitch('快速设计未导出。'));assert.equal(prompts.length,3);
 assert.match(prompts.at(-1),/快速设计.*专业参数/);
 const unload={preventDefault(){this.warned=true;}};q.events.beforeunload(unload);assert(unload.warned);
 const custom={...input,siteInventory:'custom',localSiteCount:2,remoteSiteCount:0,plannedSiteCount:1,
   failureScope:'city',rpoSeconds:0,siteMemo:'A、B 同城，C 拟建',revision:6};
 const gap=wizard.assess(custom);file=wizard.projectHandoff(gap);desk.render(gap,false);
 assert(q.n.quickDiagram.hidden&&q.n.proOverview.hidden);
 desk.open();await tick();assert(n.alignMode.hidden);assert.match(n.briefScope.textContent,/异地 0 个/);
 assert.match(n.briefDecision.textContent,/异步/);assert.match(n.projectHandoffContext.textContent,/站点备注.*C 拟建/);
 await back();assert.doesNotMatch(q.n.proOverview.textContent,/全方案/);
 const remote=wizard.assess({...custom,revision:7,remoteSiteCount:1,rpoSeconds:30,topology:'twoSiteThreeDc'});
 file=wizard.projectHandoff(remote);desk.render(remote,false);assert.equal(q.n.quickSites.children.length,3);
 desk.open();await tick();assert.match(n.briefScope.textContent,/异地 1 个/);assert.doesNotMatch(n.briefDecision.textContent,/异步/);
 await back();console.log('PASS T05 custom existing and future sites in both views, no stale placement or alignment');
 const paired=wizard.assess({...custom,revision:8,remoteSiteCount:2,remoteCityCount:1,drspPair:'yes',rpoSeconds:30,topology:'twoSiteFourDcDrsp'});
 file=wizard.projectHandoff(paired);desk.render(paired,false);assert.equal(q.n.quickSites.children.length,4);
 desk.open();await tick();assert(n.alignMode.hidden);assert.match(n.briefScope.textContent,/异地城市 1 座.*双集群已选/);
 assert.match(n.projectHandoffContext.textContent,/双集群已选/);
 assert.equal(n.deploymentMode.value,'twoSiteThreeDc');await back();
 console.log('PASS T05 remote city facts reach expert review without overwriting deployment');
 const selected=wizard.assess({...input,revision:9,failureScope:'site',siteInventory:'five',topology:'threeSiteFiveDc',rpoSeconds:30});
 file=wizard.projectHandoff(selected);desk.render(selected,false);assert.equal(q.n.quickSites.children.length,5);
 desk.open();await tick();assert(n.alignMode.hidden);assert.match(n.briefDecision.textContent,/专项/);
 assert.match(n.briefDecision.textContent,/组网与交接不同/);assert.match(n.projectHandoffContext.textContent,/现场验收/);
 n.deploymentMode.value='threeSiteFiveDc';panel.emit('change',n.deploymentMode);
 assert(n.alignMode.hidden);assert.match(n.briefDecision.textContent,/专项.*现场验收/);
 assert.doesNotMatch(n.briefDecision.textContent,/组网与交接不同/);
 await back();assert.match(q.n.proOverview.textContent,/三地五中心.*专项.*现场验收/);
 console.log('PASS T05/T09 selected special design remains visible on expert handoff and return');
 const stale=calls.at(-1);desk.reset();assert(q.n.expertChanges.hidden);assert(channel.closed);assert.equal(q.n.deskFrame.children.length,0);
 channel.onmessage({data:stale});assert(q.n.proOverview.hidden);
 q.events.beforeunload({preventDefault(){assert.fail('closed expert should have no pending warning');}});
 console.log('PASS same-document return, matching demand totals, stale revisions, cancelled switch and project isolation');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
