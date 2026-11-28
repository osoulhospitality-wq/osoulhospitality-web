import test from "node:test";
import assert from "node:assert/strict";
import {costBridge,qualityOf,renderCommercial,contractEconomics} from "../../pilot/workspaces/commercial.js";
import {createDemo} from "../../pilot/workspaces/data.js";
class El {
 constructor(tag){this.tag=tag;this.nodeType=1;this.children=[];this.style={};}
 append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}
 setAttribute(k,v){this[k]=v;} all(){return [this,...this.children.flatMap(c=>c.all())];}
}
globalThis.document={createElement:t=>new El(t)};
test("bridge reconciles selected sites only, excludes incomplete and duplicate months",()=>{
 const sites=["a","b","c","d"].map(id=>({id}));
 const row=(siteId,budget,expense)=>({siteId,period:"2026-10",budget,expense});
 const h=[row("a",100,85),row("b",80,101),row("c",30,null),row("d",25,10),row("d",25,10),row("foreign",99,999)];
 const bridge=costBridge(h,"2026-10",sites);
 assert.deepEqual(bridge.steps.map(s=>s.variance),[-15,21]);assert.equal(bridge.actual,186);assert.equal(bridge.budget,180);
});
test("supplier quality excludes open or missing evidence, preserves a zero score",()=>{
 const sample={status:"completed",dueDate:"2026-11-14",completedOn:"2026-11-15",qualityScore:0,rework:false};
 const q=qualityOf([sample,{...sample,completedOn:"2026-11-14",qualityScore:null,rework:true},{...sample,status:"open",qualityScore:100}]);
 assert.equal(q.quality,0);assert.equal(q.delivery,50);assert.equal(q.rework,50);
 assert.equal(qualityOf([{...sample,rework:false,events:[{action:"return"},{action:"accept"}]}]).rework,100);
});
test("vendor drilldowns exclude other suppliers and customer agreements even on a shared facility",()=>{
 const db=createDemo(),vendorId=db.vendors[0].id,site=db.sites[0],events=[];
 const board=renderCommercial({role:"vendor",lang:"en",db,sites:[site],vendorId,open:(title,rows)=>events.push(...rows)});
 for(const n of board.all())if(n.tag==="button")n.onclick();
 const dump=JSON.stringify(events);assert.ok(events.length>0);
 for(const r of [...db.contracts,...db.jobs,...db.invoices].filter(r=>r.siteId!==site.id||r.vendorId!==vendorId))
   assert.equal(dump.includes('"'+r.id+'"'),false,r.id);
 for(const lang of ["en","ar"]){const scope=renderCommercial({role:"osoul",lang,db,sites:db.sites,open:()=>{}});assert.ok(scope.all().some(n=>n.className==="commercial-waterfall"));}
});

test("contribution uses current agreement income and direct supplier scope, with zero and incomplete coverage distinguished",()=>{
 const make=(siteId,type,annualValue,overrides={})=>({siteId,type,annualValue,startDate:"2026-01-01",endDate:"2026-12-31",status:"active",...overrides});
 const contracts=[make("a","customer",20.20),make("a","supplier",7.10),make("a","supplier",50,{endDate:"2026-02-01"}),make("b","customer",80),make("b","supplier",null),make("c","customer",0),make("c","supplier",0)];
 const result=contractEconomics(contracts,[{id:"a"},{id:"b"},{id:"c"}],"2026-11-28");
 assert.deepEqual(result.map(x=>x.contribution),[13.1,null,0]);
 assert.equal(result[0].contracts.length,2);
});

test("opening charts drill down to commercial source and supplier stage while maintaining role scope",()=>{
 const db=createDemo(),site=db.sites[0],vendor=db.vendors[0];let opened;
 const render=(role)=>renderCommercial({role,lang:"en",db,sites:[site],vendorId:vendor.id,open:(title,rows)=>{opened={title,rows};}});
 const opening=role=>render(role).children.find(el=>el.className==="fm-commercial-overview");
 const chart=opening("osoul").all().find(el=>el.className==="fm-commercial-bar");
 chart.onclick();assert.ok(opened.rows.length>0);assert.ok(opened.rows.every(r=>r.Facility===site.nameEn));
 assert.equal(opened.rows.length,db.contracts.filter(c=>c.siteId===site.id&&c.type==="customer").length);
 const vendorBars=opening("vendor").all().filter(el=>el.className==="fm-commercial-bar");
 assert.equal(vendorBars.length,4);vendorBars[0].onclick();
 assert.ok(opened.rows.length>0 && opened.rows.every(r=>db.jobs.some(j=>j.id===r.Order&&j.vendorId===vendor.id&&j.siteId===site.id&&j.status==="open")));
});
