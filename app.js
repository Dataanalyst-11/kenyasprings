import { auth, db } from "./firebase.js";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where, orderBy, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const SKUS = [
 {code:"ITM10392",name:"KENYA SPRINGS 10LTR DRINKING WATER",unit:"Pieces"},
 {code:"ITM10339",name:"KENYA SPRINGS 500ML DRINKING WATER 24'S",unit:"Bales"},
 {code:"ITM10338",name:"KENYA SPRINGS 1 LTR DRINKING WATER 12'S",unit:"Bales"},
 {code:"ITM10393",name:"KENYA SPRINGS 20LTR DRINKING WATER",unit:"Pieces"},
 {code:"ITM10367",name:"KENYA SPRINGS 5LTR DRINKING WATER 4'S",unit:"Bales"},
 {code:"ITM10358",name:"KENYA SPRINGS 1.5 LTR DRINKING WATER 12'S",unit:"Bales"}
];
const PERMS = ["view_dashboard","view_schedule","edit_schedule","create_batches","edit_targets","record_hourly","edit_production","create_custom","view_reports","export_reports","manage_users"];
const LABELS = {view_dashboard:"View dashboard",view_schedule:"View monthly schedule",edit_schedule:"Edit monthly schedule",create_batches:"Create scheduled batches",edit_targets:"Edit production targets",record_hourly:"Record hourly production",edit_production:"Edit production records",create_custom:"Create custom production",view_reports:"View reports",export_reports:"Export reports",manage_users:"Manage users & permissions"};
let currentUser=null, profile=null, page="dashboard", selectedDate=localDate(), schedules=[], hourly=[], custom=[], expressway=[], allUsers=[];
const $=id=>document.getElementById(id), esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function localDate(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;}
function can(p){return profile?.role==="Admin" || profile?.permissions?.[p]===true;}
function toast(msg){$("toast").textContent=msg;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),2600);}
function operationError(action,err){console.error(`[Kenya Springs] ${action} failed:`,err);toast(`${action} could not be completed. Please try again.`);}
function fmt(n){return Number(n||0).toLocaleString("en-KE",{maximumFractionDigits:2});}
function skuOptions(){return SKUS.map(s=>`<option value="${s.code}">${s.code} — ${s.name} (${s.unit})</option>`).join("");}
function status(a,t){return a>=t&&t>0?"Completed":a>0?"In Progress":"Pending";}
async function loadData(){
 const requests=[
  ["production_plans",()=>getDocs(query(collection(db,"production_plans"),where("date",">=",selectedDate.slice(0,7)+"-01"),where("date","<=",selectedDate.slice(0,7)+"-31")))],
  ["hourly_entries",()=>getDocs(query(collection(db,"hourly_entries"),where("date","==",selectedDate),orderBy("timestamp","asc")))],
  ["custom_production",()=>getDocs(query(collection(db,"custom_production"),where("date","==",selectedDate)))],
  ["expressway_orders",()=>getDocs(query(collection(db,"expressway_orders"),where("date","==",selectedDate)))]
 ];
 const results=await Promise.allSettled(requests.map(([,run])=>run()));
 let failed=[];
 results.forEach((result,i)=>{
  const name=requests[i][0];
  if(result.status==="rejected"){
   failed.push(name);
   console.error(`[Kenya Springs] Failed to load ${name}:`,result.reason);
   return;
  }
  const rows=result.value.docs.map(v=>({id:v.id,...v.data()}));
  if(name==="production_plans")schedules=rows;
  if(name==="hourly_entries")hourly=rows;
  if(name==="custom_production")custom=rows;
  if(name==="expressway_orders")expressway=rows;
 });
 return failed;
}

function totalFor(code){return hourly.reduce((n,r)=>n+Number(r.quantities?.[code]||0),0);}
function planTotal(code){return schedules.filter(x=>x.date===selectedDate&&x.sku===code).reduce((n,x)=>n+Number(x.target||0),0)+custom.filter(x=>x.sku===code).reduce((n,x)=>n+Number(x.target||0),0);}
function expresswayTarget(code){return expressway.filter(x=>x.sku===code).reduce((n,x)=>n+Number(x.cases||0),0);}
function expresswayTable(){return `<div class="table-wrap"><table><thead><tr><th>Client</th><th>SKU</th><th>Order quantity</th><th>Unit</th><th>Reference</th></tr></thead><tbody>${expressway.map(x=>`<tr><td><b>Expressway Lounge</b></td><td>${SKUS.find(s=>s.code===x.sku)?.name||x.sku}</td><td>${fmt(x.cases)}</td><td>Cases</td><td>${esc(x.reference||"—")}</td></tr>`).join("")}</tbody></table></div>`;}
function achievedTotal(code){return totalFor(code);}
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
 bindPage();
}
function dashboard(){
 const target=SKUS.reduce((n,s)=>n+planTotal(s.code),0),actual=SKUS.reduce((n,s)=>n+achievedTotal(s.code),0),pct=target?Math.min(100,actual/target*100):0;
 return `<div class="metric-grid"><article class="metric"><span>Today's planned</span><strong>${fmt(target)}</strong><small>SKU-specific units</small></article><article class="metric"><span>Today's achieved</span><strong>${fmt(actual)}</strong><small>From hourly entries</small></article><article class="metric"><span>Overall attainment</span><strong>${pct.toFixed(1)}%</strong><div class="progress"><i style="width:${pct}%"></i></div></article><article class="metric"><span>Hourly reports</span><strong>${hourly.length}</strong><small>Production submissions</small></article></div>
 <div class="section-head"><div><p class="eyebrow">SKU PERFORMANCE</p><h3>Daily production position</h3></div><button class="secondary" data-go="tasker">Open daily tasker →</button></div>${skuTable()}
 <div class="panel"><div class="section-head"><div><p class="eyebrow">LATEST ACTIVITY</p><h3>Hourly production entries</h3></div><button class="secondary" data-go="hourly">View hourly log</button></div>${hourly.length?hourlyTable( hourly.slice(-5).reverse()):empty("No hourly production has been recorded for this date.")}</div>`;
}
function skuTable(){return `<div class="table-wrap"><table><thead><tr><th>Batch No.</th><th>SKU</th><th>Target</th><th>Achieved</th><th>Variance</th><th>Status</th></tr></thead><tbody>${SKUS.map(s=>{let t=planTotal(s.code),a=achievedTotal(s.code),v=a-t;return `<tr><td><b>${s.code}</b></td><td>${s.name}<small class="sub">${s.unit}</small></td><td>${fmt(t)}</td><td><b>${fmt(a)}</b></td><td class="${v>=0?"good":"bad"}">${v>0?"+":""}${fmt(v)}</td><td><span class="status ${status(a,t).toLowerCase().replace(" ","-")}">${status(a,t)}</span></td></tr>`}).join("")}</tbody></table></div>`;}
function tasker(){return `<div class="section-head"><div><p class="eyebrow">${selectedDate}</p><h3>Daily production planner</h3></div>${can("create_batches")?`<button class="primary" data-go="schedule">＋ Add plan</button>`:""}</div><div class="panel"><h3>Daily standard planner</h3><p class="muted">Targets are read from the production schedule for the selected date. Update the monthly schedule to change planned quantities.</p><div class="table-wrap"><table><thead><tr><th>Batch No.</th><th>SKU</th><th>Daily planning target</th><th>Unit</th><th>Achieved</th><th>Variance</th></tr></thead><tbody>${SKUS.map(s=>{let t=planTotal(s.code),a=achievedTotal(s.code);return `<tr><td><b>${s.code}</b></td><td>${s.name}</td><td>${fmt(t)}</td><td>${s.unit}</td><td>${fmt(a)}</td><td class="${a-t>=0?"good":"bad"}">${fmt(a-t)}</td></tr>`}).join("")}</tbody></table></div></div><div class="panel"><div class="section-head"><div><p class="eyebrow">CUSTOMER ORDER</p><h3>Expressway Lounge orders</h3></div><button class="secondary" data-go="expressway">Manage Expressway orders →</button></div>${expressway.length?expresswayTable():empty("No Expressway Lounge orders entered for this date.")}</div><div class="note">Hourly achievements are added together. Expressway orders are tracked separately in cases and do not get mixed into factory bale/piece production totals.</div>`;}
function hourlyTable(rows){return `<div class="table-wrap"><table class="hour-table"><thead><tr><th>Timestamp</th>${SKUS.map(s=>`<th>${s.name}<small class="sub">${s.unit}</small></th>`).join("")}<th>Total</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.displayTime||r.timestamp||"")}</td>${SKUS.map(s=>`<td>${fmt(r.quantities?.[s.code])}</td>`).join("")}<td><b>${fmt(SKUS.reduce((n,s)=>n+Number(r.quantities?.[s.code]||0),0))}</b></td></tr>`).join("")}<tr class="total-row"><td>TOTAL</td>${SKUS.map(s=>`<td>${fmt(rows.reduce((n,r)=>n+Number(r.quantities?.[s.code]||0),0))}</td>`).join("")}<td>${fmt(rows.reduce((n,r)=>n+SKUS.reduce((v,s)=>v+Number(r.quantities?.[s.code]||0),0),0))}</td></tr></tbody></table></div>`;}
function hourlyPage(){return `<div class="panel"><div class="section-head"><div><p class="eyebrow">INTERVAL PRODUCTION</p><h3>Record production since previous report</h3><p class="muted">Each submission is an incremental quantity. Totals are the sum of all timestamp rows.</p></div></div>${can("record_hourly")?`<form id="hourForm"><div class="form-grid"><div><label>Timestamp</label><input name="timestamp" type="datetime-local" required value="${new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16)}"></div><div><label>Shift (optional)</label><input name="shift" placeholder="e.g. Day / Night / Shift A"></div></div><div class="entry-grid">${SKUS.map(s=>`<label>${s.name}<small>${s.code} · ${s.unit}</small><input type="number" min="0" step="any" name="${s.code}" value="0" required></label>`).join("")}</div><button class="primary" type="submit">Save hourly production</button></form>`:`<p class="muted">You do not have permission to record hourly production.</p>`}</div><div class="panel"><div class="section-head"><h3>Hourly production matrix</h3><span class="pill">${hourly.length} entries</span></div>${hourly.length?hourlyTable(hourly):empty("No entries recorded for this date.")}</div>`;}
function schedulePage(){return `<div class="section-head"><div><p class="eyebrow">MONTHLY PLAN</p><h3>Excel Gantt planner</h3></div></div><div class="panel"><h3>Import monthly schedule from Excel</h3><p class="muted">Use one row per SKU/date. Required columns: Date, Batch No, Target. Optional: Order Type, Client, Notes.</p><div class="import-actions"><button id="downloadTemplate" class="secondary">↓ Download Excel template</button><label class="file-button">↑ Choose Excel file<input id="importGantt" type="file" accept=".xlsx,.xls,.csv" hidden></label></div><p id="importFileName" class="muted">No file selected.</p><div id="importPanel" class="import-panel hidden"><div class="import-status"><div><b id="importStatusTitle">Ready to validate</b><p id="importStatusText" class="muted">Preview and check records before uploading.</p></div><strong id="importPercent">0%</strong></div><div class="import-progress"><i id="importProgressBar"></i></div><div class="import-stats"><div><b id="importProcessed">0 / 0</b><small>Records processed</small></div><div><b id="importValidation">Not started</b><small>Validation</small></div><div><b id="importValid">0</b><small>Valid records</small></div><div><b id="importInvalid">0</b><small>Errors / skipped</small></div></div><h4>Data preview</h4><div id="importPreview" class="table-wrap"><div class="empty">Choose an Excel or CSV file to preview its records.</div></div><div id="importErrors" class="import-errors hidden"></div><div class="import-actions"><button id="commitImport" class="primary" disabled>Validate and upload</button><button id="cancelImport" class="secondary" type="button">Clear preview</button></div><p id="importResult" class="muted" aria-live="polite"></p></div><p class="muted">Import creates schedule rows in Firestore. Matching date + SKU + order type rows are updated; new combinations are added. Duplicate rows within the file are flagged before upload.</p></div><div class="panel"><h3>Add a single scheduled plan</h3>${can("create_batches")?`<form id="planForm" class="form-grid"><div><label>Production date</label><input name="date" type="date" value="${selectedDate}" required></div><div><label>SKU / Batch No.</label><select name="sku">${skuOptions()}</select></div><div><label>Target quantity</label><input name="target" type="number" min="0" step="any" required></div><button class="primary">Add scheduled batch</button></form>`:`<p>You do not have permission to create plans.</p>`}</div><div class="panel"><div class="section-head"><h3>Monthly Gantt schedule</h3><input id="ganttMonth" type="month" value="${selectedDate.slice(0,7)}"></div><div id="ganttView">${ganttMarkup()}</div></div>`;}
function ganttMarkup(){const month=$("ganttMonth")?.value||selectedDate.slice(0,7);const days=new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0).getDate();const rows=schedules.filter(x=>x.date?.startsWith(month));return rows.length?`<div class="table-wrap gantt-wrap"><table class="gantt"><thead><tr><th>SKU / Batch</th>${Array.from({length:days},(_,i)=>`<th>${i+1}</th>`).join("")}</tr></thead><tbody>${SKUS.map(s=>`<tr><td><b>${s.code}</b><small class="sub">${s.name}</small></td>${Array.from({length:days},(_,i)=>{let d=`${month}-${String(i+1).padStart(2,"0")}`,r=rows.filter(x=>x.sku===s.code&&x.date===d);return `<td>${r.length?`<span class="gantt-bar" title="${fmt(r.reduce((a,x)=>a+Number(x.target||0),0))} ${s.unit}">●</span>`:""}</td>`}).join("")}</tr>`).join("")}</tbody></table></div>`:empty("No imported schedule rows for this month. Import your Excel planner to populate the Gantt.");}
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
  if(!SKUS.some(x=>x.code===sku))errors.push('Unknown SKU / Batch No');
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

function customPage(){return `<div class="panel"><p class="eyebrow">DEMAND-BASED PRODUCTION</p><h3>Create custom production</h3><p class="muted">Custom targets are included in the Daily Tasker and combined dashboard performance.</p>${can("create_custom")?`<form id="customForm" class="form-grid"><div><label>Production date</label><input name="date" type="date" value="${selectedDate}" required></div><div><label>SKU / Batch No.</label><select name="sku">${skuOptions()}</select></div><div><label>Target quantity</label><input name="target" type="number" min="0" step="any" required></div><div><label>Demand / reason</label><input name="reason" required placeholder="e.g. urgent customer demand"></div><button class="primary">Create custom batch</button></form>`:`<p class="muted">You do not have permission to create custom production.</p>`}</div><div class="panel"><h3>Custom production for selected date</h3>${custom.length?`<div class="table-wrap"><table><thead><tr><th>Batch No.</th><th>SKU</th><th>Target</th><th>Reason</th></tr></thead><tbody>${custom.map(p=>`<tr><td>${p.sku}</td><td>${SKUS.find(s=>s.code===p.sku)?.name}</td><td>${fmt(p.target)}</td><td>${esc(p.reason)}</td></tr>`).join("")}</tbody></table></div>`:empty("No custom production has been added.")}</div>`;}
function expresswayPage(){return `<div class="panel"><p class="eyebrow">KNOWN CUSTOMER ORDER</p><h3>Expressway Lounge</h3><p class="muted">Dedicated order capture for the two agreed SKUs. Quantities are recorded in cases, independently from factory production bales.</p>${can("create_custom")?`<form id="expresswayForm" class="form-grid"><div><label>Order date</label><input type="date" name="date" value="${selectedDate}" required></div><div><label>SKU</label><select name="sku"><option value="ITM10339">500ML Drinking Water 24'S</option><option value="ITM10338">1 LTR Drinking Water 12'S</option></select></div><div><label>Cases ordered</label><input type="number" min="1" step="1" name="cases" required></div><div><label>Order reference / notes</label><input name="reference" placeholder="PO / delivery reference"></div><button class="primary">Save Expressway order</button></form>`:`<p>You do not have permission to capture customer orders.</p>`}</div><div class="panel"><div class="section-head"><h3>Expressway order register</h3><span class="pill">${expressway.length} orders</span></div>${expressway.length?expresswayTable():empty("No Expressway orders for this date.")}</div><div class="panel"><h3>Order totals by SKU</h3><div class="table-wrap"><table><thead><tr><th>SKU</th><th>Cases ordered</th></tr></thead><tbody><tr><td>500ML Drinking Water 24'S</td><td>${fmt(expresswayTarget("ITM10339"))}</td></tr><tr><td>1 LTR Drinking Water 12'S</td><td>${fmt(expresswayTarget("ITM10338"))}</td></tr></tbody></table></div></div>`;}
function reportsPage(){return `<div class="panel"><div class="section-head"><div><p class="eyebrow">DAILY REPORT</p><h3>Production summary</h3></div>${can("export_reports")?`<button id="exportCsv" class="secondary">↓ Export CSV</button>`:""}</div>${skuTable()}</div>`;}
function adminPage(){return `<div class="panel"><p class="eyebrow">ACCESS CONTROL</p><h3>Create user and assign permissions</h3><p class="muted">Create the Firebase Authentication account first, then save its profile and granular permissions here.</p>${can("manage_users")?`<form id="userForm"><div class="form-grid"><div><label>Full name</label><input name="name" required></div><div><label>Email</label><input name="email" type="email" required></div><div><label>Temporary password</label><input name="password" type="password" minlength="6" required></div><div><label>Role</label><select name="role"><option>Supervisor</option><option>Manager</option><option>Admin</option></select></div></div><h4>Individual permissions</h4><div class="permission-grid">${PERMS.map(p=>`<label class="check"><input type="checkbox" name="${p}" ${p==="view_dashboard"?"checked":""}> ${LABELS[p]}</label>`).join("")}</div><button class="primary">Create user</button></form>`:"<p>You do not have permission to manage users.</p>"}</div>`;}
function empty(t){return `<div class="empty">${t}</div>`;}
function bindPage(){
 document.querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>go(b.dataset.go));
 $("hourForm")?.addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target),d=new Date(f.get("timestamp"));let quantities={};SKUS.forEach(s=>quantities[s.code]=Number(f.get(s.code)||0));try{await addDoc(collection(db,"hourly_entries"),{date: f.get("timestamp").slice(0,10),timestamp:d.toISOString(),displayTime:d.toLocaleString("en-GB"),shift:f.get("shift"),quantities,createdBy:currentUser.uid,createdAt:serverTimestamp()});toast("Hourly production saved");await refresh();}catch(err){operationError("Saving hourly production",err);}});
 $("planForm")?.addEventListener("submit",async e=>{e.preventDefault();let f=new FormData(e.target);try{await addDoc(collection(db,"production_plans"),{date:f.get("date"),sku:f.get("sku"),target:Number(f.get("target")),type:"standard",createdBy:currentUser.uid,createdAt:serverTimestamp()});toast("Production plan added");await refresh();}catch(err){operationError("Adding production plan",err);}});
 $("customForm")?.addEventListener("submit",async e=>{e.preventDefault();let f=new FormData(e.target);try{await addDoc(collection(db,"custom_production"),{date:f.get("date"),sku:f.get("sku"),target:Number(f.get("target")),reason:f.get("reason"),createdBy:currentUser.uid,createdAt:serverTimestamp()});toast("Custom production created");await refresh();}catch(err){operationError("Creating custom production",err);}});
 $("expresswayForm")?.addEventListener("submit",async e=>{e.preventDefault();let f=new FormData(e.target);try{await addDoc(collection(db,"expressway_orders"),{date:f.get("date"),client:"Expressway Lounge",sku:f.get("sku"),cases:Number(f.get("cases")),reference:f.get("reference"),createdBy:currentUser.uid,createdAt:serverTimestamp()});toast("Expressway order saved");await refresh();}catch(err){operationError("Saving Expressway order",err);}});
 $("importGantt")?.addEventListener("change",importGanttFile);
 $("commitImport")?.addEventListener("click",commitScheduleImport);
 $("cancelImport")?.addEventListener("click",clearImportPreview);
 $("downloadTemplate")?.addEventListener("click",downloadGanttTemplate);
 $("userForm")?.addEventListener("submit",async e=>{e.preventDefault();let f=new FormData(e.target);try{const cred=await createUserWithEmailAndPassword(auth,f.get("email"),f.get("password"));let permissions={};PERMS.forEach(p=>permissions[p]=f.has(p));await setDoc(doc(db,"users",cred.user.uid),{name:f.get("name"),email:f.get("email"),role:f.get("role"),permissions,createdAt:serverTimestamp(),createdBy:currentUser.uid});toast("User created. Sign out and sign in with your own admin account.");}catch(err){operationError("Creating user",err);}});
 $("exportCsv")?.addEventListener("click",exportCsv);
 $("ganttMonth")?.addEventListener("change",()=>{$("ganttView").innerHTML=ganttMarkup();});
}
function exportCsv(){let rows=[["Batch No","SKU","Unit","Target","Achieved","Variance","Status"]];SKUS.forEach(s=>{let t=planTotal(s.code),a=achievedTotal(s.code);rows.push([s.code,s.name,s.unit,t,a,a-t,status(a,t)])});let csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");let a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download=`kenya-springs-production-${selectedDate}.csv`;a.click();URL.revokeObjectURL(a.href);}
async function refresh(){
 const failed=await loadData();
 render();
 if(failed.length)toast("Some information could not be loaded. Please refresh or try again.");
}
function go(p){page=p;render();}
$("nav").addEventListener("click",e=>{let b=e.target.closest("[data-page]");if(b)go(b.dataset.page)});
$("globalDate").value=selectedDate;$("globalDate").addEventListener("change",async e=>{selectedDate=e.target.value||localDate();await refresh();});
$("loginForm").addEventListener("submit",async e=>{e.preventDefault();$("loginError").textContent="";try{await signInWithEmailAndPassword(auth,$("email").value,$("password").value);}catch(err){$("loginError").textContent=err.message;}});
$("logoutBtn").onclick=()=>signOut(auth);
onAuthStateChanged(auth,async user=>{currentUser=user;if(!user){$("loginView").classList.remove("hidden");$("appView").classList.add("hidden");return;}try{const snap=await getDoc(doc(db,"users",user.uid));if(!snap.exists()){await signOut(auth);$("loginError").textContent="Your user profile is not configured. Ask an administrator.";return;}profile=snap.data();if(!$(`[data-page="expressway"]`)){const b=document.createElement("button");b.className="nav-link";b.dataset.page="expressway";b.innerHTML="▣ <span>Expressway Orders</span>";$ ("nav").insertBefore(b,$("nav").querySelector(`[data-page="reports"]`));}$("loginView").classList.add("hidden");$("appView").classList.remove("hidden");$("userName").textContent=profile.name||user.email;$("userRole").textContent=profile.role||"User";$("avatar").textContent=(profile.name||user.email).slice(0,1).toUpperCase();document.querySelectorAll(".admin-only").forEach(x=>x.classList.toggle("hidden",!can("manage_users")));await refresh();}catch(err){operationError("Loading your account",err);}});
