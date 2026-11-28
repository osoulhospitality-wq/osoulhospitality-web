import test from "node:test";
import assert from "node:assert/strict";

class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.attrs = {}; }
  append(...items) { this.children.push(...items); }
  add(item) { this.append(item); }
  addEventListener(name, cb) { this.events[name] = cb; }
  setAttribute(key, value) { this.attrs[key] = value; }
  replaceChildren(...items) { this.children = items; }
  child(tag) { const el = new Element(tag); this.append(el); return el; }
  createTHead() { return this.child("thead"); } createTBody() { return this.child("tbody"); }
  insertRow() { return this.child("tr"); } insertCell() { return this.child("td"); }
  flat() { return [this, ...this.children.flatMap(item => item.flat?.() || [])]; }
}
globalThis.Option = class {};
globalThis.document = {documentElement: {lang:"en"}, createElement: tag => new Element(tag)};
const {ownerReading, ownerPriceCoverage, ownerWorkforce, ownerWorkspace} = await import("../../command-center/enterprise/src/owner-workspace.js");
const row = (id,value,overrides = {}) => ({building_id:id, metric:"electricity_cost", unit:"SAR", value, period:"2025-06", source:"invoice", locator:"p.2", ...overrides});
const site = (code, detail={}) => ({id:"uuid-"+code, name:"Facility "+code, code, detail});
test("owner indicators require unique, unit-aligned, locatable period evidence, including measured zero", () => {
  const read = rows => ownerReading(rows,"electricity_cost","SAR","2025-06");
  assert.equal(read([row("a",0)]).value,0);
  for (const rows of [[row("a",20,{locator:""})], [row("a",20,{unit:"kWh"})], [row("a",1),row("a",2)], [row("a",null)], [row("a",10,{period:"2024-06"})]]) assert.equal(read(rows),null);
});
test("service pricing excludes benchmarks, estimates, and missing prices", () => {
  const fact = {status:"documented",annualCost:100.98,source:"sheet"};
  const coverage = contracts => ownerPriceCoverage(site("a",{supplierServiceRegister:{contracts}}));
  assert.deepEqual(coverage([fact,{...fact,annualCost:0},{...fact,status:"simulated"},{...fact,status:"reference"},{...fact,source:null}]),
    {listed:5, priced:2, annual:100.98});
  assert.equal(coverage([{...fact,annualCost:null}]).annual,null);
});
test("staff roles are sourced per facility and a shared checklist supplies no staffing", () => {
  const f = {label:{ar:"فنيو الصيانة",en:"Resident maintenance technicians"},value:0,source:"Survey p.4"};
  const register = {facts:[f,{...f,source:null},{...f,label:"Elevators"}]};
  assert.deepEqual(ownerWorkforce(site("a",{supplierServiceRegister:register})),[f]);
  assert.deepEqual(ownerWorkforce(site("a",{supplierServiceRegister:{...register,scopeTemplate:true}})),[]);
});
test("owner can change report month and open a building from bills without cross-facility detail", () => {
  const [a,b] = [site("A"),site("B")], opened = [];
  const client = {name:"Test customer", detail:{portfolioCode:"all"},facilities:[a,b], observations:[
    row("A",30), row("B",90), row("A",300,{period:"2025-05"}), row("OTHER",999)]};
  const open = id => opened.push(id), render = s => ownerWorkspace(client,s,id => id,open);
  const board = render(), nodes = () => board.flat(), month = nodes().find(n => n.tag === "select");
  const bills = nodes().filter(n => n.className === "client-bar");
  assert.equal(bills.length,2); bills[1].onclick(); assert.deepEqual(opened,[b.id]);
  month.value = "2025-05"; month.events.change();
  assert.ok(nodes().some(n => n.textContent?.includes("300 SAR")));
  assert.equal(nodes().filter(n => n.className === "client-bar").length,0);
  const individual = render(a).flat().map(n => n.textContent || "").join(" ");
  assert.match(individual,/Versus 2025-05 · -270 SAR/); assert.match(individual,/30 SAR/); assert.doesNotMatch(individual,/90 SAR|999|Facility B/);
});
test("explicit complete billing months are charted and missing references never validate a KPI",()=>{
  const [a,b]=[site("A"),site("B")];
  const full={range:["2025-06-01","2025-06-30"]};
  const client={name:"Example",detail:{portfolioCode:"all"},facilities:[a,b],observations:[row("A",10,full),row("B",20,full)]};
  const render=()=>ownerWorkspace(client,null,id=>id,()=>{}).flat();
  assert.equal(render().filter(n=>n.className==="client-bar").length,2);
  client.observations[1].locator=" ";
  const nodes=render();
  assert.equal(nodes.filter(n=>n.className==="client-bar").length,0);
  assert.ok(!nodes.some(n=>n.textContent?.includes("30 SAR")));
});

test("owner plot leaves absent, partial, conflicting, and unsourced months as gaps while retaining measured zero", async()=>{
  const {ownerTimeline}=await import("../../command-center/enterprise/src/owner-workspace.js");
  const data=[
    row("A",18,{period:"2025-01"}),row("A",5,{period:"2025-02",range:["2025-02-01","2025-02-12"]}),
    row("A",8,{period:"2025-04"}),row("A",7,{period:"2025-04"}),
    row("A",0,{period:"2025-05"}),row("A",29,{locator:""})
  ];
  assert.deepEqual(ownerTimeline(data,"electricity_cost","SAR","2025-06").map(p=>p.row?.value??null),[18,null,null,null,0,null]);
  assert.equal(ownerTimeline(data,"electricity_cost","SAR","2026-01")[0].month,"2025-08");
});

test("initial owner brief puts sourced actions and evidence-backed trends before register disclosures",()=>{
  const a=site("A"),client={name:"Owner",facilities:[a],detail:{portfolioCode:"all"},observations:[
    row("A",4,{metric:"guest_issues_on_hold",unit:"issue"}),row("A",0)]};
  const board=ownerWorkspace(client,a,id=>id,()=>{});
  const nodes=board.flat(), at=cls=>nodes.findIndex(n=>n.className===cls);
  assert(at("ow-followup")>=0 && at("ow-followup")<at("ow-trend") && at("ow-trend")<at("ow-ledger"));
  const bars=nodes.filter(n=>n.className==="ow-month");
  assert.equal(bars.filter(b=>b.disabled).length,5);
  assert.match(nodes.find(n=>n.className==="ow-follow-value").textContent,/4 issues/);
});
