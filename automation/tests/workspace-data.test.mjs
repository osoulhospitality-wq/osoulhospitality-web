import test from "node:test";
import assert from "node:assert/strict";
import {createDemo,loadDemo,scopeDemo,summarize} from "../../pilot/workspaces/data.js";

test("deterministic isolated seed has unique keys and valid site-scoped operational links",()=>{
  const db=createDemo();
  assert.deepEqual(createDemo(),db);
  assert.ok(db.meta.synthetic);
  const index=name=>new Map(db[name].map(row=>[row.id,row]));
  for(const [key,rows] of Object.entries(db))if(Array.isArray(rows))assert.equal(index(key).size,rows.length);
  for(const job of db.jobs)for(const [key,table] of [["assetId","assets"],["unitId","units"],["employeeId","employees"],["contractId","contracts"]]){
    assert.equal(index(table).get(job[key]).siteId,job.siteId);
  }
  for(const v of db.visits)assert.equal(index("jobs").get(v.jobId).siteId,v.siteId);
  for(const r of db.telemetry) assert.equal(index("assets").get(r.assetId).siteId,r.siteId);
  assert.ok(db.forecasts.every(r=>r.period>db.asOf.slice(0,7)&&r.confidence===null));
});
test("monthly operating statements reconcile to invoices and own-site measured utilities",()=>{
  const db=createDemo();
  for(const m of db.history){
    const rows=db.invoices.filter(i=>i.siteId===m.siteId&&i.date.startsWith(m.period));
    const total=type=>rows.filter(i=>i.type===type).reduce((s,x)=>s+x.amount,0);
    assert.equal(m.revenue,total("income"));assert.equal(m.expense,total("expense"));
    assert.equal(m.revenue,m.soldNights*m.adr);
    assert.equal(m.energyKwh,db.utilities.find(r=>r.siteId===m.siteId&&r.period===m.period).energyKwh);
    assert.ok(m.through<=db.asOf);
  }
  const s=summarize(db);assert.equal(s.sites,4);assert.equal(s.customerContracts,4);assert.equal(s.supplierContracts,16);
  assert.equal(s.completedJobs+s.openJobs,s.jobs);
});
test("role selection intersects client/site/vendor/staff, financial and telemetry scope",()=>{
  const db=createDemo();
  for(const client of db.clients){
    const selected=scopeDemo(db,{clientId:client.id}),sites=new Set(selected.sites.map(s=>s.id));
    assert.equal(sites.size,2);
    assert.ok(selected.jobs.every(r=>sites.has(r.siteId)));
    assert.ok(selected.history.every(r=>sites.has(r.siteId)));
  }
  const vendor=scopeDemo(db,{vendorId:"v1"}),employee=scopeDemo(db,{employeeId:"s1-emp0"});
  assert.ok(vendor.jobs.every(r=>r.vendorId==="v1")); assert.ok(vendor.invoices.length>0);
  assert.ok(vendor.invoices.every(r=>r.vendorId==="v1"&&r.type==="expense"));
  assert.deepEqual(vendor.history,[]);assert.deepEqual(employee.invoices,[]);
  assert.ok(employee.jobs.every(r=>r.employeeId==="s1-emp0"));
  assert.deepEqual(scopeDemo(db,{employeeId:"s1-emp0",vendorId:"v2"}).sites,[]);
  assert.deepEqual(scopeDemo(db,{siteId:"s1",clientId:"c2"}).contracts,[]);
  assert.equal(summarize(employee).revenue,null);
});
test("storage unavailable still returns isolated seed with explicit memory status",async()=>{
  const result=await loadDemo();
  assert.equal(result.meta.storage,"memory");assert.deepEqual(result.jobs,createDemo().jobs);
});
test("local workflow preserves evidence, rejects stale writes and self-approval, changes linked visit",async()=>{
  const {updateDemoJob}=await import("../../pilot/workspaces/data.js");
  const initial=(await loadDemo()).jobs.find(j=>j.status==="open"),jobId=initial.id,employeeId=initial.employeeId;
  const write=(action,expectedVersion,rest)=>updateDemoJob({jobId,action,expectedVersion,employeeId,role:"technician",...rest});
  await assert.rejects(write("start",0,{employeeId:"other"}),/not_allowed/);
  await write("start",0);await assert.rejects(write("start",0),/version_conflict/);
  await assert.rejects(write("submit",1,{evidence:" "}),/evidence_required/);
  await write("submit",1,{evidence:"Demo inspection recorded"});
  await assert.rejects(write("accept",2),/not_allowed/);
  await assert.rejects(write("return",2,{role:"osoul"}),/review_note_required/);
  await write("return",2,{role:"osoul",reviewNote:"Check again"});
  await write("submit",3,{evidence:"Test checklist complete"});
  const accepted=await write("accept",4,{role:"osoul"});
  assert.equal(accepted.rework,true);assert.equal(accepted.events.length,5);assert.equal(accepted.status,"completed");
  const db=await loadDemo();
  assert.equal(db.jobs.find(r=>r.id===jobId).version,5);
  assert.equal(db.visits.find(v=>v.jobId===jobId).status,"completed");
  await assert.rejects(write("accept",5,{role:"osoul"}),/not_allowed/);
});
test("technical runs are dated synthetic records exposed solely in unscoped developer view",()=>{
  const db=createDemo(),tech=scopeDemo(db,{role:"developer"});
  assert.equal(tech.integrationRuns.length,16);
  assert.equal(tech.integrationRuns.filter(r=>r.system==="CRM"&&!r.ok&&r.reason==="timeout").length,1);
  assert.ok(tech.integrationRuns.every(r=>r.date===db.asOf && Number.isFinite(r.ms)));
  assert.equal(tech.agentRuns.length,12);
  assert.deepEqual(new Set(tech.accessChecks.map(r=>r.result)),new Set(["denied","allowed"]));
  for(const filter of [{},{role:"owner"},{role:"developer",siteId:"s1"},{employeeId:"s1-emp0"}]){
    const scoped=scopeDemo(db,filter);
    for(const key of ["integrationRuns","agentRuns","accessChecks"])assert.deepEqual(scoped[key],[]);
  }
});
