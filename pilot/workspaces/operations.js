import {updateDemoJob} from "./data.js";

const technicianViews=new Map();
const types = {preventive:["وقائية","Preventive"],corrective:["تصحيحية","Corrective"],inspection:["فحص","Inspection"],emergency:["طارئة","Emergency"]};
const priorities = {critical:["حرجة","Critical"],high:["عالية","High"],normal:["اعتيادية","Normal"]};
const states = {open:["مجدولة","Scheduled"],in_progress:["قيد التنفيذ","In progress"],submitted:["بانتظار المراجعة","Pending review"],completed:["مكتملة","Completed"]};

function element(tag,text,cls){
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  if(cls) node.className=cls;
  return node;
}
function action(text,fn,cls){
  const button=element("button",text,cls);button.type="button";button.addEventListener("click",fn);return button;
}
function select(label,choices,current,onChange){
  const wrapper=element("label",label,"op-select"), field=element("select");
  for(const [key,caption] of choices) field.add(new Option(caption,key));
  field.value=current;field.onchange=()=>onChange(field.value);wrapper.append(field);return wrapper;
}
function group(title){
  const section=element("section",undefined,"op-panel");
  section.append(element("h3",title));return section;
}
function totals(items){
  const list=element("dl",undefined,"op-metrics");
  for(const [label,value] of items){
    const pair=element("div");pair.append(element("dt",label),element("dd",value));list.append(pair);
  }
  return list;
}
function addDays(date,days){
  const value=new Date(date+"T00:00:00Z");value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);
}
export function fieldTransition(job,event,evidence={}){
  if(event==="start"&&job.status==="open") return {action:"start"};
  if(event==="submit"&&job.status==="in_progress" && evidence.check===true && ["normal","follow_up"].includes(evidence.result) && evidence.photo===true)
    return {action:"submit",evidence:"Pilot checklist confirmed | finding: "+evidence.result+" | sample evidence attached"};
  return null;
}
export function runStats(rows){
  const times=rows.map(r=>r.ms).sort((a,b)=>a-b);
  return {total:rows.length,failures:rows.filter(r=>!r.ok).length,p95:times.length?times[Math.ceil(times.length*.95)-1]:null};
}
export function nextDispatch(active,asOf){
  const severity={critical:0,high:1,normal:2};
  const bucket=j=>j.dueDate<=asOf?0:1;
  return [...active].sort((a,b)=>bucket(a)-bucket(b)||(severity[a.priority]??3)-(severity[b.priority]??3)||
    a.dueDate.localeCompare(b.dueDate)||a.id.localeCompare(b.id))[0];
}
function technician(ctx,t,local){
  const {db}=ctx,root=element("div",undefined,"op-workspace"),filters=element("div",undefined,"op-filters");
  const main=element("div"), feedback=element("p",undefined,"op-status");feedback.setAttribute("role","status");
  const siteKeys=new Set(ctx.sites.map(s=>typeof s==="string"?s:s.id));
  const siteMap=new Map(db.sites.map(s=>[s.id,s])), assets=new Map(db.assets.map(s=>[s.id,s])), units=new Map(db.units.map(s=>[s.id,s]));
  const jobs=db.jobs.filter(j=>siteKeys.has(j.siteId));
  const staff=new Map((db.employees||[]).map(e=>[e.id,e]));
  const ids=[...new Set(jobs.map(j=>j.employeeId).filter(Boolean))].sort();
  const scopeKey=[...siteKeys].sort().join("|"),previous=technicianViews.get(scopeKey)||{};
  let staffId=ids.includes(previous.staffId)?previous.staffId:ids[0]||"",period=previous.period||"active",offset=previous.offset||0,
    selected=previous.selected||null,limit=previous.limit||6,saving=false;
  if(previous.message)feedback.textContent=previous.message;
  const state=job=>job.status;
  const caption=(dict,key)=>dict[key]?t(...dict[key]):key;
  async function save(job,event,evidence){
    if(saving || job.employeeId!==staffId || !siteKeys.has(job.siteId))return;
    const next=fieldTransition(job,event,evidence);if(!next)return;
    saving=true;
    try {
      const updated=await updateDemoJob({jobId:job.id,role:"technician",employeeId:staffId,expectedVersion:job.version??0,...next});
      Object.assign(job,updated);
      feedback.textContent=event==="start"?t("سُجل بدء العمل في هذه التجربة.","Work started in this pilot."):t("ظهر الملف في قائمة مراجعة أصول التجريبية.","The packet is now in the Osoul pilot review queue.");
      render();
      if(ctx.refresh)await ctx.refresh();
    } catch {
      feedback.textContent=t("تعذّر حفظ التغيير. حدّث اللوحة وتحقق من حالة المهمة.","Could not save this change. Refresh the dashboard and verify the job state.");
    } finally {saving=false;}
  }
  function locate(j){
    return [local(siteMap.get(j.siteId)),local(units.get(j.unitId)),local(assets.get(j.assetId))].filter(Boolean).join(" · ");
  }
  function jobDetail(j){
    const panel=group(local(j,"title")),current=state(j);
    panel.tabIndex=-1;panel.dataset.detail="";
    panel.append(element("p",locate(j)),element("p",[caption(types,j.type),caption(priorities,j.priority),j.dueDate,caption(states,current)].join(" · ")));
    const visit=db.visits.find(v=>v.jobId===j.id&&v.siteId===j.siteId);
    if(visit)panel.append(element("p",t("موعد الزيارة","Visit appointment")+" · "+visit.date+" "+visit.time));
    if(j.reviewNote)panel.append(element("p",t("ملاحظة مراجع الجودة","Quality reviewer note")+" · "+j.reviewNote));
    if(current==="open")panel.append(action(t("بدء المهمة","Start work"),()=>save(j,"start"),"op-primary"));
    if(current==="in_progress"){
      const form=element("form",undefined,"op-inspect");
      const check=(label)=>{const field=element("input");field.type="checkbox";field.required=true;const item=element("label");item.append(field,document.createTextNode(label));form.append(item);return field;};
      const inspected=check(t("فحصت الأصل حسب قائمة المهمة","Asset checked against task checklist"));
      const evidence=check(t("إرفاق نموذج إثبات تجريبي","Attach sample evidence record"));
      const result=element("select");result.required=true;
      for(const [key,label] of [["",t("اختر النتيجة","Select outcome")],["normal",t("التشغيل طبيعي","Normal operation")],["follow_up",t("يتطلب متابعة فنية","Technical follow-up required")]])result.add(new Option(label,key));
      const label=element("label",t("نتيجة الفحص","Inspection finding"));label.append(result);
      const submit=element("button",t("إرسال للمراجعة","Submit for review"),"op-primary");submit.type="submit";form.append(label,submit);
      form.onsubmit=e=>{e.preventDefault();if(form.reportValidity())save(j,"submit",{check:inspected.checked,photo:evidence.checked,result:result.value});};
      panel.append(form);
    }
    if(current==="submitted"){
      panel.append(element("p",t("رُفع دليل تجريبي للمراجعة. الاعتماد من مسؤول الجودة.","Sample evidence submitted. Quality approval is pending.")));
    }
    panel.append(action(t("إغلاق تفاصيل المهمة","Close job details"),()=>{selected=null;render();main.querySelector("[data-job='"+CSS.escape(j.id)+"']")?.focus();}));
    return panel;
  }
  function milestones(rows,dates){
    const inRange=rows.filter(j=>dates.includes(j.dueDate)||dates.includes(j.completedOn));
    if(!inRange.length)return null;
    const wrap=element("div",undefined,"op-gantt");
    const table=element("table"),captionEl=element("caption",t("مخطط استحقاق الأوامر وتسليمها","Work-order due and completion timeline"));
    table.append(captionEl);
    const head=table.createTHead().insertRow();
    const heading=name=>{const th=element("th",name);th.scope="col";head.append(th);};
    heading(t("أمر العمل","Work order"));dates.forEach(d=>heading(d.slice(8)));
    const body=table.createTBody();
    for(const j of inRange){
      const row=body.insertRow();const name=element("th",local(j,"title"));name.scope="row";row.append(name);
      for(const date of dates){
        const cell=row.insertCell(),due=j.dueDate===date,done=j.completedOn===date;
        if(due||done){
          const tag=done?t("إنجاز","Done"):t("استحقاق","Due");
          const open=action(tag,()=>{selected=j.id;render();main.querySelector("[data-detail]")?.focus();},"op-slot");
          open.setAttribute("aria-label",date+" · "+tag+" · "+local(j,"title"));cell.append(open);
        }
      }
    }
    wrap.append(table);return wrap;
  }
  function schedule(rows){
    const section=group(t("جدول الزيارات الأسبوعي","Weekly visit schedule"));
    const start=addDays(db.asOf,offset), dates=Array.from({length:7},(_,i)=>addDays(start,i));
    const controls=element("div",undefined,"op-filters");
    controls.append(action(t("الأسبوع السابق","Previous week"),()=>{offset-=7;render();}),
      element("span",dates[0]+" — "+dates[6]),action(t("الأسبوع التالي","Next week"),()=>{offset+=7;render();}));
    section.append(controls);
    const mapped=new Map(rows.map(j=>[j.id,j])), grid=element("div",undefined,"op-week");
    for(const date of dates){
      const day=element("section");day.append(element("h4",new Intl.DateTimeFormat(ctx.lang,{weekday:"short",day:"numeric",month:"short",timeZone:"UTC",calendar:"gregory"}).format(new Date(date+"T00:00:00Z"))));
      const visits=db.visits.filter(v=>v.date===date&&mapped.has(v.jobId)&&v.siteId===mapped.get(v.jobId).siteId&&v.employeeId===staffId).sort((a,b)=>a.time.localeCompare(b.time));
      for(const visit of visits){
        const job=mapped.get(visit.jobId);day.append(action(visit.time+" · "+local(job,"title"),()=>{selected=job.id;render();main.querySelector("[data-detail]")?.focus();},"op-slot"));
      }
      if(!visits.length)day.append(element("small",t("لا زيارات","No visits")));grid.append(day);
    }
    section.append(grid);const gantt=milestones(rows,dates);if(gantt)section.append(gantt);return section;
  }
  function render(){
    technicianViews.set(scopeKey,{staffId,period,offset,selected,limit,message:feedback.textContent});
    const mine=jobs.filter(j=>staffId&&j.employeeId===staffId);
    const active=mine.filter(j=>["open","in_progress"].includes(state(j)));
    const overdue=active.filter(j=>j.dueDate<db.asOf);
    const shown=(period==="active"?active:period==="late"?overdue:mine).slice().sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.id.localeCompare(b.id));
    const assigned=ids.length===1
      ? element("p",t("الفني المسند","Assigned technician")+" · "+(local(staff.get(staffId))||staffId))
      : select(t("الفني المسند","Assigned technician"),ids.map(id=>[id,local(staff.get(id))||id]),staffId,v=>{staffId=v;selected=null;limit=6;render();});
    filters.replaceChildren(assigned,
      select(t("عرض المهام","Work queue"),[["active",t("نشطة","Active")],["late",t("متأخرة","Overdue")],["all",t("جميع الحالات","All states")]],period,v=>{period=v;limit=6;render();}));
    main.replaceChildren(totals([[t("مهام نشطة","Active work"),active.length],[t("متأخرة","Overdue"),overdue.length],[t("بانتظار المراجعة","Pending review"),mine.filter(j=>state(j)==="submitted").length]]));
    if(selected){const job=mine.find(j=>j.id===selected);if(job)main.append(jobDetail(job));}
    else if(active.length){
      const focus=nextDispatch(active,db.asOf);
      const card=element("section",undefined,"op-dispatch");
      const tag=element("div",undefined,"op-dispatch-meta");
      tag.append(element("strong",t("المهمة ذات الأولوية","Priority assignment")),element("span",caption(priorities,focus.priority)));
      card.dataset.severity=focus.priority;
      card.append(tag,element("h3",local(focus,"title")),element("p",locate(focus)));
      const visit=db.visits.find(v=>v.jobId===focus.id&&v.employeeId===staffId);
      const details=element("dl");
      for(const [key,value] of [[t("موعد الاستحقاق","Due date"),focus.dueDate],[t("وقت الزيارة","Visit time"),visit?[visit.date,visit.time].join(" · "):"—"]]){
        const pair=element("div");pair.append(element("dt",key),element("dd",value));details.append(pair);
      }
      const next=action(t("فتح المهمة وتوثيق الفحص","Open assignment and inspection"),()=>{selected=focus.id;render();main.querySelector("[data-detail]")?.focus();},"op-primary");
      card.append(details,next);main.prepend(card);
    }
    const queue=group(t("قائمة العمل الميداني","Field work queue"));
    for(const j of shown.slice(0,limit)){
      const row=element("article",undefined,"op-job"), labels=element("div");
      labels.append(element("strong",local(j,"title")),element("small",locate(j)),element("small",j.dueDate+" · "+caption(priorities,j.priority)+" · "+caption(types,j.type)+" · "+caption(states,state(j))));
      const btn=action(t("فتح المهمة","Open job"),()=>{selected=j.id;render();main.querySelector("[data-detail]")?.focus();});btn.dataset.job=j.id;
      row.append(labels,btn);queue.append(row);
    }
    if(!shown.length)queue.append(element("p",t("لا مهام ضمن التصفية.","No work in this queue.")));
    if(shown.length>limit)queue.append(action(t("عرض المزيد","Show more"),()=>{limit+=6;render();}));
    main.append(queue,schedule(mine));
  }
  root.append(filters,feedback,main);render();return root;
}

function sensorPanel(ctx,t){
  const panel=group(t("قراءات المستشعرات التجريبية","Simulated sensor telemetry"));
  const ids=new Set(ctx.sites.map(site=>typeof site==="string"?site:site.id));
  const readings=ctx.db.telemetry.filter(r=>ids.has(r.siteId));
  const metrics={temperature:["الحرارة","Temperature"],pressure:["الضغط","Pressure"],cycles:["دورات التشغيل","Operating cycles"]};
  for(const [metric,label] of Object.entries(metrics)){
    const samples=readings.filter(r=>r.metric===metric);
    if(!samples.length)continue;
    const assets=new Set(samples.map(r=>r.assetId)),button=action(t(...label)+" · "+assets.size+" "+t("أصول","assets"),()=>{
      ctx.open(t(...label),samples.map(r=>({[t("الأصل","Asset")]:r.assetId,[t("القراءة","Reading")]:r.value,
        [t("الوحدة","Unit")]:r.unit,[t("وقت الرصد","Observed at")]:r.timestamp})));
    });
    panel.append(button);
  }
  if(!readings.length)panel.append(element("p",t("لا قراءات في النطاق المحدد.","No readings in the selected scope.")));
  return panel;
}
function developer(ctx,t){
  const root=element("div",undefined,"op-workspace"), all=ctx.db.integrationRuns;
  if(!Array.isArray(all)||!Array.isArray(ctx.db.agentRuns)||!Array.isArray(ctx.db.accessChecks)){
    root.append(element("p",t("تعذّرت قراءة السجلات التقنية المحلية.","The local technical registers could not be read.")));
    return root;
  }
  const systems=[...new Set(all.map(r=>r.system))], local=(r,key)=>ctx.lang==="en"?(r[key+"En"]||r[key]):r[key];
  const controls=element("div",undefined,"op-filters"), content=element("div");
  let scope="";
  const fmt=new Intl.NumberFormat(ctx.lang,{maximumFractionDigits:1});
  const caption=s=>s.ok?t("نجاح","Success"):t("فشل","Failed");
  const logs=items=>items.map(row=>({
    [t("الخدمة","Service")]:row.system,[t("وقت الرياض","Riyadh time")]:row.time,
    [t("المدة (مللي ثانية)","Duration (ms)")]:row.ms,[t("الحالة","Status")]:caption(row),
    [t("الفريق","Team")]:local(row,"owner")
  }));
  function draw(){
    const rows=all.filter(r=>!scope||scope===r.system), summary=runStats(rows);
    content.replaceChildren(totals([[t("تشغيلات الاختبار","Fixture runs"),summary.total],[t("تشغيلات فاشلة","Failed runs"),summary.failures],
      [t("زمن الاستجابة P95","P95 response time"),summary.p95===null?"—":fmt.format(summary.p95)+" ms"],[t("معدل النجاح","Success rate"),summary.total?fmt.format(100*(summary.total-summary.failures)/summary.total)+"%":"—"]]));
    const chart=group(t("زمن استجابة التكاملات","Integration latency"));
    for(const system of systems.filter(s=>!scope||s===scope)){
      const samples=rows.filter(r=>r.system===system), result=runStats(samples);
      const row=element("article",undefined,"op-job"), info=element("div");
      info.append(element("strong",system+" · "+local(samples[0],"owner")),element("small","P95 "+result.p95+" ms"));
      const bar=element("progress");bar.max=Math.max(...all.map(r=>r.ms));bar.value=result.p95;
      bar.setAttribute("aria-label",system+" P95");info.append(bar);
      row.append(info,action(t("سجل التشغيل","View runs"),()=>ctx.open(system,logs(samples))));chart.append(row);
    }
    const alerts=group(t("الأعطال التي تتطلب متابعة","Exceptions requiring review"));
    for(const row of rows.filter(r=>!r.ok)){
      alerts.append(action(row.system+" · "+row.time+" · "+t("انتهت مهلة مزامنة السجل","Record sync timed out"),
        ()=>ctx.open(t("تفاصيل التشغيل التجريبي","Fixture run details"),[{...logs([row])[0],
          [t("الإجراء","Action")]:t("مطابقة إيصال المزامنة قبل إعادة المحاولة.","Reconcile the sync receipt before retry."),
          [t("البيئة","Environment")]:t("محاكاة محلية","Local simulation")}])));
    }
    if(!summary.total)alerts.append(element("p",t("لا توجد تشغيلات ضمن النطاق المحدد.","No runs were recorded in this scope.")));
    else if(!summary.failures)alerts.append(element("p",t("نجحت كل تشغيلات هذه العينة.","All runs in this sample succeeded.")));
    const security=group(t("مراجعة الصلاحيات التجريبية","Simulated access checks"));
    const checks=ctx.db.accessChecks;
    security.append(action(t("عرض نتائج سيناريوهات الوصول","View access scenarios")+" · "+checks.length,()=>ctx.open(t("سيناريوهات صلاحيات البايلوت","Pilot access scenarios"),
      checks.map(r=>({[t("الضابط","Control")]:local(r,"control"),[t("الحدث","Event")]:local(r,"event"),
        [t("نتيجة المثال","Fixture result")]:r.result==="allowed"?t("سماح","Allowed"):t("منع","Denied")})))));
    const agents=group(t("أداء وكلاء التشغيل","Workflow agent performance"));
    const agentRows=ctx.db.agentRuns.filter(r=>!scope||r.system===scope);
    for(const agent of [...new Set(agentRows.map(r=>r.agent))]){
      const samples=agentRows.filter(r=>r.agent===agent), successful=samples.filter(r=>r.ok).length, label=local(samples[0],"agent");
      agents.append(action(label+" · "+successful+" / "+samples.length,()=>ctx.open(label,samples.map(r=>({
        [t("النظام","System")]:r.system,[t("وقت الرياض","Riyadh time")]:r.time,[t("المدة","Duration (ms)")]:r.ms,
        [t("الحالة","Status")]:caption(r)})))));
    }
    content.append(chart,alerts,sensorPanel(ctx,t),agents,security);
  }
  controls.append(select(t("نظام الاختبار","Fixture system"),[["",t("كل التكاملات","All integrations")],...systems.map(name=>[name,name])],"",v=>{scope=v;draw();}));
  root.append(element("p",t("بيئة محاكاة محلية · أوقات العينة بتوقيت الرياض.","Local simulation · sample timestamps use Riyadh time."),"op-status"),controls,content);draw();return root;
}
export function renderOperations(ctx){
  const en=ctx.lang==="en",t=(ar,english)=>en?english:ar;
  const local=(row,key="name")=>row?((en?row[key+"En"]:row[key])||row[key]||row[key+"En"]||""):"";
  if(ctx.role==="technician")return technician(ctx,t,local);
  if(ctx.role==="developer")return developer(ctx,t);
  throw Error("Unsupported operations workspace");
}
