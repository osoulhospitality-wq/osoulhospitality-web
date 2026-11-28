import {loadDemo,scopeDemo} from "./data.js";
import {renderCommercial} from "./commercial.js";
import {renderOperations} from "./operations.js";
import {conditionPanel} from "./condition.js";
import {demoCalendar} from "./calendar.js";
import {renderOwners} from "./owners.js";

const lang=document.documentElement.lang;
const tr=(ar,en)=>lang==="ar"?ar:en;
const q=id=>document.getElementById(id);
const el=(tag,label)=>{const node=document.createElement(tag);if(label!=null)node.textContent=label;return node;};
const roles={
  owner:tr("مالك المنشأة","Facility owner"),portfolio:tr("محفظة المالك","Owner portfolio"),
  technician:tr("الفني الميداني","Field technician"),vendor:tr("مقدم الخدمة","Service provider"),
  osoul:tr("إدارة أصول","Osoul management"),developer:tr("مدير النظام","System administrator")
};
const num=new Intl.NumberFormat(lang);
const params=()=>new URL(location.href).searchParams;
const label=row=>(lang==="en"?row.nameEn:row.name)||row.name||row.id;
const dialog=q("detail");
let database,role,report=[],matches=[],generation=0;
function display(value){
  if(value==null)return "—";
  if(typeof value==="object")return value[lang]??JSON.stringify(value);
  return String(value);
}
function drawReport(){
  const search=q("query").value.trim().toLocaleLowerCase();
  matches=report.filter(row=>Object.values(row).some(val=>display(val).toLocaleLowerCase().includes(search)));
  q("matches").textContent=tr("عدد السجلات","Records")+" · "+num.format(matches.length);
  const target=q("records");target.replaceChildren();
  if(!matches.length)return;
  const columns=[...new Set(matches.flatMap(row=>Object.keys(row)))];
  const table=el("table"),head=table.createTHead().insertRow();
  for(const key of columns){const th=el("th",key);th.scope="col";head.append(th);}
  const body=table.createTBody();
  for(const row of matches){const line=body.insertRow();for(const key of columns)line.insertCell().textContent=display(row[key]);}
  target.append(table);
}
function openReport(title,rows){
  report=Array.isArray(rows)?rows:[];
  q("detail-heading").textContent=title;q("query").value="";drawReport();
  if(!dialog.open)dialog.showModal();
}
q("close").onclick=()=>dialog.close();
q("query").oninput=drawReport;
q("print").onclick=()=>window.print();
q("export").onclick=()=>{
  const keys=[...new Set(matches.flatMap(Object.keys))];
  const quote=value=>{let s=display(value);if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  const lines=[keys,...matches.map(r=>keys.map(k=>r[k]))];
  const url=URL.createObjectURL(new Blob(["\uFEFF"+lines.map(line=>line.map(quote).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
  const a=el("a");a.href=url;a.download="Osoul-pilot-"+role+"-"+database.asOf+".csv";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
function navigate(changes,replace=false){
  const url=new URL(location.href);
  for(const [key,val] of Object.entries(changes))if(val)url.searchParams.set(key,val);else url.searchParams.delete(key);
  history[replace?"replaceState":"pushState"](null,"",url);render();
}
function selectControl(key,title,rows,all,selected){
  const wrapper=el("label",title),select=el("select");
  if(all)select.add(new Option(all,""));
  for(const row of rows)select.add(new Option(label(row),row.id));
  select.value=selected;select.onchange=()=>navigate({[key]:select.value});wrapper.append(select);q("filters").append(wrapper);
}
function render(){
  if(!database)return;
  const args=params();role=Object.hasOwn(roles,args.get("role"))?args.get("role"):"owner";
  document.body.dataset.role=role;
  q("heading").textContent=roles[role];document.title=roles[role]+" | "+tr("أصول الضيافة","Osoul Hospitality");
  const other=new URL(q("language").href);other.search=new URL(location.href).search;q("language").href=other.href;
  q("filters").replaceChildren();q("roles").replaceChildren();
  for(const [key,name] of Object.entries(roles)){
    const button=el("button",name);button.type="button";button.dataset.role=key;if(key===role)button.setAttribute("aria-current","page");
    button.onclick=()=>{navigate({role:key,site:null,client:null,vendor:null});q("workspace").focus({preventScroll:true});};q("roles").append(button);
  }
  const first=(items,key)=>items.find(x=>x.id===args.get(key))||items[0];
  const scope={role};
  if(role==="owner"||role==="portfolio"){
    const client=first(database.clients,"client");scope.clientId=client.id;
    selectControl("client",tr("العميل التجريبي","Demo client"),database.clients,null,client.id);
  }
  if(role==="vendor"){
    scope.vendorId=first(database.vendors,"vendor").id;
    selectControl("vendor",tr("المورد التجريبي","Demo supplier"),database.vendors,null,scope.vendorId);
  }
  if(role==="technician"){
    scope.employeeId=database.employees.find(e=>database.jobs.some(j=>j.employeeId===e.id))?.id;
    if(!scope.employeeId)throw Error("Missing technician assignment");
  }
  let scoped=scopeDemo(database,scope);
  const sites=scoped.sites;
  const selected=sites.find(s=>s.id===args.get("site"))?.id||(role==="owner"?sites[0]?.id:"");
  if(sites.length && role!=="developer"){
    selectControl("site",tr("المنشأة","Facility"),sites,role==="owner"?null:tr("كل المنشآت المسندة","All assigned sites"),selected);
    if(selected){scope.siteId=selected;scoped=scopeDemo(database,scope);}
  }
  q("scope").textContent=tr("تاريخ بيانات العرض","Pilot reporting date")+" · "+database.asOf+
    (database.meta.storage==="memory" ? " · "+tr("حفظ مؤقت لهذه الجلسة","Session-only storage") : "");
  const ctx={role,lang,db:scoped,sites:scoped.sites,vendorId:scope.vendorId,employeeId:scope.employeeId,open:openReport,refresh:reload};
  const renderer=role==="portfolio"||role==="owner"?renderOwners:role==="vendor"||role==="osoul"?renderCommercial:renderOperations;
  q("view").replaceChildren(renderer(ctx));
  if(["owner","portfolio","osoul","vendor"].includes(role))q("view").append(demoCalendar(ctx),conditionPanel(ctx));
  q("status").textContent="";
}
async function reload(){
  const seq=++generation;
  try{const data=await loadDemo();if(seq!==generation)return;database=data;render();}
  catch(e){q("view").replaceChildren();q("status").textContent=tr("تعذّر فتح مساحة العرض. اسمح بالتخزين المحلي ثم أعد المحاولة.","Unable to open the pilot. Allow local storage and retry.");const retry=el("button",tr("إعادة المحاولة","Retry"));retry.onclick=reload;q("status").append(" ",retry);console.error(e);}
}
const classicBookmark=/^#(?:ar|en|(?:en-)?(?:operations|sales|maintenance|risk))(?:\/[a-z0-9-]+)?$/i;
if (location.pathname === "/pilot/" && classicBookmark.test(location.hash)){
  location.replace("/pilot/classic/"+location.search+location.hash);
}else{
  window.addEventListener("popstate",render);
  reload();
}
