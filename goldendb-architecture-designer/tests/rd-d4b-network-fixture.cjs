// Synthetic fixed selected-path interruption; not GoldenDB communications or actual outage evidence.
const api=require('../network-failure-conditions.js'),{make:base}=require('./rd-d3-shared-scopes-fixture.cjs');
function fill(c,m){m.sharedFaultScopes.domains.find(d=>d.id==='NET').purposes=['business','replication','management','backup'];const t=api.template(c,m);t.evidenceIds=['inventory','network','ha'];t.cases=[{scenarioId:'NETWORK',source:'Synthetic all tagged native-domain resources unavailable, current logical/physical selections fixed; no reconvergence claim',model:'fixed-selection',linkIds:m.connectivity.links.map(l=>l.id)}];return t;}
function make(){const v=base();v.material.networkFailureConditions=fill(v.context,v.material);v.input=v.material.networkFailureConditions;return v;}
module.exports={fill,make};
