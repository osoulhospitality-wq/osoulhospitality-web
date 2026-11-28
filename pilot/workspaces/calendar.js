// Use the production recurrence engine with the pilot's contract register.
import {planningSchedule} from "../../command-center/enterprise/src/service-schedule.js";

const iso=d=>d.toISOString().slice(0,10);
const monthStart=value=>new Date(value.slice(0,7)+"-01T00:00:00Z");
function monthLimits(value){
  const first=monthStart(value), last=new Date(first);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  return [iso(first),iso(last)];
}
export function contractVisits(db,start,end){
  const contracts=db.contracts.filter(c=>c.type==="supplier" && c.status==="active" && c.startDate<=end && c.endDate>=start);
  const byId=new Map(contracts.map(c=>[c.id,c]));
  const vendors=new Map(db.vendors.map(v=>[v.id,v]));
  const sites=db.sites.map(s=>({
    id:s.id,name:s.name,
    detail:{supplierServiceRegister:{contracts:contracts.filter(c=>c.siteId===s.id).map(c=>({
      id:c.id,name:{ar:c.name,en:c.nameEn},status:"documented",serviceMode:"Contracted",
      vendor:vendors.get(c.vendorId)?.id,source:c.id,serviceFrequency:c.frequency,approvedVisitOn:c.startDate
    }))}}
  }));
  return planningSchedule(sites,start,end).visits.filter(v=>v.date<=byId.get(v.rowId).endDate);
}
export function demoCalendar(ctx){
  const {db,lang}=ctx,t=(ar,en)=>lang==="ar"?ar:en;
  const E=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
  const B=(txt,fn)=>{const btn=E("button",txt);btn.type="button";btn.onclick=fn;return btn;};
  const section=E("details");section.className="demo-calendar panel";
  section.append(E("summary",t("تقويم العقود والزيارات التلقائي","Automatic contract visit calendar")));
  let focus=db.asOf;
  const controls=E("div"),grid=E("div"),caption=E("p"),stamp=E("strong");
  controls.className="filters";grid.className="demo-calendar-grid";caption.setAttribute("role","status");
  const change=by=>{const d=monthStart(focus);d.setUTCMonth(d.getUTCMonth()+by);focus=iso(d);draw();};
  controls.append(B(t("الشهر السابق","Previous month"),()=>change(-1)),stamp,B(t("الشهر التالي","Next month"),()=>change(1)),B(t("شهر التقرير","Reporting month"),()=>{focus=db.asOf;draw();}));
  section.append(controls,caption,grid);
  const name=r=>r?(lang==="en"?r.nameEn:r.name):"—";
  const fmt=new Intl.DateTimeFormat(lang,{month:"long",year:"numeric",timeZone:"UTC",calendar:"gregory"});
  const weekday=new Intl.DateTimeFormat(lang,{weekday:"short",timeZone:"UTC"});
  function draw(){
    grid.replaceChildren();
    const [start,end]=monthLimits(focus),visits=contractVisits(db,start,end),group=new Map();
    for(const visit of visits){if(!group.has(visit.date))group.set(visit.date,[]);group.get(visit.date).push(visit);}
    stamp.textContent=fmt.format(monthStart(focus));
    caption.textContent=t("استحقاقات محسوبة من دورية العقود التجريبية خلال الشهر","Due visits calculated from the pilot contracts this month")+" · "+visits.length;
    for(let day=1;day<=7;day++)grid.append(E("small",weekday.format(new Date(Date.UTC(2026,10,day)))));
    for(let i=0;i<monthStart(focus).getUTCDay();i++)grid.append(E("span"));
    for(let n=1;n<=Number(end.slice(-2));n++){
      const date=start.slice(0,8)+String(n).padStart(2,"0"),items=group.get(date)||[];
      const detail=()=>items.map(v=>({
        [t("التاريخ","Date")]:date,[t("المبنى","Facility")]:name(db.sites.find(s=>s.id===v.siteId)),
        [t("الخدمة","Service")]:v.service[lang],[t("المورد","Provider")]:name(db.vendors.find(s=>s.id===v.vendor)),
        [t("مرجع العقد","Agreement")]:v.source,[t("النوع","Activity")]:v.activityType==="service_round"?t("جولة خدمة","Service round"):t("زيارة دورية","Periodic visit")
      }));
      const cell=items.length?B(String(n),()=>ctx.open(t("استحقاقات العقود","Contract schedule")+" · "+date,detail())):E("span",n);
      if(items.length){cell.append(E("small",items.length));cell.setAttribute("aria-label",date+" · "+items.length+" "+t("استحقاقات","due visits"));}
      grid.append(cell);
    }
  }
  draw();return section;
}
