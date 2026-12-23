import { auth, db, firebaseConfig } from "./firebase.js";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where, orderBy, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const SKUS = [
 {code:"ITM10392",name:"KENYA SPRINGS 10LTR DRINKING WATER",unit:"Pieces"},
 {code:"ITM10339",name:"KENYA SPRINGS 500ML DRINKING WATER 24'S",unit:"Bales"},
 {code:"ITM10338",name:"KENYA SPRINGS 1 LTR DRINKING WATER 12'S",unit:"Bales"},
 {code:"ITM10393",name:"KENYA SPRINGS 20LTR DRINKING WATER",unit:"Pieces"},
 {code:"ITM10367",name:"KENYA SPRINGS 5LTR DRINKING WATER 4'S",unit:"Bales"},
 {code:"ITM10358",name:"KENYA SPRINGS 1.5 LTR DRINKING WATER 12'S",unit:"Bales"}
];
const PERMS = ["view_dashboard","view_schedule","edit_schedule","delete_schedule","create_batches","edit_targets","record_hourly","view_hourly","edit_production","view_custom","create_custom","view_expressway","create_expressway","view_reports","export_reports","manage_users"];
const LABELS = {view_dashboard:"View dashboard",view_schedule:"View monthly schedule",edit_schedule:"Edit planned SKU, date & target",delete_schedule:"Delete scheduled plans",create_batches:"Create scheduled batches",edit_targets:"Edit production targets",record_hourly:"Record hourly production",view_hourly:"View hourly production matrix",edit_production:"Edit production records",view_custom:"View customized production",create_custom:"Create customized production",view_expressway:"View Expressway Lounge orders",create_expressway:"Create Expressway orders",view_reports:"View reports",export_reports:"Export reports",manage_users:"Manage users & permissions"};
let currentUser=null, profile=null, page="dashboard", selectedDate=localDate(), schedules=[], hourly=[], custom=[], expressway=[], allUsers=[], dataLoadErrors=[], usersLoadError="", editingUserId=null;
let overviewDateMode="today", overviewRangeStart=localDate(), overviewRangeEnd=localDate();
let dataUnsubscribers=[], activeDataKey="", dataSubscriptionGeneration=0;
const $=id=>document.getElementById(id), esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function localDate(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;}
function overviewUsesRange(){return page==="dashboard"&&overviewDateMode==="range";}
function activeDateStart(){return overviewUsesRange()?overviewRangeStart:selectedDate;}
function activeDateEnd(){return overviewUsesRange()?overviewRangeEnd:selectedDate;}
function dateIsInOverviewPeriod(date){return !overviewUsesRange()||(date>=overviewRangeStart&&date<=overviewRangeEnd);}
function isAdminProfile(p=profile){return ["admin"].includes(String(p?.role||"").trim().toLowerCase());}
function can(p){if(p==="manage_users")return isAdminProfile();return isAdminProfile() || profile?.permissions?.[p]===true;}
function toast(msg){$("toast").textContent=msg;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),2600);}
function operationError(action,err){console.error(`[Kenya Springs] ${action} failed:`,err);toast(`${action} could not be completed. Please try again.`);}
function fmt(n){return Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});}
function activeSKUS(){
 const source=[...schedules,...custom,...expressway,...hourly];
 const codes=[...new Set([...source.map(r=>String(r.sku||"").trim()).filter(Boolean),...hourly.flatMap(r=>Object.keys(r.quantities||{}))])];
 return codes.map(code=>{const known=SKUS.find(s=>s.code===code)||{};const row=source.find(r=>r.sku===code)||{};return {code,name:row.productName||row.product_name||row.itemName||row.name||known.name||code,unit:row.unit||known.unit||"Units"};});
}
function skuOptions(){const rows=activeSKUS();return rows.length?rows.map(s=>`<option value="${s.code}">${s.code} — ${esc(s.name)} (${esc(s.unit)})</option>`).join(""):`<option value="">No products found in the loaded production schedule</option>`;}
function status(a,t){return a>=t&&t>0?"Completed":a>0?"In Progress":"Pending";}
function stopDataListeners(){
 dataSubscriptionGeneration++;
 dataUnsubscribers.forEach(unsubscribe=>{try{unsubscribe();}catch(_){}});
 dataUnsubscribers=[];activeDataKey="";
}
function loadData(){
 const allowPlans=can("view_schedule")||can("view_reports")||can("edit_schedule")||can("delete_schedule");
 const allowHourly=can("view_hourly")||can("view_reports");
 const allowCustom=can("view_custom")||can("view_reports");
 const allowExpressway=can("view_expressway")||can("edit_targets")||can("view_reports");
 const dateStart=activeDateStart(),dateEnd=activeDateEnd();
 const key=[page,dateStart,dateEnd,overviewDateMode,allowPlans,allowHourly,allowCustom,allowExpressway].join("|");
 if(key===activeDataKey)return;
 stopDataListeners();activeDataKey=key;
 const generation=dataSubscriptionGeneration;
 schedules=[];hourly=[];custom=[];expressway=[];dataLoadErrors=[];
 const sources=[];
 if(allowPlans)sources.push(["production_plans",overviewUsesRange()?query(collection(db,"production_plans"),where("date",">=",dateStart),where("date","<=",dateEnd)):query(collection(db,"production_plans"),where("date",">=",selectedDate.slice(0,7)+"-01"),where("date","<=",selectedDate.slice(0,7)+"-31"))]);
 if(allowHourly)sources.push(["hourly_entries",overviewUsesRange()?query(collection(db,"hourly_entries"),where("date",">=",dateStart),where("date","<=",dateEnd)):query(collection(db,"hourly_entries"),where("date","==",selectedDate),orderBy("timestamp","asc"))]);
 if(allowCustom)sources.push(["custom_production",overviewUsesRange()?query(collection(db,"custom_production"),where("date",">=",dateStart),where("date","<=",dateEnd)):query(collection(db,"custom_production"),where("date","==",selectedDate))]);
 if(allowExpressway)sources.push(["expressway_orders",overviewUsesRange()?query(collection(db,"expressway_orders"),where("date",">=",dateStart),where("date","<=",dateEnd)):query(collection(db,"expressway_orders"),where("date","==",selectedDate))]);
 sources.forEach(([name,ref])=>{
  const unsubscribe=onSnapshot(ref,snap=>{
   if(generation!==dataSubscriptionGeneration)return;
   const rows=snap.docs.map(v=>({id:v.id,...v.data()}));
   if(name==="hourly_entries")rows.sort((a,b)=>String(a.timestamp||"").localeCompare(String(b.timestamp||"")));
   if(name==="production_plans")schedules=rows;
   if(name==="hourly_entries")hourly=rows;
   if(name==="custom_production")custom=rows;
   if(name==="expressway_orders")expressway=rows;
   dataLoadErrors=dataLoadErrors.filter(x=>x.name!==name);
   render();
  },err=>{
   if(generation!==dataSubscriptionGeneration)return;
   dataLoadErrors=dataLoadErrors.filter(x=>x.name!==name);
   dataLoadErrors.push({name,error:err?.code||err?.message||"Unable to listen for updates"});
   console.error(`[Kenya Springs] Live ${name} listener failed:`,err);
   render();
  });
  dataUnsubscribers.push(unsubscribe);
 });
}

async function loadUserDirectory(){
 if(!can("manage_users")){allUsers=[];usersLoadError="Your account is not designated as an administrator.";return;}
 try{const snap=await getDocs(collection(db,"users"));allUsers=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>String(a.name||a.email||"").localeCompare(String(b.name||b.email||"")));usersLoadError="";}
 catch(err){allUsers=[];usersLoadError=`Could not read users: ${err.code||err.message||"permission denied"}`;console.error("[Kenya Springs] User directory load failed",err);}
}

function totalFor(code){return hourly.filter(r=>(r.category||"Standard")!=="Expressway Orders").reduce((n,r)=>n+Number(r.quantities?.[code]||0),0);}
function planTotal(code){return schedules.filter(x=>(overviewUsesRange()?dateIsInOverviewPeriod(x.date):x.date===selectedDate)&&x.sku===code).reduce((n,x)=>n+Number(x.target||0),0)+custom.filter(x=>(overviewUsesRange()?dateIsInOverviewPeriod(x.date):x.date===selectedDate)&&x.sku===code).reduce((n,x)=>n+Number(x.target||0),0);}
function expresswayTarget(code){return expressway.filter(x=>x.sku===code).reduce((n,x)=>n+Number(x.cases||0),0);}
function expresswayTable(){return `<div class="table-wrap"><table><thead><tr><th>Client</th><th>SKU</th><th>Order quantity</th><th>Unit</th><th>Reference</th>${can("edit_targets")?"<th>Action</th>":""}</tr></thead><tbody>${expressway.map(x=>`<tr><td><b>Expressway Lounge</b></td><td>${activeSKUS().find(s=>s.code===x.sku)?.name||x.sku}</td><td>${fmt(x.cases)}</td><td>Cases</td><td>${esc(x.reference||"—")}</td>${can("edit_targets")?`<td><button class="secondary" type="button" data-edit-expressway="${x.id}">Edit target</button></td>`:""}</tr>`).join("")}</tbody></table></div>`;}
function achievedTotal(code){return totalFor(code);}
function categoryRows(category){return hourly.filter(r=>(r.category||"Standard")===category);}
function categorySkuTotal(category,code){return categoryRows(category).reduce((n,r)=>n+Number(r.quantities?.[code]||0),0);}
function categoryTarget(category,code){if(category==="Expressway Orders")return expresswayTarget(code);if(category==="Customized orders")return custom.filter(x=>(overviewUsesRange()?dateIsInOverviewPeriod(x.date):x.date===selectedDate)&&x.sku===code).reduce((n,x)=>n+Number(x.target||0),0)+schedules.filter(x=>(overviewUsesRange()?dateIsInOverviewPeriod(x.date):x.date===selectedDate)&&x.sku===code&&String(x.type||"").toLowerCase()==="custom").reduce((n,x)=>n+Number(x.target||0),0);return schedules.filter(x=>(overviewUsesRange()?dateIsInOverviewPeriod(x.date):x.date===selectedDate)&&x.sku===code&&String(x.type||"standard").toLowerCase()==="standard").reduce((n,x)=>n+Number(x.target||0),0);}
function dateFilters(prefix){return `<div class="date-filter"><button type="button" class="secondary" data-date-today="${prefix}">Today</button><button type="button" class="secondary" data-date-custom="${prefix}">Custom</button><input class="date-custom-input hidden" id="${prefix}CustomDate" type="date" value="${selectedDate}" aria-label="Choose date"></div>`;}
function render(){
 $("pageTitle").textContent=({dashboard:"Production overview",tasker:"Daily tasker",hourly:"Hourly production",schedule:"Monthly production schedule",custom:"Custom production",reports:"Production reports",admin:"Administration & permissions"})[page];
 document.querySelectorAll(".nav-link").forEach(b=>b.classList.toggle("active",b.dataset.page===page));
 const root=$("pageContent");
 if(page==="dashboard") root.innerHTML=dashboard();
 if(page==="tasker") root.innerHTML=tasker();
 if(page==="hourly") root.innerHTML=hourlyPage();
 if(page==="schedule") root.innerHTML=schedulePage();
 if(page==="custom") root.innerHTML=customPage();
 if(page==="expressway") root.innerHTML=expresswayPage();
 if(page==="reports") root.innerHTML=reportsPage();
 if(page==="admin") root.innerHTML=adminPage();
 if(dataLoadErrors.length){root.insertAdjacentHTML("afterbegin",`<div class="panel error"><b>We could not load information you are authorised to view.</b><p>Please contact your administrator if this continues.</p></div>`);}
 bindPage();
}
function dashboard(){
 const actual=activeSKUS().reduce((n,s)=>n+achievedTotal(s.code),0);
 const periodLabel=overviewUsesRange()?`${overviewRangeStart} to ${overviewRangeEnd}`:selectedDate;
 const cardClasses={ITM10339:"water-blue",ITM10338:"water-cyan",ITM10358:"water-purple",ITM10367:"water-orange",ITM10393:"water-pink",ITM10392:"water-green"};
 return `<div class="section-head"><div><p class="eyebrow">OVERVIEW DATE FILTER</p><h3>${esc(periodLabel)}</h3></div><div class="section-actions"><button type="button" class="secondary" data-overview-today>Today</button><button type="button" class="secondary" data-overview-custom>Custom</button><button type="button" class="secondary" data-overview-range>Range</button></div></div><div id="overviewCustomWrap" class="${overviewDateMode==="custom"?"":"hidden"}"><label for="overviewCustomDate">Choose date</label><input id="overviewCustomDate" type="date" value="${esc(selectedDate)}"></div><div id="overviewRangeWrap" class="${overviewDateMode==="range"?"":"hidden"}"><div class="form-grid"><div><label for="overviewRangeStart">From</label><input id="overviewRangeStart" type="date" value="${esc(overviewRangeStart)}"></div><div><label for="overviewRangeEnd">To</label><input id="overviewRangeEnd" type="date" value="${esc(overviewRangeEnd)}"></div><div><button type="button" class="primary" id="applyOverviewRange">Apply range</button></div></div></div><div class="water-metric-grid" aria-label="Production totals by product">
 <article class="water-metric water-total"><span>Total production</span><strong>${fmt(actual)}</strong><small>Factory production output</small></article>
 ${activeSKUS().map(s=>`<article class="water-metric ${cardClasses[s.code]}"><span>${esc(s.name)}</span><strong>${fmt(achievedTotal(s.code))}</strong><small>${esc(s.unit)} produced</small></article>`).join("")}
 </div>
 <div class="section-head"><div><p class="eyebrow">SKU PERFORMANCE</p><h3>Daily production position</h3></div><button class="secondary" data-go="tasker">Open daily tasker →</button></div>${skuTable()}
 <div class="panel"><div class="section-head"><div><p class="eyebrow">LATEST ACTIVITY</p><h3>Hourly production entries</h3></div><button class="secondary" data-go="hourly">View hourly log</button></div>${hourly.length?hourlyTable([...hourly].reverse()):empty("No hourly production has been recorded for this date.")}</div>`;
}
function skuTable(){return `<div class="table-wrap"><table><thead><tr><th>Batch No.</th><th>SKU</th><th>Target</th><th>Achieved</th><th>Variance</th><th>Status</th></tr></thead><tbody>${activeSKUS().map(s=>{let t=planTotal(s.code),a=achievedTotal(s.code),v=a-t;return `<tr><td><b>${s.code}</b></td><td>${s.name}<small class="sub">${s.unit}</small></td><td>${fmt(t)}</td><td><b>${fmt(a)}</b></td><td class="${v>=0?"good":"bad"}">${v>0?"+":""}${fmt(v)}</td><td><span class="status ${status(a,t).toLowerCase().replace(" ","-")}">${status(a,t)}</span></td></tr>`}).join("")}</tbody></table></div>`;}
function scheduleRecordsMarkup(rows){if(!rows.length)return empty("No scheduled plans for this period.");return `<div class="table-wrap"><table><thead><tr><th>Date</th><th>SKU / Product</th><th>Order type</th><th>Planned target</th><th>Unit</th>${can("edit_schedule")||can("delete_schedule")?"<th>Actions</th>":""}</tr></thead><tbody>${rows.slice().sort((a,b)=>(a.date||"").localeCompare(b.date||"")).map(r=>{const sku=activeSKUS().find(x=>x.code===r.sku);return `<tr><td>${esc(r.date||"")}</td><td><b>${esc(r.sku||"")}</b><small class="sub">${esc(sku?.name||"Unknown SKU")}</small></td><td>${esc(r.type||"standard")}</td><td>${fmt(r.target)}</td><td>${esc(sku?.unit||"—")}</td>${can("edit_schedule")||can("delete_schedule")?`<td>${can("edit_schedule")?`<button class="secondary" type="button" data-edit-plan="${esc(r.id)}">Edit</button> `:""}${can("delete_schedule")?`<button class="danger" type="button" data-delete-plan="${esc(r.id)}">Delete</button>`:""}</td>`:""}</tr>`}).join("")}</tbody></table></div>`;}
function tasker(){
 const todaysPlans=schedules.filter(x=>x.date===selectedDate&&String(x.type||"standard").toLowerCase()!=="expressway");
 const plannedCodes=[...new Set(todaysPlans.map(x=>String(x.sku||"").trim()).filter(Boolean))];
 const plannedRows=plannedCodes.map(code=>{
  const sku=activeSKUS().find(x=>x.code===code)||{code,name:code,unit:"Units"};
  const target=todaysPlans.filter(x=>x.sku===code).reduce((n,x)=>n+Number(x.target||0),0);
  const achieved=achievedTotal(code);
  return {...sku,target,achieved,variance:achieved-target};
 });
 return `<div class="section-head"><div><p class="eyebrow">${selectedDate}</p><h3>Daily production planner</h3></div><div class="section-actions">${dateFilters("tasker")}${can("create_batches")?`<button class="primary" data-go="schedule">＋ Add plan</button>`:""}</div></div><div class="panel"><h3>Daily standard planner</h3><p class="muted">Only products scheduled for the selected date are shown. Targets are read from the production schedule.</p>${plannedRows.length?`<div class="table-wrap"><table><thead><tr><th>SKU / Product</th><th>Daily planning target</th><th>Unit</th><th>Achieved</th><th>Variance</th></tr></thead><tbody>${plannedRows.map(s=>`<tr><td><b>${esc(s.name)}</b></td><td>${fmt(s.target)}</td><td>${esc(s.unit)}</td><td>${fmt(s.achieved)}</td><td class="${s.variance>=0?"good":"bad"}">${fmt(s.variance)}</td></tr>`).join("")}</tbody></table></div>`:empty("No products are scheduled for this date.")}</div>${(can("edit_schedule")||can("delete_schedule"))?`<div class="panel"><h3>Manage this day's planned batches</h3><p class="muted">Changes here update the monthly schedule and all linked totals.</p>${scheduleRecordsMarkup(schedules.filter(x=>x.date===selectedDate))}</div>`:""}${(can("view_expressway")||can("view_reports"))?`<div class="panel"><div class="section-head"><div><p class="eyebrow">CUSTOMER ORDER</p><h3>Expressway Lounge orders</h3></div><button class="secondary" data-go="expressway">Manage Expressway orders →</button></div>${expressway.length?expresswayTable():empty("No Expressway Lounge orders entered for this date.")}</div>`:""}<div class="note">Standard and Customized hourly output contribute to factory production. Expressway Orders are tracked separately in cases.</div>`;
}
function hourlyTable(rows){const cats=["Standard","Customized orders","Expressway Orders"].filter(c=>rows.some(r=>(r.category||"Standard")===c));return cats.map(category=>{const group=rows.filter(r=>(r.category||"Standard")===category);return `<div class="category-block"><div class="category-heading"><h4>${category}</h4><span class="pill">${group.length} submissions · ${category==="Expressway Orders"?"Cases tracked separately":"Production units"}</span></div><div class="table-wrap"><table class="hour-table"><thead><tr><th>Timestamp</th><th>Shift</th>${activeSKUS().map(s=>`<th>${s.name}<small class="sub">${category==="Expressway Orders"?"Cases":s.unit}</small></th>`).join("")}</tr></thead><tbody>${group.map(r=>`<tr><td>${esc(r.displayTime||r.timestamp||"")}</td><td>${esc(r.shift||"—")}</td>${activeSKUS().map(s=>`<td>${fmt(r.quantities?.[s.code])}</td>`).join("")}</tr>`).join("")}<tr class="total-row"><td colspan="2">${category} total</td>${activeSKUS().map(s=>`<td>${fmt(group.reduce((n,r)=>n+Number(r.quantities?.[s.code]||0),0))}</td>`).join("")}</tr></tbody></table></div></div>`}).join("");}
function hourlyPage(){const canView=can("view_hourly")||can("view_reports");return `${can("record_hourly")?`<div class="panel"><div class="section-head"><div><p class="eyebrow">INTERVAL PRODUCTION</p><h3>Record production since previous report</h3><p class="muted">Enter a value for every SKU, including an explicit 0 when there was no production. Submission requires confirmation.</p></div></div><form id="hourForm"><div class="form-grid"><div><label>Timestamp</label><input name="timestamp" type="datetime-local" required value="${new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16)}"></div><div><label>Shift (optional)</label><input name="shift" placeholder="e.g. Day / Night / Shift A"></div></div><details class="category-picker"><summary>Production category <span class="muted">(select if not Standard)</span></summary><div><label for="hourCategory">Category</label><select id="hourCategory" name="category"><option value="Standard">Standard</option><option value="Expressway Orders">Expressway Orders</option><option value="Customized orders">Customized orders</option></select><p class="muted">Expressway quantities are reported as cases and kept separate from factory production units.</p></div></details><div class="entry-grid">${activeSKUS().map(s=>`<label>${s.name}<small>${s.code} · <span class="unit-label">${s.unit}</span></small><input type="number" min="0" step="any" name="${s.code}" placeholder="Type quantity or 0" required></label>`).join("")}</div><button class="primary" type="submit">Review and submit hourly production</button></form></div>`:""}<div class="panel"><div class="section-head"><div><h3>Hourly production matrix</h3><p class="muted">${selectedDate}</p></div><div class="section-actions">${dateFilters("hourly")}<span class="pill">${hourly.length} entries</span></div></div>${canView?(hourly.length?hourlyTable(hourly):empty("No entries recorded for this date.")):empty("You do not have permission to view the hourly production matrix.")}</div>`;}
function schedulePage(){return `<div class="section-head"><div><p class="eyebrow">MONTHLY PLAN</p><h3>Excel Gantt planner</h3></div></div><div class="panel"><h3>Import monthly schedule from Excel</h3><p class="muted">Use one row per SKU/date. Required columns: Date, Batch No, Target. Optional: Order Type, Client, Notes.</p><div class="import-actions"><button id="downloadTemplate" class="secondary">↓ Download Excel template</button><label class="file-button">↑ Choose Excel file<input id="importGantt" type="file" accept=".xlsx,.xls,.csv" hidden></label></div><p id="importFileName" class="muted">No file selected.</p><div id="importPanel" class="import-panel hidden"><div class="import-status"><div><b id="importStatusTitle">Ready to validate</b><p id="importStatusText" class="muted">Preview and check records before uploading.</p></div><strong id="importPercent">0%</strong></div><div class="import-progress"><i id="importProgressBar"></i></div><div class="import-stats"><div><b id="importProcessed">0 / 0</b><small>Records processed</small></div><div><b id="importValidation">Not started</b><small>Validation</small></div><div><b id="importValid">0</b><small>Valid records</small></div><div><b id="importInvalid">0</b><small>Errors / skipped</small></div></div><h4>Data preview</h4><div id="importPreview" class="table-wrap"><div class="empty">Choose an Excel or CSV file to preview its records.</div></div><div id="importErrors" class="import-errors hidden"></div><div class="import-actions"><button id="commitImport" class="primary" disabled>Validate and upload</button><button id="cancelImport" class="secondary" type="button">Clear preview</button></div><p id="importResult" class="muted" aria-live="polite"></p></div><p class="muted">Import creates schedule rows in Firestore. Matching date + SKU + order type rows are updated; new combinations are added. Duplicate rows within the file are flagged before upload.</p></div><div class="panel"><h3>Add a single scheduled plan</h3>${can("create_batches")?`<form id="planForm" class="form-grid"><div><label>Production date</label><input name="date" type="date" value="${selectedDate}" required></div><div><label>SKU / Batch No.</label><select name="sku">${skuOptions()}</select></div><div><label>Target quantity</label><input name="target" type="number" min="0" step="any" required></div><button class="primary">Add scheduled batch</button></form>`:`<p>You do not have permission to create plans.</p>`}</div><div class="panel"><div class="section-head"><h3>Monthly Gantt schedule</h3><input id="ganttMonth" type="month" value="${selectedDate.slice(0,7)}"></div><div id="ganttView">${ganttMarkup()}</div><h3>Manage monthly planned batches</h3><p class="muted">Edit the planned date, SKU or target, or delete a scheduled batch. Changes flow through to Daily Tasker and reports.</p><div id="monthlyPlanRecords">${scheduleRecordsMarkup(schedules.filter(x=>x.date?.startsWith(selectedDate.slice(0,7))))}</div></div>`;}
function ganttMarkup(){const month=$("ganttMonth")?.value||selectedDate.slice(0,7);const days=new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0).getDate();const rows=schedules.filter(x=>x.date?.startsWith(month));return rows.length?`<div class="table-wrap gantt-wrap"><table class="gantt"><thead><tr><th>SKU / Batch</th>${Array.from({length:days},(_,i)=>`<th>${i+1}</th>`).join("")}</tr></thead><tbody>${activeSKUS().map(s=>`<tr><td><b>${s.code}</b><small class="sub">${s.name}</small></td>${Array.from({length:days},(_,i)=>{let d=`${month}-${String(i+1).padStart(2,"0")}`,r=rows.filter(x=>x.sku===s.code&&x.date===d);return `<td>${r.length?`<span class="gantt-bar" title="${fmt(r.reduce((a,x)=>a+Number(x.target||0),0))} ${s.unit}">●</span>`:""}</td>`}).join("")}</tr>`).join("")}</tbody></table></div>`:empty("No imported schedule rows for this month. Import your Excel planner to populate the Gantt.");}
let pendingImport=[];
function setImportProgress(done,total){const pct=total?Math.round(done/total*100):0;$('importProcessed').textContent=`${done} / ${total}`;$('importPercent').textContent=`${pct}%`;$('importProgressBar').style.width=`${pct}%`;}
function normalizeImportDate(value){
 if(value instanceof Date&&!Number.isNaN(value.getTime()))return `${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
 if(typeof value==='number'&&Number.isFinite(value)){const d=new Date(Date.UTC(1899,11,30)+value*86400000);return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;}
 const raw=String(value??'').trim();if(/^\d{4}-\d{1,2}-\d{1,2}/.test(raw)){const d=raw.slice(0,10).split('-').map(Number);return `${d[0]}-${String(d[1]).padStart(2,'0')}-${String(d[2]).padStart(2,'0')}`;}
 const m=raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);if(m)return `${m[3]}-${String(m[2]).padStart(2,'0')}-${String(m[1]).padStart(2,'0')}`;
 return '';
}
function validateScheduleRows(rows){
 const seen=new Set();return rows.map((r,index)=>{
  const date=normalizeImportDate(r.Date??r.date),sku=String(r['Batch No']??r['Batch No.']??r.SKU??r.sku??'').trim(),target=Number(r.Target??r.target),rawType=String(r['Order Type']??r.type??'standard').trim().toLowerCase(),type=rawType==='custom'?'custom':'standard';
  const errors=[];if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(new Date(`${date}T00:00:00`).getTime()))errors.push('Invalid or missing date');
  if(!sku)errors.push('Missing SKU / Batch No');
  if(!Number.isFinite(target)||target<=0)errors.push('Target must be greater than zero');
  if(rawType&&!['standard','custom','expressway'].includes(rawType))errors.push('Unknown order type');
  const key=`${date}|${sku}|${type}`;if(!errors.length&&seen.has(key))errors.push('Duplicate date + SKU + order type in selected file');if(!errors.length)seen.add(key);
  const existing=schedules.find(x=>x.date===date&&x.sku===sku&&(String(x.type||'standard').toLowerCase()===type));
  return {row:index+2,date,sku,target,type,client:String(r.Client??r.client??''),notes:String(r.Notes??r.notes??''),existingId:existing?.id||null,errors,valid:errors.length===0};
 });
}
function showImportPreview(){
 const good=pendingImport.filter(x=>x.valid).length,bad=pendingImport.length-good;
 $('importPanel').classList.remove('hidden');$('importStatusTitle').textContent='Preview ready';$('importStatusText').textContent='Review the actual spreadsheet values and validation results before committing.';$('importValidation').textContent=bad?'Needs attention':'Passed';$('importValid').textContent=String(good);$('importInvalid').textContent=String(bad);setImportProgress(0,pendingImport.length);
 $('importPreview').innerHTML=pendingImport.length?`<table><thead><tr><th>Excel row</th><th>Date</th><th>Batch / SKU</th><th>Planned Qty</th><th>Order Type</th><th>Validation</th></tr></thead><tbody>${pendingImport.slice(0,100).map(x=>`<tr><td>${x.row}</td><td>${esc(x.date||'—')}</td><td>${esc(x.sku||'—')}</td><td>${Number.isFinite(x.target)?fmt(x.target):'—'}</td><td>${esc(x.type)}</td><td class="${x.valid?'good':'bad'}">${x.valid?'Ready':esc(x.errors.join('; '))}</td></tr>`).join('')}</tbody></table>${pendingImport.length>100?`<p class="muted">Showing first 100 of ${pendingImport.length} records.</p>`:''}`:empty('The selected sheet contains no data rows.');
 $('importErrors').classList.toggle('hidden',bad===0);$('importErrors').innerHTML=bad?`<b>Validation issues</b><ul>${pendingImport.filter(x=>!x.valid).slice(0,30).map(x=>`<li>Row ${x.row}: ${esc(x.errors.join('; '))}</li>`).join('')}</ul>`:'';
 $('commitImport').disabled=good===0;$('commitImport').textContent=`Upload ${good} valid record${good===1?'':'s'}`;$('importResult').textContent=bad?`${good} records can be uploaded; ${bad} will be skipped. Review the reasons above.`:`All ${good} records passed validation.`;
}
async function importGanttFile(e){
 const file=e.target.files?.[0];if(!file)return;$('importFileName').textContent=`Selected: ${file.name} (${(file.size/1024).toFixed(1)} KB)`;$('importPanel').classList.remove('hidden');$('importStatusTitle').textContent='Reading file…';$('importStatusText').textContent='Loading worksheet for preview.';$('commitImport').disabled=true;$('importResult').textContent='';
 try{const XLSX=await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');const wb=XLSX.read(await file.arrayBuffer(),{cellDates:true});if(!wb.SheetNames.length)throw new Error('The workbook has no worksheets.');const ws=wb.Sheets[wb.SheetNames[0]];const rows=XLSX.utils.sheet_to_json(ws,{defval:'',raw:true});if(!rows.length)throw new Error('No data rows were found in the first worksheet.');pendingImport=validateScheduleRows(rows);showImportPreview();}
 catch(err){pendingImport=[];$('importStatusTitle').textContent='Could not read file';$('importStatusText').textContent=err.message||'Unsupported or damaged file.';$('importResult').textContent='No records were uploaded.';operationError('Reading schedule file',err);}
}
async function commitScheduleImport(){
 const valid=pendingImport.filter(x=>x.valid);if(!valid.length)return;const btn=$('commitImport');btn.disabled=true;$('cancelImport').disabled=true;$('importStatusTitle').textContent='Uploading production schedule';$('importStatusText').textContent='Saving validated records to Firestore. Keep this page open.';$('importValidation').textContent='In progress';$('importErrors').classList.add('hidden');let added=0,failed=[];
 for(let i=0;i<valid.length;i++){
  const r=valid[i];try{const payload={date:r.date,sku:r.sku,target:r.target,type:r.type,client:r.client,notes:r.notes,updatedBy:currentUser.uid,updatedAt:serverTimestamp()};if(r.existingId)await updateDoc(doc(db,'production_plans',r.existingId),payload);else await addDoc(collection(db,'production_plans'),{...payload,createdBy:currentUser.uid,createdAt:serverTimestamp()});added++;}
  catch(err){failed.push({row:r.row,message:err?.message||String(err)});console.error(`[Kenya Springs] Import row ${r.row} failed`,err);}
  setImportProgress(i+1,valid.length);
 }
 $('importStatusTitle').textContent=failed.length?'Upload completed with errors':'Upload completed';$('importStatusText').textContent=`${added} saved; ${failed.length} failed.`;$('importValidation').textContent=failed.length?'Completed with errors':'Completed';$('importValid').textContent=String(added);$('importInvalid').textContent=String(pendingImport.length-valid.length+failed.length);$('importResult').textContent=`Completed: ${added} records uploaded, ${pendingImport.length-valid.length} skipped during validation, ${failed.length} failed during upload.`;
 if(failed.length){$('importErrors').classList.remove('hidden');$('importErrors').innerHTML=`<b>Upload errors</b><ul>${failed.map(x=>`<li>Row ${x.row}: ${esc(x.message)}</li>`).join('')}</ul>`;}
 $('cancelImport').disabled=false;await refresh();
}
function clearImportPreview(){$('importPanel').classList.add('hidden');$('importFileName').textContent='No file selected.';$('importGantt').value='';pendingImport=[];}

async function downloadGanttTemplate(){const XLSX=await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm");const rows=[{Date:"2026-12-01","Batch No":"ITM10339",Target:600,"Order Type":"standard",Client:"",Notes:"Daily standard plan"},{Date:"2026-12-01","Batch No":"ITM10338",Target:700,"Order Type":"standard",Client:"",Notes:"Daily standard plan"},{Date:"2026-12-01","Batch No":"ITM10339",Target:125,"Order Type":"expressway",Client:"Expressway Lounge",Notes:"Cases - separate customer order"}];const ws=XLSX.utils.json_to_sheet(rows);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Monthly Gantt");XLSX.writeFile(wb,"Kenya-Springs-Monthly-Gantt-Template.xlsx");}

function customPage(){if(!can("view_custom")&&!can("create_custom"))return `<div class="panel">You do not have access to Customized Production.</div>`;return `<div class="panel"><p class="eyebrow">DEMAND-BASED PRODUCTION</p><h3>Create custom production</h3><p class="muted">Custom targets are included in the Daily Tasker and combined dashboard performance.</p>${can("create_custom")?`<form id="customForm" class="form-grid"><div><label>Production date</label><input name="date" type="date" value="${selectedDate}" required></div><div><label>SKU / Batch No.</label><select name="sku">${skuOptions()}</select></div><div><label>Target quantity</label><input name="target" type="number" min="0" step="any" required></div><div><label>Demand / reason</label><input name="reason" required placeholder="e.g. urgent customer demand"></div><button class="primary">Create custom batch</button></form>`:`<p class="muted">You do not have permission to create custom production.</p>`}</div><div class="panel"><h3>Custom production for selected date</h3>${(can("view_custom")||can("view_reports"))&&custom.length?`<div class="table-wrap"><table><thead><tr><th>Batch No.</th><th>SKU</th><th>Target</th><th>Reason</th></tr></thead><tbody>${custom.map(p=>`<tr><td>${p.sku}</td><td>${activeSKUS().find(s=>s.code===p.sku)?.name}</td><td>${fmt(p.target)}</td><td>${esc(p.reason)}</td></tr>`).join("")}</tbody></table></div>`:(can("view_custom")||can("view_reports"))?empty("No custom production has been added."):empty("You can create custom production, but viewing existing records has not been granted.")}</div>`;}
function expresswayPage(){if(!can("view_expressway")&&!can("create_expressway")&&!can("edit_targets"))return `<div class="panel">You do not have access to Expressway Lounge orders.</div>`;return `<div class="panel"><p class="eyebrow">KNOWN CUSTOMER ORDER</p><h3>Expressway Lounge</h3><p class="muted">Dedicated order capture for the two agreed SKUs. Quantities are recorded in cases, independently from factory production bales.</p>${can("create_expressway")?`<form id="expresswayForm" class="form-grid"><div><label>Order date</label><input type="date" name="date" value="${selectedDate}" required></div><div><label>SKU</label><select name="sku">${activeSKUS().map(s=>`<option value="${s.code}">${esc(s.name)}</option>`).join("")}</select></div><div><label>Cases ordered</label><input type="number" min="1" step="1" name="cases" required></div><div><label>Order reference / notes</label><input name="reference" placeholder="PO / delivery reference"></div><button class="primary">Save Expressway order</button></form>`:`<p>You do not have permission to capture customer orders.</p>`}</div><div class="panel"><div class="section-head"><h3>Expressway order register</h3><span class="pill">${expressway.length} orders</span></div>${(can("view_expressway")||can("view_reports")||can("edit_targets"))?(expressway.length?expresswayTable():empty("No Expressway orders for this date.")):empty("You can create Expressway orders, but viewing existing orders has not been granted.")}</div>${(can("view_expressway")||can("view_reports")||can("edit_targets"))?`<div class="panel"><h3>Order totals by SKU</h3><div class="table-wrap"><table><thead><tr><th>SKU</th><th>Cases ordered</th></tr></thead><tbody><tr><td>500ML Drinking Water 24'S</td><td>${fmt(expresswayTarget("ITM10339"))}</td></tr><tr><td>1 LTR Drinking Water 12'S</td><td>${fmt(expresswayTarget("ITM10338"))}</td></tr></tbody></table></div></div>`:""}`;}
function reportUnitTotals(category, field){
 const rows=activeSKUS().map(s=>{
  const target=categoryTarget(category,s.code);
  const achieved=categorySkuTotal(category,s.code);
  const value=field==="target"?target:field==="achieved"?achieved:Math.max(0,target-achieved);
  return {unit:category==="Expressway Orders"?"Cases":s.unit,value};
 });
 const grouped={};
 rows.forEach(r=>grouped[r.unit]=(grouped[r.unit]||0)+r.value);
 return Object.entries(grouped).filter(([,v])=>v>0).map(([unit,value])=>`${fmt(value)} ${unit}`).join(" · ")||`0 ${category==="Expressway Orders"?"Cases":"units"}`;
}
function categoryAchievement(category){
 const rows=activeSKUS().map(s=>({target:categoryTarget(category,s.code),achieved:categorySkuTotal(category,s.code)})).filter(x=>x.target>0);
 if(!rows.length)return null;
 return rows.reduce((n,x)=>n+Math.min(100,x.achieved/x.target*100),0)/rows.length;
}
function reportsPage(){
 const cats=["Standard","Expressway Orders","Customized orders"];
 return `<div class="panel director-report">
  <div class="section-head"><div><p class="eyebrow">MANAGEMENT PRODUCTION REPORT · ${selectedDate}</p><h3>Production performance and delivery position</h3><p class="muted">Planned quantities are compared with recorded output for the selected date. Product names and units are taken from the active production records and SKU register.</p></div>${can("export_reports")?`<button id="exportCsv" class="secondary">↓ Export CSV</button>`:""}</div>
  <div class="category-report-grid">${cats.map(c=>{
   const pct=categoryAchievement(c), achieved=reportUnitTotals(c,"achieved"), target=reportUnitTotals(c,"target"), remaining=reportUnitTotals(c,"remaining");
   const submissions=categoryRows(c).length;
   return `<article class="category-report director-category"><span>${esc(c)}</span><strong>${pct===null?"No target":`${fmt(pct)}%`}</strong><small class="achievement-label">${pct===null?"Achievement unavailable — no planned quantity": "Average SKU achievement against plan"}</small>
    <div class="category-metrics"><div><small>Achieved</small><b>${achieved}</b></div><div><small>Planned</small><b>${target}</b></div><div><small>Still expected</small><b>${remaining}</b></div></div>
    <small class="submission-note">${submissions} hourly submissions recorded</small></article>`;
  }).join("")}</div>
  <div class="report-guidance"><b>How to read this report:</b> achievement is the average achievement percentage across SKUs with a target in that category. Quantities are grouped by unit (Bales, Pieces or Cases) so unlike units are not added together. “Still expected” is the outstanding planned quantity; overachievement is shown as a positive variance in the SKU table.</div>
  ${cats.map(c=>{
   const rows=activeSKUS().map(s=>{
    const target=categoryTarget(c,s.code),actual=categorySkuTotal(c,s.code),variance=actual-target,remaining=Math.max(0,target-actual),pct=target>0?actual/target*100:null;
    return {...s,target,actual,variance,remaining,pct};
   }).filter(s=>s.target>0||s.actual>0);
   const planned=rows.filter(r=>r.target>0).length;
   const totalActual=reportUnitTotals(c,"achieved"),totalTarget=reportUnitTotals(c,"target"),totalRemaining=reportUnitTotals(c,"remaining");
   return `<section class="report-category-section"><div class="report-category-title"><h4 class="report-subhead">${esc(c)}</h4><span>${planned} SKUs with planned targets · ${categoryRows(c).length} submissions</span></div>
    <div class="table-wrap"><table class="director-report-table"><thead><tr><th>SKU / Batch</th><th>Product</th><th>Unit</th><th>Planned</th><th>Achieved</th><th>Achievement</th><th>Remaining</th><th>Variance</th></tr></thead><tbody>
    ${rows.map(s=>`<tr><td><b>${esc(s.code)}</b></td><td>${esc(s.name)}</td><td>${esc(c==="Expressway Orders"?"Cases":s.unit)}</td><td>${fmt(s.target)}</td><td><b>${fmt(s.actual)}</b></td><td>${s.pct===null?`<span class="muted">No target</span>`:`<div class="achievement-cell"><b>${fmt(s.pct)}%</b><span class="mini-track"><i style="width:${Math.min(100,Math.max(0,s.pct))}%"></i></span></div>`}</td><td>${fmt(s.remaining)}</td><td class="${s.variance>=0?"good":"bad"}">${s.variance>0?"+":""}${fmt(s.variance)}</td></tr>`).join("")}
    </tbody><tfoot><tr><td colspan="3">Category totals (grouped by unit)</td><td>${totalTarget}</td><td>${totalActual}</td><td>${categoryAchievement(c)===null?"—":`${fmt(categoryAchievement(c))}% avg.`}</td><td>${totalRemaining}</td><td>—</td></tr></tfoot></table></div>
   </section>`;
  }).join("")}
 </div>`;
}
function adminPage(){
 const selected=allUsers.find(u=>u.id===editingUserId);
 const directory=usersLoadError?`<div class="empty error">${esc(usersLoadError)}</div>`:allUsers.length?`<div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Permissions</th><th>Action</th></tr></thead><tbody>${allUsers.map(u=>`<tr><td><b>${esc(u.name||"Unnamed user")}</b></td><td>${esc(u.email||"—")}</td><td>${esc(u.role||"Unassigned")}</td><td>${u.permissions&&typeof u.permissions==="object"?Object.entries(u.permissions).filter(([,v])=>v===true).length:"Not configured"}</td><td>${isAdminProfile(u)?'<span class="pill">Protected administrator</span>':`<button class="secondary" type="button" data-edit-user="${esc(u.id)}">Edit permissions</button>`}</td></tr>`).join("")}</tbody></table></div>`:empty("No user profiles returned from Firestore. Check the users collection and Firestore read permissions.");
 return `<div class="panel"><p class="eyebrow">ACCESS CONTROL</p><h3>User directory</h3><p class="muted">Existing Firebase accounts are not recreated here. Select a profile to update its role and individual permissions.</p>${can("manage_users")?directory:`<div class="empty">Administrator access required. Your current role is ${esc(profile?.role||"not set")}.</div>`}</div>
 ${selected&&!isAdminProfile(selected)?`<div class="panel"><div class="section-head"><div><p class="eyebrow">EDIT EXISTING ACCOUNT</p><h3>${esc(selected.name||selected.email||selected.id)}</h3><p class="muted">${esc(selected.email||"")} · UID ${esc(selected.id)}</p></div><button class="secondary" type="button" id="cancelEditUser">Cancel</button></div><form id="editUserForm"><div class="form-grid"><div><label>Full name</label><input name="name" value="${esc(selected.name||"")}" required></div><div><label>Role</label><select name="role"><option value="Supervisor" ${String(selected.role||"").toLowerCase()==="supervisor"?"selected":""}>Supervisor</option><option value="Manager" ${String(selected.role||"").toLowerCase()==="manager"?"selected":""}>Manager</option><option value="Management" ${String(selected.role||"").toLowerCase()==="management"?"selected":""}>Management</option><option value="Operator" ${String(selected.role||"").toLowerCase()==="operator"?"selected":""}>Operator</option></select></div></div><h4>Individual permissions</h4><div class="permission-grid">${PERMS.filter(p=>p!=="manage_users").map(p=>`<label class="check"><input type="checkbox" name="${p}" ${selected.permissions?.[p]===true?"checked":""}> ${LABELS[p]}</label>`).join("")}<p class="muted">Administrator accounts are protected and cannot be edited here. Admin privileges are assigned outside ordinary user management.</p></div><button class="primary" type="submit">Save user changes</button></form></div>`:""}
 <div class="panel"><h3>Create user</h3><p class="muted">New accounts are created without replacing your current administrator session.</p><form id="userForm"><div class="form-grid"><div><label>Full name</label><input name="name" required></div><div><label>Email</label><input name="email" type="email" required></div><div><label>Temporary password</label><input name="password" type="password" minlength="6" required></div><div><label>Role</label><select name="role"><option>Supervisor</option><option>Manager</option><option>Management</option><option>Operator</option></select></div></div><h4>Individual permissions</h4><div class="permission-grid">${PERMS.filter(p=>p!=="manage_users").map(p=>`<label class="check"><input type="checkbox" name="${p}" ${p==="view_dashboard"?"checked":""}> ${LABELS[p]}</label>`).join("")}</div><button class="primary">Create user</button></form></div>`;
}

function empty(t){return `<div class="empty">${t}</div>`;}
function bindScheduleRecordActions(){
 document.querySelectorAll("[data-edit-plan]").forEach(b=>b.onclick=async()=>{const r=schedules.find(x=>x.id===b.dataset.editPlan);if(!r||!can("edit_schedule"))return;const date=window.prompt("Production date (YYYY-MM-DD):",r.date||"");if(date===null)return;if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){window.alert("Enter date as YYYY-MM-DD.");return;}const currentSku=activeSKUS().find(x=>x.code===r.sku);const skuInput=window.prompt("SKU / Product name:",currentSku?.name||r.sku||"");if(skuInput===null)return;const selectedSku=activeSKUS().find(x=>x.code===skuInput.trim()||x.name.toLowerCase()===skuInput.trim().toLowerCase());if(!selectedSku){window.alert("Enter a product name or SKU that exists in the production schedule.");return;}const raw=window.prompt("Planned target:",String(r.target??0));if(raw===null)return;const target=Number(raw);if(raw.trim()===""||!Number.isFinite(target)||target<0){window.alert("Enter a valid target of zero or more.");return;}try{await updateDoc(doc(db,"production_plans",r.id),{date,sku:selectedSku.code,target,updatedBy:currentUser.uid,updatedAt:serverTimestamp()});toast("Scheduled plan updated");await refresh();}catch(err){operationError("Updating scheduled plan",err);}});
 document.querySelectorAll("[data-delete-plan]").forEach(b=>b.onclick=async()=>{const r=schedules.find(x=>x.id===b.dataset.deletePlan);if(!r||!can("delete_schedule"))return;if(!window.confirm(`Delete scheduled plan for ${activeSKUS().find(x=>x.code===r.sku)?.name||r.sku} on ${r.date} (${r.target})? This will update the daily and monthly schedule totals.`))return;try{await deleteDoc(doc(db,"production_plans",r.id));toast("Scheduled plan deleted");await refresh();}catch(err){operationError("Deleting scheduled plan",err);}});

}
function bindPage(){
 bindScheduleRecordActions();
 document.querySelectorAll("[data-overview-today]").forEach(b=>b.onclick=async()=>{overviewDateMode="today";selectedDate=localDate();overviewRangeStart=selectedDate;overviewRangeEnd=selectedDate;$("globalDate").value=selectedDate;await refresh();});
 document.querySelectorAll("[data-overview-custom]").forEach(b=>b.onclick=()=>{overviewDateMode="custom";$("overviewCustomWrap")?.classList.remove("hidden");$("overviewRangeWrap")?.classList.add("hidden");});
 $("overviewCustomDate")?.addEventListener("change",async e=>{if(!e.target.value)return;overviewDateMode="custom";selectedDate=e.target.value;overviewRangeStart=selectedDate;overviewRangeEnd=selectedDate;$("globalDate").value=selectedDate;await refresh();});
 document.querySelectorAll("[data-overview-range]").forEach(b=>b.onclick=()=>{overviewDateMode="range";$("overviewRangeWrap")?.classList.remove("hidden");$("overviewCustomWrap")?.classList.add("hidden");});
 $("applyOverviewRange")?.addEventListener("click",async()=>{const start=$("overviewRangeStart")?.value,end=$("overviewRangeEnd")?.value;if(!start||!end){toast("Choose both start and end dates.");return;}if(start>end){toast("Start date must be on or before end date.");return;}overviewDateMode="range";overviewRangeStart=start;overviewRangeEnd=end;selectedDate=start;$("globalDate").value=start;await refresh();});
 document.querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>go(b.dataset.go));
 document.querySelectorAll("[data-date-today]").forEach(b=>b.onclick=async()=>{selectedDate=localDate();$("globalDate").value=selectedDate;await refresh();});
 document.querySelectorAll("[data-date-custom]").forEach(b=>b.onclick=()=>{const input=$(`${b.dataset.dateCustom}CustomDate`);input.classList.toggle("hidden");input.focus();});
 document.querySelectorAll(".date-custom-input").forEach(input=>input.addEventListener("change",async()=>{if(input.value){selectedDate=input.value;$("globalDate").value=selectedDate;await refresh();}}));
 document.querySelectorAll("[data-edit-expressway]").forEach(b=>b.onclick=async()=>{const record=expressway.find(x=>x.id===b.dataset.editExpressway);if(!record||!can("edit_targets"))return;const raw=window.prompt(`Update Expressway Lounge cases target for ${activeSKUS().find(x=>x.code===record.sku)?.name||record.sku}:`,String(record.cases));if(raw===null)return;const value=Number(raw);if(raw.trim()===""||!Number.isFinite(value)||value<0){window.alert("Enter a valid target of zero or more cases.");return;}try{await updateDoc(doc(db,"expressway_orders",record.id),{cases:value,updatedBy:currentUser.uid,updatedAt:serverTimestamp()});toast("Expressway target updated");await refresh();}catch(err){operationError("Updating Expressway target",err);}});



 $("hourCategory")?.addEventListener("change",e=>{activeSKUS().forEach(s=>{const el=document.querySelector(`#hourForm [name="${s.code}"]`)?.closest("label")?.querySelector(".unit-label");if(el)el.textContent=e.target.value==="Expressway Orders"?"Cases":s.unit;});});
 $("hourForm")?.addEventListener("submit",async e=>{e.preventDefault();const form=e.target;if(!form.reportValidity())return;const f=new FormData(form),d=new Date(f.get("timestamp")),category=f.get("category");let quantities={};activeSKUS().forEach(s=>quantities[s.code]=Number(f.get(s.code)));const summary=activeSKUS().map(s=>`${s.name}: ${fmt(quantities[s.code])} ${category==="Expressway Orders"?"cases":s.unit}`).join("\n");if(!window.confirm(`Confirm hourly production submission?\n\nCategory: ${category}\nTimestamp: ${f.get("timestamp")}\nShift: ${f.get("shift")||"—"}\n\n${summary}\n\nSubmit these figures?`))return;try{await addDoc(collection(db,"hourly_entries"),{date:f.get("timestamp").slice(0,10),timestamp:d.toISOString(),displayTime:d.toLocaleString("en-GB"),shift:f.get("shift"),category,quantities,createdBy:currentUser.uid,createdAt:serverTimestamp()});toast("Hourly production saved");await refresh();}catch(err){operationError("Saving hourly production",err);}});
 $("planForm")?.addEventListener("submit",async e=>{e.preventDefault();let f=new FormData(e.target);try{await addDoc(collection(db,"production_plans"),{date:f.get("date"),sku:f.get("sku"),target:Number(f.get("target")),type:"standard",createdBy:currentUser.uid,createdAt:serverTimestamp()});toast("Production plan added");await refresh();}catch(err){operationError("Adding production plan",err);}});
 $("customForm")?.addEventListener("submit",async e=>{e.preventDefault();let f=new FormData(e.target);try{await addDoc(collection(db,"custom_production"),{date:f.get("date"),sku:f.get("sku"),target:Number(f.get("target")),reason:f.get("reason"),createdBy:currentUser.uid,createdAt:serverTimestamp()});toast("Custom production created");await refresh();}catch(err){operationError("Creating custom production",err);}});
 $("expresswayForm")?.addEventListener("submit",async e=>{e.preventDefault();let f=new FormData(e.target);try{await addDoc(collection(db,"expressway_orders"),{date:f.get("date"),client:"Expressway Lounge",sku:f.get("sku"),cases:Number(f.get("cases")),reference:f.get("reference"),createdBy:currentUser.uid,createdAt:serverTimestamp()});toast("Expressway order saved");await refresh();}catch(err){operationError("Saving Expressway order",err);}});
 $("importGantt")?.addEventListener("change",importGanttFile);
 $("commitImport")?.addEventListener("click",commitScheduleImport);
 $("cancelImport")?.addEventListener("click",clearImportPreview);
 $("downloadTemplate")?.addEventListener("click",downloadGanttTemplate);
 $("userForm")?.addEventListener("submit",async e=>{e.preventDefault();let f=new FormData(e.target);try{const {initializeApp,getApps}=await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js");const {getAuth,createUserWithEmailAndPassword,signOut}=await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js");const secondary=getApps().find(a=>a.name==="user-provisioning")||initializeApp(firebaseConfig,"user-provisioning");const secondaryAuth=getAuth(secondary);const cred=await createUserWithEmailAndPassword(secondaryAuth,f.get("email"),f.get("password"));let permissions={};PERMS.filter(p=>p!=="manage_users").forEach(p=>permissions[p]=f.has(p));await setDoc(doc(db,"users",cred.user.uid),{name:f.get("name"),email:f.get("email"),role:f.get("role"),permissions,createdAt:serverTimestamp(),createdBy:currentUser.uid});await signOut(secondaryAuth);toast("User created successfully");await loadUserDirectory();render();}catch(err){operationError("Creating user",err);}});
 $("editUserForm")?.addEventListener("submit",async e=>{e.preventDefault();const selected=allUsers.find(u=>u.id===editingUserId);if(!selected||!can("manage_users"))return;const f=new FormData(e.target);if(isAdminProfile(selected)){toast("Administrator profiles are protected and cannot be edited here.");return;}const permissions={};PERMS.forEach(p=>permissions[p]=p==="manage_users"?false:f.has(p));try{await updateDoc(doc(db,"users",selected.id),{name:f.get("name"),role:f.get("role"),permissions,updatedAt:serverTimestamp(),updatedBy:currentUser.uid});toast("Existing user permissions updated");editingUserId=null;await loadUserDirectory();render();}catch(err){operationError("Updating user permissions",err);}});
 $("cancelEditUser")?.addEventListener("click",()=>{editingUserId=null;render();});
 document.querySelectorAll("[data-edit-user]").forEach(b=>b.onclick=()=>{const target=allUsers.find(u=>u.id===b.dataset.editUser);if(!target||isAdminProfile(target)){toast("Administrator profiles are protected.");return;}editingUserId=b.dataset.editUser;render();});
 $("exportCsv")?.addEventListener("click",exportCsv);
 $("ganttMonth")?.addEventListener("change",()=>{$("ganttView").innerHTML=ganttMarkup();const box=$("monthlyPlanRecords");if(box){box.innerHTML=scheduleRecordsMarkup(schedules.filter(x=>x.date?.startsWith($("ganttMonth").value)));bindScheduleRecordActions();}});
}
function exportCsv(){let rows=[["Category","Batch No","SKU","Unit","Target / Cases ordered","Hourly output","Variance"]];["Standard","Expressway Orders","Customized orders"].forEach(c=>activeSKUS().forEach(s=>{const target=categoryTarget(c,s.code),actual=categorySkuTotal(c,s.code);rows.push([c,s.code,s.name,c==="Expressway Orders"?"Cases":s.unit,target,actual,actual-target]);}));let csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");let a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download=`kenya-springs-production-${selectedDate}.csv`;a.click();URL.revokeObjectURL(a.href);}
async function refresh(){
 loadData();
 render();
}
function pageAllowed(p){return ({dashboard:can("view_dashboard"),tasker:can("view_schedule")||can("view_dashboard"),hourly:can("view_hourly")||can("record_hourly"),schedule:can("view_schedule"),custom:can("view_custom")||can("create_custom"),expressway:can("view_expressway")||can("create_expressway")||can("edit_targets"),reports:can("view_reports"),admin:can("manage_users")})[p]===true;}
function applyNavigationPermissions(){document.querySelectorAll(".nav-link[data-page]").forEach(b=>{const allowed=pageAllowed(b.dataset.page);b.classList.toggle("hidden",!allowed);b.setAttribute("aria-hidden",String(!allowed));});}
async function go(p){if(!pageAllowed(p)){toast("This section is not included in your access permissions.");return;}page=p;if(p==="admin")await loadUserDirectory();await refresh();}
$("nav").addEventListener("click",e=>{let b=e.target.closest("[data-page]");if(b)go(b.dataset.page)});
$("globalDate").value=selectedDate;$("globalDate").addEventListener("change",async e=>{selectedDate=e.target.value||localDate();await refresh();});
$("loginForm").addEventListener("submit",async e=>{e.preventDefault();$("loginError").textContent="";try{await signInWithEmailAndPassword(auth,$("email").value,$("password").value);}catch(err){$("loginError").textContent=err.message;}});
$("logoutBtn").onclick=()=>signOut(auth);
onAuthStateChanged(auth,async user=>{currentUser=user;if(!user){stopDataListeners();schedules=[];hourly=[];custom=[];expressway=[];profile=null;$("loginView").classList.remove("hidden");$("appView").classList.add("hidden");return;}try{const snap=await getDoc(doc(db,"users",user.uid));if(!snap.exists()){stopDataListeners();await signOut(auth);$("loginError").textContent="Your user profile is not configured. Ask an administrator.";return;}profile=snap.data();if(!$(`[data-page="expressway"]`)){const b=document.createElement("button");b.className="nav-link";b.dataset.page="expressway";b.innerHTML="▣ <span>Expressway Orders</span>";$ ("nav").insertBefore(b,$("nav").querySelector(`[data-page="reports"]`));}$("loginView").classList.add("hidden");$("appView").classList.remove("hidden");$("userName").textContent=profile.name||user.email;$("userRole").textContent=profile.role||"User";$("avatar").textContent=(profile.name||user.email).slice(0,1).toUpperCase();applyNavigationPermissions();if(!pageAllowed(page))page=can("view_dashboard")?"dashboard":can("view_schedule")?"tasker":can("view_hourly")||can("record_hourly")?"hourly":"dashboard";await refresh();}catch(err){operationError("Loading your account",err);}});
