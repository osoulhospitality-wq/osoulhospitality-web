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
export function ownerWorkspace(client, site, source, selectSite) {
  const section = elem("section", null, "client-report insight-desk");
  const sites = site ? [site] : client.facilities || [];
  const scoped = scopeRows(client, site);
  const buildingRows = new Map(sites.map(f => [f.id, scopeRows(client, f)]));
  const periods = [...new Set([...scoped, ...Array.from(buildingRows.values()).flat()]
    .filter(r => measures.some(([key]) => key === r.metric) && monthPattern.test(r.period) && hasObservationEvidence(r))
    .map(r => r.period))].sort().reverse();
  const header = elem("header", null, "insight-heading");
  header.append(elem("h3", site ? t("لوحة مالك المنشأة", "Facility owner dashboard") : t("لوحة محفظة المالك", "Owner portfolio dashboard")),
    elem("p", site?.name || client.name));
  const content = elem("div");
  section.append(header, content);
  if (periods.length) {
    const [control] = select(t("شهر التقرير", "Report month"), periods.map(p => [p,p]), draw);
    header.append(control);
  }
  function draw(period) {
    content.replaceChildren();
    const cards = elem("div", null, "performance-cards");
    const previous = period ? new Date(Date.UTC(+period.slice(0,4), +period.slice(5,7)-2, 15)).toISOString().slice(0,7) : null;
    for (const [metric,unit] of measures.slice(0,4)) {
      const row = ownerReading(scoped, metric, unit, period);
      const card = elem("div", null, "fm-metric");
      card.append(elem("span", metricLabel(metric)), elem("strong", readingText(row)));
      if (row) {
        card.append(elem("small", evidence(row, source)));
        const change = compareMonths(scoped, metric, previous, period);
        const previousLabel = t("مقارنة مع ", "Versus ") + previous;
        if (change.comparable) {
          const difference = (change.delta > 0 ? "+" : "") + number.format(change.delta) + " " + unitLabel(unit);
          card.append(elem("small", previousLabel + " · " + difference));
        } else card.append(elem("small", previousLabel + " · " + t("مقارنة غير متاحة", "Comparison unavailable")));
      }
      cards.append(card);
    }
    content.append(cards);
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
      content.append(elem("h4", t("مقارنة المنشآت في الشهر المحدد", "Facilities in the selected month")), grid, links);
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
      if (Number.isFinite(data.remaining) && data.remaining > 0 && client.detail?.snapshotDate && (data.inspectionSource || data.source))
        actions.push([t("وحدات بقيت دون فحص عند الكشف", "Units awaiting inspection at survey"), f.name + " · " + number.format(data.remaining),
          t("مشغّل المنشأة · تحقّق من نتائج الزيارات اللاحقة قبل اعتبار الوحدات جاهزة.", "Facility operator · verify subsequent visit results before confirming readiness."),
          [client.detail.snapshotDate, source(data.inspectionSource || data.source)].join(" · ")]);
    }
    content.append(elem("h4",t("ما يحتاج متابعة المالك", "Owner follow-up")));
    content.append(actions.length ? table([t("البند", "Item"),t("النطاق والقيمة", "Scope and value"),t("المسؤول والخطوة التالية", "Owner and next step"),t("الدليل", "Evidence")],actions) :
      elem("p",t("لم يظهر تنبيه تدعمه قياسات هذه اللوحة. راجع سجل القرارات المعتمدة للمنشأة.", "These measurements identify no supported follow-up alert. Check the facility's approved decision register.")));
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
