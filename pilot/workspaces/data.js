// Isolated walkthrough data. All business records are fictitious and deterministic.
const AS_OF = "2026-11-28";
const SEED = "2026-11-pilot-v2";
const TECHNICAL = ["integrationRuns","agentRuns","accessChecks"];
const STORE = "osoul-pilot-workspaces-v1";
const TABLES = ["clients","sites","units","assets","jobs","contracts","employees","vendors","invoices","utilities","reviews","compliance","risks","decisions","history","forecasts","visits","telemetry",...TECHNICAL];
const INDEXES = {
  sites:["clientId"],units:["siteId"],assets:["siteId","unitId"],employees:["siteId","vendorId"],
  jobs:["siteId","assetId","vendorId","employeeId","dueDate"],contracts:["siteId","clientId","vendorId"],
  invoices:["siteId","clientId","vendorId","contractId","date"],utilities:["siteId","period"],reviews:["siteId","date"],
  compliance:["siteId","expiresOn"],risks:["siteId"],decisions:["siteId","dueDate"],history:["siteId","period"],
  integrationRuns:["system","time"],agentRuns:["system","agent","time"],accessChecks:["result"],
  forecasts:["siteId","period"],visits:["siteId","date","jobId","employeeId","vendorId"],telemetry:["siteId","assetId"]
};
const shift = (date,days) => new Date(Date.parse(date+"T00:00:00Z") + days*86400000).toISOString().slice(0,10);
const siteDefinitions = [
  ["s1","c1","مساكن الواحة","Oasis Residences","شمال الرياض","North Riyadh",36,4,4700],
  ["s2","c1","أجنحة السدر","Sidr Suites","شرق الرياض","East Riyadh",48,6,6300],
  ["s3","c2","منازل الوادي","Valley Homes","غرب الرياض","West Riyadh",32,4,4100],
  ["s4","c2","دار النخيل","Palm House","وسط الرياض","Central Riyadh",56,7,7400]
];
const trades = [
  ["hvac","تكييف وتهوية","Cooling and ventilation","فني تبريد","HVAC technician"],
  ["water","مضخات المياه","Water pumps","فني مضخات","Pump technician"],
  ["lift","المصاعد","Lifts","فني مصاعد","Lift technician"],
  ["soft","خدمات النظافة","Housekeeping","مشرف نظافة","Housekeeping supervisor"]
];
const owners = [["مدير التشغيل","Operations manager"],["مهندس الموقع","Site engineer"],["مدير العقود","Contracts manager"]];
function addSite(db,d,i) {
  const [siteId,clientId,name,nameEn,location,locationEn,capacity,floors,areaSqm]=d;
  db.sites.push({id:siteId,clientId,name,nameEn,location,locationEn,areaSqm,floors,capacity});
  const unitId = n=>siteId+"-u"+(n+1);
  for (let n=0;n<capacity;n++) {
    const floor=1+n%floors, room=floor*100+Math.floor(n/floors)+1;
    const status=n<1+i?"out_of_service":n<8+i*2?"ready":"occupied";
    db.units.push({id:unitId(n),siteId,floor,name:"وحدة "+room,nameEn:"Unit "+room,status});
  }
  const agreement={id:siteId+"-client",siteId,clientId,vendorId:null,name:"عقد إدارة المرفق",nameEn:"Facility management agreement",type:"customer",annualValue:220000+35000*i,startDate:"2026-01-01",endDate:"2027-01-31",status:"active",frequency:"monthly"};
  db.contracts.push(agreement);
  for(const [t,[system,ar,en,role,roleEn]] of trades.entries()){
    const vendorId="v"+(t+1),contractId=siteId+"-con"+t,employeeId=siteId+"-emp"+t;
    db.contracts.push({id:contractId,clientId,siteId,vendorId,name:"عقد "+ar,nameEn:en+" agreement",type:"supplier",annualValue:(t+1)*7200+i*900,startDate:"2026-02-01",endDate:t===2?"2026-12-12":"2027-03-31",status:"active",frequency:["monthly","quarterly","monthly","daily"][t]});
    db.employees.push({id:employeeId,siteId,vendorId,role,roleEn,name:role+" · "+name,nameEn:roleEn+" · "+nameEn,shift:t%2?"evening":"day",status:"active"});
    for(let a=0;a<3;a++){
      const assetId=siteId+"-a"+t+"-"+a,u=unitId((t*7+a)%capacity);
      db.assets.push({id:assetId,siteId,unitId:u,contractId,vendorId,name:ar+" "+(a+1),nameEn:en+" "+(a+1),system,code:assetId.toUpperCase(),status:a===0&&t===0?"attention":"available",installedOn:"2022-03-15",nextDueOn:shift(AS_OF,a+t)});
      if(t!==3){
        const [metric,unit]=[["temperature","°C"],["pressure","bar"],["cycles","cycles"]][t];
        for(let h=0;h<4;h++){
          const value=t===0?19+a+i+h/2:t===1?3+(a+h)/10:85+i*8+a*4+h*7;
          db.telemetry.push({id:assetId+"-reading"+h,siteId,assetId,metric,unit,value,timestamp:AS_OF+"T"+String(7+h).padStart(2,"0")+":00:00+03:00",source:"simulated_sensor"});
        }
      }
      for(let j=0;j<3;j++){
        const jobId=assetId+"-j"+j,offset=[-10-a,-1+t,2+a+t][j],dueDate=shift(AS_OF,offset);
        const type=["preventive","corrective","inspection","emergency"][(a+t+j)%4];
        const status=j===0?"completed":j===1&&t%2===0?"in_progress":"open";
        const completedOn=status==="completed"?shift(dueDate,(a+t+i)%3===0?1:0):null;
        const title=({preventive:"صيانة وقائية",corrective:"إصلاح عطل",inspection:"فحص دوري",emergency:"بلاغ عاجل"})[type]+" · "+ar;
        db.jobs.push({id:jobId,siteId,assetId,unitId:u,vendorId,employeeId,contractId,title,titleEn:type+" · "+en,type,priority:type==="emergency"?"critical":type==="corrective"?"high":"normal",status,dueDate,completedOn,cost:status==="completed"?180+35*t+15*a+10*i:0,qualityScore:status==="completed"?85+(a+i+t)%12:null,rework:status==="completed"&&(a+t+i)%7===0});
        db.visits.push({id:jobId+"-visit",jobId,siteId,contractId,assetId,unitId:u,employeeId,vendorId,date:completedOn||dueDate,time:["08:00","10:30","14:00"][a],status:status==="completed"?"completed":"scheduled"});
      }
    }
  }
  for(let k=0;k<7;k++){
    const month=5+k,period="2026-"+String(month).padStart(2,"0"),endDate=k===6?AS_OF:shift("2026-"+String(month+1).padStart(2,"0")+"-01",-1);
    const days=Number(endDate.slice(-2)),availableNights=capacity*days,soldNights=Math.round(availableNights*(.55+.027*k+.016*i)),adr=250+i*12+k*4;
    const revenue=adr*soldNights,energyKwh=(47+3*i+[7,15,23,26,17,9,4][k])*days,waterM3=(9+2*i)*days;
    const electricityCost=Math.round(energyKwh*.3),waterCost=waterM3*6;
    const expenseItems=[["electricity",electricityCost,null],["water",waterCost,null],["service",2500+i*200,"v1"],["service",1850+i*170,"v2"],["service",1400+i*150,"v3"],["service",2100+i*170,"v4"],["operations",(490+60*i)*days,null]];
    const expense=expenseItems.reduce((sum,x)=>sum+x[1],0);
    db.utilities.push({id:siteId+"-utility-"+period,siteId,period,energyKwh,waterM3,electricityCost,waterCost,through:endDate});
    db.history.push({id:siteId+"-history-"+period,siteId,period,through:endDate,revenue,expense,budget:Math.round(expense*(1.06-k*.012)),occupancy:Math.round(soldNights/availableNights*1000)/10,adr,energyKwh,waterM3,availableNights,soldNights});
    const ledger=[["income","lodging",revenue,null],...expenseItems.map(([type,amount,v])=>["expense",type,amount,v])];
    for(const [n,[type,category,amount,vendorId]] of ledger.entries()){
      const contractId=vendorId?siteId+"-con"+(Number(vendorId.slice(1))-1):null;
      const dueDate=shift(endDate,k===6&&n%2===0?-1:5);
      db.invoices.push({id:siteId+"-inv-"+period+"-"+n,siteId,clientId,vendorId,contractId,type,amount,date:period+"-01",dueDate,status:k===6&&n%3!==0?(dueDate<AS_OF?"overdue":"due"):"paid",category});
    }
  }
  for(let f=0;f<3;f++){
    const period=["2026-12","2027-01","2027-02"][f],days=[31,31,28][f],occupancy=72+i*2+[4,-1,1][f],adr=292+i*12+[10,4,8][f],soldNights=Math.round(capacity*days*occupancy/100);
    db.forecasts.push({id:siteId+"-forecast-"+period,siteId,period,asOf:AS_OF,occupancy,adr,revenue:soldNights*adr,expense:(780+100*i)*days,assumption:"scenario",confidence:null});
  }
  for(let n=0;n<8;n++){
    const booking=n%2===1;
    db.reviews.push({id:siteId+"-rev"+n,siteId,date:shift(AS_OF,-n*5),platform:booking?"Booking":"Google",score:booking?7+(i+n)%3:3+(i+n)%3,maxScore:booking?10:5,topic:["cleanliness","cooling","noise","service"][n%4]});
  }
  for(const [n,[label,en]] of [["فحص المصاعد","Lift inspection"],["رخصة التشغيل","Operating licence"],["شهادة السلامة","Safety certificate"]].entries()){
    const expiresOn=shift(AS_OF,[19,-3,140][(n+i)%3]);
    db.compliance.push({id:siteId+"-comp"+n,siteId,name:label,nameEn:en,expiresOn,status:expiresOn<AS_OF?"expired":expiresOn<shift(AS_OF,30)?"expiring":"valid"});
  }
  for(const [n,[ar,en]] of [["تكرار توقف التكييف","Recurring cooling outage"],["اقتراب تجديد عقد المصاعد","Lift contract approaching renewal"]].entries()){
    const common={siteId,title:ar,titleEn:en,owner:owners[n][0],ownerEn:owners[n][1],priority:n?"high":"critical",dueDate:shift(AS_OF,n*5-1),status:"open"};
    db.risks.push({...common,id:siteId+"-risk"+n,likelihood:3+n,impact:4,assetId:siteId+"-a"+(n?2:0)+"-0"});
    db.decisions.push({...common,id:siteId+"-decision"+n,riskId:siteId+"-risk"+n,title:n?"اعتماد خطة تجديد المصاعد":"اعتماد فحص أعطال التكييف",titleEn:n?"Approve lift renewal plan":"Approve cooling fault inspection"});
  }
}
function technicalSeed() {
  const systems=[
    ["CAFM","تكامل أوامر العمل","Work-order integration",[120,180,220,155]],
    ["CRM","تكامل المبيعات","Sales integration",[320,590,510,290]],
    ["n8n","أتمتة الزيارات","Visit automation",[850,680,720,610]],
    ["Reporting","هندسة التقارير","Reporting engineering",[460,510,780,650]]
  ];
  const integrationRuns=[],agentRuns=[];
  for(const [n,[system,owner,ownerEn,durations]] of systems.entries()){
    for(const [k,ms] of durations.entries()){
      const time=["08:10","09:10","10:10","11:10"][k],ok=!(system==="CRM"&&k===1);
      integrationRuns.push({id:"integration-"+n+"-"+k,system,owner,ownerEn,time,date:AS_OF,ms,ok,reason:ok?null:"timeout"});
    }
    const [agent,agentEn]=[["مراجع الأصول","Asset reviewer"],["محلل الفرص","Pipeline analyst"],["مخطط الزيارات","Visit planner"],["مدقق المؤشرات","KPI reviewer"]][n];
    for(const [k,ms] of durations.slice(1).entries()){
      agentRuns.push({id:"agent-"+n+"-"+k,agent,agentEn,system,time:["08:15","09:15","10:15"][k],date:AS_OF,ms:ms+80,ok:!(system==="CRM"&&k===1)});
    }
  }
  const accessChecks=[
    ["site_scope","نطاق المبنى","Site scope","قراءة مبنى مسند","Read assigned site","allowed"],
    ["tenant_scope","عزل الشركات","Client isolation","طلب بيانات شركة أخرى","Request another client’s data","denied"],
    ["approval","استقلال الاعتماد","Independent approval","اعتماد الفني لتنفيذه","Technician approves own job","denied"],
    ["review","مراجعة المشغّل","Operator review","مراجعة دليل الزيارة","Review visit evidence","allowed"]
  ].map(([id,control,controlEn,event,eventEn,result])=>({id,control,controlEn,event,eventEn,result,date:AS_OF}));
  return {integrationRuns,agentRuns,accessChecks};
}
export function createDemo() {
  const db=Object.fromEntries(TABLES.map(name=>[name,[]]));
  db.meta={synthetic:true,seed:SEED,currency:"SAR",timezone:"Asia/Riyadh"};db.asOf=AS_OF;
  db.clients.push({id:"c1",name:"شركة الأفق التجريبية",nameEn:"Horizon Demo Co."},{id:"c2",name:"شركة السهل التجريبية",nameEn:"Plains Demo Co."});
  for(const [i,[system,ar,en]] of trades.entries())db.vendors.push({id:"v"+(i+1),name:"شريك "+ar,nameEn:en+" partner",system});
  siteDefinitions.forEach((row,i)=>addSite(db,row,i));
  Object.assign(db,technicalSeed());
  return db;
}

export function scopeDemo(db,{siteId,clientId,vendorId,employeeId,role}={}) {
  const employee=employeeId ? db.employees.find(e=>e.id===employeeId) : null;
  const sites=db.sites.filter(s=>(!siteId||s.id===siteId)&&(!clientId||s.clientId===clientId)&&
    (!employeeId||(employee?.siteId===s.id&&(!vendorId||employee.vendorId===vendorId)))&&(!vendorId||db.contracts.some(c=>c.siteId===s.id&&c.vendorId===vendorId)));
  const allowedSites=new Set(sites.map(s=>s.id));
  const out={...db,sites,clients:db.clients.filter(c=>sites.some(s=>s.clientId===c.id))};
  for(const key of TABLES){
    if(TECHNICAL.includes(key))out[key]=role==="developer"&&!siteId&&!clientId&&!vendorId&&!employeeId?db[key]:[];
    else if(!["clients","sites","vendors"].includes(key))out[key]=db[key].filter(r=>allowedSites.has(r.siteId));
  }
  const restricted=Boolean(vendorId||employeeId);
  if(restricted){
    const useVendor=vendorId||employee?.vendorId;
    const own=r=>r.vendorId===useVendor;
    out.employees=out.employees.filter(e=>own(e)&&(!employeeId||e.id===employeeId));
    out.jobs=out.jobs.filter(j=>own(j)&&(!employeeId||j.employeeId===employeeId));
    out.visits=out.visits.filter(v=>own(v)&&(!employeeId||v.employeeId===employeeId));
    const assetIds=new Set(out.jobs.map(j=>j.assetId));
    out.assets=out.assets.filter(a=>own(a)&&(!employeeId||assetIds.has(a.id)));
    const unitIds=new Set(out.assets.map(a=>a.unitId));
    out.units=out.units.filter(u=>unitIds.has(u.id));
    out.telemetry=out.telemetry.filter(r=>out.assets.some(a=>a.id===r.assetId));
    out.contracts=out.contracts.filter(own);
    out.invoices=employeeId?[]:out.invoices.filter(own);
    for(const key of ["utilities","reviews","compliance","risks","decisions","history","forecasts"])out[key]=[];
  }
  const supplierIds=new Set(out.contracts.map(c=>c.vendorId).filter(Boolean));
  out.vendors=db.vendors.filter(v=>supplierIds.has(v.id));
  return out;
}
export function summarize(db) {
  const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0);
  const current=db.history.filter(h=>h.period===db.asOf.slice(0,7));
  const customers=db.contracts.filter(c=>c.type==="customer"),suppliers=db.contracts.filter(c=>c.type==="supplier");
  const completed=db.jobs.filter(j=>j.status==="completed");
  const nights=sum(current,"availableNights");
  return {sites:db.sites.length,clients:db.clients.length,contracts:db.contracts.length,customerContracts:customers.length,supplierContracts:suppliers.length,
    customerAnnualValue:sum(customers,"annualValue"),supplierAnnualValue:sum(suppliers,"annualValue"),
    units:db.units.length,readyUnits:db.units.filter(u=>u.status==="ready").length,outOfServiceUnits:db.units.filter(u=>u.status==="out_of_service").length,
    employees:db.employees.length,jobs:db.jobs.length,openJobs:db.jobs.length-completed.length,completedJobs:completed.length,
    overdueJobs:db.jobs.filter(j=>j.status!=="completed"&&j.dueDate<db.asOf).length,
    revenue:current.length?sum(current,"revenue"):null,expense:current.length?sum(current,"expense"):null,
    occupancy:nights?Math.round(sum(current,"soldNights")/nights*1000)/10:null};
}

// Seed once in a single transaction; concurrent tabs serialize on the metadata store.
function openDatabase() {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(STORE,2);
    req.onupgradeneeded=event=>{
      const database=req.result;
      if(!database.objectStoreNames.contains("metadata"))database.createObjectStore("metadata",{keyPath:"id"});
      const technical=technicalSeed();
      for(const name of TABLES){
        if(database.objectStoreNames.contains(name))continue;
        const table=database.createObjectStore(name,{keyPath:"id"});
        for(const key of INDEXES[name]||[])table.createIndex(key,key);
        for(const record of technical[name]||[])table.add(record);
      }
      if(event.oldVersion===1){
        const metadata=req.transaction.objectStore("metadata"),prior=metadata.get("seed");
        prior.onsuccess=()=>{if(prior.result?.value==="2026-11-pilot-v1")metadata.put({id:"seed",value:SEED});};
      }
    };
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  });
}
function seedAndRead(database) {
  return new Promise((resolve,reject)=>{
    const tx=database.transaction(["metadata",...TABLES],"readwrite");
    const metadata=tx.objectStore("metadata");
    const state=metadata.get("seed");
    let result;
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(tx.error||new Error("Pilot database transaction aborted"));
    state.onsuccess=()=>{
      if(!state.result){
        const seed=createDemo();
        for(const name of TABLES){
          const store=tx.objectStore(name);
          for(const record of seed[name]) {
            const exists=store.getKey(record.id);
            exists.onsuccess=()=>{ if(exists.result===undefined)store.add(record); };
          }
        }
        // Read back after insertion in loadDemo so preexisting rows are preserved.
        metadata.put({id:"seed",value:SEED});
        result=null;
      } else {
        result={asOf:AS_OF,meta:{synthetic:true,seed:state.result.value,currency:"SAR",timezone:"Asia/Riyadh"}};
        for(const name of TABLES){
          const request=tx.objectStore(name).getAll();
          request.onsuccess=()=>{result[name]=request.result;};
        }
      }
    };
  });
}
const sessionKey=STORE+"-session";
let memoryEdits={jobs:{},visits:{}};
function memoryDemo(){
  try {
    const saved=globalThis.sessionStorage?.getItem(sessionKey);
    if(saved){const parsed=JSON.parse(saved);if(parsed.jobs&&parsed.visits)memoryEdits=parsed;}
  } catch { /* The tab-local copy survives restricted storage. */ }
  const db=createDemo();
  for(const name of ["jobs","visits"])db[name]=db[name].map(r=>structuredClone(memoryEdits[name][r.id]||r));
  db.meta.storage="memory";
  return db;
}
let memoryOnly=false;
export async function loadDemo() {
  if(memoryOnly)return memoryDemo();
  let database;
  try {
    database=await openDatabase();
    const result=await seedAndRead(database) || await seedAndRead(database);
    result.meta.storage="indexeddb";
    return result;
  } catch {
    memoryOnly=true;
    return memoryDemo();
  } finally {database?.close();}
}

function transition(job,{role,employeeId,action,evidence,reviewNote,expectedVersion},at){
  if(!job)throw new Error("job_not_found");
  if(expectedVersion!==(job.version??0))throw new Error("version_conflict");
  const technician=role==="technician" && employeeId===job.employeeId;
  const reviewer=role==="osoul";
  const record={action,role,at};
  const next={...job,version:expectedVersion+1};
  if(technician&&action==="start"&&job.status==="open"){
    next.status="in_progress";
  }else if(technician&&action==="submit"&&job.status==="in_progress"){
    if(typeof evidence!=="string"||!evidence.trim()||evidence.length>2000)throw new Error("evidence_required");
    next.status="submitted";next.evidence=evidence.trim();record.evidence=next.evidence;record.employeeId=employeeId;
  }else if(reviewer && job.status==="submitted" && job.evidence && (action==="accept"||action==="return")){
    const note=typeof reviewNote==="string"?reviewNote.trim():"";
    if((action==="return"&&!note)||note.length>2000)throw new Error("review_note_required");
    next.status=action==="accept"?"completed":"in_progress";
    if(action==="return")next.rework=true;
    next.completedOn=action==="accept"?AS_OF:null;next.reviewNote=note;record.reviewNote=note;
  }else throw new Error("transition_not_allowed");
  next.events=[...(job.events||[]),record];
  return next;
}
function progressVisit(v,job){
  return {...v,status:job.status,scheduledDate:v.scheduledDate||v.date,date:job.status==="completed"?AS_OF:v.date};
}
// Prototype interactions only. Role constraints here keep the demo workflow coherent;
// production identity, RLS and real evidence stay in their separate authenticated system.
export async function updateDemoJob(input) {
  if(!input || typeof input.jobId!=="string")throw new Error("job_not_found");
  let database;
  if(!memoryOnly){
    try {database=await openDatabase();} catch {memoryOnly=true;}
  }
  const at=new Date().toISOString();
  if(!database){
    const db=memoryDemo(),job=transition(db.jobs.find(r=>r.id===input.jobId),input,at);
    memoryEdits.jobs[job.id]=job;
    for(const v of db.visits.filter(v=>v.jobId===job.id))memoryEdits.visits[v.id]=progressVisit(v,job);
    try{globalThis.sessionStorage?.setItem(sessionKey,JSON.stringify(memoryEdits));}catch{/* Tab-local fallback. */}
    return structuredClone(job);
  }
  try{
    await seedAndRead(database);
    return await new Promise((resolve,reject)=>{
      const tx=database.transaction(["jobs","visits"],"readwrite"),jobs=tx.objectStore("jobs"),visits=tx.objectStore("visits");
      let updated,failure;
      tx.oncomplete=()=>resolve(updated);
      tx.onabort=()=>reject(failure||tx.error||new Error("write_aborted"));
      const req=jobs.get(input.jobId);
      req.onsuccess=()=>{
        try{updated=transition(req.result,input,at);}catch(e){failure=e;tx.abort();return;}
        jobs.put(updated);
        const linked=visits.index("jobId").getAll(updated.id);
        linked.onsuccess=()=>{for(const row of linked.result)visits.put(progressVisit(row,updated));};
      };
    });
  }finally{database.close();}
}
