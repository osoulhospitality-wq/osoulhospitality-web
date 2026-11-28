// Training rule: corroborate consecutive rising cooling readings with outstanding work.
export function inspectionSignals(db){
  const result=[];
  for(const asset of db.assets.filter(a=>a.system==="hvac")){
    const readings=db.telemetry.filter(r=>r.assetId===asset.id && r.metric==="temperature" && r.unit==="°C" && Number.isFinite(r.value)).sort((a,b)=>a.timestamp.localeCompare(b.timestamp)).slice(-4);
    if(readings.length!==4)continue;
    const end=readings[3], start=readings[0];
    if(!readings.every((r,i)=>i===0 || (r.value>readings[i-1].value && Date.parse(r.timestamp)>Date.parse(readings[i-1].timestamp))))continue;
    const jobs=db.jobs.filter(j=>j.assetId===asset.id && ["emergency","corrective"].includes(j.type) && ["open","in_progress"].includes(j.status));
    if(!jobs.length)continue;
    const unit=db.units.find(u=>u.id===asset.unitId);
    const monthly=db.history.find(h=>h.siteId===asset.siteId && h.period===db.asOf.slice(0,7));
    result.push({asset,readings,jobs,delta:end.value-start.value,unit,nightScenario:monthly?.adr});
  }
  return result.sort((a,b)=>b.jobs.length-a.jobs.length || b.delta-a.delta || a.asset.id.localeCompare(b.asset.id));
}
export function conditionPanel(ctx){
  const {db,lang}=ctx,t=(ar,en)=>lang==="ar"?ar:en,name=r=>r?.[lang==="en"?"nameEn":"name"]||"—";
  const section=document.createElement("details");section.className="demo-calendar panel";
  const title=document.createElement("summary"),signals=inspectionSignals(db);
  title.textContent=t("فحوص استباقية مقترحة","Suggested condition inspections")+" · "+signals.length;section.append(title);
  const note=document.createElement("p");
  note.textContent=t("تُقترح مراجعة فنية عند ارتفاع أربع قراءات تبريد متتالية ووجود أمر تصحيحي أو طارئ مفتوح للأصل. تقدير أثر ليلة توقف واحدة يستخدم متوسط سعر الوحدة في المبنى، ويظل افتراضًا تجريبيًا.","Inspection is suggested when four successive cooling readings rise and the asset has open corrective or emergency work. A one-night outage scenario uses the facility’s average daily rate and is hypothetical.");
  section.append(note);
  for(const s of signals){
    const b=document.createElement("button");b.type="button";b.textContent=name(s.asset)+" · "+s.asset.code+" · +"+s.delta.toFixed(1)+" °C";
    b.onclick=()=>ctx.open(t("مراجعة مهندس الموقع","Site engineer review")+" · "+s.asset.code,s.readings.map((r,i)=>({
      [t("وقت القراءة","Read at")]:r.timestamp,[t("القراءة °م","Reading °C")]:r.value,[t("رقم الأصل","Asset")]:r.assetId,
      [t("الأوامر المرتبطة","Open work orders")]:s.jobs.map(j=>j.id).join(" · "),
      [t("الوحدة","Unit")]:name(s.unit),[t("قيمة ليلة مفترضة (ريال)","One-night scenario (SAR)")]:s.nightScenario??"—",
      [t("المصدر","Source")]:r.id
    })));section.append(b);
  }
  return section;
}
