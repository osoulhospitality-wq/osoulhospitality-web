const element=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text!==null && text!==undefined)el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
const dates=/^\d{4}-\d{2}-\d{2}$/;
const amount=rows=>rows.reduce((sum,r)=>sum+Math.round(r.amount*100),0)/100;
const complete=job=>job.status==="completed";
const rate=(numerator,denominator)=>denominator?100*numerator/denominator:null;

export function qualityOf(jobs) {
  const done=jobs.filter(complete);
  const timed=done.filter(j=>dates.test(j.dueDate)&&dates.test(j.completedOn));
  const scored=done.filter(j=>Number.isFinite(j.qualityScore)&&j.qualityScore>=0&&j.qualityScore<=100);
  const returned=j=>j.rework===true || j.events?.some(e=>e.action==="return");
  const assessed=done.filter(j=>typeof j.rework==="boolean" || returned(j));
  return {timed,scored,assessed,delivery:rate(timed.filter(j=>j.completedOn<=j.dueDate).length,timed.length),
    quality:scored.length?scored.reduce((sum,j)=>sum+j.qualityScore,0)/scored.length:null,
    rework:rate(assessed.filter(returned).length,assessed.length)};
}

export function costBridge(history,period,sites){
  const steps=[],included=[];
  for(const site of sites){
    const matches=history.filter(row=>row.period===period && row.siteId===site.id);
    if(matches.length!==1 || ![matches[0].budget,matches[0].expense].every(v=>Number.isFinite(v)&&v>=0))continue;
    included.push(matches[0]);
    steps.push({site,variance:(Math.round(matches[0].expense*100)-Math.round(matches[0].budget*100))/100,record:matches[0]});
  }
  const total=key=>included.reduce((sum,row)=>sum+Math.round(row[key]*100),0)/100;
  return {steps,included,budget:total("budget"),actual:total("expense")};
}

export function contractEconomics(contracts,sites,asOf){
  const current=contracts.filter(c=>c.status==="active" && dates.test(c.startDate) && dates.test(c.endDate) && c.startDate<=asOf && asOf<=c.endDate);
  const priced=rows=>rows.length && rows.every(c=>Number.isFinite(c.annualValue)&&c.annualValue>=0)
    ? rows.reduce((sum,c)=>sum+Math.round(c.annualValue*100),0) : null;
  return sites.map(site=>{
    const scoped=current.filter(c=>c.siteId===site.id);
    const income=priced(scoped.filter(c=>c.type==="customer")),direct=priced(scoped.filter(c=>c.type==="supplier"));
    return {site,contracts:scoped,annualIncome:income===null?null:income/100,annualDirectCost:direct===null?null:direct/100,
      contribution:income===null||direct===null?null:(income-direct)/100};
  });
}

export function renderCommercial(ctx) {
  const {db,lang}=ctx, ar=!String(lang).startsWith("en");
  const t=(a,b)=>ar?a:b, num=new Intl.NumberFormat(ar?"ar-SA":"en-GB",{maximumFractionDigits:1});
  const currency=new Intl.NumberFormat(ar?"ar-SA":"en-GB",{style:"currency",currency:"SAR",maximumFractionDigits:2});
  const money=v=>currency.format(v),none=t("بيانات غير كافية","Insufficient data");
  const name=r=>r && (ar?r.name||r.title:r.nameEn||r.titleEn)||r?.id||"—";
  const rateText=n=>n===null?"—":num.format(n)+"%";
  const vendorMode=ctx.role==="vendor",siteIds=new Set(ctx.sites.map(s=>s.id));
  const sites=ctx.sites;
  const vendors=vendorMode?db.vendors.filter(v=>v.id===ctx.vendorId):db.vendors;
  const owns=r=>siteIds.has(r.siteId) && (!vendorMode || (ctx.vendorId && r.vendorId===ctx.vendorId));
  const contracts=db.contracts.filter(r=>owns(r)&&(!vendorMode||r.type==="supplier"));
  const jobs=db.jobs.filter(owns);
  const invoices=db.invoices.filter(r=>owns(r) && dates.test(r.date) && r.date<=db.asOf && (!vendorMode||r.type==="expense"));
  const root=element("div",null,"commercial-workspace");
  const heading=element("header");
  heading.append(element("h2",vendorMode?t("مكتب مقدم الخدمة","Service provider desk"):t("محفظة أصول الضيافة","Osoul portfolio")),
    element("p",vendorMode?name(vendors[0])+" · "+db.asOf:t("العقود والأداء المالي وجودة التنفيذ","Agreements, financial performance and delivery quality")+" · "+db.asOf));
  root.append(heading);
  if(vendorMode&&!vendors.length){root.append(element("p",t("اختر مقدم خدمة مسندًا لهذا النطاق.","Select a provider assigned to this scope.")));return root;}
  const clickable=(text,fn,cls)=>{const b=element("button",text,cls);b.type="button";b.onclick=fn;return b;};
  const siteName=id=>name(sites.find(s=>s.id===id));
  const jobRows=records=>records.map(j=>({[t("الأمر","Order")]:j.id,[t("المبنى","Facility")]:siteName(j.siteId),[t("المهمة","Task")]:name(j),
    [t("الاستحقاق","Due")]:j.dueDate,[t("الإنجاز","Completed")]:j.completedOn||"—",[t("الجودة / ١٠٠","Quality / 100")]:complete(j)?j.qualityScore??"—":"—"}));
  const invoiceRows=records=>records.map(i=>({[t("الفاتورة","Invoice")]:i.id,[t("المبنى","Facility")]:siteName(i.siteId),[t("العقد","Agreement")]:i.contractId,
    [t("القيمة","Amount")]:money(i.amount),[t("تاريخ الإصدار","Issued")]:i.date,[t("الاستحقاق","Due")]:i.dueDate}));
  const contractRows=records=>records.map(c=>({[t("العقد","Agreement")]:name(c),[t("المرجع","Reference")]:c.id,[t("المبنى","Facility")]:siteName(c.siteId),
    [t("القيمة السنوية","Annual value")]:Number.isFinite(c.annualValue)?money(c.annualValue):"—",[t("بداية العقد","Starts")]:c.startDate,[t("النهاية","Ends")]:c.endDate}));
  const cards=element("div",null,"commercial-kpis");
  const card=(label,value,context,rows)=>{const b=clickable(null,()=>ctx.open(label,rows),"commercial-kpi");b.append(element("span",label),element("strong",value),element("small",context));cards.append(b);};
  const supplier=contracts.filter(c=>c.type==="supplier"),customer=contracts.filter(c=>c.type==="customer");
  const payable=invoices.filter(i=>i.type==="expense" && ["due","overdue"].includes(i.status));
  const receivable=invoices.filter(i=>i.type==="income" && ["due","overdue"].includes(i.status));
  const late=jobs.filter(j=>!complete(j)&&dates.test(j.dueDate)&&j.dueDate<db.asOf);
  const regular=vendorMode?supplier:customer;
  card(vendorMode?t("عقودي المسندة","Assigned agreements"):t("عقود العملاء","Customer agreements"),num.format(regular.length),
    t("السجلات ضمن النطاق","Records in scope"),contractRows(regular));
  const priced=regular.filter(c=>Number.isFinite(c.annualValue));
  card(t("القيمة السنوية للعقود","Annual agreement value"),priced.length?money(priced.reduce((s,c)=>s+Math.round(c.annualValue*100),0)/100):"—",
    t("تغطية التسعير","Pricing coverage")+" "+priced.length+"/"+regular.length,contractRows(priced));
  card(vendorMode?t("فواتير بانتظار السداد","Invoices awaiting payment"):t("مستحقات إيرادات الإقامة للمنشآت","Open facility lodging receivables"),money(amount(vendorMode?payable:receivable)),
    t("الرصيد في تاريخ العرض","Outstanding at snapshot"),invoiceRows(vendorMode?payable:receivable));
  card(t("أعمال تجاوزت الموعد","Past-due work"),num.format(late.length),t("أوامر ما زالت مفتوحة","Orders still open"),jobRows(late));
  const hero=element("section",null,"fm-commercial-overview");
  const lead=element("div",null,"fm-commercial-lead"),plot=element("div",null,"fm-commercial-plot");
  const plotBars=(title,caption,rows)=>{
    plot.append(element("h4",title),element("p",caption));
    const max=Math.max(1,...rows.map(r=>Math.abs(r.value)));
    for(const r of rows){
      const b=clickable(null,()=>ctx.open(r.label,r.records),"fm-commercial-bar");
      const bar=element("progress");bar.max=max;bar.value=Math.abs(r.value);bar.setAttribute("aria-hidden","true");
      b.append(element("span",r.label),element("b",r.display),bar);plot.append(b);
    }
    if(!rows.length)plot.append(element("p",none));
  };
  if(vendorMode){
    const from=new Date(db.asOf+"T00:00:00Z");from.setUTCDate(from.getUTCDate()-29);
    const start=from.toISOString().slice(0,10);
    const evidence=qualityOf(jobs.filter(j=>j.completedOn>=start&&j.completedOn<=db.asOf));
    const title=t("الإنجاز في الموعد خلال ٣٠ يومًا","On-time completion in the last 30 days");
    lead.append(element("h3",title),element("strong",rateText(evidence.delivery)),
      element("small",start+" — "+db.asOf+" · "+num.format(evidence.timed.length)+" "+t("أعمال مكتملة ذات موعد موثق","completed jobs with due dates")));
    if(evidence.timed.length)lead.append(clickable(t("فحص مواعيد الأوامر","Inspect completion dates"),()=>ctx.open(title,jobRows(evidence.timed))));
    const groups=[["open",t("لم يبدأ","Not started")],["in_progress",t("جارٍ تنفيذها","In progress")],["returned",t("معادة للتصحيح","Returned for correction")],["submitted",t("مرفوعة للمراجعة","Awaiting review")]];
    const state=j=>j.status==="in_progress" && j.events?.at(-1)?.action==="return"?"returned":j.status;
    plotBars(t("الأعمال المفتوحة حسب المرحلة","Open work by stage"),t("افتح المرحلة لعرض الأوامر المسندة","Select a stage to inspect assigned orders"),
      groups.map(([key,label])=>{const records=jobs.filter(j=>state(j)===key);return {label,records:jobRows(records),value:records.length,display:num.format(records.length)};}));
  }else{
    const measured=contractEconomics(contracts,sites,db.asOf).filter(r=>r.contribution!==null);
    const total=measured.reduce((sum,r)=>sum+Math.round(r.contribution*100),0)/100;
    const title=t("المساهمة السنوية المتوقعة","Projected annual contribution");
    lead.append(element("h3",title),element("strong",measured.length?money(total):"—"),
      element("small",t("عقود العملاء بعد تكلفة عقود الموردين المباشرة وقبل المصاريف العامة","Customer agreements less direct supplier contracts, before overhead")));
    if(measured.length)lead.append(clickable(t("مراجعة العقود المحتسبة","Inspect contributing agreements"),()=>ctx.open(title,contractRows(measured.flatMap(r=>r.contracts)))));
    const ranked=[...measured].sort((a,b)=>b.annualIncome-a.annualIncome).slice(0,5);
    plotBars(t("توزيع قيمة عقود العملاء السنوية","Annual customer agreement value by facility"),
      t("أعلى المباني ذات بيانات دخل وتكلفة مكتملة","Top buildings with both fee and cost coverage")+" · "+num.format(measured.length)+"/"+num.format(sites.length),
      ranked.map(r=>({label:name(r.site),value:r.annualIncome,display:money(r.annualIncome),records:contractRows(r.contracts.filter(c=>c.type==="customer"))})));
  }
  hero.append(lead,plot);root.append(hero);
  root.append(cards);
  const panel=title=>{const p=element("section",null,"commercial-panel");p.append(element("h3",title));return p;};
  const ledger=(headers,rows)=>{
    const scroll=element("div",null,"commercial-table"),table=element("table"),thead=element("thead"),tr=element("tr");
    for(const text of headers){const th=element("th",text);th.scope="col";tr.append(th);}
    thead.append(tr);table.append(thead);
    const body=element("tbody");
    for(const cells of rows){const tr=element("tr");for(const val of cells){const td=element("td");if(val?.nodeType===1)td.append(val);else td.textContent=val??"—";tr.append(td);}body.append(tr);}
    table.append(body);scroll.append(table);return scroll;
  };
  if(ctx.role==="osoul"){
    const queue=panel(t("مراجعة أدلة الفنيين","Technician evidence review"));
    const pending=jobs.filter(j=>j.status==="submitted");
    queue.append(element("p",t("أعمال بانتظار قرار الجودة","Awaiting quality review")+" · "+num.format(pending.length)));
    for(const job of pending){
      const entry=element("details"),form=element("form"),note=element("textarea"),feedback=element("p");
      const caption=element("label",t("ملاحظة المراجع","Reviewer note"));
      note.maxLength=500;caption.append(note);feedback.setAttribute("role","status");
      entry.append(element("summary",[siteName(job.siteId),name(job),job.id].join(" · ")));
      const evidence=typeof job.evidence==="string"?job.evidence.trim():"";
      const evidenceLine=(title,value)=>entry.append(element("p",title+" · "+value));
      evidenceLine(t("مرجع الأصل","Asset"),job.assetId||"—");
      evidenceLine(t("دليل الإنجاز المرفوع","Submitted completion evidence"),evidence||t("الدليل غير متوفر","Evidence unavailable"));
      const submission=job.events?.filter(e=>e.action==="submit").at(-1);
      if(submission)evidenceLine(t("وقت الرفع","Submitted at"),submission.at);
      const decide=async action=>{
        const reviewNote=note.value.trim();
        if(action==="return" && !reviewNote){feedback.textContent=t("اذكر سبب الإعادة حتى يتمكن الفني من تصحيحه.","Enter a return reason for the technician.");note.focus();return;}
        accept.disabled=sendBack.disabled=true;
        try{
          const {updateDemoJob}=await import("./data.js");
          await updateDemoJob({jobId:job.id,role:"osoul",action,reviewNote,expectedVersion:job.version??0});
          feedback.textContent=t("سُجّل قرار المراجعة.","Review decision recorded.");await ctx.refresh();
        }catch{
          feedback.textContent=t("تعذر حفظ القرار. حدّث السجلات وراجع حالة الأمر قبل المحاولة مجددًا.","Decision could not be recorded. Refresh the records and check the job before retrying.");
          reload.hidden=false;
        }
      };
      const accept=clickable(t("اعتماد الإنجاز","Accept completion"),()=>decide("accept"));
      accept.disabled=!evidence;
      const sendBack=clickable(t("إعادة إلى الفني","Return to technician"),()=>decide("return"));
      const reload=clickable(t("تحديث الحالة","Refresh status"),()=>ctx.refresh());reload.hidden=true;
      form.onsubmit=event=>event.preventDefault();form.append(caption,accept,sendBack,feedback,reload);entry.append(form);queue.append(entry);
    }
    const decisions=jobs.flatMap(j=>(j.events||[]).filter(e=>["accept","return"].includes(e.action)).map(e=>({
      [t("أمر العمل","Work order")]:j.id,[t("المبنى","Facility")]:siteName(j.siteId),
      [t("القرار","Decision")]:e.action==="return"?t("أعيد للتصحيح","Returned"):t("اعتمد","Accepted"),
      [t("ملاحظة المراجع","Reviewer note")]:e.reviewNote||"—",[t("وقت المراجعة","Reviewed at")]:e.at
    })));
    const auditTitle=t("قرارات الجودة المسجلة","Recorded quality decisions");
    queue.append(clickable(auditTitle+" · "+num.format(decisions.length),()=>ctx.open(auditTitle,decisions)));
    root.append(queue);
  }
  if(!vendorMode){
    const clients=Array.from(new Set(customer.map(c=>c.clientId)));
    const covered=panel(t("عقود العملاء والمباني","Customer and facility agreements"));
    covered.append(ledger([t("العميل","Client"),t("المباني","Facilities"),t("العقود","Agreements"),t("القيمة السنوية المسجلة","Recorded annual value")],clients.map(id=>{
      const rows=customer.filter(c=>c.clientId===id),priced=rows.filter(c=>Number.isFinite(c.annualValue));
      const label=name((db.clients||[]).find(c=>c.id===id))==="—"?id:name(db.clients.find(c=>c.id===id));
      return [clickable(label,()=>ctx.open(label,contractRows(rows))),new Set(rows.map(c=>c.siteId)).size,rows.length,priced.length?money(priced.reduce((sum,c)=>sum+Math.round(c.annualValue*100),0)/100):"—"];
    })));
    root.append(covered);
    const economics=panel(t("المساهمة السنوية المتوقعة للعقود","Projected annual contract contribution"));
    const economicsRows=contractEconomics(contracts,sites,db.asOf);
    const known=economicsRows.filter(r=>r.contribution!==null);
    const totalContribution=known.reduce((sum,r)=>sum+Math.round(r.contribution*100),0)/100;
    economics.append(element("p",t("القيمة السنوية لعقود العملاء السارية مطروحًا منها قيمة عقود الموردين المباشرة في الموقع نفسه. التقدير قبل الرواتب والمصاريف العامة والضرائب.","Annual customer agreement value less annual direct supplier agreements at the same site. The estimate precedes payroll, overhead and taxes.")));
    economics.append(element("strong",known.length?money(totalContribution):"—"),element("span",t(" · تغطية المباني "," · Facilities covered ")+known.length+"/"+sites.length));
    const currencyOrMissing=v=>v===null?"—":money(v);
    economics.append(ledger([t("المبنى","Facility"),t("عقود أصول السنوية","Annual customer agreements"),t("عقود الموردين المباشرة","Direct supplier agreements"),t("المساهمة قبل المصاريف العامة","Contribution before overhead")],economicsRows.map(r=>[
      clickable(name(r.site),()=>ctx.open(name(r.site),contractRows(r.contracts))),currencyOrMissing(r.annualIncome),currencyOrMissing(r.annualDirectCost),currencyOrMissing(r.contribution)])));
    const horizon=new Date(db.asOf+"T00:00:00Z");horizon.setUTCDate(horizon.getUTCDate()+90);
    const until=horizon.toISOString().slice(0,10);
    const renewals=customer.filter(c=>c.status==="active" && c.startDate<=db.asOf && c.endDate>=db.asOf && c.endDate<=until);
    const renew=panel(t("فرص التجديد خلال ٩٠ يومًا","Renewal opportunities within 90 days"));
    const renewalTitle=t("عقود العملاء التي تقترب نهايتها","Customer agreements approaching expiry");
    renew.append(element("p",db.asOf+" — "+until),clickable(renewalTitle+" · "+num.format(renewals.length),()=>ctx.open(renewalTitle,contractRows(renewals))));
    root.append(economics,renew);
    const months=[...new Set(db.history.filter(h=>siteIds.has(h.siteId)&&h.period<=db.asOf.slice(0,7)).map(h=>h.period))].sort().reverse();
    const bridge=panel(t("من ميزانية التشغيل إلى المصروف الفعلي","Operating budget to actual spend")),mount=element("div");
    const select=element("select"),label=element("label",t("شهر المقارنة","Comparison month"));
    for(const m of months){const op=element("option",m);op.value=m;select.append(op);}
    const draw=m=>{
      mount.replaceChildren();
      const report=costBridge(db.history,m,sites);
      mount.append(element("p",t("مبانٍ بميزانية ومصروف من الشهر نفسه","Facilities with same-month budget and spend")+" "+report.included.length+"/"+sites.length));
      if(!report.included.length){mount.append(element("p",none));return;}
      let start=report.budget;
      const steps=[{title:t("ميزانية التشغيل","Operating budget"),start:0,end:start,total:true,rows:report.included},...report.steps.map(x=>{
        const begin=start;start=(Math.round(start*100)+Math.round(x.variance*100))/100;
        return {title:name(x.site),start:begin,end:start,rows:[x.record]};}),
        {title:t("المصروف الفعلي","Actual spend"),start:0,end:report.actual,total:true,rows:report.included}];
      const max=Math.max(1,...steps.flatMap(s=>[s.start,s.end])),chart=element("div",null,"commercial-waterfall");
      for(const s of steps){const delta=s.end-s.start;
        const row=clickable(null,()=>ctx.open(s.title,s.rows.map(r=>({[t("المنشأة","Site")]:siteName(r.siteId),[t("الشهر","Month")]:r.period,
          [t("الميزانية","Budget")]:money(r.budget),[t("المصروف","Spend")]:money(r.expense)}))),"commercial-row");
        const track=element("span",null,"commercial-track"),seg=element("i",null,"commercial-segment "+(s.total?"total":delta>0?"over":"under"));
        seg.style.insetInlineStart=100*Math.min(s.start,s.end)/max+"%";seg.style.width=100*Math.abs(delta)/max+"%";
        track.setAttribute("aria-hidden","true");track.append(seg);
        row.append(element("span",s.title),track,element("b",(delta>0&&!s.total?"+":"")+money(delta),"commercial-money"));chart.append(row);
      }
      mount.append(chart);
    };
    select.onchange=()=>draw(select.value);label.append(select);bridge.append(label,mount);draw(months[0]);root.append(bridge);
  }
  const score=panel(t("جودة التنفيذ والالتزام بالمواعيد","Delivery quality and timeliness"));
  const population=t("تُحسب النسب للأوامر المكتملة ذات دليل القياس، حتى ","Rates use completed orders with measurement records through ")+db.asOf;
  score.append(element("p",population));
  const drill=(label,rows,score)=>clickable(score,()=>ctx.open(label,jobRows(rows)));
  const eligibleVendors=vendors.filter(v=>supplier.some(c=>c.vendorId===v.id)||jobs.some(j=>j.vendorId===v.id));
  score.append(ledger([t("مقدم الخدمة","Provider"),t("إنجاز في الموعد","On-time delivery"),t("الجودة / ١٠٠","Quality / 100"),t("إعادة العمل","Rework")],eligibleVendors.map(v=>{
    const q=qualityOf(jobs.filter(j=>j.vendorId===v.id && (!j.completedOn||j.completedOn<=db.asOf)));
    return [name(v),drill(name(v),q.timed,rateText(q.delivery)),drill(name(v),q.scored,q.quality===null?"—":num.format(q.quality)),drill(name(v),q.assessed,rateText(q.rework))];
  })));
  if(!eligibleVendors.length)score.append(element("p",none));root.append(score);
  const actions=panel(t("قائمة المتابعة","Action register"));
  const action=(title,list,map)=>actions.append(clickable(title+" · "+num.format(list.length),()=>ctx.open(title,map(list)),"commercial-row"));
  action(t("أوامر تجاوزت موعدها","Past-due orders"),late,jobRows);
  action(t("أعمال مفتوحة","Open work"),jobs.filter(j=>!complete(j)),jobRows);
  action(t("فواتير الموردين المتأخرة","Past-due supplier invoices"),payable.filter(i=>dates.test(i.dueDate)&&i.dueDate<db.asOf),invoiceRows);
  if(!vendorMode)action(t("عقود الموردين","Supplier agreements"),supplier,contractRows);
  root.append(actions);return root;
}
