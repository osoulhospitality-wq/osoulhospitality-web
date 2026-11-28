import {serviceScheduleView} from "./service-schedule-view.js";
import {compareMonths} from "./management-history.js";
import {uiText as t} from "./locale.js";
import {elem, detail, table, select, scopeRows, fullPeriod, hasObservationEvidence, metricLabel, unitLabel} from "./client-reports.js";

const number = new Intl.NumberFormat(document.documentElement.lang, {maximumFractionDigits: 2});
const unknown = () => t("غير متحقق", "Unverified");
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const measures = [
  ["electricity_cost", "SAR"], ["water_cost", "SAR"], ["work_orders", "order"],
  ["in_unit_ppm_completed", "unit"], ["guest_issues_on_hold", "issue"],
  ["google_period_rating", "out_of_5"], ["booking_period_rating", "out_of_10"],
  ["nightly_rental_revenue", "SAR"]
];

export function ownerReading(rows, metric, unit, period) {
  if (!monthPattern.test(period)) return null;
  const matches = rows.filter(r => r.period === period && r.metric === metric);
  if (matches.length !== 1) return null;
  const row = matches[0];
  return row.unit === unit && Number.isFinite(row.value) && hasObservationEvidence(row) ? row : null;
}
export function ownerPriceCoverage(site) {
  const register = site.detail?.supplierServiceRegister;
  if (!Array.isArray(register?.contracts) || !register.contracts.length) return null;
  const sourced = register.contracts.filter(c => c.status === "documented" && c.source &&
    Number.isFinite(c.annualCost) && c.annualCost >= 0);
  return {listed: register.contracts.length, priced: sourced.length,
    annual: sourced.length ? sourced.reduce((total, c) => total + Math.round(c.annualCost * 100), 0) / 100 : null};
}
function periodText(row) {
  return Array.isArray(row.range) ? row.range.join(" – ") : row.range || row.period;
}
function readingText(row) {
  return row ? number.format(row.value) + " " + unitLabel(row.unit) : unknown();
}
function label(value) {
  return typeof value === "object" && value ? t(value.ar, value.en) : value;
}
const workforcePattern = /technician|cleaner|housekeep|security guard|reception|gardener|attendant|workforce|الفني|النظافة|استقبال|حارس|عمالة|بستاني/i;
export function ownerWorkforce(site) {
  const register = site.detail?.supplierServiceRegister;
  if (!register || register.scopeTemplate) return [];
  return (register.facts || []).filter(f => f.source && f.value != null && f.value !== "" &&
    workforcePattern.test(typeof f.label === "string" ? f.label : [f.label?.ar, f.label?.en].join(" ")));
}
function evidence(row, source) {
  return [periodText(row), source(row.source), row.locator].join(" · ");
}
const chartMetrics = [...measures, ["guest_issues_resolved","issue"],["reported_reservation_revenue","SAR"],
  ["total_utilities_cost","SAR"],["operational_assignments","assignment"],["guest_reviews","review"]];
function calendarMonth(period,offset) {
  if(!monthPattern.test(period))return null;
  return new Date(Date.UTC(Number(period.slice(0,4)),Number(period.slice(5))-1+offset,15)).toISOString().slice(0,7);
}
export function ownerTimeline(rows,key,unit,period) {
  if(!monthPattern.test(period))return [];
  return Array.from({length:6},(_,i)=>{
    const month=calendarMonth(period,i-5);
    const row=ownerReading(rows,key,unit,month);
    return {month,row:row && fullPeriod(row)?row:null};
  });
}
const monthLabel=(month,short=false)=>new Intl.DateTimeFormat(document.documentElement.lang,{
  month:short?"short":"long",year:short?undefined:"numeric",calendar:"gregory",timeZone:"Asia/Riyadh"
}).format(new Date(month+"-15T12:00:00Z"));
function actionLabel(text,fn,css) {
  const el=elem("button",text,css);el.type="button";el.onclick=fn;return el;
}
function reportTrend(scoped,sites,buildingRows,period,source,scopeName) {
  if(!period)return null;
  const candidates=[];
  // Select the best documented measure for this scope. An individual building is identified explicitly.
  const collect=(rows,name)=>{
    for(const [key,unit] of chartMetrics){
      const points=ownerTimeline(rows,key,unit,period);
      const valid=points.filter(p=>p.row);
      if(valid.length)candidates.push({key,unit,points,name,valid:valid.length});
    }
  };
  collect(scoped,scopeName);
  if(!candidates.length)for(const site of sites)collect(buildingRows.get(site.id)||[],site.name);
  if(!candidates.length)return null;
  candidates.sort((a,b)=>b.valid-a.valid);
  const el=elem("section",null,"ow-trend");
  const top=elem("header"),title=elem("h4",t("الأداء عبر الأشهر","Performance over time"));
  const segment=elem("div",null,"ow-plot-area"),notes=elem("div",null,"ow-trend-proof");
  notes.setAttribute("aria-live","polite");
  const labels=candidates.map((x,i)=>[String(i),metricLabel(x.key)+(x.name===scopeName?"":" · "+x.name)]);
  top.append(title);
  if(labels.length>1){
    const [control]=select(t("المؤشر","Measure"),labels,i=>show(candidates[Number(i)]));top.append(control);
  }else top.append(elem("span",labels[0][1]));
  el.append(top,segment,notes);
  function show(item) {
    segment.replaceChildren();
    const values=item.points.filter(p=>p.row).map(p=>p.row.value);
    const low=Math.min(0,...values),high=Math.max(0,...values),span=high-low||1;
    const base=-100*low/span;
    const focus=elem("div",null,"ow-plot-readout");
    const legend=elem("p",item.name+" · "+unitLabel(item.unit)+" · "+t("فترات شهرية مكتملة","Complete reporting months"));
    const plot=elem("div",null,"ow-months");plot.dir="ltr";
    const keys=[];
    function inspect(i) {
      const {month,row}=item.points[i];
      keys.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
      focus.replaceChildren(elem("strong",readingText(row)),elem("span",monthLabel(month)));
      notes.replaceChildren(elem("span",t("المصدر","Source")),elem("span",evidence(row,source)));
    }
    for(const [i,point] of item.points.entries()){
      const {row,month}=point;
      const b=actionLabel("",()=>{if(row)inspect(i);},"ow-month");
      b.setAttribute("aria-label",monthLabel(month)+" · "+readingText(row));b.disabled=!row;
      if(!row)b.title=t("لا توجد قراءة شهرية مكتملة موثقة","No sourced full-month reading");
      const track=elem("span",null,"ow-bar-rail");
      track.setAttribute("aria-hidden","true");
      const bar=elem("i");
      if(row){
        const bottom=row.value>=0?base:100*(row.value-low)/span;
        bar.setAttribute("style","--height:"+Math.abs(100*row.value/span)+"%;--bottom:"+bottom+"%;");
        if(row.value===0)bar.className="ow-zero";
      }else track.className+=" ow-no-reading";
      track.append(bar);b.append(track,elem("small",monthLabel(month,true)));
      keys.push(b);plot.append(b);
    }
    segment.append(focus,legend,plot);inspect(item.points.map(p=>Boolean(p.row)).lastIndexOf(true));
  }
  show(candidates[0]);return el;
}
function followup(actions) {
  const box=elem("section",null,"ow-followup");
  const title=elem("h4",t("أولوية المتابعة","Priority follow-up"));
  box.append(title);
  if(actions.length){
    const [what,value,owner,proof]=actions[0];
    box.append(elem("strong",what,"ow-follow-title"),elem("b",value,"ow-follow-value"),elem("p",owner),
      detail(t("مصدر المتابعة","Follow-up evidence"),[elem("p",proof)]));
    if(actions.length>1)box.append(detail(t("بنود المتابعة الأخرى","Other follow-up items")+" · "+number.format(actions.length-1),
      actions.slice(1).map(row=>{const s=elem("article");s.append(elem("b",row[0]+" · "+row[1]),elem("p",row[2]),elem("small",row[3]));return s;})));
  }else{
    box.append(elem("strong",t("لا توجد متابعة مستندة إلى التقرير","No follow-up identified in the report"),"ow-follow-title"),
      elem("p",t("لم يظهر في القراءات المتاحة بلاغ معلّق أو وحدة متبقية للفحص. راجع القرارات التشغيلية الحالية في سجل المنشأة.","Available readings identify no cases on hold or units awaiting inspection. Consult the facility decision register for current actions.")));
  }
  return box;
}

export function ownerWorkspace(client, site, source, selectSite) {
  const section = elem("section", null, "client-report insight-desk owner-brief");
  const sites = site ? [site] : client.facilities || [];
  const scoped = scopeRows(client, site);
  const buildingRows = new Map(sites.map(f => [f.id, scopeRows(client, f)]));
  const periods = [...new Set([...scoped, ...Array.from(buildingRows.values()).flat()]
    .filter(r => chartMetrics.some(([key]) => key === r.metric) && monthPattern.test(r.period) && hasObservationEvidence(r))
    .map(r => r.period))].sort().reverse();
  const header = elem("header", null, "ow-masthead");
  const title=elem("div",null,"ow-title");
  title.append(elem("p",site?t("تقرير المنشأة للمالك","Facility owner report"):t("تقرير محفظة المالك","Owner portfolio report")),elem("h3",site?.name||client.name));
  header.append(title);
  const content = elem("div");
  section.append(header, content);
  if (periods.length) {
    const [control] = select(t("شهر التقرير", "Report month"), periods.map(p => [p,p]), draw);
    header.append(control);
  }
  function draw(period) {
    content.replaceChildren();
    const lead=elem("div",null,"ow-lead");
    const cards = elem("div", null, "ow-ledger");
    const previous = period ? new Date(Date.UTC(+period.slice(0,4), +period.slice(5,7)-2, 15)).toISOString().slice(0,7) : null;
    for (const [metric,unit] of measures.slice(0,4)) {
      const row = ownerReading(scoped, metric, unit, period);
      if(!row)continue;
      const card = elem("div", null, "ow-kpi");
      card.append(elem("span", metricLabel(metric)), elem("strong", readingText(row)));
      if (row) {
        card.append(detail(t("مصدر القياس","Measurement source"),[elem("p", evidence(row, source))]));
        const change = compareMonths(scoped, metric, previous, period);
        const previousLabel = t("مقارنة مع ", "Versus ") + previous;
        if (change.comparable) {
          const difference = (change.delta > 0 ? "+" : "") + number.format(change.delta) + " " + unitLabel(unit);
          card.append(elem("small", previousLabel + " · " + difference));
        } else card.append(elem("small", previousLabel + " · " + t("مقارنة غير متاحة", "Comparison unavailable")));
      }
      cards.append(card);
    }
    content.append(lead,cards);
    if (!period) content.append(elem("p", t("لا تتوفر قياسات شهرية موثقة لهذا النطاق.", "No sourced monthly measurements are available for this scope.")));
    if (!site && sites.length) {
      const bills = sites.map(f => [f, ownerReading(buildingRows.get(f.id), ...measures[0], period)])
        .filter(([,row]) => row && row.value >= 0 && fullPeriod(row));
      if (bills.length > 1) {
        const figure = elem("figure", null, "fm-chart-card");
        const bars = elem("div", null, "client-bars");
        figure.append(elem("figcaption", t("فواتير الكهرباء حسب المبنى", "Electricity bills by facility") + " · " + period), bars);
        const max = Math.max(1, ...bills.map(([,row]) => row.value));
        for (const [facility,row] of bills) {
          const bar = elem("button", null, "client-bar");
          bar.type = "button"; bar.title = evidence(row, source);
          bar.onclick = () => selectSite(facility.id);
          const value = elem("progress"); value.max = max; value.value = row.value;
          value.setAttribute("aria-hidden", "true");
          bar.append(elem("span", facility.name), value, elem("b", readingText(row))); bars.append(bar);
        }
        content.append(figure);
      }
      const columns = [t("المنشأة", "Facility"), metricLabel("electricity_cost"), metricLabel("work_orders"), metricLabel("in_unit_ppm_completed")];
      const keys = [measures[0],measures[2],measures[3]];
      const grid = table(columns, sites.map(f => [f.name,...keys.map(([key,unit]) => {
        const row = ownerReading(buildingRows.get(f.id), key, unit, period);
        return row ? [readingText(row), periodText(row)].join(" · ") : unknown();
      })]));
      const links = elem("nav", null, "fm-shortcuts");
      links.setAttribute("aria-label", t("فتح ملف المنشأة", "Open facility dossier"));
      for (const f of sites) {
        const button = elem("button", f.name);
        button.type = "button"; button.onclick = () => selectSite(f.id); links.append(button);
      }
      content.append(links,detail(t("سجل مؤشرات المباني","Building indicator register"),[grid]));
    }
    const actions = [];
    const supplementary = [];
    for (const [metric,unit] of measures.slice(4)) {
      const row = ownerReading(scoped, metric, unit, period);
      if (row) supplementary.push([metricLabel(metric),readingText(row),evidence(row,source)]);
      if (row && metric === "guest_issues_on_hold" && row.value > 0) actions.push([
        t("بلاغات ضيوف معلّقة وقت التقرير", "Guest cases on hold at reporting time"),readingText(row),
        t("مدير التشغيل · طابق البلاغات مع سجل الإغلاق الحالي وحدد أسباب الانتظار.", "Operations manager · reconcile cases with current closure records and identify blockers."),evidence(row,source)]);
    }
    const contracts = [], staffing = [];
    for (const f of sites) {
      const coverage = ownerPriceCoverage(f);
      if (coverage) contracts.push([f.name, number.format(coverage.listed), number.format(coverage.priced),
        coverage.annual === null ? unknown() : number.format(coverage.annual) + " " + unitLabel("SAR"),
        [label(f.detail.supplierServiceRegister.source) || t("كشف الخدمات", "Service register"), f.detail.supplierServiceRegister.surveyDate || t("تاريخ الكشف غير متحقق", "Survey date unverified")].join(" · ")]);
      for (const fact of ownerWorkforce(f)) staffing.push([f.name,label(fact.label),[label(fact.value),label(fact.unit)].filter(v => v !== undefined && v !== null && v !== "").join(" "),[label(fact.source), f.detail.supplierServiceRegister.surveyDate || t("تاريخ الكشف غير متحقق", "Survey date unverified")].join(" · ")]);
      const data = f.detail || {};
      if (Number.isFinite(data.remaining) && data.remaining > 0 && client.detail?.snapshotDate && (!period || client.detail.snapshotDate.slice(0,7)<=period) && (data.inspectionSource || data.source))
        actions.push([t("وحدات بقيت دون فحص عند الكشف", "Units awaiting inspection at survey"), f.name + " · " + number.format(data.remaining),
          t("مشغّل المنشأة · تحقّق من نتائج الزيارات اللاحقة قبل اعتبار الوحدات جاهزة.", "Facility operator · verify subsequent visit results before confirming readiness."),
          [client.detail.snapshotDate, source(data.inspectionSource || data.source)].join(" · ")]);
    }
    lead.append(followup(actions));
    const trend=reportTrend(scoped,sites,buildingRows,period,source,site?.name||client.name);
    if(trend)lead.append(trend);
    else {
      const scope=elem("section",null,"ow-scope-summary");
      scope.append(elem("h4",t("نطاق التقرير","Report scope")));
      for(const facility of sites) {
        const coverage=ownerPriceCoverage(facility),item=elem("div");
        item.append(elem("b",facility.name));
        if(coverage) item.append(elem("span",number.format(coverage.priced)+" / "+number.format(coverage.listed)+" "+t("بنود خدمة مسعّرة وموثقة","service items with sourced prices")));
        scope.append(item);
      }
      scope.append(elem("small",t("لا توجد سلسلة شهرية مكتملة تدعم رسم اتجاه لهذا النطاق.","A full-month observation series is unavailable for this scope.")));
      lead.append(scope);
    }
    const contractSection = detail(t("تغطية تسعير الخدمات حسب المبنى","Service pricing coverage by building"),[
      elem("p",t("القيمة مجموع البنود ذات السعر السنوي الموثق فقط. لإثبات الالتزام التعاقدي راجع وثيقة العقد.", "Value sums documented annual service prices. Use signed agreements to confirm contractual commitments.")),
      contracts.length ? table([t("المبنى","Building"),t("بنود الكشف","Listed services"),t("بنود مسعّرة موثقة","Source-priced services"),t("مجموع الأسعار السنوية الموثقة","Documented annual subtotal"),t("المصدر","Source")],contracts) : elem("p",unknown())]);
    content.append(contractSection,detail(t("تغطية العمالة في الكشف","Workforce in the survey"),[staffing.length ? table([t("المنشأة","Facility"),t("الدور","Role"),t("القيمة المسجلة","Recorded value"),t("المصدر","Source")],staffing) : elem("p",t("بيانات التوظيف المسندة إلى كشف المنشأة غير متاحة.", "Facility-sourced staffing details are unavailable."))]));
    if (supplementary.length) content.append(detail(t("الحجوزات وتجربة النزيل","Bookings and guest experience"),[table([t("المؤشر","Metric"),t("القيمة","Value"),t("الدليل","Evidence")],supplementary)]));
    content.append(elem("small",t("جاهزية الشقق اليوم تتطلب سجل حالة الوحدات. قياس استهلاك الطاقة يتطلب قراءات العداد بالكيلوواط ساعة.", "Current apartment readiness needs unit-status records. Energy consumption needs meter readings in kWh.")));
  }
  draw(periods[0]);
  section.append(serviceScheduleView(sites));
  return section;
}
