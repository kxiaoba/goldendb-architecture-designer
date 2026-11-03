const api=require('../dn-local-workload.js');
function make(){return {candidate:{groupCount:2,businessDbTps:1000},input:{schema:api.SCHEMA,unit:'local-txn/s',basis:'planned',groupCount:2,businessDbTps:1000,sqlModelId:'synthetic-SQL-r1',partitionModelId:'synthetic-key-r1',source:'synthetic://no-production-evidence',groups:[1000,1000],hotKeyAssessment:'listed',hotKeys:[{id:'synthetic-hot-key',group:1,rate:800}]}};}
module.exports={make};
