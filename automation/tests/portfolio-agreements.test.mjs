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
  assert.equal(result.active,1);assert.equal(result.valued,2);
  assert.deepEqual([...result.amounts],[["SAR",0]]);
});
test("contracted scope includes unpriced lines; annual service costs omit benchmarks and simulations",()=>{
  const site={detail:{supplierServiceRegister:{contracts:[
    {serviceMode:"Contracted",status:"documented",annualCost:100},
    {serviceMode:"Contracted",status:"reference",benchmark:{annualCost:200}},
    {serviceMode:"On demand",status:"documented",annualCost:20},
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
