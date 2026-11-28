import test from "node:test";
import assert from "node:assert/strict";
import {fieldTransition,runStats,nextDispatch} from "../../pilot/workspaces/operations.js";
test("technician can start an assigned synthetic job and submit complete evidence only",()=>{
 const job={status:"open"};
 assert.equal(fieldTransition(job,"submit",{check:true,result:"normal",photo:true}),null);
 assert.deepEqual(fieldTransition(job,"start"),{action:"start"});
 const started={status:"in_progress"};
 for(const evidence of [{check:false,result:"normal",photo:true},{check:true,result:"",photo:true},{check:true,result:"normal",photo:false}]){
   assert.equal(fieldTransition(started,"submit",evidence),null);
 }
 const sent=fieldTransition(started,"submit",{check:true,result:"follow_up",photo:true});
 assert.equal(sent.action,"submit");assert.match(sent.evidence,/follow_up/);
 assert.equal(fieldTransition({status:"submitted"},"submit",sent),null);
 assert.equal(fieldTransition({status:"completed"},"start"),null);
});
test("developer metrics report measured fixture failures, nearest-rank P95 and empty sample",()=>{
 const rows=Array.from({length:20},(_,i)=>({ms:50+i,ok:i>0}));
 assert.deepEqual(runStats(rows),{total:20,failures:1,p95:68});
 assert.deepEqual(runStats([]),{total:0,failures:0,p95:null});
});

test("dispatch ranks actionable work by priority and date, preserving source order",()=>{
 const rows=[
   {id:"a",priority:"critical",dueDate:"2026-12-01"},
   {id:"b",priority:"normal",dueDate:"2026-11-27"},
   {id:"c",priority:"critical",dueDate:"2026-11-28"}
 ];
 assert.equal(nextDispatch(rows,"2026-11-28").id,"c");
 assert.deepEqual(rows.map(j=>j.id),["a","b","c"]);
});
