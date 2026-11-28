import {uiText as t} from "./locale.js";
import {elem, select, table} from "./client-reports.js";
import {planningSchedule} from "./service-schedule.js";

const dayMs=86400000, pageSize=12;
const iso=d=>d.toISOString().slice(0,10);
const dateAt=value=>new Date(value+"T00:00:00Z");
const shift=(date,days)=>iso(new Date(dateAt(date).getTime()+days*dayMs));
const locale=document.documentElement.lang;
const dayLabel=new Intl.DateTimeFormat(locale,{calendar:"gregory",timeZone:"UTC",dateStyle:"medium"});
const weekLabel=new Intl.DateTimeFormat(locale,{weekday:"short",timeZone:"UTC"});
const dateLabel=date=>dayLabel.format(dateAt(date));
const local=value=>typeof value==="string"?value:value && t(value.ar,value.en);
const button=(label,handler)=>{
  const b=elem("button",label);b.type="button";b.onclick=handler;return b;
};
const unavailable=()=>t("غير موثق","Unverified");
const cadenceUnits={
  day:["يوم","day"],week:["أسبوع","week"],month:["شهر","month"],year:["سنة","year"]
};
const gapLabels={
  unverified_template_cadence:["دورية القالب غير مؤكدة لهذا المبنى","Template frequency unverified for this building"],
  on_demand_with_periodic_cadence:["تعارض بين الطلب والدورية","On-demand scope conflicts with periodic frequency"],
  missing_anchor:["تاريخ كشف المبنى غير موثق","Building survey date unverified"],
  unsupported_cadence:["دورية تحتاج إلى تحديد","Frequency needs clarification"],
  missing_evidence:["مصدر غير مكتمل","Source incomplete"],
  missing_identifier:["مرجع البند غير مكتمل","Service identifier missing"],
  conflicting_rows:["بيانات متعارضة للبند","Conflicting service entries"]
};

export function calendarRange(date,mode){
  const d=dateAt(date),year=d.getUTCFullYear(),month=d.getUTCMonth();
  if(mode==="month") return [iso(new Date(Date.UTC(year,month,1))),iso(new Date(Date.UTC(year,month+1,0)))];
  if(mode==="week"){
    const first=shift(date,-d.getUTCDay());
    return [first,shift(first,6)];
  }
  return [date,date];
}
function advance(date,mode,direction){
  if(mode!=="month")return shift(date,direction*(mode==="week"?7:1));
  const d=dateAt(date);
  return iso(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+direction,1)));
}
function todayRiyadh(){
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Riyadh",calendar:"gregory",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const map=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return [map.year,map.month,map.day].join("-");
}
export function serviceScheduleView(sites){
  const root=elem("section",null,"proposed-schedule insight-desk");
  root.append(elem("h4",t("تقويم الزيارات والجولات المقترحة","Proposed visits and service rounds")),
    elem("p",t("تستخدم الجدولة موعد الزيارة المعتمد عند توفره. وإلا فتوزّع البدايات المقترحة بعد تاريخ كشف المبنى بحسب الدورية. راجع العقد والمورّد قبل اعتماد الموعد.","Scheduling uses an approved visit date when available. Otherwise proposed starts are spread after the building survey according to frequency. Confirm dates against the contract and provider before approval.")));
  let mode="month",date=todayRiyadh(),page=0,visits=[],gaps=[],activity="",siteId="";
  const sitesById=new Map(sites.filter(s=>s.id).map(s=>[s.id,s]));
  const tools=elem("div",null,"insight-controls"),content=elem("div"),pageArea=elem("div");
  const [modeLabel,modeInput]=select(t("عرض التقويم","Calendar view"),[["month",t("شهر","Month")],["week",t("أسبوع","Week")],["day",t("يوم","Day")]],value=>{mode=value;refresh();});
  const dateControl=elem("label",t("التاريخ بتوقيت الرياض","Date in Riyadh")),input=elem("input");
  input.type="date";input.min="1000-01-01";input.max="9999-12-31";
  input.addEventListener("change",()=>{if(/^\d{4}-\d{2}-\d{2}$/.test(input.value)&&input.validity.valid){date=input.value;refresh();}});
  dateControl.append(input);
  const prev=button(t("السابق","Previous period"),()=>{date=advance(date,mode,-1);refresh();});
  const next=button(t("التالي","Next period"),()=>{date=advance(date,mode,1);refresh();});
  const [activityControl]=select(t("النشاط","Activity"),[
    ["",t("جميع الأنشطة","All activities")],["service_visit",t("زيارات الخدمة الدورية","Periodic service visits")],["service_round",t("جولات الخدمة اليومية","Daily service rounds")]
  ],value=>{activity=value;refresh();});
  tools.append(modeLabel,dateControl,activityControl);
  if(sitesById.size>1){
    const [siteControl]=select(t("تصفية المبنى","Filter building"),[["",t("جميع المباني","All buildings")],...Array.from(sitesById,([id,s])=>[id,local(s.name)])],value=>{siteId=value;refresh();});
    tools.append(siteControl);
  }
  tools.append(prev,next,button(t("اليوم","Today"),()=>{date=todayRiyadh();refresh();}));
  root.append(tools,content,pageArea);
  function refresh(){
    input.value=date;modeInput.value=mode;page=0;
    const [start,end]=calendarRange(date,mode);
    prev.disabled=start<="1000-01-01";next.disabled=end>="9999-12-31";
    const plan=planningSchedule(sites,start,end);
    visits=plan.visits.filter(v=>(!activity||v.activityType===activity) && (!siteId||v.siteId===siteId));
    gaps=plan.gaps.filter(g=>!siteId||g.siteId===siteId);
    content.replaceChildren();
    const summary=elem("p",dateLabel(start)+(start===end?"":" — "+dateLabel(end))+" · "+t("مقترحات الفترة","Period proposals")+" "+visits.length);
    summary.setAttribute("role","status");content.append(summary);
    if(mode!=="day"){
      const counts=new Map();
      for(const visit of visits)counts.set(visit.date,(counts.get(visit.date)||0)+1);
      const grid=elem("div",null,"schedule-days");
      for(let wd=0;wd<7;wd++)grid.append(elem("span",weekLabel.format(dateAt(shift("2026-11-01",wd)))));
      for(let i=0;i<dateAt(start).getUTCDay();i++)grid.append(elem("span"));
      for(let when=start;when<=end;){
        const day=when,n=counts.get(day)||0;
        const b=button("",()=>{date=day;mode="day";refresh();});
        b.append(elem("span",String(Number(day.slice(8)))),elem("small",n||"—"));
        b.className=n?"has-visits":"";
        b.setAttribute("aria-label",dateLabel(day)+" · "+t("مقترحات","Proposals")+" "+n);
        grid.append(b);
        if(when===end)break;
        when=shift(when,1);
      }
      content.append(grid);
    }
    drawList();
  }
  function drawList(){
    pageArea.replaceChildren();
    const visible=visits.slice(page*pageSize,(page+1)*pageSize);
    if(!visits.length)pageArea.append(elem("p",t("لا توجد مواعيد مقترحة مستوفية للبيانات خلال الفترة.","No sourced proposals fall within this period.")));
    else{
      const headings=[t("التاريخ المقترح","Proposed date"),t("المبنى","Facility"),t("الخدمة","Service"),t("النوع","Activity"),t("المورد","Provider"),t("الدورية","Frequency"),t("المصدر","Source")];
      pageArea.append(table(headings,visible.map(v=>[dateLabel(v.date),local(v.siteName),local(v.service),
        v.activityType==="service_round"?t("جولة خدمة","Service round"):t("زيارة خدمة","Service visit"),
        local(v.vendor)||unavailable(),v.periodCount+" × "+t(...cadenceUnits[v.periodUnit]),[local(v.source)||unavailable(),t(...(v.anchorBasis==="approved_visit"?["مرجع زيارة معتمدة","Approved visit reference"]:["كشف المبنى","Building survey"])),v.anchorDate].filter(Boolean).join(" · ")])));
      const pages=Math.ceil(visits.length/pageSize),nav=elem("div",null,"insight-controls");
      if(pages>1){
        const before=button(t("السجلات السابقة","Previous records"),()=>{page--;drawList();});before.disabled=page===0;
        const after=button(t("السجلات التالية","Next records"),()=>{page++;drawList();});after.disabled=page+1>=pages;
        nav.append(before,elem("span",(page+1)+" / "+pages),after);pageArea.append(nav);
      }
      const eligible=visible.filter(v=>v.activityType==="service_visit" && v.siteId && typeof v.rowId==="string" && v.rowId.length>0 && v.rowId.length<=180 && local(v.service) && Object.hasOwn(cadenceUnits,v.periodUnit) && Number.isInteger(v.periodCount) && v.periodCount>0 && v.periodCount<=1000);
      if(eligible.length){
        const review=elem("details"),status=elem("p");
        status.setAttribute("role","status");
        review.append(elem("summary",t("نقل بند إلى نموذج مراجعة خطة الصيانة","Prepare a service for maintenance-plan review")));
        for(const v of eligible){
          review.append(button([dateLabel(v.date),local(v.siteName),local(v.service)].join(" · "),()=>{
            try {
              sessionStorage.setItem("osoul.pm.proposal.v1",JSON.stringify({siteId:v.siteId,task:local(v.service),count:v.periodCount,unit:v.periodUnit+"s",sourceKey:v.rowId,due:v.date,sourceDate:v.surveyDate,sourceLabel:local(v.source),createdAt:Date.now()}));
              location.assign((locale.startsWith("en")?"/en":"")+"/field-forms/?proposal=review#operations");
            }catch{status.textContent=t("تعذر فتح المسودة في هذا المتصفح.","The draft could not be opened in this browser.");}
          }));
        }
        review.append(status);pageArea.append(review);
      }
    }
    if(gaps.length){
      const notes=elem("details");
      notes.append(elem("summary",t("بنود تحتاج إلى توثيق للجدولة","Items needing scheduling evidence")+" · "+gaps.length),
        table([t("المبنى","Facility"),t("الخدمة","Service"),t("السبب","Reason")],
          gaps.map(g=>[local(g.siteName),local(g.service),gapLabels[g.reason]?t(...gapLabels[g.reason]):unavailable()])));
      pageArea.append(notes);
    }
  }
  refresh();return root;
}
