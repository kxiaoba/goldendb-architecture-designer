// Synthetic AC-input power conditions; never customer wiring or runtime evidence.
const power=require('../power-conditions.js'),{make:base}=require('./rd-d3-shared-scopes-fixture.cjs');
function fill(c,m){
 const p=power.template(c,m);p.evidenceIds=['inventory','ha'];
 p.resources=[{id:'FEED-A',identity:{namespace:'synthetic-facility',value:'A'},source:'Synthetic sustained AC output budget and wiring',capacityW:3000,domainIds:['UPS-A']},{id:'FEED-B',identity:{namespace:'synthetic-facility',value:'B'},source:'Synthetic sustained AC output budget and wiring',capacityW:30000,domainIds:[]}];
 p.hosts=c.hostIds.map((hostId,i)=>({hostId,source:'Synthetic complete PSU inputs; total AC demand includes losses',coverage:'declared-complete',demandW:400,minimumInputs:1,paths:[...(i<3?[{id:hostId+'-PSU-A',source:'Synthetic full A input chain',maxW:500,resourceIds:['FEED-A'],resourceFactors:[{resourceId:'FEED-A',multiplier:1}],domainIds:[]}]:[]),{id:hostId+'-PSU-B',source:'Synthetic full B input chain',maxW:500,resourceIds:['FEED-B'],resourceFactors:[{resourceId:'FEED-B',multiplier:1}],domainIds:[]}]}));
 p.cases=[{scenarioId:'POWER',source:'Synthetic entire target load and background at each resource boundary; switch test declaration only',switching:'declared-tested',backgroundCoverage:'declared-complete',background:[{resourceId:'FEED-A',watts:0},{resourceId:'FEED-B',watts:200}],allocations:p.hosts.flatMap(h=>h.paths.map(a=>({pathId:a.id,watts:a.id.endsWith('-PSU-A')?0:400})))}];
 return p;
}
function make(){const v=base();v.material.powerConditions=fill(v.context,v.material);v.input=v.material.powerConditions;return v;}
module.exports={fill,make};
