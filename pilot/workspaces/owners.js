const pick = (row, key, en) => (en ? row?.[key+'En'] : row?.[key]) || row?.[key] || row?.[key+'En'] || '—';
const sum = (rows, key) => rows.length && rows.every(r=>Number.isFinite(r[key])) ? rows.reduce((acc,r)=>acc+r[key],0) : null;
const dayDiff = (a,b) => /^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b) ? (Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000 : null;
const active = row => !['closed','completed','done','resolved','approved','rejected','cancelled','mitigated','dismissed'].includes(row.status);
const priorityOrder = {critical:0,urgent:0,high:1,medium:2,normal:2,low:3};
const stableSort = (a,b) => (priorityOrder[a.priority]??4)-(priorityOrder[b.priority]??4) || String(a.dueDate||'9999').localeCompare(String(b.dueDate||'9999'));
const inScope=(rows,ids)=>(rows||[]).filter(r=>ids.has(r.siteId));
const firstPeriod = date => (date || '').slice(0,7);

export function ownerData(db,sites) {
  const ids=new Set((sites||[]).map(s=>typeof s==='string'?s:s.id));
  const selected=(db.sites || sites || []).filter(s=>ids.has(s.id));
  const tables=['assets','units','jobs','visits','risks','compliance','decisions','utilities','history','forecasts','contracts','employees','reviews','invoices'];
  const model=Object.fromEntries(tables.map(key=>[key,inScope(db[key],ids)]));
  model.sites=selected;model.asOf=db.asOf;
  model.decisions=model.decisions.filter(active).sort(stableSort);
  model.risks=model.risks.filter(active).sort(stableSort);
  model.overdue=model.jobs.filter(j=>active(j) && dayDiff(j.dueDate,db.asOf)<0 && dayDiff(j.dueDate,db.asOf)!==null);
  model.available=model.units.filter(u=>['ready','occupied'].includes(u.status));
  model.offline=model.units.filter(u=>u.status==='out_of_service');
  model.knownUnits=model.units.filter(u=>['ready','occupied','out_of_service'].includes(u.status));
  return model;
}

// Publish a portfolio total only when each selected building provided exactly one observation.
export function periodTotals(rows,sites,keys) {
  const ids=new Set(sites.map(s=>s.id));
  const groups=new Map();
  for(const row of rows) {
    if(!ids.has(row.siteId) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(row.period)) continue;
    if(!groups.has(row.period)) groups.set(row.period,[]);
    groups.get(row.period).push(row);
  }
  return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([period,records])=>{
    const coverage=new Set(records.map(r=>r.siteId)).size;
    const complete=ids.size>0 && coverage===ids.size && records.length===ids.size;
    return {period,records,coverage,complete,...Object.fromEntries(keys.map(k=>[k,complete?sum(records,k):null]))};
  });
}

export function riskCell(rows,band,horizon,date) {
  return rows.filter(r=>{
    const severity=r.priority==='normal'?'medium':r.priority==='urgent'?'critical':r.priority;
    const days=dayDiff(r.dueDate,date);
    const due=days===null?'undated':days<0?'overdue':days<=30?'next':'later';
    return band===severity && horizon===due;
  });
}

export function assetHealth(assets) {
  const readable=new Set(['available','attention','out_of_service','offline','under_maintenance']);
  const known=assets.filter(a=>readable.has(a.status)).length;
  const available=assets.filter(a=>a.status==='available').length;
  return {known,total:assets.length,available,index:known && known===assets.length ? 100*available/known : null};
}

export function ratingTrends(reviews,asOf) {
  const groups=new Map();
  for(const r of reviews){
    const age=dayDiff(asOf,r.date);
    if(age===null||age<0||age>=56||!r.platform||!Number.isFinite(r.maxScore)||r.maxScore<=0||
      !Number.isFinite(r.score)||r.score<0||r.score>r.maxScore)continue;
    const key=JSON.stringify([r.platform,r.maxScore]);
    if(!groups.has(key)) groups.set(key,{platform:r.platform,scale:r.maxScore,current:[],prior:[]});
    groups.get(key)[age<28?'current':'prior'].push(r);
  }
  return [...groups.values()].sort((a,b)=>a.platform.localeCompare(b.platform)||a.scale-b.scale).map(g=>({
    ...g,currentMean:g.current.length?sum(g.current,'score')/g.current.length:null,priorMean:g.prior.length?sum(g.prior,'score')/g.prior.length:null
  }));
}

function node(tag,text,cls) {
  const el=document.createElement(tag);
  if(text!==null && text!==undefined) el.textContent=String(text);
  if(cls) el.className=cls;
  return el;
}

export function renderOwners(ctx) {
  const en=ctx.lang==='en', t=(ar,english)=>en?english:ar, model=ownerData(ctx.db,ctx.sites);
  const {sites,assets,units,jobs,decisions,risks,asOf}=model;
  const siteMap=new Map(sites.map(s=>[s.id,pick(s,'name',en)]));
  const assetMap=new Map(assets.map(a=>[a.id,a]));
  const n=(v,d=0)=>Number.isFinite(v)?new Intl.NumberFormat(en?'en-GB':'ar-SA-u-nu-latn',{maximumFractionDigits:d}).format(v):'—';
  const sar=v=>Number.isFinite(v)?n(v)+' '+t('ر.س','SAR'):'—';
  const pct=v=>Number.isFinite(v)?n(v,1)+'%':'—';
  const name=r=>pick(r,'name',en), title=r=>pick(r,'title',en), site=r=>siteMap.get(r.siteId)||'—';
  const dir=ctx.role==='portfolio';
  const root=node('section',null,'own-workbench');root.dir=en?'ltr':'rtl';
  const actions=(label,f,cls)=>{const b=node('button',label,cls);b.type='button';b.addEventListener('click',f);return b;};
  const numberRow=(label,value)=>{const v=node('div',null,'own-ledger');v.append(node('span',label),node('strong',value));return v;};
  const section=(label,description)=>{const s=node('section',null,'own-panel');s.append(node('h3',label));if(description)s.append(node('p',description,'own-note'));return s;};
  const dictionary={
    available:['متاح','Available'],lift:['المصاعد','Lifts'],soft:['النظافة','Housekeeping'],healthy:['سليم','Healthy'], operational:['عامل','Operational'], good:['جيد','Good'], critical:['حرج','Critical'], warning:['تنبيه','Warning'], watch:['تحت المتابعة','Watch'], attention:['يتطلب متابعة','Needs attention'], offline:['خارج الخدمة','Offline'], degraded:['متراجع','Degraded'], out_of_service:['خارج الخدمة','Out of service'], serviceable:['صالح للتشغيل','Serviceable'], under_maintenance:['تحت الصيانة','Under maintenance'], active:['ساري','Active'], ready:['جاهزة','Ready'],occupied:['مشغولة','Occupied'], low:['منخفض','Low'], normal:['اعتيادي','Normal'], medium:['متوسط','Medium'],high:['مرتفع','High'], urgent:['عاجل','Urgent'],open:['مفتوح','Open'],pending:['معلّق','Pending'],in_progress:['قيد التنفيذ','In progress'],completed:['مكتمل','Completed'],valid:['ساري','Valid'],expiring:['يقارب الانتهاء','Expiring'],expired:['منتهي','Expired'],compliant:['مستوفى','Compliant'], non_compliant:['غير مستوفى','Non-compliant'],review:['قيد المراجعة','Under review'], preventive:['وقائية','Preventive'],corrective:['تصحيحية','Corrective'],inspection:['كشف','Inspection'], emergency:['طارئة','Emergency'],customer:['عقد عميل','Customer'],supplier:['عقد مورد','Supplier'],scheduled:['مجدولة','Scheduled'],done:['منفذة','Done'],day:['نهاري','Day'],daily:['يومي','Daily'],monthly:['شهري','Monthly'],quarterly:['ربع سنوي','Quarterly'], HVAC:['التكييف والتهوية','HVAC'],electrical:['الكهرباء','Electrical'],plumbing:['السباكة','Plumbing'], fire:['الحريق','Fire'], lifts:['المصاعد','Lifts'], water:['المياه','Water'],hvac:['التكييف والتهوية','HVAC']
  };
  const tr=k=>dictionary[k]?t(...dictionary[k]):String(k||'—').replaceAll('_',' ');
  const c={
    site:t('المبنى','Building'),asset:t('الأصل','Asset'),ref:t('المرجع','Reference'),status:t('الحالة','Status'),system:t('النظام','System'),unit:t('الوحدة','Unit'),due:t('الاستحقاق','Due'),title:t('البند','Item'),prior:t('الأولوية','Priority'),owner:t('المسؤول','Owner'),cost:t('التكلفة','Cost'),period:t('الفترة','Period'),revenue:t('الإيرادات','Revenue'),expenses:t('المصروفات','Expenses'),energy:t('الكهرباء (ك.و.س)','Electricity (kWh)'),water:t('المياه (م³)','Water (m³)'),budget:t('الميزانية','Budget')
  };
  
  const mapDecision=r=>({[c.site]:site(r),[c.title]:title(r),[c.prior]:tr(r.priority),[c.due]:r.dueDate||'—',[c.owner]:pick(r,'owner',en),[c.status]:tr(r.status)});
  const mapAsset=r=>({[c.site]:site(r),[c.asset]:name(r),[c.ref]:r.code,[c.system]:tr(r.system),[c.status]:tr(r.status),[c.due]:r.nextDueOn||'—'});
  const mapUnit=r=>({[c.site]:site(r),[c.unit]:name(r),[t('الدور','Floor')]:r.floor,[c.status]:tr(r.status)});
  const mapJob=j=>({[c.site]:site(j),[c.title]:title(j),[c.asset]:name(assetMap.get(j.assetId)),[c.prior]:tr(j.priority),[c.status]:tr(j.status),[c.due]:j.dueDate||'—',[c.cost]:sar(j.cost)});
  const mapHistory=r=>({[c.site]:site(r),[c.period]:r.period,[c.revenue]:sar(r.revenue),[c.expenses]:sar(r.expense),
    ...(r.assumption?{[t('الإشغال المفترض','Scenario occupancy')]:pct(r.occupancy),[t('متوسط سعر الليلة','Average daily rate')]:sar(r.adr),[t('تاريخ السيناريو','Scenario date')]:r.asOf}:
      {[c.budget]:sar(r.budget),[t('حتى تاريخ','Through')]:r.through||'—'})});
  const mapMeter=r=>({[c.site]:site(r),[c.period]:r.period,[c.energy]:n(r.energyKwh),[c.water]:n(r.waterM3,1),[c.cost]:sar(Number.isFinite(r.electricityCost)&&Number.isFinite(r.waterCost)?r.electricityCost+r.waterCost:null)});
  const open=(label,rows,mapper)=>ctx.open(label,rows.map(mapper));
  const metric=(label,value,unit,rows,mapper)=>{
    const b=actions('',()=>open(label,rows,mapper),'own-metric');
    b.append(node('span',label),node('strong',value),node('small',unit));return b;
  };
  const hist=periodTotals(model.history,sites,['revenue','expense','budget','soldNights','availableNights']);
  const forecast=periodTotals(model.forecasts,sites,['revenue','expense']).filter(p=>p.period>firstPeriod(asOf));
  const utilities=periodTotals(model.utilities,sites,['energyKwh','waterM3']);
  const rowButton=(label,val,callback)=>{const b=actions('',callback,'own-list-button');b.append(node('span',label),node('strong',val));return b;};
  const actionTitle=t('قرارات بانتظار الاعتماد','Decisions awaiting approval');
  const decisionPanel=()=>{
    const p=section(actionTitle);
    if(!decisions.length){p.append(node('p',t('لا توجد قرارات مفتوحة في النطاق المحدد.','No open decisions in this scope.'),'own-note'));return p;}
    for(const r of decisions.slice(0,3)){
      const entry=actions('',()=>open(actionTitle,[r],mapDecision),'own-decision');
      entry.append(node('small',site(r)+' · '+tr(r.priority)),node('strong',title(r)),node('span',pick(r,'owner',en)+' · '+(r.dueDate||'—')));p.append(entry);
    }
    p.append(actions(t('جميع القرارات','All decisions')+' ('+n(decisions.length)+')',()=>open(actionTitle,decisions,mapDecision),'own-text-button'));return p;
  };

  function unitPanel(){
    const p=section(t('جاهزية الوحدات','Unit readiness'));
    const segments=[['ready',t('جاهزة','Ready'),'#318669'],['occupied',t('مشغولة','Occupied'),'#5b8194'],['out_of_service',t('خارج الخدمة','Out of service'),'#b77640']];
    const bar=node('div',null,'own-stack');bar.setAttribute('aria-hidden','true');
    for(const [key,label,color] of segments){
      const group=units.filter(r=>r.status===key);
      const segment=node('i');segment.style.background=color;segment.style.width=(units.length?100*group.length/units.length:0)+'%';bar.append(segment);
    }
    p.append(bar);
    for(const [key,label] of segments){const group=units.filter(r=>r.status===key);p.append(rowButton(label,n(group.length),()=>open(label,group,mapUnit)));}
    if(model.knownUnits.length!==units.length){const rows=units.filter(r=>!segments.some(x=>x[0]===r.status));p.append(rowButton(t('حالة أخرى أو غير مسجلة','Other or unrecorded status'),n(rows.length),()=>open(c.unit,rows,mapUnit)));}
    return p;
  }

  function assetPanel(){
    const p=section(t('حالة الأصول والأنظمة','Asset and system condition'),t('اختر حالة لعرض الأصل والنظام ومواعيد الصيانة.','Select a condition to inspect the equipment, system and maintenance date.'));
    const health=assetHealth(assets),label=t('مؤشر الإتاحة الفنية للأصول','Asset availability index');
    p.append(rowButton(label,pct(health.index),()=>open(label,assets,mapAsset)),node('p',t('مصدر المؤشر: حالة سجل الأصل. الأصول المسجلة «متاح» ÷ إجمالي الأصول.','Source: asset register condition. Assets recorded as available divided by all registered assets.')+' · '+n(health.available)+' / '+n(health.total)+' · '+asOf,'own-note'));
    const groups=new Map();
    for(const a of assets){const k=a.status||'unknown';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(a);}
    const list=[...groups].sort((a,b)=>b[1].length-a[1].length);
    if(!list.length)p.append(node('p',t('لا توجد أصول مسجلة في النطاق المحدد.','No assets recorded in this scope.'),'own-note'));
    for(const [key,rows] of list){
      const b=actions('',()=>open(tr(key),rows,mapAsset),'own-bar-button'),bar=node('span',null,'own-track'),fill=node('i');
      fill.style.width=(100*rows.length/assets.length)+'%';bar.append(fill);b.append(node('span',tr(key)),bar,node('strong',n(rows.length)));p.append(b);
    }
    return p;
  }

  function heatmap(){
    const p=section(t('خريطة متابعة المخاطر','Risk follow-up heatmap'),t('عدد المخاطر المفتوحة حسب أولويتها وموعد معالجتها. اختر خلية لمراجعة السجل.','Open risks by priority and mitigation deadline. Select a cell to inspect the register.'));
    const table=node('table',null,'own-heatmap'),thead=node('thead'),trh=node('tr'),th=node('th',c.prior);th.scope='col';trh.append(th);
    const horizons=[['overdue',t('متأخر','Overdue')],['next',t('خلال ٣٠ يومًا','Due in 30 days')],['later',t('لاحقًا','Later')],['undated',t('بلا تاريخ','Undated')]];
    for(const [,label] of horizons){const x=node('th',label);x.scope='col';trh.append(x);}
    thead.append(trh);table.append(thead);const body=node('tbody');
    const bands=['critical','high','medium','low'];
    for(const band of bands) {
      const line=node('tr'),header=node('th',tr(band));header.scope='row';line.append(header);
      for(const [horizon,label] of horizons){
        const rows=riskCell(risks,band,horizon,asOf),td=node('td');
        const cell=actions(n(rows.length),()=>open(tr(band)+' · '+label,rows,mapDecision),'own-heat');
        cell.dataset.level=rows.length?band:'empty';cell.setAttribute('aria-label',tr(band)+' · '+label+' · '+n(rows.length));td.append(cell);line.append(td);
      }
      body.append(line);
    }
    table.append(body);p.append(table);
    p.append(actions(t('سجل المخاطر','Risk register')+' ('+n(risks.length)+')',()=>open(t('سجل المخاطر','Risk register'),risks,mapDecision),'own-text-button'));return p;
  }

  function severityMatrix(){
    const p=section(t('احتمالية المخاطر وأثرها','Risk likelihood and impact'),t('المحور الرأسي للأثر والأفقي للاحتمال. كل خلية تعرض عدد المخاطر المسجلة عند تلك الدرجة.','Vertical axis: impact. Horizontal axis: likelihood. Each cell counts open risks at that rating.'));
    const table=node('table',null,'own-heatmap'),head=node('thead'),r=node('tr'),corner=node('th',t('الأثر / الاحتمال','Impact / likelihood'));
    corner.scope='col';r.append(corner);for(let i=1;i<=5;i++){const th=node('th',n(i));th.scope='col';r.append(th);}head.append(r);table.append(head);
    const body=node('tbody');
    for(let impact=5;impact>=1;impact--){
      const row=node('tr'),key=node('th',n(impact));key.scope='row';row.append(key);
      for(let likelihood=1;likelihood<=5;likelihood++){
        const records=risks.filter(r=>r.likelihood===likelihood&&r.impact===impact);
        const label=t('أثر','Impact')+' '+impact+' · '+t('احتمال','Likelihood')+' '+likelihood;
        const b=actions(n(records.length),()=>open(label,records,mapDecision),'own-heat');
        const score=impact*likelihood;b.dataset.level=!records.length?'empty':score>=15?'critical':score>=9?'high':score>=4?'medium':'low';
        b.setAttribute('aria-label',label+' · '+records.length);const td=node('td');td.append(b);row.append(td);
      }body.append(row);
    }table.append(body);p.append(table);return p;
  }

  function buildingComparison(){
    const p=section(t('مقارنة المباني','Building comparison'),t('جاهزية الوحدات = الوحدات الجاهزة والمشغولة ÷ الوحدات المسجلة.','Unit readiness = ready and occupied units divided by registered units.'));
    for(const s of sites){
      const all=units.filter(u=>u.siteId===s.id),available=model.available.filter(u=>u.siteId===s.id).length,known=model.knownUnits.filter(u=>u.siteId===s.id).length;
      const valid=all.length && known===all.length;
      const b=actions('',()=>open(name(s)+' · '+c.unit,all,mapUnit),'own-bar-button');
      const track=node('span',null,'own-track'),bar=node('i');bar.style.width=(valid?available*100/all.length:0)+'%';
      track.append(bar);b.append(node('span',name(s)),track,node('strong',valid?pct(available*100/all.length):'—'));p.append(b);
    }return p;
  }

  function monthlyPanel(periods,projected){
    const label=projected?t('سيناريو الإيرادات والمصروفات','Revenue and expense outlook'):t('اتجاه الإيرادات والمصروفات','Revenue and expense trend');
    const p=section(label,projected?t('قيم السيناريو المسجل بعد تاريخ التقرير. تُعرض منفصلة عن النتائج المحققة.','Recorded scenario after the reporting date. Shown separately from actual results.'):t('إجمالي كل شهر من السجل المالي للمباني المحددة.','Monthly totals from the financial records of the selected buildings.'));
    const cols=periods.slice(-6),max=Math.max(1,...cols.flatMap(x=>[x.revenue,x.expense]).filter(Number.isFinite));
    if(!projected && cols.at(-1)?.records[0]?.through) p.append(node('small',t('آخر فترة حتى','Latest period through')+' '+cols.at(-1).records[0].through,'own-note'));
    if(projected) p.append(node('small',t('سيناريو تخطيطي؛ لا تتوفر درجة ثقة معايرة.','Planning scenario. A calibrated confidence interval is unavailable.'),'own-note'));
    if(!cols.length){p.append(node('p',t('لا توجد فترات مسجلة.','No recorded periods.'),'own-note'));return p;}
    const legend=node('div',null,'own-key');legend.append(node('span',c.revenue),node('span',c.expenses));p.append(legend);
    for(const period of cols){
      const b=actions('',()=>open(label+' · '+period.period,period.records,mapHistory),'own-dual');
      const tracks=node('span',null,'own-dual-tracks');
      for(const k of ['revenue','expense']){const line=node('span',null,'own-track'),fill=node('i');fill.style.width=(Number.isFinite(period[k])?Math.max(0,100*period[k]/max):0)+'%';line.append(fill);tracks.append(line);}
      const values=node('span',null,'own-dual-values');values.append(node('b',sar(period.revenue)),node('small',sar(period.expense)));
      b.append(node('span',period.period),tracks,values);p.append(b);
    }
    p.append(node('small',t('تتطلب المجاميع سجلًا واحدًا لكل مبنى في الفترة.','Totals require one observation per selected building and period.'),'own-note'));return p;
  }

  function comparePeriods(){
    const p=section(t('مقارنة فترتين','Compare two reporting periods'),t('اختر شهرين لمقارنة متوسط الإيراد والمصروف في اليوم المسجل، مع مراعاة الشهر غير المكتمل.','Compare revenue and expense per recorded day so a partial reporting month can be compared with a full month.'));
    if(hist.length<2){p.append(node('p',t('تتطلب المقارنة فترتين مسجلتين.','Two recorded periods are required.'),'own-note'));return p;}
    const options=node('div',null,'own-selects');
    const picker=(label,latest)=>{
      const wrap=node('label',label),select=node('select');
      for(const r of hist)select.add(new Option(r.period,r.period));
      select.value=latest.period;wrap.append(select);options.append(wrap);return select;
    };
    const a=picker(t('فترة الأساس','Baseline'),hist.at(-2)),b=picker(t('فترة المقارنة','Comparison'),hist.at(-1)),out=node('div');out.setAttribute('aria-live','polite');
    const daily=(p,key)=>{
      const cutoffs=new Set(p.records.map(r=>r.through));
      const end=p.records[0]?.through;
      const days=dayDiff(end,p.period+'-01');
      return p.complete && cutoffs.size===1 && firstPeriod(end)===p.period && days!==null && days>=0 && Number.isFinite(p[key])?p[key]/(days+1):null;
    };
    const update=()=>{
      const start=hist.find(x=>x.period===a.value),finish=hist.find(x=>x.period===b.value);
      out.replaceChildren();
      if(start===finish){out.append(node('p',t('اختر شهرًا مختلفًا للمقارنة.','Choose two different months.'),'own-note'));return;}
      for(const [key,label] of [['revenue',t('تغير الإيراد اليومي','Change in daily revenue')],['expense',t('تغير المصروف اليومي','Change in daily expense')]]){
        const before=daily(start,key),after=daily(finish,key);
        out.append(numberRow(label,before===null||after===null?'—':(after>before?'+':'')+sar(after-before)));
      }
      out.append(actions(t('سجلات الفترتين','Records for both periods'),()=>open(start.period+' / '+finish.period,[...start.records,...finish.records],mapHistory),'own-text-button'));
    };
    a.onchange=b.onchange=update;p.append(options,out);update();return p;
  }

  function economics(){
    const latest=hist.at(-1),p=section(t('اقتصاديات الوحدة','Unit economics'),latest?latest.period:t('لا تتوفر فترة مالية.','Financial period unavailable.'));
    if(!latest)return p;
    const count=units.length;
    const items=[[t('إشغال الليالي المتاحة','Available-night occupancy'),pct(latest.availableNights>0&&latest.soldNights!==null?100*latest.soldNights/latest.availableNights:null)],[t('الإيراد لكل ليلة متاحة','Revenue per available night'),sar(latest.availableNights>0&&latest.revenue!==null?latest.revenue/latest.availableNights:null)],[c.revenue,sar(latest.revenue)],[c.expenses,sar(latest.expense)],[t('الرصيد التشغيلي للفترة','Period operating balance'),sar(latest.revenue!==null&&latest.expense!==null?latest.revenue-latest.expense:null)],[t('الإيراد لكل وحدة مسجلة','Revenue per registered unit'),sar(count&&latest.revenue!==null?latest.revenue/count:null)],[t('المصروف لكل وحدة مسجلة','Expense per registered unit'),sar(count&&latest.expense!==null?latest.expense/count:null)]];
    for(const [key,val] of items)p.append(numberRow(key,val));
    p.append(node('p',t('متوسط المبنى يستخدم عدد الوحدات المسجلة حاليًا. يتطلب هامش الوحدة الفردية إيراداتها ومصاريفها الموزعة عليها.','Building averages use current registered units. An individual unit margin requires revenue and cost allocated to that unit.'),'own-note'),actions(t('تفاصيل الفترة','Period details'),()=>open(latest.period,latest.records,mapHistory),'own-text-button'));return p;
  }

  function resources(){
    const p=section(t('الطاقة والمياه','Energy and water')), latest=utilities.at(-1);
    if(!latest){p.append(node('p',t('لا توجد قراءات شهرية للمرافق.','No monthly utility readings.'),'own-note'));return p;}
    p.append(node('p',latest.period,'own-note'),numberRow(c.energy,n(latest.energyKwh)),numberRow(c.water,n(latest.waterM3,1)));
    const area=sum(sites,'areaSqm');
    p.append(numberRow(t('كثافة الكهرباء (ك.و.س/م²)','Electricity intensity (kWh/m²)'),n(area>0&&latest.energyKwh!==null?latest.energyKwh/area:null,2)));
    p.append(actions(t('كشف الاستهلاك','Utility readings'),()=>open(latest.period,latest.records,mapMeter),'own-text-button'));return p;
  }

  function workforce(){
    const p=section(t('أعباء فرق التنفيذ','Team workload'),t('أوامر العمل المفتوحة حسب الفني المسند إليه العمل.','Open work orders grouped by assigned technician.'));
    const groups=new Map(),employees=new Map(model.employees.map(r=>[r.id,r]));
    for(const j of jobs.filter(active)){const id=j.employeeId||'';if(!groups.has(id))groups.set(id,[]);groups.get(id).push(j);}
    if(!groups.size)p.append(node('p',t('لا توجد أعمال مفتوحة مسندة للتنفيذ.','No open work assignments.'),'own-note'));
    for(const [id,rows] of [...groups].sort((a,b)=>b[1].length-a[1].length)){
      const label=employees.has(id)?name(employees.get(id)):id||t('غير مسند','Unassigned');p.append(rowButton(label,n(rows.length),()=>open(label,rows,mapJob)));
    }return p;
  }

  function reputation(){
    const p=section(t('تقييمات الضيوف حسب المنصة','Guest ratings by platform'),t('متوسط آخر ٢٨ يومًا مقابل الأيام الثمانية والعشرين السابقة، لكل منصة ومقياس على حدة.','Mean for the latest 28 days compared with the preceding 28 days, separately for each platform and rating scale.')+' · '+asOf);
    const topic={cleanliness:t('النظافة','Cleanliness'),cooling:t('التكييف','Cooling'),noise:t('الضوضاء','Noise'),service:t('الخدمة','Service')};
    const mapper=r=>({[c.site]:site(r),[t('التاريخ','Date')]:r.date,[t('المنصة','Platform')]:r.platform,[t('الدرجة','Score')]:n(r.score,2)+' / '+n(r.maxScore),[t('الموضوع','Topic')]:topic[r.topic]||r.topic||'—'});
    const groups=ratingTrends(model.reviews,asOf);
    if(!groups.length) p.append(node('p',t('لا توجد تقييمات مؤرخة ذات مقياس صالح للفترة المحددة.','No dated reviews with a valid rating scale in this window.'),'own-note'));
    for(const g of groups){
      const caption=g.platform+' · '+t('مقياس من','Scale of')+' '+n(g.scale);
      const group=node('section',null,'own-rating');group.append(node('h4',caption));
      for(const [period,mean,records] of [[t('آخر ٢٨ يومًا','Latest 28 days'),g.currentMean,g.current],[t('الفترة السابقة','Previous period'),g.priorMean,g.prior]]){
        const b=actions('',()=>open(caption+' · '+period,records,mapper),'own-bar-button');
        const track=node('span',null,'own-track'),fill=node('i');fill.style.width=(mean===null?0:100*mean/g.scale)+'%';track.append(fill);
        b.append(node('span',period+' ('+n(records.length)+')'),track,node('strong',mean===null?'—':n(mean,2)+' / '+n(g.scale)));group.append(b);
      }
      const delta=g.currentMean!==null&&g.priorMean!==null?g.currentMean-g.priorMean:null;
      group.append(numberRow(t('التغير بالنقاط','Change in points'),delta===null?'—':(delta>0?'+':'')+n(delta,2)));p.append(group);
    }
    return p;
  }

  function contractsPanel(){
    const p=section(t('العقود والخدمات','Contracts and services'),t('نطاق الاتفاقيات وقيمها السنوية وتواريخ التجديد.','Agreement scope, annual value and renewal dates.'));
    const mapper=r=>({[c.site]:site(r),[c.title]:name(r),[t('الطرف','Party')]:tr(r.type),[t('القيمة السنوية','Annual value')]:sar(r.annualValue),[t('دورية الخدمة','Service frequency')]:tr(r.frequency),[t('ينتهي في','Ends on')]:r.endDate,[c.status]:tr(r.status)});
    for(const type of ['customer','supplier']){
      const rows=model.contracts.filter(r=>r.type===type);
      p.append(rowButton(tr(type),n(rows.length),()=>open(tr(type),rows,mapper)));
    }
    const due=model.contracts.filter(r=>{const d=dayDiff(r.endDate,asOf);return d!==null&&d>=0&&d<=30;});
    p.append(rowButton(t('تجديد خلال ٣٠ يومًا','Renewal in 30 days'),n(due.length),()=>open(t('العقود المستحقة للتجديد','Contracts due for renewal'),due,mapper)));return p;
  }
  function nextVisits(){
    const p=section(t('الزيارات القادمة','Upcoming visits')),jobById=new Map(jobs.map(r=>[r.id,r]));
    const future=model.visits.filter(r=>r.date>=asOf&&active(r)).sort((a,b)=>(a.date+' '+a.time).localeCompare(b.date+' '+b.time));
    const mapper=r=>({[c.site]:site(r),[c.title]:title(jobById.get(r.jobId)),[c.period]:r.date+' '+(r.time||''),[c.status]:tr(r.status)});
    for(const r of future.slice(0,3)){p.append(rowButton(title(jobById.get(r.jobId)),r.date,()=>open(t('الزيارة','Visit'),[r],mapper)));}
    p.append(actions(t('تقويم الزيارات','Visit calendar')+' ('+n(future.length)+')',()=>open(t('الزيارات القادمة','Upcoming visits'),future,mapper),'own-text-button'));return p;
  }
  function compliance(){
    const p=section(t('التراخيص والالتزام','Licences and compliance'),t('ترتيب الوثائق وفق تاريخ الانتهاء المسجل.','Documents ordered by recorded expiry date.'));
    const mapper=r=>({[c.site]:site(r),[c.title]:name(r),[c.status]:tr(r.status),[t('تاريخ الانتهاء','Expiry date')]:r.expiresOn||'—'});
    const ordered=model.compliance.slice().sort((a,b)=>(a.expiresOn||'9999').localeCompare(b.expiresOn||'9999'));
    for(const r of ordered.slice(0,4))p.append(rowButton(name(r),r.expiresOn||'—',()=>open(name(r),[r],mapper)));
    p.append(actions(t('سجل الوثائق','Document register')+' ('+n(ordered.length)+')',()=>open(t('سجل الوثائق','Document register'),ordered,mapper),'own-text-button'));return p;
  }

  const header=node('div',null,'own-header');
  header.append(node('h2',sites.length===1?name(sites[0]):t('محفظة المنشآت','Property portfolio')),node('p',t('المنشآت ضمن النطاق','Facilities in scope')+' · '+n(sites.length)+'  |  '+asOf));
  root.append(header);
  const brief=node('div',null,'own-brief');
  const lead=decisions[0];
  if(lead){
    const card=actions('',()=>open(actionTitle,[lead],mapDecision),'own-lead');
    card.append(node('small',t('أولوية القرار','Priority decision')+' · '+tr(lead.priority)),node('strong',title(lead)),node('span',site(lead)+' · '+pick(lead,'owner',en)+' · '+(lead.dueDate||'—')));
    brief.append(card);
  }
  const periods=hist.filter(p=>p.availableNights>0 && Number.isFinite(p.soldNights) && p.soldNights>=0 && p.soldNights<=p.availableNights).slice(-6);
  if(periods.length){
    const latest=periods.at(-1),label=t('إشغال الوحدات','Unit occupancy');
    const trend=actions('',()=>open(label,periods.flatMap(p=>p.records),r=>({[c.site]:site(r),[c.period]:r.period,[t('ليالٍ مبيعة','Sold nights')]:r.soldNights,[t('ليالٍ متاحة','Available nights')]:r.availableNights,[label]:pct(r.soldNights*100/r.availableNights),[t('حتى تاريخ','Through')]:r.through||'—'})),'own-trend');
    const bars=node('div',null,'own-spark');bars.setAttribute('aria-hidden','true');
    for(const p of periods){const bar=node('i');bar.style.setProperty('--height',(100*p.soldNights/p.availableNights)+'%');bars.append(bar);}
    trend.append(node('small',label),node('strong',pct(100*latest.soldNights/latest.availableNights)),bars,node('span',periods[0].period+' – '+latest.period));brief.append(trend);
  }
  root.append(brief);
  const viable=units.length && units.length===model.knownUnits.length;
  const readiness=metric(t('جاهزية الوحدات','Unit readiness'),viable?pct(model.available.length*100/units.length):'—',t('الوحدات الجاهزة والمشغولة','Ready and occupied units'),units,mapUnit);
  if(viable){readiness.classList.add('own-readiness');readiness.style.setProperty('--readiness',(100*model.available.length/units.length)+'%');}
  const metrics=node('div',null,'own-metrics');
  metrics.append(readiness,metric(t('أصول مسجلة','Registered assets'),n(assets.length),t('السجل الفني','Technical register'),assets,mapAsset),metric(t('أوامر عمل متأخرة','Overdue work orders'),n(model.overdue.length),t('مفتوحة بعد الاستحقاق','Open past due date'),model.overdue,mapJob),metric(actionTitle,n(decisions.length),t('قائمة القرار','Decision queue'),decisions,mapDecision));
  root.append(metrics);
  const menu=node('div',null,'own-tabs'),grid=node('div',null,'own-grid');menu.setAttribute('role','group');menu.setAttribute('aria-label',t('أقسام لوحة المالك','Owner dashboard views'));
  const views=[
    [t('النظرة التشغيلية','Operations'),()=>dir?[buildingComparison(),decisionPanel(),unitPanel(),assetPanel()]:[decisionPanel(),unitPanel(),assetPanel(),heatmap()]],
    [t('الاتجاهات والتوقعات','Trends & outlook'),()=>[monthlyPanel(hist,false),monthlyPanel(forecast,true),comparePeriods(),economics(),resources()]],
    [t('المخاطر والجودة والالتزام','Risk, quality & compliance'),()=>[severityMatrix(),reputation(),heatmap(),compliance(),workforce(),decisionPanel()]],
    [t('العقود والزيارات','Contracts & visits'),()=>[contractsPanel(),nextVisits()]]
  ];
  const buttons=[];
  const select=i=>{buttons.forEach((el,j)=>el.setAttribute('aria-pressed',String(i===j)));grid.replaceChildren(...views[i][1]());};
  for(const [i,[label]] of views.entries()){const b=actions(label,()=>select(i));buttons.push(b);menu.append(b);}
  root.append(menu,grid);select(0);return root;
}
