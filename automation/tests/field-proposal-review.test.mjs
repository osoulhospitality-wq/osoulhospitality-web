import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const script=readFileSync(new URL("../../field-forms/proposal-review.js",import.meta.url),"utf8");
const site="10000000-0000-4000-8000-000000000001";
const asset={id:"asset-a",asset_code:"P-1"};
function setup(change={}) {
  const proposal={siteId:site,task:"Pump service",sourceKey:"pump-maintenance",count:2,unit:"months",sourceLabel:"QA checklist",sourceDate:"2026-10-20",
    createdAt:Date.now(),due:"2026-12-01",...change};
  const store=new Map([["osoul.pm.proposal.v1",JSON.stringify(proposal)]]);
  function el(){return {children:[],isConnected:true,dataset:{},setAttribute(){},focus(){},
    append(...nodes){this.children.push(...nodes);},prepend(...nodes){this.children.unshift(...nodes);}};}
  let href="https://example.test/field-forms/?proposal=review#operations";
  const window={},picker={value:site};
  vm.runInNewContext(script,{window,document:{documentElement:{lang:"en"},getElementById:()=>picker,createElement:el,createTextNode:text=>text},
    location:{get href(){return href;}},history:{replaceState(a,b,v){href=v.href;}},
    crypto:webcrypto,URL,TextEncoder,sessionStorage:{getItem:key=>store.get(key)||null,removeItem:key=>store.delete(key)}});
  function mount(board={can_manage:true,assets:[asset],plans:[],today:"2026-11-28"},currentSite=site){
    const form=el(),fields={task:el(),count:el(),unit:el(),first:el(),source:el(),sourceDate:el()};
    const review=window.OsoulPlanReview.attach(form,board,currentSite,asset,fields);
    return {form,fields,review,apply:form.children[0]?.children[1],status:form.children[0]?.children[0]};
  }
  return {mount,store,picker,api:window.OsoulPlanReview};
}
test("field proposal requires unexpired valid draft, manager, exact site and visible asset",()=>{
  assert.equal(setup({createdAt:Date.now()-3600000}).mount().review,null);
  assert.equal(setup({due:"2026-02-30"}).mount().review,null);
  assert.equal(setup().mount({can_manage:false,assets:[asset],plans:[]}).review,null);
  assert.equal(setup().mount({can_manage:true,assets:[],plans:[]}).review,null);
  assert.equal(setup().mount(undefined,"another").review,null);
});
test("explicit asset confirmation populates the editable form, preserves stable id and consumes only upon success",async()=>{
  const {mount,store,picker}=setup();
  const view=mount();
  assert.equal(view.review.id,undefined);
  await view.apply.onclick();
  assert.equal(view.fields.first.value,"2026-12-01");assert.equal(view.fields.count.value,2);
  assert.equal(view.fields.sourceDate.value,"2026-10-20");
  assert.equal(view.fields.source.value,"QA checklist");
  assert.throws(()=>view.review.check(),/Confirm the plan details/);
  view.form.children[0].children[2].children[0].checked=true;
  const id=view.review.id;
  assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab]/);
  const retry=setup({task:"صيانة المضخة",due:"2027-02-01"}).mount();
  await retry.apply.onclick();assert.equal(retry.review.id,id);
  picker.value="other";assert.throws(()=>view.review.check());picker.value=site;view.review.check();
  assert.equal(store.size,1);view.review.complete();assert.equal(store.size,0);
});
test("existing identical cadence or stable id blocks preparing a duplicate plan",async()=>{
  const ctx=setup();
  const id=await ctx.api.planId(site,asset.id,"pump-maintenance");
  for(const plan of [{id,asset_id:asset.id},{asset_id:asset.id,task:"Pump service",period_count:2,period_unit:"months"}]){
    const v=ctx.mount({can_manage:true,assets:[asset],plans:[plan]});await v.apply.onclick();
    assert.equal(v.review.id,undefined);assert.match(v.status.textContent,/matching plan exists/);
  }
});

test("future or malformed source dates require operator input",async()=>{
  for (const sourceDate of ["2026-02-31","2026-11-29"]) {
    const v=setup({sourceDate}).mount();await v.apply.onclick();
    assert.equal(v.fields.sourceDate.value,undefined);
  }
});
