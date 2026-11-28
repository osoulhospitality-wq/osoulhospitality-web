import {serviceScheduleView} from "./service-schedule-view.js";
import {uiText as t} from "./locale.js";
import {elem, select, table} from "./client-reports.js";
import {ownerPriceCoverage} from "./owner-workspace.js";

const number=new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:2});
const unknown=()=>t("غير موثّق","Unverified");
const activeLabels={active:["سارٍ","Active"],review:["قيد المراجعة","In review"],draft:["مسودة","Draft"],expired:["منتهٍ","Expired"],terminated:["منهى","Terminated"]};
const visibleClients=clients=>clients.filter(c=>c.detail?.simulation!==true && c.detail?.classification!=="internal_demo");

export function scopedAgreements(client,signed) {
  const documents=(signed||[]).filter(a=>a.client_id===client.id);
  const umbrella=client.contract;
  const attestation=documents.find(a=>a.is_umbrella);
  const rows=[];
  if(umbrella?.id){
    rows.push({...umbrella,...attestation,id:umbrella.id,is_umbrella:true,
      annual_value:attestation?.annual_value??umbrella.annual_value,
      currency:attestation?.currency??umbrella.currency});
  }else if(attestation)rows.push(attestation);
  rows.push(...documents.filter(a=>!a.is_umbrella));
  return rows;
}

export function linkedSignedCount(agreements,siteId) {
  const linked=agreements.filter(a=>a.signed_on && a.facility_ids?.includes(siteId));
  return linked.length?new Set(linked.map(a=>a.id)).size:null;
}

export function agreementSummary(clients,signed=[]) {
  const real=visibleClients(clients),agreements=new Map(),buildings=new Set(),amounts=new Map();
  for (const client of real) {
    for(const record of scopedAgreements(client,signed)) agreements.set(record.id,record);
    for (const site of client.facilities||[]) if(site.id) buildings.add(site.id);
  }
  let valued=0,active=0,missingCurrency=0;
  for(const agreement of agreements.values()){
    if(agreement.status==="active") active++;
    if(!Number.isFinite(agreement.annual_value))continue;
    const currency=agreement.currency;
    if(!currency){missingCurrency++;continue;}
    valued++;
    amounts.set(currency,(amounts.get(currency)||0)+Math.round(agreement.annual_value*100));
  }
  for(const [currency,cents] of amounts) amounts.set(currency,cents/100);
  return {clients:real.length,agreements:agreements.size,active,buildings:buildings.size,valued,missingCurrency,amounts};
}

export function serviceSummary(site) {
  const rows=site.detail?.supplierServiceRegister?.contracts;
  if(!Array.isArray(rows))return null;
  const documented=rows.filter(row=>row.status==="documented" && row.source);
  const coverage=ownerPriceCoverage(site);
  const classified=site.detail.supplierServiceRegister.scopeTemplate ? [] : rows.filter(row=>row.serviceMode && row.status!=="simulated");
  return {documented:documented.length,priced:coverage?.priced??0,
    contracted:classified.length?classified.filter(row=>row.serviceMode==="Contracted").length:null,
    value:coverage?.annual??null};
}

export function buildingCostSeries(clients) {
  return visibleClients(clients).flatMap(client=>(client.facilities||[]).map(site=>({
    site,client,cost:serviceSummary(site)
  }))).sort((a,b)=>(b.cost?.value??-1)-(a.cost?.value??-1));
}

function portfolioOpening(clients,signed){
  const hero=elem("section",null,"fm-commercial-overview");
  const lead=elem("div",null,"fm-commercial-lead"),plot=elem("div",null,"fm-commercial-plot");
  const expanded=elem("section",null,"fm-commercial-expanded");
  expanded.hidden=true;expanded.tabIndex=-1;
  const open=(title,cols,rows)=>{
    expanded.replaceChildren(elem("h4",title),table(cols,rows));
    expanded.hidden=false;expanded.focus();
  };
  const totals=agreementSummary(clients,signed), documented=buildingCostSeries(clients);
  const currencies=[...totals.amounts].map(([unit,v])=>number.format(v)+" "+unit);
  lead.append(elem("h3",t("قيمة اتفاقيات العملاء السنوية","Annual customer agreement value")),
    elem("strong",currencies.join(" · ")||unknown()),
    elem("small",t("اتفاقيات ذات قيمة وعملة مسجلتين","Agreements with a recorded amount and currency")+" · "+number.format(totals.valued)+" / "+number.format(totals.agreements)));
  const unpriced=clients.flatMap(c=>scopedAgreements(c,signed).filter(a=>!Number.isFinite(a.annual_value)||!a.currency).map(a=>[c.name,a.name,!Number.isFinite(a.annual_value)?t("قيمة سنوية مفقودة","Annual value missing"):t("عملة غير موثقة","Currency unverified")]));
  if(unpriced.length){
    const title=t("استكمال توثيق قيم الاتفاقيات","Review missing agreement values");
    const action=elem("button",title+" · "+number.format(unpriced.length));action.type="button";
    action.onclick=()=>open(title,[t("العميل","Client"),t("الاتفاقية","Agreement"),t("المطلوب","Required")],unpriced);
    lead.append(action);
  }
  const priced=doc=>doc.cost?.value!=null;
  const known=documented.filter(priced),max=Math.max(1,...known.map(x=>x.cost.value));
  plot.append(elem("h4",t("تكلفة خدمات الموردين السنوية حسب المبنى","Annual supplier service cost by building")),
    elem("p",t("المباني ذات بنود مسعّرة موثقة","Buildings with sourced prices")+" · "+number.format(known.length)+" / "+number.format(documented.length)));
  if(!known.length)plot.append(elem("p",t("لا تتوافر تكاليف موثقة للرسم في النطاق المحدد.","No sourced costs are available to chart in this scope.")));
  const text=v=>typeof v==="string"?v:v && t(v.ar,v.en);
  for(const {site,cost} of known.slice(0,5)){
    const row=elem("button",null,"fm-commercial-bar");row.type="button";
    const bar=elem("progress");bar.max=max;bar.value=cost.value;bar.setAttribute("aria-hidden","true");
    const label=site.name;
    row.append(elem("span",label),elem("b",number.format(cost.value)+" "+t("ر.س","SAR")),bar);
    row.onclick=()=>{
      const records=site.detail.supplierServiceRegister.contracts.filter(r=>r.status==="documented"&&r.source&&Number.isFinite(r.annualCost)&&r.annualCost>=0);
      open(label,[t("الخدمة","Service"),t("التكلفة السنوية (ر.س)","Annual cost (SAR)"),t("المصدر","Source")],
        records.map(r=>[text(r.name),number.format(r.annualCost),text(r.source)]));
    };
    plot.append(row);
  }
  hero.append(lead,plot);
  return [hero,expanded];
}

function commercialView(rows,signed) {
  const box=elem("section"),content=elem("div"),real=visibleClients(rows);
  const [filter,picker]=select(t("نطاق عقود العملاء","Client agreement scope"),[
    ["",t("جميع العملاء","All clients")],...real.map(c=>[c.id,c.name])
  ],draw);
  const num=value=>Number.isFinite(value)?number.format(value):unknown();
  function draw(){
    const clients=picker.value?real.filter(c=>c.id===picker.value):real;
    const totals=agreementSummary(clients,signed),cards=elem("div",null,"fm-metrics");
    content.replaceChildren(...portfolioOpening(clients,signed),cards);
    if(signed===null)content.append(elem("p",t("تعذرت قراءة ملحق العقود الموقعة. الأعداد تشمل اتفاقيات المظلة الظاهرة فقط.","Signed register unavailable. Counts cover visible umbrella agreements only.")));
    const card=(title,value,note)=>{
      const item=elem("div",null,"fm-metric");
      item.append(elem("span",title),elem("strong",value),elem("small",note));cards.append(item);
    };
    card(t("اتفاقيات العملاء المسجلة","Registered client agreements"),num(totals.agreements),
      num(totals.active)+" "+t("سارية بحسب السجل","active in register"));
    card(t("المباني المرتبطة","Linked buildings"),num(totals.buildings),num(totals.clients)+" "+t("عملاء ظاهرين","visible clients"));
    const coverageNote=num(totals.valued)+" / "+num(totals.agreements)+" "+t("اتفاقيات داخلة في المجموع","agreements included in the subtotal");
    const currencyNote=totals.missingCurrency?" · "+num(totals.missingCurrency)+" "+t("بقيمة دون عملة موثقة","with amounts lacking a recorded currency"):"";
    card(t("اتفاقيات تحتاج إلى استكمال التسعير","Agreements needing price verification"),num(totals.agreements-totals.valued),coverageNote+currencyNote);
    if(!clients.length){content.append(elem("p",t("لا تظهر اتفاقيات عملاء فعلية ضمن صلاحياتك.","No client agreements are visible in your authorized non-demo scope.")));return;}
    content.append(table([t("العميل","Client"),t("اتفاقية أصول","Osoul agreement"),t("النوع","Type"),t("الحالة","Status"),
      t("تاريخ التوقيع","Signed on"),t("القيمة السنوية","Annual value"),t("المباني المرتبطة بالعقد","Buildings linked to agreement")],
      clients.flatMap(c=>scopedAgreements(c,signed).map(a=>{
        const status=activeLabels[a.status];
        return [c.name,a.name,a.is_umbrella?t("مظلة العميل","Client umbrella"):t("عقد إضافي","Additional agreement"),
          status?t(...status):unknown(),a.signed_on||unknown(),Number.isFinite(a.annual_value)?num(a.annual_value)+" "+(a.currency||t("عملة غير مسجلة","currency unrecorded")):unknown(),
          a.facility_ids?.length?num(a.facility_ids.length):unknown()];
      }))));
    const siteRows=clients.flatMap(c=>(c.facilities||[]).map(site=>{
      const s=serviceSummary(site);
      return [c.name,site.name,num(linkedSignedCount(scopedAgreements(c,signed),site.id)),num(s?.contracted),num(s?.documented),num(s?.priced),num(s?.value),site.detail?.supplierServiceRegister?.surveyDate||unknown()];
    }));
    if(siteRows.length){
      content.append(elem("h4",t("بنود الخدمة لكل مبنى","Service scope by building")),table([
        t("العميل","Client"),t("المبنى","Building"),t("عقود موقعة مرتبطة بالمبنى","Signed agreements linked to building"),t("بنود مصنّفة تعاقدية","Contracted service lines"),t("بنود موثقة","Documented lines"),
        t("منها مسعّرة","Of which priced"),t("تكلفتها السنوية الموثقة (ر.س)","Documented annual service cost (SAR)"),t("تاريخ الكشف","Survey date")
      ],siteRows),elem("p",t("تُحتسب اتفاقية العميل مرة واحدة عبر المباني المرتبطة بها. يوضح الكشف بنود الخدمة وتكلفتها الموثقة. عدد العقود الموقعة يعكس المستندات المرتبطة صراحةً بالمبنى. اكتمال تسجيل جميع العقود غير مؤكد.","A client agreement is counted once across its buildings. Service costs come from documented checklist lines. Signed counts cover documents explicitly linked to each building. Register completeness is unverified.")));
    }
    content.append(serviceScheduleView(clients.flatMap(c=>c.facilities||[])));
  }
  box.append(elem("h3",t("عقود أصول وتغطية المباني","Osoul agreements and building coverage")),filter,content);
  draw();return box;
}

function scheduleView(result,title,headings,map) {
  const box=elem("section");
  box.append(elem("h4",title));
  if(result.status!=="fulfilled" || result.value?.error || !Array.isArray(result.value?.data)){
    box.append(elem("p",t("تعذّرت قراءة السجل.","Register unavailable.")));return box;
  }
  const rows=result.value.data;
  if(rows.length)box.append(table(headings,rows.map(map)));
  else box.append(elem("p",t("لا توجد سجلات ظاهرة في هذا النطاق.","No records visible in this scope.")));
  return box;
}

export async function showManagementRegisters(root,db,org,signal,role) {
  const read=(name,columns)=>db.from(name).select(columns).eq("organization_id",org);
  const [clients,signed,supplierCount,plans,visits]=await Promise.allSettled([
    role==="owner" && db.rpc("fm_client_portfolio",{p_organization:org}).abortSignal(signal),
    role==="owner" && db.rpc("fm_signed_client_agreements",{p_organization:org}).abortSignal(signal),
    db.from("contracts").select("id",{head:true,count:"exact"}).eq("organization_id",org).eq("status","active").not("supplier_id","is",null).abortSignal(signal),
    read("facility_pm_plans","id,task,next_due_on,facility_assets!inner(facilities(name))").is("paused_at",null).not("verified_at","is",null)
      .order("next_due_on").order("id").limit(10).abortSignal(signal),
    read("facility_visits","id,created_at,facility_work_orders!inner(summary,facility_assets!inner(facilities(name)))")
      .order("created_at",{ascending:false}).order("id").limit(10).abortSignal(signal)
  ]);
  if(signal.aborted)return;
  const supplier=supplierCount.value;
  const dates=new Intl.DateTimeFormat(document.documentElement.lang,{timeZone:"Asia/Riyadh",calendar:"gregory",dateStyle:"medium"});
  root.replaceChildren(role!=="owner" ? elem("p",t("عرض اتفاقيات العملاء يتطلب صلاحية مالك المؤسسة.","Client agreements require organization owner access.")) : clients.value && !clients.value.error && Array.isArray(clients.value.data)?commercialView(clients.value.data,signed.value && !signed.value.error && Array.isArray(signed.value.data)?signed.value.data:null):
    elem("p",t("تعذّرت قراءة سجل اتفاقيات العملاء.","Client agreement register unavailable.")),
    elem("p",t("عقود الموردين السارية الظاهرة في سجل العقود المستقل","Active supplier contracts visible in the separate contract register")
      +" · "+(supplier && !supplier.error && Number.isSafeInteger(supplier.count)?number.format(supplier.count):unknown())),
    scheduleView(plans,t("أقرب عشرة استحقاقات للخطط الوقائية المعتمدة","First ten due dates for verified preventive plans"),
      [t("الاستحقاق","Due date"),t("المبنى","Building"),t("عمل الصيانة","Maintenance task")],r=>[r.next_due_on,r.facility_assets?.facilities?.name,r.task]),
    scheduleView(visits,t("آخر عشر زيارات مسجلة","Latest ten recorded visits"),
      [t("تاريخ التسجيل","Recorded date"),t("المبنى","Building"),t("أمر العمل","Work order")],
      r=>[dates.format(new Date(r.created_at)),r.facility_work_orders?.facility_assets?.facilities?.name,r.facility_work_orders?.summary]));
}
