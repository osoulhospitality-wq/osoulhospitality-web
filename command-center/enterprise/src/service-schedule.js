// Calendar-only planning: proposals never create appointments or work orders.
const dayMs = 86400000;

function day(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(+date) && date.toISOString().slice(0,10) === value ? date : null;
}

function words(value) {
  return String(value || "").toLowerCase().normalize("NFKC").trim()
    .replace(/[\u064b-\u065f]/g,"").replace(/[إأآ]/g,"ا").replace(/ى/g,"ي")
    .replace(/[٠-٩]/g,n => String(n.charCodeAt(0) - 0x660)).replace(/\s+/g," ");
}

function cadence(text) {
  const v = words(text);
  if (["daily","dailly","يومي","يوميا"].includes(v)) return [1,"day"];
  if (["weekly","اسبوعي","اسبوعيا"].includes(v)) return [1,"week"];
  if (["monthly","شهري","شهريا"].includes(v)) return [1,"month"];
  if (["quarterly","ربع سنوي"].includes(v)) return [3,"month"];
  if (["every six months","every 6 months","semiannual","semi-annual","كل ستة اشهر","كل 6 اشهر","نصف سنوي"].includes(v)) return [6,"month"];
  if (["annual","annually","yearly","سنوي","سنويا"].includes(v)) return [1,"year"];
  const annual = v.match(/^(\d+)\s*(?:visits?\s*(?:\/|per)\s*year|(?:زيارات|زيارة)\s*(?:سنويا|في السنة))$/);
  if (!annual) return null;
  const times = Number(annual[1]);
  if (times === 1) return [1,"year"];
  return times > 0 && 12 % times === 0 ? [12 / times,"month"] : null;
}

function serviceCadence(value) {
  const labels = typeof value === "string" ? [value] : [value?.en,value?.ar].filter(Boolean);
  const variants = labels.map(cadence).filter(Boolean);
  if (!variants.length || variants.some(([n,u]) => n !== variants[0][0] || u !== variants[0][1])) return null;
  // An explicit on-demand translation takes precedence over a periodic label.
  return labels.some(v=>/on[ -]demand|عند الطلب/.test(words(v))) ? null : variants[0];
}

function monthIndex(date) { return date.getUTCFullYear() * 12 + date.getUTCMonth(); }
function occurrence(anchor, increment, monthBased, index) {
  if (!monthBased) return new Date(+anchor + index * increment * dayMs);
  const result = new Date(anchor);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + index * increment + 1, 0);
  result.setUTCDate(Math.min(result.getUTCDate(), anchor.getUTCDate()));
  return result;
}

export function planningSchedule(sites, start, end) {
  const first = day(start), last = day(end);
  if (!first || !last || first > last) throw new RangeError("A valid inclusive ISO date range is required");
  const visits = [], gaps = [], candidates = new Map(), conflicts = new Set();
  for (const site of sites || []) {
    const register = site.detail?.supplierServiceRegister;
    if (!Array.isArray(register?.contracts) || site.detail?.simulation === true) continue;
    for (const row of register.contracts) {
      if (row.status !== "documented") continue;
      const item = {siteId:site.id, siteName:site.name, rowId:row.id, service:row.name, vendor:row.vendor, source:row.source};
      const gap = reason => gaps.push({...item,reason});
      if (/on[ -]demand|عند الطلب/.test(words(row.serviceMode))) {
        if (serviceCadence(row.serviceFrequency)) gap("on_demand_with_periodic_cadence");
        continue;
      }
      if (!site.id || !row.id) { gap("missing_identifier"); continue; }
      if (typeof row.source !== "string" || !row.source.trim() || !row.name) { gap("missing_evidence"); continue; }
      if (register.scopeTemplate) { gap("unverified_template_cadence"); continue; }
      if (words(row.serviceMode) !== "contracted") { gap("unsupported_cadence"); continue; }
      const interval = serviceCadence(row.serviceFrequency);
      if (!interval) { gap("unsupported_cadence"); continue; }
      const fixed = day(row.approvedVisitOn);
      const anchor = fixed || day(register.surveyDate);
      if (!anchor) { gap("missing_anchor"); continue; }
      const [periodCount,periodUnit] = interval;
      const key = JSON.stringify([site.id,row.id]);
      const plan = {...item,surveyDate:day(register.surveyDate) ? register.surveyDate : null,anchorDate:fixed ? row.approvedVisitOn : register.surveyDate,anchorBasis:fixed ? "approved_visit" : "survey",periodCount,periodUnit,activityType:periodUnit==="day"?"service_round":"service_visit",status:"proposed"};
      const signature = JSON.stringify([plan.service,plan.vendor,plan.source,interval,register.surveyDate,row.approvedVisitOn]);
      if (candidates.has(key)) {
        if (candidates.get(key).signature !== signature && !conflicts.has(key)) { conflicts.add(key); gap("conflicting_rows"); }
        continue;
      }
      candidates.set(key,{plan,anchor,signature,fixed});
    }
  }
  // Spread proposed starts over the first cadence interval for the same building;
  // sorting stable row IDs keeps dates independent of read order and display range.
  const groups = new Map();
  for (const [key,candidate] of candidates) {
    if (conflicts.has(key)) continue;
    const {plan,anchor,fixed}=candidate;
    const monthBased = ["month","year"].includes(plan.periodUnit);
    const increment = plan.periodCount * (plan.periodUnit === "week" ? 7 : plan.periodUnit === "year" ? 12 : 1);
    const groupKey=JSON.stringify([plan.siteId,+anchor,increment,monthBased,Boolean(fixed)]);
    if (!groups.has(groupKey)) groups.set(groupKey,[]);
    groups.get(groupKey).push({plan,anchor,fixed,monthBased,increment});
  }
  for (const group of groups.values()) {
    group.sort((a,b)=>String(a.plan.rowId).localeCompare(String(b.plan.rowId),"en"));
    for (const [i,{plan,anchor,fixed,monthBased,increment}] of group.entries()) {
      const next=occurrence(anchor,increment,monthBased,1);
      const span=(+next - +anchor)/dayMs;
      const offset=Math.ceil(span*(i+1)/group.length);
      // The last slot retains the survey's day-of-month (including its month-end rule).
      const origin=fixed || (offset===span ? anchor : new Date(+anchor+offset*dayMs));
      const firstIndex=fixed || offset!==span ? 0 : 1;
      const distance = monthBased ? monthIndex(first) - monthIndex(origin) : (+first - +origin) / dayMs;
      for (let n=Math.max(firstIndex,Math.floor(distance/increment));;n++) {
        const date=occurrence(origin,increment,monthBased,n);
        if (!Number.isFinite(+date) || date > last) break;
        if (date >= first) visits.push({...plan,proposedStart:occurrence(origin,increment,monthBased,firstIndex).toISOString().slice(0,10),date:date.toISOString().slice(0,10)});
      }
    }
  }
  visits.sort((a,b)=>a.date.localeCompare(b.date) || String(a.siteId).localeCompare(String(b.siteId)) || String(a.rowId).localeCompare(String(b.rowId)));
  return {visits,gaps};
}
