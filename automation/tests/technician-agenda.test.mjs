import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const script = readFileSync(new URL("../../field-forms/shift-desk.js", import.meta.url), "utf8");
function render(lang, operator = false, override = {}, elements = {}) {
  class Element {
    children = [];
    dataset = {};
    attrs = {};
    style = {setProperty() {}};
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    setAttribute(name, value) { this.attrs[name] = value; }
  }
  const window = {};
  const document = {
    documentElement: {lang}, createElement: () => new Element(),
    getElementById: id => elements[id] || ({selectedOptions: [{textContent: "Site A"}], value: "site-a"})
  };
  vm.runInNewContext(script, {window, document, location: {hash: operator ? "#decisions" : ""}});
  const opened = [];
  const order = {asset_id:"a",summary:"Check pump",due_on:"2026-11-28",status:"open"};
  const board = {today:"2026-11-28", assets:[{id:"a",asset_code:"P1",name:"Pump"}],
    orders:[...Array.from({length:6},() => ({...order})), {...order,asset_id:"other"},
      {...order,status:"closed"}, {...order,due_on:"2026-11-27"}],
    plans:[{asset_id:"a",task:"Monthly service",next_due_on:"2026-12-01"},
      {asset_id:"a",task:"Paused",paused:true,next_due_on:"2026-12-01"}],can_manage:operator,...override};
  return {view:window.OsoulShiftDesk.overview(board,id => opened.push(id),false),opened};
}
for (const lang of ["en","ar"]) {
  test(lang + " technician agenda filters scoped work, opens records and paginates", () => {
    const {view,opened} = render(lang);
    const agenda = view.children.find(el => el.className === "field-agenda");
    const [heading, filters, list, notice, more] = agenda.children;
    assert.equal(heading.textContent, lang === "en" ? "Field schedule" : "جدول العمل الميداني");
    assert.equal(filters.children[0].attrs["aria-pressed"],"true");
    assert.equal(list.children.length,5);
    list.children[0].children[1].onclick();
    assert.deepEqual(opened,["a"]);
    more.onclick();
    assert.equal(list.children.length,6);
    assert.equal(more.hidden,true);
    filters.children[2].onclick();
    assert.equal(list.children.length,1);
    assert.equal(list.children[0].children[0].children[1].textContent,"Monthly service");
    assert.match(list.children[0].children[0].children[2].textContent,/Site A · Pump · P1/);
    filters.children[3].onclick();
    assert.equal(list.children.length,0);
    assert.equal(notice.attrs.role,"status");
  });
}
test("operator retains its decisions layout", () => {
  assert.equal(render("en",true).view.children.some(el => el.className === "field-agenda"),false);
});

test("invalid dates remain unclassified while leap-day dates use the Riyadh record date", () => {
  const base = {asset_id:"a",status:"assigned"};
  const board = {today:"2028-02-29", plans:[], orders:[
    {...base,summary:"Bad day",due_on:"2028-02-30"},
    {...base,summary:"Leap day",due_on:"2028-02-29"}
  ]};
  const {view} = render("en",false,board);
  const agenda = view.children.find(el => el.className === "field-agenda");
  const [,filters,rows] = agenda.children;
  assert.equal(rows.children[0].children[0].children[1].textContent,"Leap day");
  filters.children[3].onclick();
  assert.equal(rows.children[0].children[0].children[1].textContent,"Bad day");
  assert.doesNotMatch(rows.children[0].children[0].children[0].textContent,/2028-02-30/);
  const grid = view.children.find(el => el.className === "field-chart-grid");
  const legend = grid.children[0].children[1].children[1];
  const assigned = legend.children.find(el => el.children[0].textContent === "Assigned");
  assert.equal(assigned.children[1].textContent,"2");
});
test("jumping to the scanner preserves the native tab stop", () => {
  let focused = false;
  const summary = {tagName:"SUMMARY",tabIndex:0,focus(){ focused = true; },scrollIntoView(){}};
  const scanner = {tagName:"DETAILS",open:true,closest(){return null;},querySelector(){return summary;}};
  const {view} = render("en",false,{},{"asset-scan":scanner});
  const nav = view.children.find(el => el.className === "field-launch");
  nav.children.find(el => el.textContent === "Scan asset code").onclick();
  assert.equal(focused,true);
  assert.equal(summary.tabIndex,0);
});

test("priority dispatch opens the oldest scoped active asset and never appears in operator mode",()=>{
  const board={orders:[
    {id:"order-a",asset_id:"a",summary:"Oldest due",due_on:"2026-11-01",status:"open"},
    {id:"order-b",asset_id:"a",summary:"Already closed",due_on:"2026-09-01",status:"closed"},
    {id:"order-c",asset_id:"unassigned",summary:"Other building",due_on:"2026-08-01",status:"open"}
  ]};
  const {view,opened}=render("en",false,board);
  const card=view.children[0].children.find(el=>el.className==="field-dispatch");
  assert.equal(card.children[1].textContent,"Oldest due");
  assert.equal(card.dataset.period,"late");card.children.at(-1).onclick();assert.deepEqual(opened,["a"]);
  assert.ok(!render("en",true,board).view.children[0].children.some(el=>el.className==="field-dispatch"));
});
