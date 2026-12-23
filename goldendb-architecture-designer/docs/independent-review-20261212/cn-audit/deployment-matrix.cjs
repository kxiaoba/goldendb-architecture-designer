'use strict';
module.exports = async function checkDeploymentMatrix(save) {
  const results=[];
  let context;
  function check(ok,msg){if(!ok)throw Error(context+' '+msg);}
  function compare(a,b,msg){check(JSON.stringify(a)===JSON.stringify(b),msg+' '+JSON.stringify(a).slice(0,110)+' vs '+JSON.stringify(b).slice(0,110));}
  const cases=['business','reverse'].flatMap(entry=>['local1az','local2az','twoSiteThreeDc','threeSiteFiveDc'].map(mode=>({entry,mode})));
  for(const sample of ['multi','aliases','long'])cases.push({entry:'business',mode:'local2az',sample});
  for(const {entry,mode,sample} of cases){
    context=entry+' '+mode+' '+(sample||'default');
    resetForm();
    $('planningProduct').value='v6-distributed';
    $('planningBuild').value='6.2.1-test';
    $('onlineSizingBasis').value='converted';
    $('sqlPerTxn').value='20';
    $('sqlPerTxnSource').value='合成测试数据';
    $('designModule').value=entry;
    $(entry==='business'?'deploymentMode':'reverseDeploymentMode').value=mode;
    if(sample){
      $('dbShape').value='distributed';
      $('businessCnTenantPlacement').value='shared';
      for(let i=0;i<3;i++){
        if(i)businessTenantSpecs.push(createBusinessTenantSpec(i+1));
        const name=sample==='aliases'?'同名<&"业务':sample==='long'&&i===0?'长别名'.repeat(250):['核心账务','支付清算','客户信息'][i];
        Object.assign(businessTenantSpecs[i],{name,tenantId:'TID90'+i,deploymentStrategy:'shared',
          dataTb:1,qps:46000,transactionTps:1200,dnLocalTxnTps:100,dnLocalQps:9000,cnSizingMode:'manual',cnCores:8,
          cnMemoryGb:32,cnPerAzManual:false});
      }
    }
    render();
    const data=latestDesignData;
    check(data&&data.mode===mode&&!!data.reverse===(entry==='reverse'),'render');
    const snapshot=JSON.stringify(data),hosts=getPlanServers(data);
    const full=buildExcelSheets(data),brief=buildConciseExcelSheets(data,full);
    const matrix=full.find(s=>s.name==='组网规划'),instances=full.find(s=>s.name==='组件实例').rows.slice(2);
    compare(matrix,brief.find(s=>s.name==='组网规划'),'full / brief');
    const map=full.find(s=>s.name==='组网架构图'),table=document.querySelector('#topology .architecture-map table');
    compare(map,brief.find(s=>s.name==='组网架构图'),'map variants');
    const mapped=[...table.querySelectorAll('td[data-instance]')];
    const pairs=mapped.map(el=>JSON.stringify([el.dataset.server,el.dataset.instance])).sort();
    compare(pairs,hosts.flatMap(h=>h.roles.map(r=>JSON.stringify([h.id,r]))).sort(),'map placements');
    compare([...table.querySelectorAll('.arch-band')].map(e=>e.textContent),['管理层','计算层','存储层'],'three layers');
    const siteCells=Array.from(table.querySelectorAll('.arch-site'));
    check(siteCells.length===data.azCount,'site count');
    const slots=siteCells[0].colSpan/2;
    const expanded=[],merges=[];
    const displayed=Array.from(table.rows,(row,i)=>{
      const values=Array(map.widths.length).fill('');
      let c=0;
      expanded[i]??=[];
      for(const cell of row.cells){
        while(expanded[i][c])c++;
        const {rowSpan:h,colSpan:w}=cell;
        check(c+w<=map.widths.length&&i+h<=table.rows.length,'cell overflow');
        for(let y=i;y<i+h;y++){
          expanded[y]??=[];
          for(let x=c;x<c+w;x++){
            check(!expanded[y][x],'overlapping cells');
            expanded[y][x]=cell;
          }
        }
        if(h>1||w>1)merges.push(excelColumnName(c)+(i+3)+':'+excelColumnName(c+w-1)+(i+h+2));
        values[c]=cell.textContent;
        if(cell.dataset.server){
          const host=hosts.find(h=>h.id===cell.dataset.server);
          check(host.azIndex===Math.floor((c-1)/(2*slots)),'map site');
          check(expanded[i][c-1].textContent===host.id+'\nIP：待规划','host and IP');
          let y=i-1;
          while(y>0&&!expanded[y][c].classList.contains('arch-rack'))y--;
          check(expanded[y][c].textContent===(host.rack||'机柜待规划'),'rack');
          const item=deploymentInstance(cell.dataset.instance,data.tenantPlans);
          const layer=item.type==='management'?'管理层':item.type==='dn'?'存储层':'计算层';
          check(expanded[i][0].textContent===layer,'role on wrong layer');
          check(cell.textContent.endsWith(item.duty),'role duty');
          check(cell.classList.contains('arch-primary')===cell.dataset.instance.endsWith('-Master'),'map primary');
        }
        c+=w;
      }
      check(values.every((_,idx)=>!!expanded[i][idx]),'unfilled cell');
      return values;
    });
    compare(merges,map.merges.slice(2),'row and column spans');
    compare(displayed,map.rows.slice(2),'displayed cells');
    compare(table.closest('.architecture-map').querySelector('p').textContent,map.rows[1][0],'legend');
    if(sample==='multi')save('displayed.json',new TextEncoder().encode(JSON.stringify(displayed)));
    const expected=new Map(hosts.map(h=>[h.id,h]));
    check(expected.size===hosts.length&&hosts.length>0,'host identity');
    let masters=0,roles=0;
    const ledger=full.find(s=>s.name==='部署地址台账').rows.slice(2);
    check(ledger.length===hosts.length&&ledger.every(r=>r.slice(3,8).every(v=>v==='')),'empty addresses');
    for(const guide of document.querySelectorAll('.deployment-guide'))compare(guide.textContent,matrix.rows[2][1],'legend');
    const pages=[];
    for(const selector of ['#topology','#serverTopology']){
      const cards=document.querySelectorAll(selector+' .deployment-host'),byId=new Map();
      for(const card of cards){
        const id=card.dataset.hostId,h=expected.get(id);
        check(h&&!byId.has(id)&&card.dataset.rack===(h.rack||'机柜待核'),id+' rack/host');
        check(card.querySelector('.deployment-id').textContent.includes('IP：待规划'),id+' IP');
        compare(card.closest('.ppt-site-column, .physical-site').querySelector('header strong').textContent,h.az,id+' AZ');
        const rows=[...card.querySelectorAll('.deployment-instance')];
        compare(rows.map(r=>r.dataset.role),h.roles,id+' roles');
        const labels=rows.map(row=>{
          const raw=row.dataset.role,primary=/-Master$/.test(raw);
          check(row.classList.contains('primary')===primary,id+' primary');
          const name=row.querySelector('.ppt-role-pill').textContent, duty=row.querySelector('b').textContent;
          if(primary)compare(duty,'主副本',id);
          if(/-Slave\d*$/.test(raw))compare(duty,'备副本',id);
          if(sample==='aliases'&&raw.startsWith('TID'))check(name.includes('同名<&"业务 ['+raw.split('-')[0]+']'),id+' alias');
          return name+' · '+duty;
        });
        byId.set(id,labels);
      }
      compare([...byId.keys()].sort(),[...expected.keys()].sort(),selector+' hosts');
      pages.push(byId);
    }
    const seen=new Set(),records=[];
    for(let az=0;az<data.azCount;az++){
      for(let slot=0;slot<3;slot++){
        const c=1+az*6+slot*2;
        let rack,layer;
        for(let i=6;i<matrix.rows.length;i++){
          const row=matrix.rows[i];
          if(row[0])layer=row[0];
          if(matrix.styles[i][1+az*6]===excelStyles.rack)rack=row[1+az*6];
          if(!String(row[c]).includes('\nIP：'))continue;
          const id=row[c].split('\n')[0],h=expected.get(id);
          check(h&&!seen.has(id)&&h.azIndex===az&&rack.startsWith(h.rack||'机柜待核'),id+' workbook location '+rack);
          seen.add(id);
          const values=h.roles.map((role,k)=>{
            const label=matrix.rows[i+k][c+1];
            const primary=/-Master$/.test(role);
            check((matrix.styles[i+k][c+1]===excelStyles.pass)===primary,id+' workbook M');
            if(primary)masters++;
            roles++;
            const detail=instances.filter(r=>r[0]===id&&r[7]===role);
            check(detail.length===1&&detail[0][6]===pages[0].get(id)[k],id+' detail '+role);
            if(String(label).includes('长别名见组件实例')){
              check(sample==='long'&&label.includes(role)&&label.includes('租户资源第3行')&&label.includes(detail[0][6].split(' · ').pop()),'long identity');
              return detail[0][6];
            }
            return label;
          });
          for(const view of pages)compare(values,view.get(id),id+' workbook rows');
          const section=[...document.querySelectorAll('#topology .deployment-host')].find(n=>n.dataset.hostId===id).closest('.ppt-host-group');
          compare(section.querySelector('strong').textContent,layer+' · '+rack,id+' layer / rack');
          records.push({id,az,layer,rack,values});
        }
      }
    }
    check(seen.size===hosts.length&&roles===instances.length&&roles>0,'total coverage');
    compare(matrix.styles.flat().filter(s=>s===excelStyles.pass).length,masters,'master count');
    check(matrix.freezeRows===6&&Math.max(...Object.values(matrix.rowHeights))<=409,'layout');
    if(sample==='long')check(matrix.rows.flat().some(v=>String(v).includes('长别名见组件实例')),'long');
    if(sample==='multi'){
      for(const [name,sheets] of [['full',full],['brief',brief]])save(name+'.xlsx',await createExcelWorkbook(sheets).arrayBuffer());
      save('expected.json',new TextEncoder().encode(JSON.stringify(records)));
      save('views.html',new TextEncoder().encode($('topology').outerHTML+
        '<h2 id="physical">按机柜核对服务器和实例规格</h2>'+$('serverTopology').outerHTML));
    }
    check(snapshot===JSON.stringify(data),'side effect');
    results.push({entry,mode,sample,hosts:seen.size,roles,masters});
  }
  return results;
};
