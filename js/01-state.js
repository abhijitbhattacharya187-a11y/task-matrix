var Q=[
 // Keep the IDs stable so existing tasks, scores, and saved links keep working.
 {id:"imp-long",t:"Do it now",s:"Urgent · Important",c:"--d",d:"Tasks that require immediate attention, such as an assignment due tomorrow, an urgent examination or an important deadline."},
 {id:"imp-short",t:"Schedule it",s:"Not urgent · Important",c:"--a",d:"Tasks that contribute to long-term success, such as studying regularly, learning programming, exercising and developing your business. This is where you should spend most of your productive time."},
 {id:"low-long",t:"Delegate it",s:"Urgent · Not important",c:"--c",d:"Tasks that demand immediate attention but contribute little to your important goals, such as unnecessary interruptions and some unimportant calls."},
 {id:"low-short",t:"Eliminate it",s:"Not urgent · Not important",c:"--b",d:"Activities such as excessive social media scrolling, pointless browsing and unnecessary distractions."}
];
var DEFAULT_GCAL_CLIENT_ID=""; // Developer fallback only; prefer setting googleClientId in config.js (never put a client secret here).
var tasks=[],KEY="task-matrix-v2",openQ=null,pushed=false,currentUser=null,cloudHydrating=false;
var UK="task-matrix-users-v1",SESSK="task-matrix-session-v1",MIGK="task-matrix-migrated-v1";
function storeKey(k){return currentUser?"task-matrix-u:"+currentUser.id+":"+k:k;}
var events=[],EKEY="task-matrix-events-v1";
var PTS={"imp-long":50,"imp-short":30,"low-long":20,"low-short":10};
var bank={},BKEY="task-matrix-bank-v1",lastScore=null,lastScoreDay=null,toastT=null;
function normBank(b){var o={};Q.forEach(function(q){var v=b&&typeof b[q.id]==="number"&&isFinite(b[q.id])&&b[q.id]>0?Math.floor(b[q.id]):0;o[q.id]=v;});return o;}
var bankDays={},BDKEY="task-matrix-bankdays-v1",bankDayQ={},BDQKEY="task-matrix-bankdayq-v1";
var COK="task-matrix-coach-v1",coachCfg=null;
var NBK="task-matrix-notebooks-v1",notebooks=[],notebooksCloudAvailable=false;
function isSafeKey(k){return typeof k==="string"&&k!=="__proto__"&&k!=="constructor"&&k!=="prototype";}
function safePlainMap(obj){var o={};if(obj&&typeof obj==="object"&&!Array.isArray(obj))Object.keys(obj).forEach(function(k){if(isSafeKey(k))o[k]=obj[k];});return o;}
function isRealDateStr(s){
  if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  var p=s.split("-").map(Number),dt=new Date(Date.UTC(p[0],p[1]-1,p[2]));
  return dt.getUTCFullYear()===p[0]&&dt.getUTCMonth()===p[1]-1&&dt.getUTCDate()===p[2];
}
function normDays(d){var o={};if(d&&typeof d==="object"&&!Array.isArray(d))Object.keys(d).sort().forEach(function(k){var v=d[k];if(isRealDateStr(k)&&typeof v==="number"&&isFinite(v)&&v>0)o[k]=Math.floor(v);});return o;}
function normDayQ(d){var o={};if(d&&typeof d==="object"&&!Array.isArray(d))Object.keys(d).sort().forEach(function(k){if(isRealDateStr(k)&&d[k]&&typeof d[k]==="object"&&!Array.isArray(d[k]))o[k]=normBank(d[k]);});return o;}
bank=normBank(null);
function setSync(m,showRetry){
  var n=document.getElementById("sync");if(!n)return;
  n.innerHTML="";
  if(!m)return;
  var w=el("span","cloud-st");
  w.appendChild(document.createTextNode(m));
  if(showRetry&&window.TaskMatrixDB&&currentUser){
    w.appendChild(document.createTextNode(" \u00b7 "));
    var rb=el("button","cloud-retry","Retry");rb.type="button";
    rb.addEventListener("click",function(){TaskMatrixDB.flushOutbox(currentUser.id);});
    w.appendChild(rb);
  }
  n.appendChild(w);
}
function normSubs(a){return Array.isArray(a)?a.filter(function(x){return x&&typeof x.text==="string";}).map(function(x){var o={id:String(x.id),text:x.text,done:!!x.done,dn:typeof x.dn==="string"?x.dn:""};if(x.done&&typeof x.pts==="number"&&isFinite(x.pts))o.pts=Math.max(0,Math.floor(x.pts));return o;}):[];}
function uiErr(err,fallback){
  if(err&&err.userSafe&&err.message)return err.message;
  if(window.TaskMatrixDB&&typeof TaskMatrixDB.friendlyError==="function"){
    return TaskMatrixDB.friendlyError(err,fallback);
  }
  if(err&&err.message&&typeof console!=="undefined"&&console.warn){
    console.warn("[TaskMatrix]",err.message);
  }
  return fallback||"Something went wrong. Please try again.";
}
var EV_TYPES=[{id:"event",label:"Event"},{id:"class",label:"Class"},{id:"lab",label:"Lab"},{id:"holiday",label:"Holiday"}];
function isValidEvType(t){return t==="event"||t==="class"||t==="lab"||t==="holiday";}
function inferEvType(ev){
  if(ev&&isValidEvType(ev.type)&&ev.type!=="event")return ev.type;
  var s=String((ev&&(ev.text+" "+(ev.notes||"")))||"").toLowerCase();
  if(/\b(holiday|vacation|festival|no class|campus closed|break|diwali|christmas|eid|holi)\b/.test(s))return "holiday";
  if(/\b(lab|laboratory|practical|workshop|studio|demo session)\b/.test(s))return "lab";
  if(/\b(class|lecture|seminar|tutorial|course|exam|midterm|final|quiz|viva|recitation)\b/.test(s))return "class";
  return (ev&&isValidEvType(ev.type))?ev.type:"event";
}
function evTypeLabel(t){
  var f=EV_TYPES.filter(function(x){return x.id===t;})[0];
  return f?f.label:"Event";
}
var justDoneId="",justDoneTimer=null;
function markJustDone(id){
  justDoneId=id||"";
  if(justDoneTimer)clearTimeout(justDoneTimer);
  justDoneTimer=setTimeout(function(){justDoneId="";},650);
}
function normEv(o){
  var gid=typeof o.gcalId==="string"?o.gcalId:"";
  var st=(o.syncState==="synced"||o.syncState==="pending"||o.syncState==="error"||o.syncState==="local")?o.syncState:(gid?"synced":"local");
  var tp=isValidEvType(o.type)?o.type:"";
  return {id:String(o.id),text:String(o.text||""),notes:typeof o.notes==="string"?o.notes:"",date:typeof o.date==="string"?o.date:"",start:typeof o.start==="string"?o.start:"",end:typeof o.end==="string"?o.end:"",type:tp||inferEvType({text:o.text,notes:o.notes}),ts:o.ts||0,gcalId:gid,syncState:st,syncErr:typeof o.syncErr==="string"?o.syncErr:""};
}
function currentSettingsPayload(){
  return {
    theme:theme,palette:palette,clockFmt:clockFmt,sec:sec,
    chart:{type:chType,range:chRange},
    rset:rset,gcalCfg:gcalCfg,taskGcalIds:taskGcalIds,focusCur:fC,
    lastRolloverDay:lastRolloverDay,bank:bank,coachCfg:coachCfg
  };
}
function syncCloudCore(){
  if(!currentUser||!window.TaskMatrixDB||cloudHydrating)return;
  TaskMatrixDB.syncTasksAndSuggestions(currentUser.id,tasks,suggestions);
  TaskMatrixDB.syncEvents(currentUser.id,events);
  TaskMatrixDB.syncScoreLedger(currentUser.id,bankDays,bankDayQ);
  TaskMatrixDB.syncSettings(currentUser.id,currentSettingsPayload());
}
function writeLocalCacheOnly(){
  if(!currentUser)return;
  try{localStorage.setItem(storeKey(KEY),JSON.stringify(tasks));}catch(e){}
  try{localStorage.setItem(storeKey(EKEY),JSON.stringify(events));}catch(e){}
  try{localStorage.setItem(storeKey(BKEY),JSON.stringify(bank));}catch(e){}
  try{localStorage.setItem(storeKey(BDKEY),JSON.stringify(bankDays));}catch(e){}
  try{localStorage.setItem(storeKey(BDQKEY),JSON.stringify(bankDayQ));}catch(e){}
  try{localStorage.setItem(storeKey(TGK),JSON.stringify(taskGcalIds));}catch(e){}
}
function saveLocal(){writeLocalCacheOnly();syncCloudCore();}
function save(){
  var tk=todayKey();
  if(lastScoreDay&&lastScoreDay!==tk)lastScore=0;
  lastScoreDay=tk;
  stamp();var sc=totalScore();
  if(lastScore!==null&&sc>lastScore)toast("+"+(sc-lastScore)+" pts \u2b50");
  lastScore=sc;
  if(typeof gcalSyncTasksDiff==="function")gcalSyncTasksDiff(false);
  saveLocal();
  if(window.TaskMatrixCoach&&!cloudHydrating)TaskMatrixCoach.handleBoardChange();
}
