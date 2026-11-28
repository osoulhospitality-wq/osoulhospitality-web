import test from "node:test";
import assert from "node:assert/strict";
globalThis.document={documentElement:{lang:"en"}};
const {agreementSummary,serviceSummary}=await import("../../command-center/enterprise/src/portfolio-agreements.js");

test("one client agreement spans buildings, separate simulations, amounts and currencies",()=>{
  const review={id:"contract",status:"review",annual_value:null};
  const clients=[
    {contract:review,facilities:[{id:"a"},{id:"b"}]},
    {contract:review,facilities:[{id:"b"}]},
    {contract:{id:"known",status:"active",annual_value:0,currency:"SAR"}},
    {contract:{id:"unknown-unit",annual_value:20}},
    {detail:{simulation:true},contract:{id:"sample",status:"active",annual_value:999}},
    {detail:{classification:"internal_demo"},facilities:[{id:"c"}]}
  ];
  const result=agreementSummary(clients);
  assert.equal(result.buildings,2);assert.equal(result.agreements,3);
  assert.equal(result.active,1);assert.equal(result.valued,1);
  assert.equal(result.missingCurrency,1);
  assert.deepEqual([...result.amounts],[["SAR",0]]);
});
test("contracted scope includes unpriced lines; annual service costs omit benchmarks and simulations",()=>{
  const site={detail:{supplierServiceRegister:{contracts:[
    {serviceMode:"Contracted",status:"documented",source:"survey",annualCost:100},
    {serviceMode:"Contracted",status:"reference",benchmark:{annualCost:200}},
    {serviceMode:"On demand",status:"documented",source:"survey",annualCost:20},
    {serviceMode:"Contracted",status:"simulated",annualCost:99}
  ]}}};
  assert.deepEqual(serviceSummary(site),{contracted:2,documented:2,priced:2,value:120});
  assert.deepEqual(serviceSummary({detail:{supplierServiceRegister:{contracts:[]}}}),{contracted:null,documented:0,priced:0,value:null});
  site.detail.supplierServiceRegister.scopeTemplate=true;
  assert.equal(serviceSummary(site).contracted,null);
  assert.equal(serviceSummary({}),null);
});
test("attested umbrella keeps one fee; multiple documents can cover overlapping buildings",async()=>{
  const {scopedAgreements,linkedSignedCount}=await import("../../command-center/enterprise/src/portfolio-agreements.js");
  const client={id:"c",contract:{id:"umbrella",status:"review",annual_value:500}};
  const signed=[
    {id:"a",client_id:"c",is_umbrella:true,signed_on:"2026-01-01",status:"active",annual_value:400,currency:"SAR",facility_ids:["s","t"]},
    {id:"b",client_id:"c",is_umbrella:false,signed_on:"2026-02-02",status:"active",annual_value:200,currency:"SAR",facility_ids:["t"]},
    {id:"other",client_id:"other",is_umbrella:false,signed_on:"2026-02-02",status:"active",annual_value:999,currency:"SAR",facility_ids:["s"]}
  ];
  const docs=scopedAgreements(client,signed);
  assert.deepEqual(docs.map(x=>x.id),["umbrella","b"]);
  assert.equal(linkedSignedCount(docs,"s"),1);assert.equal(linkedSignedCount(docs,"t"),2);
  assert.equal(linkedSignedCount(docs,"missing"),null);assert.equal(linkedSignedCount(scopedAgreements(client,null),"t"),null);
  assert.equal(agreementSummary([client],signed).amounts.get("SAR"),600);
});

test("portfolio service subtotal matches owner evidence checks and preserves documented zero",async()=>{
  const {ownerPriceCoverage}=await import("../../command-center/enterprise/src/owner-workspace.js");
  const base={status:"documented",source:"survey",serviceMode:"Contracted"};
  const site={detail:{supplierServiceRegister:{contracts:[
    {...base,annualCost:0.1},{...base,annualCost:0.2},{...base,annualCost:0},
    {...base,annualCost:200,source:null},{...base,annualCost:-150},
    {...base,status:"reference",annualCost:900},{...base,status:"simulated",annualCost:1000}
  ]}}};
  const portfolio=serviceSummary(site),owner=ownerPriceCoverage(site);
  assert.equal(portfolio.value,0.30);assert.equal(portfolio.priced,3);
  assert.equal(portfolio.documented,4);
  assert.equal(portfolio.value,owner.annual);assert.equal(portfolio.priced,owner.priced);
});
test("agreement values are grouped by currency, with cents and missing-currency exclusions",()=>{
  const clients=[["a",0.1,"SAR"],["b",0.2,"SAR"],["c",10,"USD"],["d",800,null],["e",null,null]]
    .map(([id,annual_value,currency])=>({id,contract:{id,annual_value,currency}}));
  const totals=agreementSummary(clients);
  assert.deepEqual([...totals.amounts],[["SAR",0.30],["USD",10]]);
  assert.equal(totals.valued,3);assert.equal(totals.missingCurrency,1);
});

test("approver cannot mistake a restricted agreement register for zero agreements",async()=>{
  const {showManagementRegisters}=await import("../../command-center/enterprise/src/portfolio-agreements.js");
  const calls=[];
  const query=new Proxy({}, {get:(_,key)=>key==="abortSignal"?()=>Promise.resolve({data:[]}):()=>query});
  const db={from:()=>query,rpc:name=>{calls.push(name);return query;}};
  // Abort before painting: inspect just the data requests for each scoped role.
  for(const role of ["approver","owner"]){
    const signal=AbortSignal.abort();
    await showManagementRegisters({},db,"fixture",signal,role);
    assert.deepEqual(calls,role==="approver"?[]:["fm_client_portfolio","fm_signed_client_agreements"]);
  }
});

test("building spending chart orders only sourced cost, retains unknown coverage, and excludes demo organizations",async()=>{
 const {buildingCostSeries}=await import("../../command-center/enterprise/src/portfolio-agreements.js");
 const site=(id,annualCost,source)=>({id,detail:{supplierServiceRegister:{contracts:[{status:"documented",source,annualCost}]}}});
 const ranked=buildingCostSeries([{facilities:[site("unknown",99,null),site("zero",0,"ledger"),site("known",16,"ledger")]},
   {detail:{simulation:true},facilities:[site("demo",999,"sample")]}]);
 assert.deepEqual(ranked.map(r=>[r.site.id,r.cost.value]),[["known",16],["zero",0],["unknown",null]]);
});
