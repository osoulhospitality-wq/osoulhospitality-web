import test from "node:test";
import assert from "node:assert/strict";
import {planningSchedule} from "../../command-center/enterprise/src/service-schedule.js";
const row=(id,frequency,extra={})=>({id,name:"Example "+id,source:"Survey p.1",vendor:"Supplier",serviceFrequency:frequency,serviceMode:"Contracted",status:"documented",...extra});
const site=(contracts,register={})=>({id:"A",name:"Test site",detail:{supplierServiceRegister:{contracts,surveyDate:"2024-01-31",...register}}});
const run=(rows,...range)=>planningSchedule([site(rows)],...range);
test("end-of-month clamping has no drift; overlapping windows yield identical occurrences",()=>{
  const rows=[row("A",{en:"12 visits/year",ar:"١٢ زيارة سنويًا"})];
  const all=run(rows,"2024-01-01","2024-04-30").visits;
  assert.deepEqual(all.map(v=>v.date),["2024-02-29","2024-03-31","2024-04-30"]);
  assert.deepEqual(run(rows,"2024-03-01","2024-03-31").visits,all.slice(1,2));
  assert.deepEqual([all[0].periodCount,all[0].periodUnit,all[0].status],[1,"month","proposed"]);
});
test("daily spelling, weekly, yearly, semiannual and duplicate site identity",()=>{
  const s=site([row("daily","Dailly"),row("w","weekly"),row("y","yearly"),row("half","٢ زيارة سنويا")]);
  const all=planningSchedule([s,s],"2024-02-01","2025-01-31").visits;
  const by=id=>all.filter(v=>v.rowId===id);
  assert.equal(by("daily").length,366);assert.ok(by("daily").every(v=>v.activityType==="service_round"));
  assert.equal(by("w").length,52);assert.equal(by("y").length,1);assert.deepEqual(by("half").map(v=>v.date),["2024-07-31","2025-01-31"]);
});
test("exclude templates, on-demand, simulations, missing provenance and conflicting cadences",()=>{
  const s=site([row("a","monthly",{serviceMode:"On demand"}),row("b","daily",{status:"simulated"}),row("c",null,{paymentFrequency:"monthly"}),row("d","monthly",{source:""}),row("e",{en:"monthly",ar:"يومي"}),row("f","monthly"),row("f","weekly")]);
  const result=planningSchedule([s,site([row("x","daily")],{scopeTemplate:true})],"2024-02-01","2024-03-01");
  assert.deepEqual(result.visits,[]);
  assert.deepEqual(result.gaps.map(g=>g.reason),["on_demand_with_periodic_cadence","unsupported_cadence","missing_evidence","unsupported_cadence","conflicting_rows","unverified_template_cadence"]);
});
test("missing anchor is visible; malformed dates are rejected",()=>{
  const s=site([row("a","monthly")],{surveyDate:null});
  assert.equal(planningSchedule([s],"2024-02-01","2024-02-20").gaps[0].reason,"missing_anchor");
  assert.throws(()=>planningSchedule([],"2023-02-29","2023-03-01"),RangeError);
});
test("stagger unpriced sourced services, preserve approved start, keep dates stable when row order changes",()=>{
  const rows=[1,2,3,4].map(n=>row(n,"monthly",{annualCost:null}));
  const from="2024-02-01",to="2024-02-29";
  const all=run(rows,from,to).visits;
  assert.equal(all.length,4);assert.equal(new Set(all.map(v=>v.date)).size,4);
  assert.deepEqual(all,run([...rows].reverse(),from,to).visits);
  const fixed=run([row("X","weekly",{approvedVisitOn:"2024-02-03"})],from,to).visits;
  assert.deepEqual(fixed.map(v=>v.date),["2024-02-03","2024-02-10","2024-02-17","2024-02-24"]);
});
test("explicit six-month cadence cites original survey and initial proposed date across windows",()=>{
  const rows=[row("S",{en:"Every six months",ar:"كل ستة أشهر"})];
  const v=run(rows,"2025-01-01","2025-01-31").visits[0];
  assert.deepEqual([v.surveyDate,v.anchorDate,v.proposedStart,v.date],["2024-01-31","2024-01-31","2024-07-31","2025-01-31"]);
  const boundary=site(rows,{surveyDate:"9999-12-31"});
  assert.deepEqual(planningSchedule([boundary],"9999-12-31","9999-12-31").visits,[]);
});
