'use strict';
// Exercise public models, in-memory input events, and real report renderers with synthetic data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const w=require('../planning-wizard'),f=require('../fixed-planner'),intake=require('../business-intake');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const bytes=obj=>new TextEncoder().encode(JSON.stringify(obj));
const tests=[];
const check=(name,fn)=>tests.push([name,fn]);
class El{
 constructor(type){this.type=type;this.validity={badInput:false};this.events={};this.children=[];this.style={};this.dataset={};this.value='';}
 get valueAsNumber(){return Number(this.value);}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=items;}
 get textContent(){return (this.text||'')+this.children.map(x=>x.textContent||'').join('');}
 set textContent(v){this.text=v;this.children=[];}
 addEventListener(k,fn){this.events[k]=fn;}
 setAttribute(key,value){this[key]=String(value);} removeAttribute(key){delete this[key];} toggleAttribute(){} click(){}
 select(){this.selected=true;}
 closest(selector){return selector==='details'?this.details:null;}
 focus(){this.focused=true;}
 scrollIntoView(options){this.position=options.block;}
}
function setup(options={}){
 const nodes={};
 for(const [,tag,attrs,id] of read('wizard.html').matchAll(/<([\w-]+)\b([^<>]*\bid="([^"]+)"[^<>]*)>/g)){
   assert(!nodes[id],id);nodes[id]=new El(attrs.match(/type="([^"]+)"/)?.[1]||tag);
 }
 const get=id=>nodes[id];let file,serial=0;
 const revoked=[];
 const events={};
 const context={addEventListener:(k,fn)=>{events[k]=fn;},confirm:options.confirm||(()=>true),document:{getElementById:get,createElement:k=>new El(k)},Option:El,TextEncoder,TextDecoder,Uint8Array,Blob,
   URL:{createObjectURL:b=>{file=b;return 'blob:fixture-'+(++serial);},revokeObjectURL:url=>revoked.push(url)},setTimeout(){},
   GoldenDBDesignWorkspace:require('../design-workspace'),GoldenDBPlanningWizard:options.wizard||w,GoldenDBBusinessIntake:intake,GoldenDBStrictJsonSource:require('../strict-json-source')};
 vm.runInNewContext(read('planning-wizard-ui.js'),context);
 const change=(id,value)=>{get(id).value=String(value);get('wizardInputs').events.input({target:{id}});};
 const choose=n=>{get('intakeTenant').value=String(n);get('intakeTenant').events.change();};
 const load=(doc,wait=null)=>{
   get('wizardFile').files=[{name:'survey.json',size:bytes(doc).length,arrayBuffer:async()=>{if(wait)await wait;return bytes(doc).buffer;}}];
   return get('wizardFile').events.change();
 };
 const typeText=input=>{
   get('importText').value=typeof input==='string'?input:JSON.stringify(input);
   get('importText').events.input();
 };
 const paste=async input=>{
   typeText(input);
   return get('importJson').events.click();
 };
 const save=async(id='saveProject')=>{file=null;get(id).events.click();return file&&JSON.parse(await file.text());};
 function warns(){
  const event={preventDefault(){this.prevented=true;}};
  events.beforeunload(event);
  return !!event.prevented;
 }
 return {get,change,load,choose,typeText,paste,save,warns,revoked,blob:()=>file};
}
function survey(project,...ids){
 return {...intake.template(),project:{id:project,name:'项目'+project},tenants:ids.map(tenantId=>{
   const t=intake.template().tenants[0];Object.assign(t,{tenantId,name:'同名',shape:'distributed'});
   Object.assign(t.capacity,{basis:'planned',plannedYears:2,plannedTotal:4,source:'capacity-'+tenantId});
   Object.assign(t.online,{basis:'current',tps:300,qps:5000,source:'online-'+tenantId});
   t.batch.state='none';return t;
 })};
}
check('T01 wait, cancel, stacked reads, failed parses and same-name tenant isolation',async()=>{
 const {change,get,load,choose,save}=setup();
 await load(survey('A','X'));change('scene','bankCore');change('topology','twoSiteThreeDc');
 change('rpoSeconds',0);change('policy','project');change('policyRef','A-only');
 const before=await save();
 await load(survey('B','Y','Z'));
 for(const id of ['saveProject','saveDraft','saveIntake']){
   assert(get(id).disabled,id);assert.equal(await save(id),null);
 }
 get('cancelImport').events.click();assert.deepEqual(await save(),before);
 let reply;const delay=new Promise(resolve=>{reply=resolve;});
 const first=load(survey('late','L'),delay);assert.equal(await save(),null);
 await load(survey('B','Y','Z'));reply();await first;choose(1);
 const b=await save();assert.equal(b.inputs.tenantId,'Z');assert.equal(b.inputs.projectId,'B');
 assert.equal(b.inputs.policyRef,null);assert.equal(b.inputs.rpoSeconds,null);
 assert.equal(b.inputs.scene,'unknown');assert.equal(b.inputs.topology,'unknown');
 assert.equal(w.readProjectHandoff(JSON.stringify(b)).document.project.id,'B');
 assert.equal((await save('saveIntake')).project.id,'B');
 await load({schema:'not-a-survey'});assert.deepEqual(await save(),b);
 change('scene','bankCore');choose(0);assert.equal((await save()).inputs.scene,'unknown');
 const bad=survey('FAIL','F');bad.tenants[0].capacity.unit='TiB';
 await load(bad);assert.equal(await save(),null);assert(!get('unitReview').hidden);
 get('cancelImport').events.click();assert.equal((await save()).inputs.tenantId,'Y');
});
check('T01 project and revision round-trip, old files do not invent a project',async()=>{
 const {load,save,change}=setup();
 await load(survey('A','X'));const a=await save();
 assert.equal(a.inputs.projectId,'A');assert.equal(a.schema,'goldendb-project-handoff-v2');
 change('purpose','replacement');const b=await save();assert(b.inputs.revision>a.inputs.revision);
 await load(b);assert.deepEqual(await save(),b);
 await load({schema:'goldendb-project-handoff-v1',inputs:{dataTb:5,qps:3000},originalTenant:null});
 assert.equal((await save()).inputs.projectId,null);
 await load({schema:'goldendb-planning-wizard-v1',inputs:{qps:5555}});
 assert.equal((await save()).inputs.qps,5555);assert.equal((await save()).inputs.projectId,null);
 assert.throws(()=>w.readProjectHandoff(JSON.stringify({...b,inputs:{...b.inputs,revision:-1}})));
});
check('T01/T03 legacy citations remain historical and pending unit confirmation is isolated',async()=>{
 const {change,load,save,get,choose}=setup();
 await load({schema:w.LEGACY_SCHEMA,inputs:{dataTb:4,qps:7000,capacitySource:'v1-cap',onlineSource:'v1-load'}});
 const before=await save();
 assert.equal(before.inputs.capacitySource,null);assert.equal(before.inputs.previousCapacitySource,'v1-cap');
 assert.equal(before.inputs.onlineSource,null);assert.equal(before.inputs.previousOnlineSource,'v1-load');
 assert(get('projectStamp').textContent.includes('项目待确认'));
 const group=survey('C','A','B');group.tenants[1].capacity.unit='TiB';
 await load(group);choose(1);assert.equal(await save(),null);assert.match(get('fileStatus').textContent,/TiB/);
 get('cancelImport').events.click();assert.deepEqual(await save(),before);
 await load(group);choose(0);change('qps','7777');change('onlineSource','new');
 const restored=await save();await load(restored);
 assert.equal((await save()).inputs.onlineSource,'new');assert.equal((await save()).inputs.previousOnlineSource,'online-A');
 assert.equal(w.readProjectHandoff(JSON.stringify(restored)).document.tenants[0].online.qps,7777);
 assert.equal(w.assess({scene:{endsWith:'bad'}}).valid,false);
});
check('T02 actual directory, HTML, JSON, SVG and warning counts reconcile for nine configurations',()=>{
 const ui=read('fixed-constraints-ui.js');
 function part(a,b){const i=ui.indexOf(a),j=ui.indexOf(b,i);assert(i>=0&&j>i);return ui.slice(i,j)+'\n';}
 const render=part('const escape=','function read()')+part('function targetLabel(','function updateTargetInputs(')+
   part('const rebuildReports=','function faultHtml(')+part('function deploymentReport(',"$('downloadReport').onclick");
 for(const m of [2,4,6])for(const o of [0,2,4]){
   const plan=f.plan({serverCount:40,managementReplicas:m,opsCn:o,maxComponents:4,shareCn:false,mixCnGtm:false,
     tenants:[{name:'试验',cn:4,shards:2,dnReplicas:4,gtmReplicas:2}]});
   assert(plan.audit.passed);const summary=JSON.parse(JSON.stringify(plan)).summary;
   assert.equal(summary['管理'],m);assert.equal(summary['运维CN'],o);
   const html=vm.runInNewContext(render+'deploymentReport(plan)',{api:f,plan,faultHtml:()=>'',GoldenDBProductionView:{html:()=>''}});
   const svg=html.match(/<svg[\s\S]*?<\/svg>/)[0];
   assert.equal(svg.split('管理 '+m/2+' · 运维 CN '+o/2).length,3);
   assert.equal((html.match(/data-instance-id=/g)||[]).length,plan.total);
   assert(html.includes('管理副本共 '+m+' 个'));assert(html.includes(o?'独立运维 CN 共 '+o+' 个':'未独立部署运维 CN'));
   assert.equal(f.checkDirectory(plan),true);
   plan.summary['管理']++;assert.equal(f.checkDirectory(plan),false);
 }
});
check('T03 manual and restored values revoke only affected sources, change of basis clears old TB',async()=>{
 const {load,get,change,save}=setup();
 change('dataTb',3);change('qps',100);change('capacitySource','A');change('onlineSource','B');
 change('years',4);assert.equal(get('capacitySource').value,'');assert.equal(get('onlineSource').value,'B');
 change('onlineBasis','planned');assert.equal(get('onlineSource').value,'');
 const draft=await save('saveDraft');await load(draft);assert(get('sourceHistory').textContent.includes('A'));
 change('capacityBasis','current');assert.equal(get('dataTb').value,'');
 await load(survey('X','A'));change('qps',42);
 const data=(await save()).inputs;assert.equal(data.onlineSource,null);assert.equal(data.capacitySource,'capacity-A');
 assert.equal(data.previousOnlineSource,'online-A');
});
check('T04-06 four initial controls, site limits, zero-loss and industry-specific guidance',()=>{
 const raw=read('wizard.html').split('id="baseFields"')[1].split('id="jumpToAdvice"')[0];
 assert.match(raw,/<fieldset id="customSites" hidden/);
 const initial=raw.replace(/<fieldset id="customSites" hidden[^>]*>[\s\S]*?<\/fieldset>/,'');
 const visible=Array.from(initial.matchAll(/<(?:input|select)\b[^>]*>/g),m=>m[0]).filter(s=>!s.includes(' hidden'));
 assert.deepEqual(visible.map(tag=>tag.match(/id="([^"]+)"/)[1]),['purpose','sceneSearch','failureScope','siteInventory']);
 assert.match(visible[1],/role="combobox"/);
 const input={scene:'bankCore',purpose:'replacement',failureScope:'city',siteInventory:'metro'};
 assert.equal(w.assess(input).network.status,'gap');
 const city={...input,siteInventory:'remote'};
 assert.equal(w.assess(city).network.recommended,'twoSiteThreeDc');
 assert.equal(w.assess({...city,rpoSeconds:0}).network.recommended,null);
 assert.equal(w.assess({...input,failureScope:'site'}).network.recommended,'local2az');
 assert.equal(w.assess({...input,failureScope:'site',siteInventory:'single'}).network.status,'gap');
 const texts=new Set();
 for(const scene of Object.keys(w.scenes).filter(x=>x!=='unknown')){
   const r=w.assess({...city,scene});assert(!r.canDeploy);texts.add(r.network.task);
   assert.equal(w.assess({...input,scene}).network.status,'gap');
 }
 assert.equal(texts.size,8);
});
function scenarioPicker(ui){
 const box=ui.get('sceneSearch'),list=ui.get('sceneOptions');
 const key=(key,extra={})=>{
   let handled=false;
   box.events.keydown({key,preventDefault(){handled=true;},...extra});
   return handled;
 };
 const type=text=>{
   box.value=text;box.events.input();
   ui.get('wizardInputs').events.input({target:{id:'sceneSearch'}});
   return list.children.map(el=>el.dataset.scene);
 };
 return {box,list,type,key};
}
check('T04/T06 eight searchable examples keep the original scene IDs in draft and project',async()=>{
 const ui=setup(),{get,save}=ui,{type,key,box,list}=scenarioPicker(ui);
 assert.equal(box.value,'待确认');
 const examples={bankCore:'账务',bankPeripheral:'手机银行登录',financeCore:'证券清算',financePeripheral:'保单',
   governmentCore:'统一受理',governmentPeripheral:'信息公开',carrierCore:'在线计费',carrierPeripheral:'客服工单'};
 assert.deepEqual(Object.keys(examples),Object.keys(w.scenes).filter(id=>id!=='unknown'));
 for(const [id,query] of Object.entries(examples)){
   assert.deepEqual(type(query),[id]);
   assert.equal(box['aria-activedescendant'],list.children[0].id);
   assert(key('Enter'));assert.equal(box.value,w.scenes[id]);assert.equal(get('scene').value,id);
   assert.match(get('profileSummary').textContent,new RegExp(w.scenes[id]));
   const draft=await save('saveDraft'),project=await save();
   assert.equal(draft.inputs.scene,id);assert.equal(project.inputs.scene,id);
   assert(!Object.hasOwn(draft.inputs,'sceneSearch'));assert.equal(draft.inputs.rpoSeconds,null);
   assert.equal(draft.inputs.rtoSeconds,null);assert.equal(draft.inputs.topology,'unknown');
   assert.equal(get('dependencyBox').hidden,!id.endsWith('Peripheral'));
 }
 assert.deepEqual(type(' 待确认 '),['unknown']);key('Enter');assert.equal(get('scene').value,'unknown');
 assert(get('profileSection').hidden);
});
check('T04/T06 no match, IME, Escape, Tab and blur never commit search text',async()=>{
 const ui=setup(),{get,save,warns}=ui,{type,key,box,list}=scenarioPicker(ui);
 assert.deepEqual(type('没有这个业务'),[]);assert.match(get('sceneStatus').textContent,/未找到/);
 assert(!box['aria-activedescendant']);key('ArrowDown');key('Enter');assert(!list.hidden);
 key('Escape');assert(list.hidden);assert(!warns());assert.equal(box.value,'待确认');
 assert.deepEqual(type('银行'),['bankCore','bankPeripheral']);
 assert(!key('Enter',{isComposing:true}));assert(!key('Enter',{keyCode:229}));assert(!warns());
 assert(!key('Tab'));assert(list.hidden);assert.equal(box.value,'待确认');
 type('非银');box.events.blur();assert.equal(box.value,'待确认');assert(!warns());
 box.events.click();assert.equal(list.children.length,9);key('Escape');
 assert.equal((await save()).inputs.scene,'unknown');
});
check('T04/T06 keyboard and click change exactly one revision, preserve targets and clear stale dependencies',async()=>{
 const ui=setup(),{get,change,save}=ui,{type,key,box,list}=scenarioPicker(ui);
 change('purpose','new');get('nextCheck').events.click();assert(box.focused);
 change('failureScope','city');change('siteInventory','metro');change('rpoSeconds',0);change('rtoSeconds',90);
 assert.deepEqual(type('银行'),['bankCore','bankPeripheral']);key('ArrowDown');key('Enter');
 assert.equal(get('scene').value,'bankPeripheral');change('criticalDependency','yes');
 const before=await save(),url=get('handoffRetry').href;
 type('政务');key('Escape');assert.equal(get('handoffRetry').href,url);
 type('登录');key('Enter');assert.equal(get('handoffRetry').href,url);assert.equal(get('criticalDependency').value,'yes');
 assert.deepEqual(type('  周边　运营商 '),['carrierPeripheral']);
 list.children[0].events.click();assert.equal(get('handoffRetry').href,undefined);
 const next=(await save()).inputs;
 assert.equal(next.revision,before.inputs.revision+1);assert.equal(next.scene,'carrierPeripheral');
 assert.equal(next.criticalDependency,'unknown');assert.equal(next.rpoSeconds,0);assert.equal(next.rtoSeconds,90);
 assert.match(get('networkTitle').textContent,/无法覆盖城市/);
 assert.deepEqual(type('政务核心'),['governmentCore']);key('Escape');
 type('政务');key('ArrowDown');key('ArrowUp');key('Enter');assert.equal(get('scene').value,'governmentCore');
});
check('T04/T06 imports, cancelled reads and reset retire pending scene choices',async()=>{
 const ui=setup(),{get,load,change,save}=ui,{type,key,box,list}=scenarioPicker(ui);
 change('scene','governmentCore');const draft=await save('saveDraft');
 type('账务');const old=list.children[0];await load(survey('A','X','Y'));
 assert(list.hidden);get('cancelImport').events.click();assert.equal(box.value,w.scenes.governmentCore);
 old.events.click();assert.equal(get('scene').value,'governmentCore');
 type('登录');await load(draft);assert(list.hidden);key('Escape');
 assert.equal(box.value,w.scenes.governmentCore);assert.equal((await save()).inputs.revision,draft.inputs.revision);
 type('计费');get('resetWizard').events.click();assert.equal(box.value,'待确认');assert(list.hidden);
});
check('T04-06 choosing a candidate, clearing scope-specific RPO and elevating critical dependencies',async()=>{
 const {get,change,save}=setup();
 change('purpose','replacement');change('scene','bankPeripheral');change('criticalDependency','yes');
 change('failureScope','host');change('siteInventory','single');
 assert.match(get('networkTitle').textContent,/缺少独立/);
 change('siteInventory','metro');assert.equal(get('useRecommendation').hidden,false);
 assert.equal((await save()).inputs.topology,'unknown');
 get('useRecommendation').events.click();assert.equal((await save()).inputs.topology,'local2az');
 change('rpoSeconds',0);change('rtoSeconds',120);change('failureScope','city');
 const city=(await save()).inputs;assert.equal(city.rpoSeconds,null);assert.equal(city.rtoSeconds,null);
 assert.equal(city.topology,'local2az');assert.match(get('networkTitle').textContent,/无法覆盖/);
 change('siteInventory','remote');assert.match(get('networkTitle').textContent,/不符/);
 get('useRecommendation').events.click();change('rpoSeconds',0);
 assert.match(get('networkTitle').textContent,/专项/);assert(get('useRecommendation').hidden);
 change('scene','bankCore');assert.equal((await save()).inputs.criticalDependency,'unknown');
});
check('T05 custom site counts distinguish blanks, zero and future sites across all scenes',()=>{
 const view=require('../design-workspace').preview;
 for(const scene of Object.keys(w.scenes).filter(k=>k!=='unknown')){
  const city={scene,siteInventory:'custom',failureScope:'city',plannedSiteCount:5,topology:'twoSiteThreeDc'};
  for(const [localSiteCount,remoteSiteCount,rpoSeconds,status] of [
   [null,null,null,'review'],[2,null,30,'review'],[null,1,30,'review'],[null,0,30,'gap'],
   [0,1,30,'gap'],[2,0,0,'gap'],[2,1,0,'review'],[2,1,30,'candidate'],
   [2,2,30,'review'],[2,3,30,'review'],[1,1,30,'review'],[3,0,0,'gap']]){
   const result=w.assess({...city,localSiteCount,remoteSiteCount,rpoSeconds});
   assert(result.valid,JSON.stringify(result.issues));assert.equal(result.network.status,status);
   assert.equal(result.network.recommended,status==='candidate'?'twoSiteThreeDc':null);
   assert.equal(result.canDeploy,false);assert.match(result.network.inventory,/拟新增 5/);
   if(rpoSeconds===0)assert.match(result.network.reason,/异步/);
   if(status!=='candidate'){
    assert.deepEqual(result.network.candidates,[]);assert.equal(result.deploymentReference,null);
    assert.deepEqual(view(result).sites,[]);
   }
   const restored=w.readProjectHandoff(JSON.stringify(w.projectHandoff(result)));
   assert.deepEqual(restored.result.network,result.network);
  }
 }
});
check('T05 custom site matching requires exact existing counts and keeps explicit selection',()=>{
 const run=patch=>w.assess({siteInventory:'custom',localSiteCount:2,remoteSiteCount:0,failureScope:'site',...patch});
 assert.equal(run({}).network.recommended,'local2az');
 assert.equal(run({localSiteCount:1}).network.status,'gap');
 assert.equal(run({localSiteCount:1,failureScope:'host'}).network.status,'review');
 assert.equal(run({localSiteCount:1,failureScope:'host',scene:'bankPeripheral',criticalDependency:'yes'}).network.status,'gap');
 assert.equal(run({failureScope:'unknown',topology:'local2az'}).network.status,'review');
 assert.equal(run({remoteSiteCount:1,failureScope:'city',topology:'local2az'}).network.status,'conflict');
 assert.equal(run({remoteSiteCount:1,failureScope:'city',topology:'local2az'}).data.topology,'local2az');
 const r=run({siteMemo:'A、B 生产区，拟新增 C',plannedSiteCount:1});
 assert.deepEqual(w.readDraft(bytes(w.draft(r))).data,r.data);
 assert.equal(r.data.siteInventory,'custom');
 assert.equal(r.data.topology,'unknown');
});
check('T05 custom site fields reject invalid numbers, hidden facts and legacy injection',()=>{
 for(const key of w.customSiteFields){
  const invalid=key==='siteMemo'?[true,'多\n行','x'.repeat(201)]:[false,{},'1',-1,0.5,Number.MAX_SAFE_INTEGER+1];
  for(const value of invalid){
   const r=w.assess({siteInventory:'custom',[key]:value});
   assert(!r.valid);assert(r.issues.some(i=>i.field===key));assert.equal(w.draft(r),null);
  }
  assert.throws(()=>w.readDraft(bytes({schema:w.LEGACY_SCHEMA,inputs:{[key]:null}})),/旧版/);
 }
 assert(w.assess({siteInventory:'custom',remoteSiteCount:Number.MAX_SAFE_INTEGER}).valid);
 assert(!w.assess({siteInventory:'metro',remoteSiteCount:2}).valid);
 for(const schema of [w.SCHEMA,w.LEGACY_SCHEMA]){
  const inputs=schema===w.SCHEMA?{siteInventory:'metro',failureScope:'site'}:{};
  const old=w.readDraft(bytes({schema,inputs}));
  assert(old.valid);assert.equal(old.network.recommended,schema===w.SCHEMA?'local2az':null);
  for(const key of w.customSiteFields){
   assert.equal(old.data[key],null);
   assert(!Object.hasOwn(w.draft(old).inputs,key));assert(!Object.hasOwn(w.projectHandoff(old).inputs,key));
  }
 }
});
check('T05 custom site editor preserves handoff, focus, zero RPO and resets on preset switch',async()=>{
 const {get,change,load,save}=setup();
 assert(get('customSites').hidden);
 change('purpose','new');change('scene','bankCore');change('failureScope','city');change('siteInventory','custom');
 assert.equal(get('customSites').hidden,false);
 get('nextCheck').events.click();assert(get('localSiteCount').focused);
 change('localSiteCount',2);get('nextCheck').events.click();assert(get('remoteSiteCount').focused);
 change('plannedSiteCount',1);change('siteMemo','生产 A/B，计划异地 C');change('rpoSeconds',0);
 assert(get('useRecommendation').hidden);change('remoteSiteCount',0);assert.match(get('networkTitle').textContent,/城市失效/);
 const handoff=await save();assert.equal(handoff.inputs.remoteSiteCount,0);
 const draft=await save('saveDraft');change('remoteSiteCount',1);
 assert(get('draftRetry').hidden);assert.match(get('networkTitle').textContent,/零丢失/);
 change('rpoSeconds',60);assert(!get('useRecommendation').hidden);
 change('siteInventory','metro');assert(get('customSites').hidden);
 const preset=await save();assert.equal(preset.inputs.rpoSeconds,60);
 for(const key of w.customSiteFields){assert.equal(get(key).value,'');assert(!Object.hasOwn(preset.inputs,key));}
 await load(draft);assert(!get('customSites').hidden);assert.deepEqual(await save('saveDraft'),draft);
 await load(handoff);assert.deepEqual(await save(),handoff);
 await load({...handoff,inputs:{...handoff.inputs,localSiteCount:1.5}});assert.deepEqual(await save(),handoff);
 change('localSiteCount',-1);assert(get('saveProject').disabled);assert(get('saveDraft').disabled);
 change('siteInventory','single');assert(!get('saveProject').disabled);
 await load(survey('NEW','T'));assert(get('customSites').hidden);assert.equal(get('siteMemo').value,'');
});
const multiCity={siteInventory:'custom',failureScope:'city',scene:'bankCore',localSiteCount:2,remoteSiteCount:2,plannedSiteCount:1,rpoSeconds:30};
check('T05 city distribution and DRSP facts cannot be inferred from counts or notes',()=>{
 const view=require('../design-workspace').preview;
 const run=patch=>w.assess({...multiCity,...patch});
 assert.equal(run({siteMemo:'DRSP 双集群'}).network.checkField,'remoteCityCount');
 assert.equal(run({remoteCityCount:1}).network.checkField,'drspPair');
 assert.equal(run({remoteCityCount:1,drspPair:'no'}).network.recommended,null);
 assert.equal(run({remoteCityCount:2}).network.recommended,null);
 for(const [patch,key,n] of [[{remoteCityCount:1,drspPair:'yes'},'twoSiteFourDcDrsp',4],
   [{remoteSiteCount:3,remoteCityCount:2},'threeSiteFiveDc',5]]){
  const result=run(patch);assert(result.valid);assert.equal(result.network.status,'special');
  assert.equal(result.network.recommended,key);assert.equal(result.data.topology,'unknown');
  assert.equal(view(result).sites.length,n);assert(!result.canDeploy);
  if(n===5)assert.deepEqual(view(result).sites.map(s=>s.name),['生产城 A','生产城 B','异地一 C','异地一 D','异地二 E']);
  const zero=run({...patch,rpoSeconds:0,topology:key});
  assert.equal(zero.network.status,'review');assert.match(zero.network.reason,/异步/);
  assert.deepEqual(view(zero).sites,[]);assert.equal(zero.deploymentReference,null);
  assert.equal(run({...patch,topology:'local2az'}).network.status,'conflict');
  assert.equal(run({...patch,failureScope:'site'}).network.recommended,'local2az');
  assert.deepEqual(w.readProjectHandoff(bytes(w.projectHandoff(result))).result.data,result.data);
 }
});
check('T05 city fields are conditional, reject contradictory files and preserve old v2 payloads',()=>{
 for(const patch of [{remoteCityCount:0},{remoteCityCount:3},{remoteCityCount:1.5},{remoteCityCount:'1'},
    {remoteCityCount:1,remoteSiteCount:1},{remoteCityCount:1,drspPair:'maybe'},
    {remoteCityCount:2,drspPair:'yes'},{drspPair:'yes'},{localSiteCount:1,remoteCityCount:1,drspPair:'no'}]){
   const result=w.assess({...multiCity,...patch});assert(!result.valid,JSON.stringify(patch));assert.equal(w.draft(result),null);
   assert.throws(()=>w.readProjectHandoff(bytes({schema:w.HANDOFF,inputs:{...multiCity,...patch},originalTenant:null})));
 }
 const result=w.readDraft(bytes({schema:w.SCHEMA,inputs:multiCity}));
 assert(result.valid);assert.equal(result.network.recommended,null);
 for(const k of ['remoteCityCount','drspPair']){
  assert(!Object.hasOwn(w.draft(result).inputs,k));assert(!Object.hasOwn(w.projectHandoff(result).inputs,k));
 }
});
check('T05 city editor clears stale confirmations on inventory changes and restores a saved project',async()=>{
 const {get,change,load,save}=setup();
 assert(get('cityCountGroup').hidden&&get('drspPairGroup').hidden);
 await load(w.projectHandoff(w.assess({...multiCity,purpose:'new'})));
 assert(!get('cityCountGroup').hidden&&get('drspPairGroup').hidden);
 get('nextCheck').events.click();assert(get('remoteCityCount').focused);
 change('remoteCityCount',1);assert(!get('drspPairGroup').hidden);
 get('nextCheck').events.click();assert(get('drspPair').focused);
 change('drspPair','yes');assert.match(get('networkTitle').textContent,/DRSP/);
 get('useRecommendation').events.click();assert.equal(get('drspLink').hidden,false);
 change('rpoSeconds',0);assert(get('drspLink').hidden);change('rpoSeconds',30);
 const doc=await save();assert.equal(doc.inputs.drspPair,'yes');
 change('plannedSiteCount',9);assert.equal(get('drspPair').value,'yes');
 change('remoteSiteCount',3);assert(get('drspPairGroup').hidden);assert.equal(get('remoteCityCount').value,'');
 assert(get('useRecommendation').hidden);change('remoteCityCount',2);
 assert.match(get('networkTitle').textContent,/不符/);assert(get('drspLink').hidden);
 assert.equal(get('topology').value,'twoSiteFourDcDrsp');
 assert.match(get('useRecommendation').textContent,/三地五中心/);
 await load(doc);assert.deepEqual(await save(),doc);
 change('remoteCityCount',2);assert.equal(get('drspPair').value,'');assert(get('useRecommendation').hidden);
 change('remoteCityCount',1);assert.equal(get('drspPair').value,'');
 change('drspPair','yes');change('localSiteCount',1);assert(get('drspPairGroup').hidden);
 change('localSiteCount',2);assert.equal(get('drspPair').value,'');assert(get('useRecommendation').hidden);
 change('remoteCityCount',3);assert(get('saveDraft').disabled);
 change('siteInventory','dual');assert(get('customSites').hidden);assert(!get('saveDraft').disabled);
 assert.equal((await save()).inputs.siteInventory,'dual');
});
check('T05/T09 selected alternatives drive advice, diagram and next step without changing the default',()=>{
 const {change,get}=setup();
 change('purpose','new');change('scene','bankCore');change('failureScope','site');
 for(const [inventory,topology,name] of [['five','threeSiteFiveDc','三地五中心'],['dual','twoSiteFourDcDrsp','两地四中心'],['remote','twoSiteThreeDc','两地三中心']]){
  change('siteInventory',inventory);change('topology',topology);
  const title=get('networkTitle').textContent;
  assert(title.includes(name),title);assert.equal(get('compactAdvice').textContent,title);
  assert.equal(get('networkCard').dataset.status,inventory==='remote'?'candidate':'special');
  assert.match(get('networkSelection').textContent,/备选 · 同城双中心/);
  assert.match(get('nextCheck').textContent,/RPO/);assert(!get('nextCheck').hidden);
  assert.equal(get('reviewStage').textContent.includes('需专项核查'),inventory!=='remote');
  get('useRecommendation').events.click();assert.equal(get('topology').value,'local2az');
  assert.equal(get('networkCard').dataset.status,'candidate');assert.doesNotMatch(get('networkReason').textContent,/现场验收/);
 }
});
function reviewTools(){
 const src=read('app.js'),nodes={},$=id=>nodes[id]??=new El('div');
 function part(a,b){
  const start=src.indexOf('function '+a+'('),end=src.indexOf('function '+b+'(',start);
  assert(start>=0&&end>start,a);return src.slice(start,end);
 }
 const tool={$,GoldenDBPlanningWizard:w,getProductionReport:d=>d.gate,getResourceReductionRedlines:d=>d.lines,
  getPlanServers:()=>[],getPlannedHostBom:()=>({total:0}),getDnRebuildSummary:()=>({text:'待核'}),
  getProductionSummary:()=>'',planExportDisposition:()=>({label:'不可采购草稿'}),getPlacementActionItems:()=>[],
  GoldenDBPlanningResultView:{formula:()=>'',pending:()=>[]},excelStyles:{note:17,body:5,risk:15},excelColumnName:()=> 'C'};
 vm.runInNewContext(part('buildExcelTableSheet','buildExcelSheets')+part('getDeliveryActionRows','buildFrozenDeliveryWorkbooks'),tool);
 return {src,tool,$,part};
}
check('T10/T13 blocked and ordinary plans keep separate topology review and clear stale notices',()=>{
 const {tool,$,part}=reviewTools();
 vm.runInNewContext(part('getPlanReviewSummary','renderSummary'),tool);
 for(const mode of ['threeSiteFiveDc','local2az','twoSiteThreeDc','threeSiteFiveDc','local1az']){
  for(const status of ['阻断','未评估'])for(const lines of [[],['主机 A','主机 B']]){
   const review=tool.getPlanReviewSummary({mode,lines,gate:{status}});
   tool.renderPlanReview(review);
   assert.equal(review.stage==='阻断',status==='阻断'||lines.length>0);
   assert.equal(review.count,lines.length);
   assert($('summaryChecks').textContent.includes('架构红线 '+lines.length+' 项'));
   assert.equal(review.redlineRow[2],lines[0]||'当前落位未触发硬红线');
   if(mode==='threeSiteFiveDc'){
    const actual=w.assess({siteInventory:'five',topology:mode,failureScope:'site'}).network.specialReview;
    assert.equal(review.notice,actual);assert.equal(review.scopeRows[0][2],actual);
    assert(!$('summarySpecial').hidden);assert.match($('summarySpecial').textContent,/三地五中心.*仲裁.*现场验收/);
   }else{
    assert.equal(review.scopeRows.length,0);assert($('summarySpecial').hidden);assert.equal($('summarySpecial').textContent,'');
   }
  }
 }
 tool.renderPlanReview(null);assert($('summaryReview').hidden);assert.equal($('summaryChecks').textContent,'');
 assert.equal(w.specialReviewFor('toString'),'');assert.match(w.specialReviewFor('twoSiteFourDcDrsp'),/反向同步/);
});
check('T10/T13 valid business and reverse calculations restore the topology caption after invalid input',()=>{
 const {tool,$,part,src}=reviewTools();
 tool.getPlanShapeLabel=()=> '分布式';tool.environmentLabels={};
 const modes=src.slice(src.indexOf('const modeLabels ='),src.indexOf('const shapeLabels ='));
 vm.runInNewContext(modes+part('getPlanReviewSummary','renderMetrics'),tool);
 for(const reverse of [true,false])for(const mode of ['threeSiteFiveDc','twoSiteThreeDc','local2az','local1az']){
  $('topologySubtitle').textContent='参数未通过，暂无有效规划数据。';
  tool.renderSummary({mode,reverse,product:{label:'V6',targetVersion:'TEST'},gate:{status:'未评估'},lines:[],totalCn:10,shardCount:2});
  const caption=$('topologySubtitle').textContent;
  assert(caption.includes($('summaryMode').textContent),caption);
  assert.doesNotMatch(caption,/暂无有效|参数未通过/);
  assert.equal(caption.includes('三地五中心'),mode==='threeSiteFiveDc');
 }
});
check('T10/T13 concise actions remove only exact hard-limit duplicates, retaining other sources',()=>{
 const {tool}=reviewTools(),text='主机 A 副本冲突';
 const d={lines:[text],gate:{rows:[],issues:[{severity:'error',code:'p',path:'A',message:text}]}};
 const risks=[['架构红线','高风险','整体方案',text],['副本检查','高风险','整体方案',text],
  ['架构红线','高风险','主机 B',text],['架构红线','高风险','整体方案','额外检查']];
 const actions=tool.getDeliveryActionRows(d,[{name:'风险水位',rows:[[],[],...risks]}]);
 assert.equal(actions.length,5);assert(actions.every(r=>r[0]==='阻断'));
 for(const key of ['架构红线','风险水位 / 副本检查','生产门禁 / p'])assert(actions.some(r=>r[1]===key&&r[3]===text));
 assert(actions.some(r=>r[2]==='主机 B'));assert(actions.some(r=>r[3]==='额外检查'));
});
check('T10/T13 both summary sheets retain scope, review height, gate and redline details',()=>{
 const {tool}=reviewTools();
 const d={lines:['缺口'],gate:{status:'阻断',issues:[],rows:[]}};
 const notice='三地五中心须专项评审。核对集群划分、仲裁位置和接管范围。组网适配和现场验收仍待确认。';
 const dataRows=[['交付阶段','阻断',''],['组网专项','须专项评审',notice],['组网范围','三地五中心','待核实'],
  ['部署方式','三地五中心',''],['红线结论','未通过（1 项）','缺口']];
 const sheet=tool.buildExcelTableSheet({name:'方案摘要',title:'测试',headers:['字段','值','说明'],dataRows,widths:[24,32,72]});
 const full=[sheet,...['组网规划','规划主机清单','服务器清单','租户资源','风险水位'].map(name=>({name,rows:[[],[]]}))];
 const before=JSON.stringify(full),brief=tool.buildConciseExcelSheets(d,full);
 assert.equal(brief.length,7);assert.equal(JSON.stringify(full),before);
 assert.deepEqual(JSON.parse(JSON.stringify(brief[0].rows.slice(2,7))),dataRows);
 for(const table of [sheet,brief[0]]){
  assert(table.rowHeights[4]>=44);assert.equal(table.styles[3][1],17);assert.equal(table.freezeRows,2);
 }
});
function applicationFixture(){
 const mapping=require('../business-intake-mapping'),trial=require('../business-intake-trial');
 const fx=require('./rd-e2b1-mapping-fixture.cjs').make(),row=fx.input.tenants[0];row.capacity.plannedYears=3;
 const run=(siteInventory,topology,mode=topology,patch={})=>{
  const result=w.assess({...w.fromIntake(row),growthPercent:20,topology,siteInventory,failureScope:'site',rpoSeconds:30,...patch});
  const file=w.projectHandoff(result,row),doc=w.readProjectHandoff(bytes(file)).document;
  fx.context.inputs.deploymentMode=mode;
  return mapping.evaluate(JSON.stringify(doc),fx.context,fx.bindings,{file,shape:'distributed'});
 };
 const five='threeSiteFiveDc',four='twoSiteFourDcDrsp',remote='twoSiteThreeDc';
 const calculate=prepared=>trial.evaluate(prepared,{groups:1,expected:{CN:1,DN:1,GTM:1,MGR:1},identityComplete:true,
   hosts:[{id:'H1',zone:'Z1',roles:['CN','DN','GTM','MGR']}],bomRows:[['Z1','CN+DN+GTM+管理','TEST',1]],
   tenants:[{id:'TARGET-1'}],effects:[],checks:[],product:'TEST',topology:fx.context.inputs.deploymentMode});
 return {fx,run,calculate,trial,five,four,remote};
}
check('T05/T09 mapping and isolated trial retain special review without granting deployment',()=>{
 const {fx,run,calculate,trial,five,four,remote}=applicationFixture();
 const ok=JSON.parse(JSON.stringify(run('five',five)));
 assert(ok.mappingComplete,JSON.stringify(ok.issues));assert.match(ok.limitation,/三地五中心.*专项.*组网适配.*现场验收/);
 const prepared=trial.prepare(ok,fx.context);
 const calc=calculate(prepared);
 assert(calc.computed,JSON.stringify(calc.checks));
 for(const report of [prepared,calc,trial.failure(prepared,'TEST')]){
  assert.match(report.limitation,/三地五中心.*现场验收/);assert(!report.canApply&&!report.canDeploy&&!report.productionApproved);
 }
 const mismatch=run('five',five,remote),unsupported=run('dual',four);
 assert(mismatch.issues.some(i=>i.path==='$handoff.topology'));assert.match(mismatch.limitation,/三地五中心/);
 assert(unsupported.issues.some(i=>i.path==='$context.product'));assert.match(unsupported.limitation,/DRSP/);
 assert(run('five',five,five,{failureScope:'city',rpoSeconds:0}).issues.some(i=>i.path==='$handoff.network'));
 assert(run('five','unknown',five,{failureScope:'city'}).issues.some(i=>i.path==='$handoff.topology'));
 const legacy=run('unknown',five,five,{failureScope:'unknown'});
 assert(legacy.mappingComplete);assert.match(legacy.limitation,/专项.*故障范围.*可用机房/);
 const conflict=run('metro',five);assert(!conflict.mappingComplete);assert.match(conflict.limitation,/专项/);
 const ordinary=run('remote',remote);assert(ordinary.mappingComplete);assert.doesNotMatch(ordinary.limitation,/专项/);
});
check('T05/T09 demand preview and history derive special review from the verified project',()=>{
 const {fx,run,calculate,five,remote}=applicationFixture(),api=require('../business-intake-apply');
 const report=run('five',five),calc=calculate(report),notice=report.specialReview;
 report.specialReview='伪造的验收结论';
 const p=api.review(report,calc,fx.context);
 assert.equal(p.specialReview,notice);assert(p.limitation.includes(notice));
 assert.throws(()=>api.prepare(report,calc,fx.context,{},calc),/确认/);
 const plan=api.prepare(report,calc,fx.context,{demand:true,policy:true},calc);
 for(const result of [{applied:true,revision:3},{parametersRestored:true},{parametersRestored:true,resultWithdrawn:true}]){
  const history=JSON.parse(JSON.stringify(api.record(plan,result)));
  assert.equal(history.specialReview,notice);assert(history.limitation.includes(notice));
  assert.equal(history.applied,!!result.applied);assert.equal(history.resultWithdrawn,!!result.resultWithdrawn);
  assert(!history.canDeploy&&!history.canApply&&!history.productionApproved&&history.requiresEvidenceRebind);
  assert.deepEqual(history.warnings,plan.warnings);
 }
 const ordinary=run('remote',remote),simple=calculate(ordinary);ordinary.specialReview=notice;
 const normal=api.record(api.review(ordinary,simple,fx.context));
 assert(!Object.hasOwn(normal,'specialReview'));assert.doesNotMatch(normal.limitation,/专项/);
 assert.throws(()=>api.review(report,calc,fx.context),/变化/);
});
check('T05/T09 failed final preflight and render rollback preserve the reviewed layout',()=>{
 const {fx,run,calculate,five}=applicationFixture(),api=require('../business-intake-apply');
 const mapping=run('five',five),trial=calculate(mapping),before=structuredClone(fx.context.tenants);
 const sandbox={GoldenDBBusinessDemandApply:api,GoldenDBDnMatching:require('../dn-capacity-matching'),
   getBusinessMappingContext:()=>fx.context,businessDemandWriteBusy:false,businessTenantSpecs:fx.context.tenants,
   businessDemandApplicationRevision:0,physicalCalibrationReviewed:false,tenantIsolationReviewed:false,
   gtmWindowDrafts:new Map(),document:{querySelectorAll:()=>[]},render(){throw Error('模拟重绘失败');},
   invalidatePlanningResult(){},runBusinessMappingTrial:()=>({computed:false})};
 const src=read('app.js');
 const start=src.indexOf('function applyBusinessMappingDemand(');
 assert(start>=0);vm.runInNewContext(src.slice(start,src.indexOf('\n}',start)+2),sandbox);
 const commit=()=>sandbox.applyBusinessMappingDemand(mapping,trial,{demand:true,policy:true});
 const preflight=commit();assert.match(preflight.message,/预检/);assert.equal(preflight.binding,null);
 assert.equal(preflight.specialReview,mapping.specialReview);assert(!preflight.applied);
 sandbox.runBusinessMappingTrial=()=>trial;
 const failed=commit();assert(failed.parametersRestored&&failed.resultWithdrawn&&!failed.applied);
 assert.equal(failed.specialReview,mapping.specialReview);assert.equal(sandbox.businessDemandApplicationRevision,0);
 assert.equal(JSON.stringify(sandbox.businessTenantSpecs),JSON.stringify(before));
});
check('T05/T09 queued revocation, input switch and repeated downloads isolate history from new previews',async()=>{
 const {fx,run,calculate,five,remote}=applicationFixture(),api=require('../business-intake-apply');
 let mapping=run('five',five),trial=calculate(mapping),frame,blob,writes=0;
 const notice=mapping.specialReview,nodes={},get=id=>nodes[id]??=new El('div');
 const view={GoldenDBBusinessDemandApply:api,GoldenDBBusinessMappingView:{report:()=>mapping},
   GoldenDBBusinessTrialView:{report:()=>trial},getBusinessMappingContext:()=>fx.context,
   document:{getElementById:get,createElement:t=>new El(t),createTextNode:text=>({textContent:text})},
   requestAnimationFrame:fn=>{frame=fn;},URL:{createObjectURL:b=>{blob=b;return 'blob:test';}},Blob,setTimeout:()=>{},
   applyBusinessMappingDemand(m,t,ack){writes++;return api.record(api.prepare(m,t,fx.context,ack,t),{applied:true,revision:writes});}};
 vm.runInNewContext(read('business-intake-apply-ui.js'),view);
 const preview=get('businessDemandWritePreview'),status=get('businessDemandApplyStatus'),confirm=get('businessDemandConfirm');
 const save=async()=>{assert(!get('saveBusinessDemandRecord').disabled);get('saveBusinessDemandRecord').onclick();return JSON.parse(await blob.text());};
 function begin(){
  get('reviewBusinessDemand').onclick();assert(preview.textContent.includes(notice));
  assert(!confirm.checked&&get('commitBusinessDemand').disabled);
  confirm.checked=true;confirm.onchange();assert(!get('commitBusinessDemand').disabled);
  return get('commitBusinessDemand').onclick();
 }
 const pending=begin();confirm.checked=false;confirm.onchange();frame();await pending;
 const cancelled=await save();assert(!cancelled.applied&&!cancelled.binding);assert.equal(writes,0);
 assert.equal(cancelled.specialReview,notice);assert(status.textContent.includes(notice));
 const applying=begin();frame();await applying;
 const success=await save();assert(success.applied&&success.specialReview===notice);assert.equal(writes,1);
 assert(!preview.textContent&&status.textContent.includes(notice));
 const changing=begin();mapping=run('remote',remote);trial=calculate(mapping);
 view.GoldenDBBusinessDemandWriteView.invalidate();frame();await changing;
 const history=await save();assert(!history.applied&&!history.binding);assert.equal(history.specialReview,notice);
 assert.equal(writes,1);get('reviewBusinessDemand').onclick();
 assert(!confirm.checked&&get('commitBusinessDemand').disabled);assert.doesNotMatch(preview.textContent+status.textContent,/三地五中心/);
 assert.deepEqual(await save(),history);
});
check('T01/T03/T05 expert rejects unresolved handoff and retains project revision for valid mapping',()=>{
 const mapping=require('../business-intake-mapping'),fx=require('./rd-e2b1-mapping-fixture.cjs').make();
 const row=fx.input.tenants[0];row.capacity.plannedYears=3;
 const run=patch=>{
   const input={...w.fromIntake(row),projectId:'00004',revision:8,growthPercent:20,topology:'twoSiteThreeDc',
     failureScope:'city',siteInventory:'remote',rpoSeconds:60,...patch};
   const file=w.projectHandoff(w.assess(input),row);
   const doc=w.readProjectHandoff(JSON.stringify(file)).document;
   return mapping.evaluate(JSON.stringify(doc),fx.context,fx.bindings,{file,shape:'distributed'});
 };
 const good=run({});
 assert(good.mappingComplete,JSON.stringify(good.issues));
 const origin=good.candidateSpecs[0].businessIntakeOrigin;
 assert.equal(origin.project.id,'00004');assert.equal(origin.handoffRevision,8);
 assert(run({siteInventory:'custom',localSiteCount:2,remoteSiteCount:1}).mappingComplete);
 for(const [patch,path] of [[{siteInventory:'custom',failureScope:'unknown'},'network'],
   [{siteInventory:'custom',localSiteCount:2,plannedSiteCount:1},'network'],
   [{siteInventory:'custom',localSiteCount:2,remoteSiteCount:1,rpoSeconds:0},'network'],
   [{siteInventory:'metro'},'network'],[{rpoSeconds:0},'network'],[{topology:'unknown'},'topology'],
   [{onlineSource:null,previousOnlineSource:'stale'},'source']]){
   const blocked=run(patch);assert.equal(blocked.mappingComplete,false);assert.equal(blocked.candidateSpecs,null);
   assert(blocked.issues.some(i=>i.path==='$handoff.'+path),JSON.stringify(blocked.issues));
 }
});
check('T07 current components, inclusive totals, separate backup and old files round-trip',async()=>{
 const {get,change,load,save}=setup();
 const fx=require('./rd-e2b1-mapping-fixture.cjs').make();
 const row=fx.input.tenants[0];
 Object.assign(row.capacity,{table:.9,indexPercent:100,replicaLog:.3,externalBackup:7,plannedYears:0});
 await load(fx.input);
 assert.equal(get('volume').textContent,'2.1 TB');assert.match(get('capacityFormula').textContent,/7 TB/);
 assert.equal(get('indexPercent').value,100);assert.equal(get('replicaLog').value,.3);
 const full=await save();
 const decoded=doc=>w.readProjectHandoff(JSON.stringify(doc));
 assert.deepEqual({...decoded(full).document.tenants[0].capacity},row.capacity);
 const prior=structuredClone(full);
 for(const field of ['indexPercent','replicaLog','externalBackup'])delete prior.inputs[field];
 assert.equal(decoded(prior).result.observed.volume,2.1);
 const changed=structuredClone(prior);changed.inputs.dataTb=1;
 assert.equal(decoded(changed).result.observed.volume,1);
 change('indexPercent',50);assert.equal(get('capacitySource').value,'');
 assert.equal(decoded(await save()).document.tenants[0].capacity.indexPercent,50);
 change('indexPercent','');assert.equal(get('volume').textContent,'1.2 TB');
 assert.match(get('loadCaution').textContent,/下界/);
 assert.equal(decoded(await save()).document.tenants[0].capacity.indexPercent,null);
 change('indexPercent',0);change('replicaLog',0);change('growthPercent',10);change('years',2);
 assert.equal(get('volume').textContent,'1.089 TB');
 assert.doesNotMatch(get('loadCaution').textContent,/下界/);
 change('externalBackup',0);assert.equal(get('volume').textContent,'1.089 TB');
 change('capacityBasis','planned');change('dataTb',2.1);
 const planned=await save();assert.equal(planned.inputs.indexPercent,null);assert.equal(planned.inputs.replicaLog,null);
 assert.equal(planned.inputs.growthPercent,null);assert.equal(get('volume').textContent,'2.1 TB');
 assert.equal(decoded(planned).document.tenants[0].capacity.externalBackup,0);
 assert(!w.assess({...planned.inputs,indexPercent:10}).valid);
 for(const key of ['indexPercent','replicaLog','externalBackup']){
   assert.equal(w.assess({...full.inputs,[key]:-1}).valid,false);
   assert.throws(()=>w.readDraft(bytes({schema:w.LEGACY_SCHEMA,inputs:{[key]:10}})),/旧版/);
 }
 change('capacityBasis','current');change('dataTb',.9);change('growthPercent',10);
 change('indexPercent',100);change('replicaLog',.3);change('externalBackup',9);
 change('capacitySource','核对后');change('topology','twoSiteThreeDc');change('failureScope','city');change('siteInventory','remote');
 const file=await save(),restored=decoded(file);
 assert.equal(get('volume').textContent,'2.541 TB');
 const mapped=require('../business-intake-mapping').evaluate(JSON.stringify(restored.document),fx.context,fx.bindings,{file,shape:'distributed'});
 assert(mapped.mappingComplete,JSON.stringify(mapped.issues));
 const spec=mapped.candidateSpecs[0];
 assert.deepEqual([spec.dnIndexPercent,spec.dnTenantLogTb,spec.dnExternalBackupTb],[100,.3,9]);
 const projection=require('../business-intake-mapping').capacityProjection(spec.businessCapacityProjection,0,1);
 assert.equal((spec.dataTb*(1+spec.dnIndexPercent/100)+spec.dnTenantLogTb)*projection.power,restored.result.observed.volume);
});
check('T07 TiB preview, cancellation, explicit conversion, normalized export and mapping',async()=>{
 const {get,change,load,save,choose}=setup();
 const fx=require('./rd-e2b1-mapping-fixture.cjs').make(),row=fx.input.tenants[0];
 Object.assign(row.capacity,{unit:'TiB',table:1.25,replicaLog:.25,externalBackup:2,indexPercent:50,plannedYears:0});
 const original=structuredClone(row);
 await load(survey('TB','T0'));const previous=await save();
 await load(fx.input);
 assert(get('saveProject').disabled&&get('saveDraft').disabled&&get('resultPane').hidden);
 assert.match(get('unitValues').textContent,/1.25 TiB.*1.37438953472 TB/);
 assert.match(get('unitValues').textContent,/0.25 TiB.*0.274877906944 TB/);
 assert.match(get('unitValues').textContent,/2 TiB.*2.199023255552 TB/);
 get('cancelImport').events.click();get('confirmUnit').events.click();
 assert.deepEqual(await save(),previous);
 await load(fx.input);get('confirmUnit').events.click();
 assert(get('unitReview').hidden);assert.match(get('unitHistory').textContent,/TiB/);
 const full=await save(),decode=f=>w.readProjectHandoff(JSON.stringify(f));
 assert.deepEqual(full.originalTenant,original);
 const restored=decode(full),declared=restored.document.tenants[0];
 assert.equal(declared.capacity.unit,'TB');assert.equal(declared.capacity.table,1.37438953472);
 assert.equal(declared.capacity.replicaLog,.274877906944);assert.equal(declared.capacity.externalBackup,2.199023255552);
 assert.equal(restored.result.observed.volume,1.37438953472*1.5+.274877906944);
 assert.equal(declared.capacity.indexPercent,50);assert.equal(declared.capacity.plannedYears,0);
 assert.equal(declared.online.dnLocalTps,100);assert.equal((await save('saveIntake')).tenants[0].capacity.unit,'TB');
 await load(full);assert.deepEqual(await save(),full);
 const draft=await save('saveDraft');assert.equal(draft.inputs.capacityConversion,null);
 const invalid=structuredClone(full);delete invalid.inputs.capacityConversion;
 assert.throws(()=>decode(invalid),/TiB/);assert.throws(()=>decode({...full,originalTenant:null}),/TiB/);
 assert.throws(()=>w.readDraft(bytes({schema:w.LEGACY_SCHEMA,inputs:{capacityConversion:'TiB-to-TB-v1'}})),/旧版/);
 assert.throws(()=>w.fromIntake({...row,capacity:{...row.capacity,unit:null}}),/单位/);
 change('failureScope','city');change('siteInventory','remote');change('topology','twoSiteThreeDc');
 const file=await save(),mapping=require('../business-intake-mapping').evaluate(JSON.stringify(decode(file).document),fx.context,fx.bindings,{file,shape:'distributed'});
 assert(mapping.mappingComplete,JSON.stringify(mapping.issues));
 const t=mapping.candidateSpecs[0];
 assert.deepEqual([t.dataTb,t.dnIndexPercent,t.dnTenantLogTb,t.dnExternalBackupTb],[1.37438953472,50,.274877906944,2.199023255552]);
 change('dataTb',3);assert.equal(get('capacitySource').value,'');assert.equal(decode(await save()).document.tenants[0].capacity.table,3);
 assert.deepEqual((await save()).originalTenant,original);
 await load(draft);assert.equal((await save()).inputs.dataTb,1.37438953472);assert(get('unitHistory').hidden);
 const pair=survey('P','A','B');pair.tenants[0].capacity.unit='TiB';
 await load(pair);choose(0);choose(1);get('confirmUnit').events.click();
 assert.equal((await save()).inputs.tenantId,'B');assert.equal((await save()).inputs.dataTb,4);
 choose(0);get('confirmUnit').events.click();
 assert.equal((await save()).inputs.dataTb,4.398046511104);assert.equal((await save()).inputs.years,2);
 assert.equal(decode(await save()).result.observed.volume,4.398046511104);
 await load({...fx.input,tenants:[{...row,capacity:{...row.capacity,table:1e8}}]});
 assert(get('unitReview').hidden);assert.equal((await save()).inputs.tenantId,'A');
});
check('T07/T08 exports retain unchanged tenant fields and never restore edited local counts',async()=>{
 const {load,save,change}=setup(),fx=require('./rd-e2b1-mapping-fixture.cjs').make();
 const o=fx.input.tenants[0];o.intent={dnGroups:{mode:'manual',count:8}};
 await load(fx.input);change('dataTb',2);
 for(const key of ['dataTb','batch']){
   if(key==='batch')change('batch','present');
   const plain=await save('saveIntake'),full=w.readProjectHandoff(JSON.stringify(await save()));
   assert.deepEqual(plain,JSON.parse(JSON.stringify(full.document)));
   const t=plain.tenants[0];assert.deepEqual(t.online,o.online);assert.deepEqual(t.intent,o.intent);
   assert.equal(t.shape,o.shape);assert.equal(t.capacity.table,2);assert.equal(t.capacity.source,null);
 }
 change('tps',801);const changed=(await save('saveIntake')).tenants[0];
 assert.equal(changed.online.dnLocalTps,null);assert.equal(changed.online.dnLocalQps,null);
});
const windows=[
 '0,30,3000,150000,360000,2400000,G1:240000:1800000,G2:60000:600000',
 '30,60,6000,30000,240000,3600000,G1:30000:450000,G2:180000:3000000'
];
const clearing={scene:'financeCore',purpose:'replacement',failureScope:'site',siteInventory:'metro',topology:'local2az',
  onlineBasis:'current',tps:200,qps:5000,batch:'present',batchBasis:'current',batchOverlap:'present',
  batchSource:'SYN 2026-12-12 20:00 +08:00',batchWindowSeconds:60,batchTransactions:600000,batchSql:6000000,
  batchSamples:windows.join('\n')};
check('T08 synchronous counts, separate peak timestamps, local DN hot groups and deadline gaps',()=>{
 const r=w.assess(clearing),a=r.batchReview;
 assert(r.valid,JSON.stringify(r.issues));assert.equal(a.status,'matched');
 assert.deepEqual(r.batchRates,{tps:10000,qps:100000});
 assert.equal(a.overlapSeconds,60);
 assert.deepEqual(a.combined.tps,{value:12100,start:0,end:30});
 assert.deepEqual(a.combined.qps,{value:121000,start:30,end:60});
 assert.equal(a.hot.tps.group,'G1');assert.equal(a.hot.tps.value,8000);
 assert.equal(a.hot.qps.group,'G2');assert.equal(a.hot.qps.value,100000);
 assert.equal(r.observed.tps,200);assert.equal(r.observed.qps,5000);
 assert(!r.canDeploy&&!r.productionApproved);
 const short=w.assess({...clearing,batchTransactions:620000,batchSql:6200000}).batchReview;
 assert.equal(short.status,'shortfall');assert.deepEqual(short.gap,{transactions:20000,sql:200000});
 assert.match(short.lines.join(' '),/20,000/);assert.match(short.lines.join(' '),/200,000/);
 const extra=w.assess({...clearing,batchTransactions:599999}).batchReview;
 assert.equal(extra.status,'mismatch');assert.equal(extra.gap.transactions,0);
 const independent=w.assess({...clearing,batchOverlap:'none',batchSamples:'0,60,0,0,600000,6000000'}).batchReview;
 assert.equal(independent.status,'matched');assert(!independent.combined);
 assert.equal(independent.overlapSeconds,0);assert(!independent.hot);
});
check('T08 gaps, missing evidence and mismatched periods never synthesize a mixed peak',()=>{
 for(const patch of [{batchOverlap:'none'},{batchOverlap:'unknown'},{batchBasis:'planned'},{batchSource:null},
    {onlineBasis:'unknown'},{batchBasis:'unknown'},{batchSamples:null},{batchSamples:windows[0]},
    {batchSamples:windows.join('\n').replace('30,60','31,60')},{batchSamples:'0,60,0,0,600000,6000000'}]){
   const r=w.assess({...clearing,...patch});assert(r.valid,JSON.stringify(patch));
   assert(!r.batchReview.combined,JSON.stringify(patch));assert.notEqual(r.batchReview.status,'matched');
   assert.equal(r.batchReview.gap,null);assert(r.pending.some(i=>i.field==='batch'));
 }
 const partial=w.assess({...clearing,batchSamples:windows.join('\n').replace(',G2:180000:3000000','')});
 assert.equal(partial.batchReview.hot,null);assert.match(partial.batchReview.lines.join(' '),/分片/);
 const long=w.assess({...clearing,batchSamples:'0,10,100,1000,100000,1200000\n10,60,0,0,500000,4800000'});
 assert.equal(long.batchReview.overlapSeconds,10);assert.equal(long.batchReview.combined.qps.value,120100);
});
check('T08 deadline is independently visible without authorizing mixed throughput',async()=>{
 const workload={...clearing,batchTransactions:620000,batchSql:6200000};
 for(const patch of [{batchOverlap:'unknown'},{batchOverlap:'none'},{onlineBasis:'planned'}]){
  const a=w.assess({...workload,...patch}).batchReview;
  assert.equal(a.status,'pending');assert.equal(a.combined,null);assert.equal(a.hot,null);
  assert.equal(a.deadline.status,'shortfall');assert.equal(a.deadline.transactions,600000);
  assert.equal(a.deadline.sql,6000000);assert.deepEqual(a.deadline.gap,{transactions:20000,sql:200000});
  assert.match(a.title,/缺口/);assert.doesNotMatch(a.lines.join(' '),/同窗最高/);
  assert.equal(a.timeline.length,2);assert(!a.timeline.some(x=>x.includes('同窗合计')));
 }
 for(const patch of [{batchBasis:'unknown'},{batchSource:null},{batchSamples:windows[0]}]){
   const a=w.assess({...workload,...patch}).batchReview;
   assert.equal(a.deadline,null);assert.equal(a.combined,null);
 }
 const mixed=w.assess({...workload,batchSql:5900000}).batchReview;
 assert.equal(mixed.deadline.status,'shortfall');assert.equal(mixed.deadline.excess.sql,100000);
 assert.match(mixed.lines.join(' '),/100,000 条 SQL/);
 const {get,change,save,load}=setup();
 for(const [key,val] of Object.entries(workload))if(key!=='batchSource')change(key,val);
 change('batchSource',clearing.batchSource);
 assert.match(get('batchTrace').textContent,/同窗合计/);assert.match(get('batchTrace').textContent,/121,000/);
 const full=await save();change('onlineBasis','planned');change('onlineBasis','current');
 assert.equal(get('batchSource').value,'');assert(get('batchTrace').hidden);
 await load(full);assert.match(get('batchTrace').textContent,/30–60 秒/);
 change('batch','none');assert(get('batchTrace').hidden);assert.equal(get('batchTrace').textContent,'');
});
check('T08 reject invalid samples, duplicate intervals, unsafe sums, and hidden work',()=>{
 for(const batchSamples of ['0,0,1,1,1,1','0,61,1,1,1,1','0,60,-1,0,3,4','1,60,1,2,3','0,60,1.3,0,1,0',
    '0,60,1,2,3,4,G1:1:1,G1:2:2','0,60,1,2,3,4,<x>:1:2','0,60,1,2,3,4,','0,60,1,2,,4',
    windows.join('\n').replace('30,60','29,60'),'0,60,9007199254740991,1,1,1','0,60,1,2,9007199254740992,4',
    '0,30,1,2,9007199254740991,1\n30,60,1,2,1,2','x'.repeat(32769)]){
   const r=w.assess({...clearing,batchSamples});assert(!r.valid,batchSamples.slice(0,30));
   assert(r.issues.some(x=>x.field==='batchSamples'));assert.equal(w.projectHandoff(r),null);
 }
 assert(!w.assess({...clearing,batch:'none'}).valid);
 assert.throws(()=>w.readDraft(bytes({schema:w.LEGACY_SCHEMA,inputs:{batchSamples:'0,1,1,1,1,1'}})),/旧版/);
});
check('T08 browser model, stale source removal, independent review and cross-project clearing',async()=>{
 const {get,load,change,save}=setup();
 for(const [key,val] of Object.entries(clearing))if(key!=='batchSource')change(key,val);
 change('batchSource',clearing.batchSource);
 assert.match(get('batchReview').textContent,/121,000/);assert.match(get('batchReview').textContent,/G2/);
 const file=await save();assert.equal(file.inputs.batchSamples,clearing.batchSamples);
 const basic=await save('saveIntake');assert.equal(basic.tenants[0].batch.source,clearing.batchSource);
 assert.equal(basic.tenants[0].batch.basis,'current');assert(!JSON.stringify(basic).includes('G1:'));
 const draft=await save('saveDraft');await load(draft);assert.equal(get('batchSamples').value,clearing.batchSamples);
 change('batchWindowSeconds',61);assert.equal(get('batchSource').value,'');
 assert.equal((await save()).inputs.previousBatchSource,clearing.batchSource);
 assert.doesNotMatch(get('batchReview').textContent,/121,000/);
 await load(file);assert.equal(w.readProjectHandoff(JSON.stringify(file)).result.batchReview.status,'matched');
 change('batch','none');assert.equal(get('batchSamples').value,'');assert(get('batchReview').hidden);
 await load(survey('B','X'));assert.equal((await save()).inputs.previousBatchSource,null);
 const only=w.assess({...clearing,tps:null,qps:null});assert(w.handoff(only));
 const fx=require('./rd-e2b1-mapping-fixture.cjs').make(),row=fx.input.tenants[0];
 Object.assign(row.batch,basic.tenants[0].batch);
 const data={...w.fromIntake(row),...clearing,topology:'twoSiteThreeDc',siteInventory:'remote',failureScope:'city'};
 const payload=w.projectHandoff(w.assess(data),row),doc=w.readProjectHandoff(JSON.stringify(payload)).document;
 const report=require('../business-intake-mapping').evaluate(JSON.stringify(doc),fx.context,fx.bindings,{file:payload,shape:'distributed'});
 assert(!report.mappingComplete&&!report.canApply&&!report.canDeploy);
 assert(report.issues.some(x=>x.path.endsWith('.batch')));
 const old=structuredClone(payload);
 for(const key of ['batchSamples','batchBasis','batchSource','previousBatchSource'])delete old.inputs[key];
 assert.equal(w.readProjectHandoff(JSON.stringify(old)).result.data.batchSource,clearing.batchSource);
});
check('T07-09 unknown overlap, lower bounds and explicit zero are not unconditional candidates',()=>{
 const common={scene:'financeCore',purpose:'new',topology:'local2az',siteInventory:'metro',failureScope:'site',dataTb:.5,
  capacityBasis:'planned',qps:5000,tps:200,batch:'none',host:'lab64',compatibility:'mysql',rpoSeconds:0,rtoSeconds:90,
  capacitySource:'cap',onlineSource:'online'};
 const batch=w.assess({...common,batch:'present',batchOverlap:'present',batchSql:6000000,batchTransactions:600000,batchWindowSeconds:60});
 assert(batch.pending.some(x=>x.field==='batch'));assert.equal(batch.batchRates.tps,10000);assert.equal(batch.batchRates.qps,100000);
 for(const overlap of ['none','unknown','present']){
   const r=w.assess({...batch.data,batchOverlap:overlap});
   assert.equal(r.batchRates.qps,100000);assert.equal(r.observed.qps,5000);
   assert(r.pending.some(x=>x.field==='batch'));assert.equal(r.canDeploy,false);
 }
 assert.notEqual(w.assess({...common,dataTb:0,tps:0,qps:0}).stage,'规划候选');
 assert(w.assess({...common,capacityBasis:'current',growthPercent:0}).pending.some(x=>x.field==='dataTb'));
 assert.equal(w.assess({...common,rtoSeconds:0}).valid,false);
});
check('T14 quick-only reset, tenant and file replacement are cancellable without losing the active project',async()=>{
 const dialogs=[];let allow=false;
 const {get,change,choose,load,warns,save}=setup({confirm:text=>{dialogs.push(text);return allow;}});
 await load(survey('A','X','Y'));choose(0);assert(!warns());
 change('qps',8123);assert(warns());
 choose(0);assert.equal(dialogs.length,0);
 choose(1);assert.equal(get('intakeTenant').value,'0');assert.equal(get('qps').value,'8123');
 get('resetWizard').events.click();assert.equal(get('qps').value,'8123');
 await load(survey('B','Z'));assert.equal(get('projectId').value,'A');assert.equal(get('wizardFile').value,'');
 assert.equal(dialogs.length,3);assert(warns());
 await save('saveIntake');assert(warns());
 await save();assert(warns());get('handoffConfirm').events.click();assert(!warns());choose(1);assert.equal(dialogs.length,3);
 change('tps',3000);allow=true;await load(survey('C','I','J'));choose(0);
 assert.equal(dialogs.length,4);assert.equal(get('projectId').value,'C');assert(!warns());
 change('qps',7000);get('resetWizard').events.click();
 assert.equal(dialogs.length,5);assert.equal(get('qps').value,'');assert(!warns());
});
check('T14 advice shortcuts never apply a topology and preserve zero RPO',async()=>{
 const {get,change,save,warns}=setup();
 const jump=(button,id)=>{
   const control=get(id);control.focused=false;
   get(button).events.click();assert(control.focused,id);assert.equal(control.position,'center');
 };
 jump('nextCheck','purpose');assert(!warns());
 change('purpose','new');change('scene','governmentCore');
 jump('nextCheck','failureScope');change('failureScope','city');
 jump('nextCheck','siteInventory');change('siteInventory','metro');
 assert.match(get('compactAdvice').textContent,/无法覆盖城市/);
 jump('nextCheck','siteInventory');
 change('siteInventory','remote');assert(get('nextCheck').hidden);
 get('jumpToAdvice').events.click();assert(get('networkTitle').focused);assert.equal(get('resultPane').position,'start');
 assert.equal(get('topology').value,'unknown');
 get('useRecommendation').events.click();assert.equal(get('topology').value,'twoSiteThreeDc');
 jump('nextCheck','rpoSeconds');change('rpoSeconds',0);assert.match(get('compactAdvice').textContent,/零丢失/);
 jump('nextCheck','rpoSeconds');assert.equal((await save()).inputs.rpoSeconds,0);change('rpoSeconds',1);
 jump('nextCheck','rtoSeconds');change('rtoSeconds',120);
 jump('nextCheck','dataTb');change('dataTb',2);
 const x=await save();assert.equal(x.inputs.rpoSeconds,1);assert.equal(x.inputs.rtoSeconds,120);
 assert.equal(w.readProjectHandoff(JSON.stringify(x)).result.network.canDeploy,false);assert(warns());
 get('handoffConfirm').events.click();assert(!warns());
});
check('T14 nested invalid fields remain reachable after switching machine presets',async()=>{
 const {get,change,save,load}=setup();
 change('host','custom');change('diskCount',-1);change('host','lab64');
 assert(!get('customHost').hidden&&!get('retainedHostNote').hidden);
 assert(get('saveProject').disabled);assert.match(get('firstIssue').textContent,/数据盘块数/);
 const advanced=get('advancedFields'),control=get('diskCount');
 control.details=advanced;advanced.open=false;
 get('firstIssue').events.click();
 assert(advanced.open&&control.focused);assert.equal(control.position,'center');
 const link=get('issues').children[0].children[0].children[0];
 assert.match(link.textContent,/数据盘块数.*1–1024/);
 control.focused=false;advanced.open=false;link.events.click({preventDefault(){}});
 assert(advanced.open&&control.focused);
 change('diskCount',1024);assert(!get('saveProject').disabled&&get('firstIssue').hidden);
 assert.doesNotMatch(get('retainedHostNote').textContent,/修正/);
 change('diskCount',1025);assert(get('saveDraft').disabled);
 change('diskCount',8);const payload=await save();assert.equal(payload.inputs.diskCount,8);
 assert.equal(payload.inputs.host,'lab64');
 await load(payload);assert(get('customHost').hidden&&get('retainedHostNote').hidden);
 change('host','custom');assert(!get('customHost').hidden);assert.equal(get('diskCount').value,8);
 const outer=get('demandFields'),inner=get('capacityDetails'),backup=get('externalBackup');
 outer.open=inner.open=false;backup.details=inner;inner.parentElement={closest:()=>outer};
 change('externalBackup',-2);get('firstIssue').events.click();
 assert(outer.open&&inner.open&&backup.focused);
 change('externalBackup',0);assert(!get('saveProject').disabled);
});
check('T14 recover a blocked download, invalidate on edit, and read actual export bytes',async()=>{
 const {get,change,load,save,warns,revoked,blob}=setup();
 for(const [key,value] of Object.entries({projectId:'00053',purpose:'replacement',scene:'bankCore',
   failureScope:'site',siteInventory:'metro',topology:'local2az',rpoSeconds:0,rtoSeconds:120,
   capacityBasis:'current',dataTb:0.9,growthPercent:10,years:2,indexPercent:100,replicaLog:0.3,externalBackup:7,
   tps:300,qps:7000,onlineBasis:'current',batch:'none',host:'lab64',raid:'raid10'}))change(key,value);
 assert.equal(get('volume').textContent,'2.541 TB');
 const link=get('handoffRetry');
 link.click=()=>{throw Error('test cancellation');};
 const payload=await save();
 const url=link.href;assert(url);assert(!link.hidden);assert.match(get('handoffNotice').textContent,/未能启动/);
 assert(warns());assert.equal(payload.inputs.projectId,'00053');assert.equal(payload.inputs.rpoSeconds,0);
 const exported=await blob().text();
 assert.equal(w.readProjectHandoff(exported).result.data.qps,7000);
 const dst=process.env.REMEDIATION_TEST_OUTPUT;
 if(dst){
  fs.mkdirSync(dst,{recursive:true});
  fs.writeFileSync(path.join(dst,'T14-bank.json'),exported);
 }
 change('qps',7000);assert.equal(link.href,url);
 change('qps',8000);assert(link.hidden);assert(!link.href);assert.deepEqual(revoked,[url]);assert(warns());
 link.click=()=>{};
 const demand=await save('saveIntake');
 assert(intake.evaluate(JSON.stringify(demand)).valid);assert(warns());
 assert.match(link.download,/基础业务调研/);
 const draft=await save('saveDraft');assert(warns());assert.equal(draft.inputs.qps,8000);
 get('draftConfirm').events.click();assert(!warns());
 assert(get('handoffDownload').hidden);assert(!get('draftDownload').hidden);
 const retry=get('draftRetry').href;
 let release;
 const reading=load(payload,new Promise(ok=>release=ok));assert(get('draftDownload').hidden);
 get('cancelImport').events.click();release();await reading;
 assert(!get('draftDownload').hidden);assert.equal(get('draftRetry').href,retry);
 assert.equal(get('qps').value,'8000');
 await load(payload);assert(get('draftDownload').hidden);assert(!get('draftRetry').href);
 assert.equal(get('qps').value,7000);assert.equal(get('volume').textContent,'2.541 TB');
 assert.equal(get('projectId').value,'00053');assert(!warns());
 change('scene','governmentCore');change('purpose','new');change('failureScope','city');
 assert.match(get('networkTitle').textContent,/无法覆盖城市失效/);
 change('rpoSeconds',30);change('rtoSeconds',600);
 await save();assert(!get('handoffDownload').hidden);
 if(dst)fs.writeFileSync(path.join(dst,'T14-government.json'),await blob().text());
 get('resetWizard').events.click();assert(get('handoffDownload').hidden);assert(!link.href);
});
check('T14 cancelled and pending downloads protect the current revision until acknowledged',async()=>{
 const dialogs=[];
 const {get,change,load,save,warns}=setup({confirm:message=>{dialogs.push(message);return false;}});
 change('dataTb',4);
 // A normal click also returns silently when a browser discards the download.
 const project=await save();assert(warns());assert(!get('handoffConfirm').hidden);
 assert.match(get('changeStatus').textContent,/尚未确认/);
 get('resetWizard').events.click();assert.match(dialogs.at(-1),/尚未确认/);
 assert.equal(get('dataTb').value,'4');assert(warns());
 get('draftConfirm').events.click();assert(warns());
 change('dataTb',5);get('handoffConfirm').events.click();assert(warns());
 assert(get('handoffConfirm').hidden);
 await save('saveIntake');assert(get('handoffConfirm').hidden);
 get('handoffConfirm').events.click();assert(warns());
 const draft=await save('saveDraft');assert(!get('draftConfirm').hidden);assert(warns());
 await load(project);assert.equal(get('dataTb').value,'5');assert(warns());
 get('draftConfirm').events.click();assert(!warns());
 assert.equal(get('changeStatus').textContent,'');assert(get('draftConfirm').hidden);
 assert.match(get('draftNotice').textContent,/已确认/);assert(get('draftRetry').href);
 assert.equal(draft.inputs.revision,project.inputs.revision+1);
 await save();assert(get('handoffConfirm').hidden);assert(!warns());
 change('dataTb',6);await save();assert(warns());
 assert(!get('handoffConfirm').hidden);get('handoffConfirm').events.click();assert(!warns());
});
check('T14 import cannot confirm a hidden download or reuse a stale acknowledgement',async()=>{
 const {get,change,load,save,warns}=setup();
 change('dataTb',7);const file=await save();
 let release;
 const pending=load(file,new Promise(ok=>release=ok));assert(get('handoffDownload').hidden);
 get('handoffConfirm').events.click();assert(warns());
 get('cancelImport').events.click();release();await pending;assert(warns());
 assert(!get('handoffConfirm').hidden);assert.match(get('changeStatus').textContent,/尚未确认/);
 await load(file);assert(!warns());assert(get('handoffConfirm').hidden);
 change('dataTb',8);get('handoffConfirm').events.click();assert(warns());
});
check('T14 invalid serialized content cannot clear unsaved changes or expose an older link',async()=>{
 const wizard={...w}, {get,change,save,warns}=setup({wizard});
 change('dataTb',5);await save();assert(get('handoffRetry').href);
 change('dataTb',6);
 wizard.readProjectHandoff=b=>{
  const decoded=w.readProjectHandoff(b);decoded.result.data.dataTb=7;return decoded;
 };
 assert.equal(await save(),null);assert(warns());
 assert.match(get('handoffNotice').textContent,/不一致/);assert(!get('handoffRetry').href);
 wizard.readDraft=()=>{throw Error('测试回读失败');};
 assert.equal(await save('saveDraft'),null);assert(warns());
 assert.match(get('draftNotice').textContent,/回读失败/);assert(!get('draftRetry').href);
 assert.equal(get('dataTb').value,'6');
});
check('T14 protect a saved revision against rollback or conflicting content',async()=>{
 const prompts=[];let allow=false;
 const {get,load,save,change,warns}=setup({confirm:msg=>{prompts.push(msg);return allow;}});
 const current=w.projectHandoff(w.assess({...w.empty(),projectId:'00053',revision:26,dataTb:9}));
 const old={...current,inputs:{...current.inputs,revision:21,dataTb:2}};
 await load(current);await save();const href=get('handoffRetry').href;
 await load(old);assert.equal(prompts.length,1);assert.match(prompts[0],/26.*21/);
 assert.equal(get('dataTb').value,9);assert.equal(get('handoffRetry').href,href);
 assert.match(get('fileStatus').textContent,/保留/);assert(!warns());
 const changed={...current,inputs:{...current.inputs,dataTb:6}};
 await load(changed);assert.match(prompts.at(-1),/修订.*26.*内容不同/);
 assert.equal(get('dataTb').value,9);assert.equal(get('handoffRetry').href,href);
 await load({...current,inputs:Object.fromEntries(Object.entries(current.inputs).reverse())});
 assert.equal(prompts.length,2);
 change('dataTb',10);await save();const retry=get('handoffRetry').href;
 await load(old);assert.equal(prompts.length,3);assert.match(prompts.at(-1),/27.*21/);
 assert.match(prompts.at(-1),/尚未确认/);assert(warns());assert.equal(get('handoffRetry').href,retry);
 allow=true;await load(old);assert.equal(get('dataTb').value,2);assert(!warns());
 assert.equal((await save()).inputs.revision,21);assert.equal(prompts.length,4);
 await load({...old,inputs:{...old.inputs,projectId:'53',revision:1}});
 assert.equal(prompts.length,4);assert.equal(get('projectId').value,'53');
});
check('T14 compare original survey content only within one project and tenant',async()=>{
 const prompts=[];
 const {load,get,save,paste}=setup({confirm:text=>{prompts.push(text);return false;}});
 await load(survey('00053','X'));const current=await save();
 const changed=structuredClone(current);changed.originalTenant.online.dnLocalTps=100;
 await paste(changed);assert.equal(prompts.length,1);assert.match(prompts[0],/内容不同/);
 assert.deepEqual(await save(),current);
 assert.equal(get('importText').value,JSON.stringify(changed));
 get('clearImportText').events.click(); // Isolate the key-order check from the pending paste.
 await load({...current,originalTenant:Object.fromEntries(Object.entries(current.originalTenant).reverse())});
 assert.equal(prompts.length,1);
 const other=setup();await other.load(survey('00053','Y'));const next=await other.save();
 await paste(next);assert.equal(prompts.length,1);assert.equal((await save()).inputs.tenantId,'Y');
 assert.equal(get('importText').value,'');
});
check('T14 file and text share validation, warnings and cancelled-refresh state',async()=>{
 const warnings=[];let yes=false;
 const {paste,load,get,save,warns,change,revoked}=setup({confirm:m=>{warnings.push(m);return yes;}});
 const bank=w.projectHandoff(w.assess({...w.empty(),projectId:'00053',revision:21,scene:'bankCore',purpose:'replacement',
  failureScope:'site',siteInventory:'metro',rpoSeconds:0,rtoSeconds:120,capacityBasis:'current',dataTb:0.9,
  indexPercent:100,replicaLog:0.3,externalBackup:7,years:2,growthPercent:10,topology:'local2az'}));
 await paste(bank);assert.equal(get('importText').value,'');assert.equal(get('volume').textContent,'2.541 TB');
 assert.deepEqual(await save(),bank);assert(!warns());
 change('dataTb','1.1');const edited=await save('saveDraft'),link=get('draftRetry').href;
 const stamp=get('projectStamp').textContent;assert.match(stamp,/00053.*22/);
 assert(warns());assert(warns());assert.equal(get('projectStamp').textContent,stamp);
 assert.equal(get('dataTb').value,'1.1');assert.equal(get('draftRetry').href,link);
 await paste(bank);assert.equal(warnings.length,1);assert.match(warnings[0],/22.*21/);
 assert.equal(get('draftRetry').href,link);assert(warns());assert.equal(get('projectStamp').textContent,stamp);
 for(const [invalid,why] of [['   ',/粘贴/],['{"schema":1,"schema":2}',/重复键/],
  ['{"schema":"goldendb-planning-wizard-v2","inputs":{"dataTb":1.00000000000000001}}',/精度/],
  ['中'.repeat(175000),/限额/],['[',/不符合/],['{\uD800}',/Unicode/],['{"schema":"other"}',/不支持|版本|格式|schema|契约|字段|类型/]]){
   await paste(invalid);assert.match(get('fileStatus').textContent,new RegExp(why));
   assert.equal(warnings.length,1);assert.equal(get('importText').value,invalid);
   assert.equal(get('projectStamp').textContent,stamp);assert.equal(get('draftRetry').href,link);
   assert(!revoked.includes(link));assert(warns());
 }
 get('clearImportText').events.click();assert.equal(get('importText').value,'');assert(warns());
 await load({bad:true});assert.equal(warnings.length,1);assert.equal(get('draftRetry').href,link);
 yes=true;await paste(edited);assert.equal(get('dataTb').value,1.1);assert(!warns());
 assert.equal(get('projectStamp').textContent,stamp);assert(revoked.includes(link));
 await paste({schema:w.LEGACY_SCHEMA,inputs:{qps:5500}});assert.equal(get('qps').value,5500);
 assert.equal(get('projectId').value,'');
});
check('T14 clearing a text error preserves file errors and pending tenant prompts',async()=>{
 const {paste,load,get}=setup();
 await paste('not json');assert.match(get('fileStatus').textContent,/未替换/);
 get('importText').events.input();assert.equal(get('fileStatus').textContent,'');
 await paste('not json');get('clearImportText').events.click();
 assert.equal(get('fileStatus').textContent,'');assert(get('importText').focused);
 await load({invalid:true});const message=get('fileStatus').textContent;assert.match(message,/未替换/);
 get('clearImportText').events.click();assert.equal(get('fileStatus').textContent,message);
 await paste(survey('A','X','Y'));get('clearImportText').events.click();
 assert.match(get('fileStatus').textContent,/2 个业务/);assert(!get('intakeTenantBox').hidden);
});
check('T14 pasted JSON limit is byte-exact and never truncates an invalid suffix',async()=>{
 const {paste,get}=setup();
 const draft=JSON.stringify({schema:w.SCHEMA,inputs:{projectId:'样例',qps:9000}});
 const max=draft+' '.repeat(intake.LIMITS.bytes-Buffer.byteLength(draft));
 await paste(max);assert.equal(get('projectId').value,'样例');assert.equal(get('qps').value,9000);
 await paste(max+'x');assert.match(get('fileStatus').textContent,/限额/);
 assert.equal(get('importText').value,max+'x');assert.equal(get('qps').value,9000);
});
check('T14 pasted survey keeps tenant choice, TiB review and read cancellation isolated',async()=>{
 const {paste,load,get,save,choose}=setup();
 await load(survey('OLD','X'));const file=await save();
 const next=survey('NEW','Y','Z');next.tenants[1].capacity.unit='TiB';
 await paste(next);assert(!get('intakeTenantBox').hidden);assert.equal(await save(),null);
 choose(1);assert(!get('unitReview').hidden);assert.equal(await save(),null);
 get('cancelImport').events.click();assert.deepEqual(await save(),file);
 let release;const slow=load(survey('LATE','A'),new Promise(ok=>release=ok));
 await paste(next);release();await slow;
 choose(1);get('confirmUnit').events.click();
 const target=await save();assert.equal(target.inputs.projectId,'NEW');assert.equal(target.inputs.tenantId,'Z');
 assert.equal(target.inputs.dataTb,4.398046511104);assert.equal(target.originalTenant.capacity.unit,'TiB');
 get('importText').value='transient';get('resetWizard').events.click();assert.equal(get('importText').value,'');
});
check('T14 unsent text is separate from the saved project across reset, export and reload',async()=>{
 const prompts=[];
 const {get,change,typeText,save,warns}=setup({confirm:msg=>{prompts.push(msg);return false;}});
 typeText('  \n ');assert(!warns());
 typeText('{"pendingOnly":');assert(warns());assert(!get('textPending').hidden);
 get('resetWizard').events.click();assert.match(prompts[0],/粘贴/);
 assert.equal(get('importText').value,'{"pendingOnly":');
 change('qps',7000);const draft=await save('saveDraft');
 assert.equal(draft.inputs.qps,7000);assert(!JSON.stringify(draft).includes('pendingOnly'));
 get('draftConfirm').events.click();assert(warns());assert(!get('textPending').hidden);
 const href=get('draftRetry').href;
 get('clearImportText').events.click();assert(!warns());assert(get('textPending').hidden);
 assert.equal(get('draftRetry').href,href);
});
check('T14 text edits retire delayed file reads before a new import is submitted',async()=>{
 const {load,get,typeText,save,warns,change}=setup();
 await load(survey('00053','X'));change('qps',5400);await save('saveDraft');
 const href=get('draftRetry').href,stamp=get('projectStamp').textContent;
 let release;const slow=load(survey('LATE','A'),new Promise(ok=>release=ok));
 typeText('new text');assert(!get('saveDraft').disabled);
 release();await slow;assert.equal(get('importText').value,'new text');
 assert.equal(get('projectStamp').textContent,stamp);assert.equal(get('draftRetry').href,href);
 assert.equal(get('qps').value,'5400');assert(warns());
 assert.match(get('fileStatus').textContent,/已取消/);
 get('clearImportText').events.click();assert(warns());
});
check('T14 valid files prompt before discarding text, with one warning for all conflicts',async()=>{
 const prompts=[];let allow=false;
 const {load,get,typeText,change,save,warns}=setup({confirm:m=>{prompts.push(m);return allow;}});
 const old=w.projectHandoff(w.assess({...w.empty(),projectId:'00053',revision:21,dataTb:0.9}));
 await load(old);change('dataTb',1.1);await save('saveDraft');
 const link=get('draftRetry').href;
 typeText('unfinished');await load({bad:true});assert.equal(prompts.length,0);
 await load(old);assert.equal(prompts.length,1);assert.match(prompts[0],/较早/);
 assert.match(prompts[0],/粘贴/);assert.match(prompts[0],/尚未确认/);
 assert.equal(get('draftRetry').href,link);assert.equal(get('importText').value,'unfinished');
 allow=true;await load(old);assert.equal(prompts.length,2);assert(!warns());
 assert.equal(get('importText').value,'');assert.equal(get('dataTb').value,0.9);
 typeText('again');allow=false;await load(survey('Y','A','B'));
 assert.equal(prompts.length,3);assert.match(prompts[2],/粘贴/);assert(get('intakeTenantBox').hidden);
});
check('T14 preserve exact paste until a business and its units have been confirmed',async()=>{
 const {get,paste,choose,warns,load,typeText}=setup({confirm:()=>assert.fail('no replacement needed')});
 const doc=survey('X','A','B');doc.tenants[1].capacity.unit='TiB';
 const src='  '+JSON.stringify(doc,null,2)+'\n';
 await paste(src);choose(1);assert(warns());assert.equal(get('importText').value,src);
 get('cancelImport').events.click();assert.equal(get('importText').value,src);assert(warns());
 await get('importJson').events.click();choose(1);typeText('changed');
 assert(get('unitReview').hidden);get('confirmUnit').events.click();assert.equal(get('projectId').value,'');
 await paste(src);choose(1);get('confirmUnit').events.click();
 assert.equal(get('projectId').value,'X');assert(!warns());assert.equal(get('importText').value,'');
 await load(survey('Y','C','D'));typeText('edit while choosing');
 assert(!get('intakeTenantBox').hidden); // original X still has two businesses
 assert.equal(get('intakeTenant').value,'1');assert(!get('saveProject').disabled);
 assert.equal(get('projectId').value,'X');
});
check('T14 pending pasted selection and TiB preview keep source and unload protection until cancellation',async()=>{
 const {get,paste,choose,warns,save,change}=setup();
 change('qps',4000);await save('saveDraft');
 get('draftConfirm').events.click();
 const href=get('draftRetry').href,stamp=get('projectStamp').textContent;
 const doc=survey('NEW','Y','Z');doc.tenants[1].capacity.unit='TiB';
 const text=JSON.stringify(doc);
 await paste(text);
 for(const units of [false,true]){
   if(units)choose(1);
   get('clearImportText').events.click();
   assert.equal(get('clearImportText').disabled,true);
   assert.equal(get('importText').value,text);assert(warns());
   assert.equal(!get('unitReview').hidden,units);
   assert.equal(get('draftRetry').href,href);
 }
 get('cancelImport').events.click();
 assert(!get('clearImportText').disabled);assert(warns());
 assert.equal(get('importText').value,text);
 get('clearImportText').events.click();assert(!warns());
 get('confirmUnit').events.click();
 assert.equal(get('draftRetry').href,href);assert.equal(get('projectStamp').textContent,stamp);
});
check('T14 invalid pasted text and unreadable files return focus to the correct retry control',async()=>{
 const {get,paste,load}=setup();
 const text=get('importText'),file=get('wizardFile');
 text.details={open:false,parentElement:{closest:()=>get('filePanel')}};
 file.details=get('filePanel');
 await paste('{"a":1,"a":2}');
 assert(text.focused&&text.details.open&&get('filePanel').open);
 assert.equal(text.position,'center');assert.equal(text['aria-invalid'],'true');
 await load({invalid:true});assert(file.focused);assert.equal(file.position,'center');
 assert.equal(text['aria-invalid'],undefined);
 assert.equal(file['aria-invalid'],'true');
 await load(survey('Y','C'));assert.equal(file['aria-invalid'],undefined);
});
check('T14 failed local reads explain how to retry without dropping a pending draft',async()=>{
 const {get,change,save,warns}=setup();
 change('dataTb',1.1);await save('saveDraft');const link=get('draftRetry').href;
 const input=get('wizardFile');input.value='selected';
 input.files=[{name:'test.json',size:18,arrayBuffer:async()=>{throw Error('/private/example.json');}}];
 await input.events.change();assert.equal(input.value,'');
 assert.match(get('fileStatus').textContent,/重新选择/);assert.doesNotMatch(get('fileStatus').textContent,/private/);
 assert.equal(get('draftRetry').href,link);assert(warns());
});
(async()=>{
 let fails=0;
 for(const [name,test] of tests)try{await test();console.log('PASS '+name);}catch(e){fails++;console.error('FAIL '+name,e.stack);}
 if(fails)process.exitCode=1;
})();
