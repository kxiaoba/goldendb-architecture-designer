// Synthetic parent reports for a single DN chain and two consecutive windows.
const api=require('../cn-bottleneck-review.js');
function windowFixture() {
  const run={id:'joint',start:'2026-11-08T01:00:00Z',end:'2026-11-08T01:00:02Z'};
  const scope={group:'g',replicaInstanceId:'R',diskAssetId:'d',storageMetric:'iops',
    pathUseId:'path-use',cableId:'wire',fromPortId:'a',toPortId:'b',limits:{txPct:40,storage:40,lockMs:2}};
  const port={portId:'a',speedMbps:1000,clockErrorMs:1,samples:[0,500,1000,2000].map(t=>({
    boundaryMs:t,observedMs:t,txOctets:String(9007199254740993n+BigInt(t)*50000n)
  }))};
  const c={id:'case',scenario:'host-loss',unavailableHostIds:['dead'],dependencyServices:[{type:'DN',group:'g',instanceId:'S'}],
    resourceObservations:{run,evidenceIds:['cap'],metrics:[{targetType:'DN',targetId:'S',metric:'lockWaitP99Ms',unit:'ms',
      samples:[{startSeconds:0,endSeconds:1,value:2},{startSeconds:1,endSeconds:2,value:1}]}]},
    jointServices:{run,services:[{type:'DN',group:'g',instanceId:'S'}]},storageObservations:{run,observations:[{assetId:'d'}]},
    networkMapping:{run,uses:[{id:'path-use',pathId:'path-1'}]},sharedLinkObservations:{run,evidenceIds:['net','cap'],links:[{
      cableId:'wire',a:port,b:{portId:'b'}}]},
    replicationBacklog:{run,members:[{group:'g',replicaInstanceId:'R',clockErrorMs:1}],sources:[]},
    bottleneckReview:{schema:api.SCHEMA,binding:null,run,maxAlignmentErrorMs:5,evidenceIds:['net','cap'],scopes:[scope]}};
  const material={design:{targetVersion:'synthetic'},evidence:[{id:'cap',category:'capacity',result:'pass'},{id:'net',category:'network',result:'pass'}],
    connectivity:{routing:{physical:{paths:[{id:'path-1',segments:[{fromPortId:'pS',toPortId:'pR'}]}],
      ports:[{id:'pS',owner:{kind:'host',id:'hS'}},{id:'pR',owner:{kind:'host',id:'hR'}}]}}}};
  const context={components:[{id:'S',hostId:'hS'},{id:'R',hostId:'hR'}].map(x=>({...x,type:'DN',group:'g',tenantId:'T1'})),
    snapshot:{tenantPlans:[{tenantId:'T1',name:'同名租户'}]}};
  const joint={jointMatched:true,rows:[{type:'DN',group:'g',instanceId:'S',matched:true,pressure:.9}]};
  const parent={declarationsMatched:true,storageReport:{declarationsMatched:true,rows:[{
    matched:true,kind:'local-whole-disk',assetId:'d',hostId:'hR',
    intervals:[0,1].map(i=>({startSeconds:i,endSeconds:i+1,iopsExact:{n:'40',d:'1'},mibpsExact:{n:'10',d:'1'}}))
  }]},sharedLinkReport:{countersMatched:true,rows:[{cableId:'wire',fromPortId:'a',toPortId:'b',sharedDirection:true}]},
    networkMappingReport:{declarationsMatched:true,uses:[{id:'path-use',pathId:'path-1',sourcePortId:'pS'}],
      sharedLinks:[{cableId:'wire',fromPortId:'a',toPortId:'b',useIds:['path-use','another']}]},
    replicationBacklogReport:{rows:[{group:'g',referenceInstanceId:'S',replicaInstanceId:'R',hostId:'hR',matched:true,metrics:{
      intervals:[{startMs:0,endMs:1000},{startMs:1000,endMs:2000}],
      observations:[[40,60],[140,160],[40,60]].map(([lo,hi],i)=>({sampledAtMs:i*1000+1,
        receiveBacklogMinBytes:String(lo),receiveBacklogMaxBytes:String(hi),applyBacklogBytes:'20',
        totalBacklogMinBytes:String(lo+20),totalBacklogMaxBytes:String(hi+20)}))
    }}]},replicaReport:{rows:[{group:'g',replicaInstanceId:'R'}]}};
  return {run,c,material,context,joint,parent};
}

function withQueue(edit=()=>{}) {
  const data=windowFixture(), {c,material,parent}=data;
  const link=c.sharedLinkObservations.links[0];
  link.b.samples=structuredClone(link.a.samples);
  const queues=require('../cn-shared-queue-observations.js');
  c.sharedQueueObservations=require('./cn-shared-queue-fixture.cjs').makeInput(c);
  const {a,b}=c.sharedQueueObservations.links[0];
  b.queues[0].samples.forEach((v,i)=>v.droppedPkts=String(i*100));
  edit(a,b,c);
  c.sharedQueueObservations.binding=queues.binding(c,material);
  parent.sharedQueueReport=queues.audit(c,material,parent);
  return data;
}
function aligned(edit,adjust=()=>{}) {
  const {c,material,context,joint,parent}=withQueue(edit);
  adjust(parent,c);
  c.bottleneckReview.binding=api.binding(c,material);
  return api.audit(c,context,material,parent,joint);
}
module.exports={windowFixture,withQueue,aligned};
