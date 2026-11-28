import test from "node:test";
import assert from "node:assert/strict";
import {createDemo,scopeDemo} from "../../pilot/workspaces/data.js";
import {contractVisits} from "../../pilot/workspaces/calendar.js";

test("contract calendar derives visits within each contract's dates and the site's scope",()=>{
  const db=scopeDemo(createDemo(),{siteId:"s1"});
  const month=contractVisits(db,"2026-12-01","2026-12-31");
  assert.equal(month.filter(r=>r.activityType==="service_round").length,31);
  assert.ok(month.every(v=>v.siteId==="s1" && db.contracts.some(c=>c.id===v.rowId && c.endDate>=v.date)));
  assert.equal(new Set(month.map(v=>v.date+"/"+v.rowId)).size,month.length);
  assert.ok(!contractVisits(db,"2027-01-01","2027-01-31").some(v=>v.rowId==="s1-con2"));
});

import {inspectionSignals} from "../../pilot/workspaces/condition.js";
test("condition alerts need four increasing readings plus open work for the same asset",()=>{
  const db=scopeDemo(createDemo(),{siteId:"s1"});
  const alerts=inspectionSignals(db);
  assert.ok(alerts.length);
  assert.ok(alerts.every(s=>s.jobs.every(j=>j.assetId===s.asset.id)&&s.asset.siteId==="s1"));
  assert.deepEqual(inspectionSignals({...db,jobs:[]}),[]);
  assert.deepEqual(inspectionSignals({...db,telemetry:db.telemetry.map(r=>({...r,value:20}))}),[]);
});
