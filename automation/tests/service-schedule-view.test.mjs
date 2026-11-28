import test from "node:test";
import assert from "node:assert/strict";

class Element {
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.events={};this.validity={valid:true};}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this.children=items;}
  add(item){this.append(item);}
  addEventListener(key,fn){this.events[key]=fn;}
  setAttribute(key,value){this.attrs[key]=value;}
  child(tag){const item=new Element(tag);this.append(item);return item;}
  createTHead(){return this.child("thead");} createTBody(){return this.child("tbody");}
  insertRow(){return this.child("tr");} insertCell(){return this.child("td");}
  all(){return [this,...this.children.flatMap(c=>c.all?.()||[])];}
}
globalThis.document={documentElement:{lang:"en"},createElement:tag=>new Element(tag)};
globalThis.Option=class {constructor(label,value){this.label=label;this.value=value;}};
const {calendarRange,serviceScheduleView}=await import("../../command-center/enterprise/src/service-schedule-view.js");
test("calendar windows observe Gregorian leap months, Sunday weeks and year boundaries",()=>{
  assert.deepEqual(calendarRange("2024-02-29","month"),["2024-02-01","2024-02-29"]);
  assert.deepEqual(calendarRange("2027-01-01","week"),["2026-12-27","2027-01-02"]);
  assert.deepEqual(calendarRange("2026-12-31","day"),["2026-12-31","2026-12-31"]);
});
test("scope, activity, pagination, day drilldown and transfer keep proposals in the selected facility",()=>{
  const base={serviceMode:"Contracted",status:"documented",vendor:"Test supplier",source:"Test survey"};
  const site=id=>({id,name:"Facility "+id,detail:{supplierServiceRegister:{surveyDate:"2026-10-01",contracts:[
    {...base,id:"clean",name:"Daily cleaning",serviceFrequency:"daily"},{...base,id:"lift",name:"Lift visit",serviceFrequency:"monthly"}
  ]}}});
  const board=serviceScheduleView([site("A"),site("B")]);
  const nodes=()=>board.all();
  const select=label=>nodes().find(n=>n.tag==="label" && n.textContent===label).children[0];
  const change=(el,val)=>{el.value=val;el.events.change();};
  const byText=text=>nodes().find(n=>n.textContent===text);
  const date=nodes().find(n=>n.tag==="input");
  change(date,"2026-11-01");
  assert.ok(byText("Next records"));byText("Next records").onclick();assert.ok(byText("2 / 6"));
  change(select("Filter building"),"B");change(select("Activity"),"service_visit");
  assert.ok(!byText("Facility A"));assert.ok(!byText("Daily cleaning"));
  const day=nodes().find(n=>n.tag==="button" && n.attrs["aria-label"]?.endsWith("Proposals 1"));
  day.onclick();assert.equal(select("Calendar view").value,"day");
  const store=new Map();let route;
  globalThis.sessionStorage={setItem:(k,v)=>store.set(k,v)};
  globalThis.location={assign:path=>{route=path;}};
  nodes().find(n=>n.tag==="button" && n.textContent?.includes("Facility B · Lift visit")).onclick();
  const proposal=JSON.parse(store.get("osoul.pm.proposal.v1"));
  assert.equal(route,"/en/field-forms/?proposal=review#operations");
  assert.deepEqual([proposal.siteId,proposal.sourceKey,proposal.due,proposal.sourceDate,proposal.unit],["B","lift","2026-11-01","2026-10-01","months"]);
  change(select("Activity"),"service_round");
  assert.ok(!byText("Prepare a service for maintenance-plan review"));
});
