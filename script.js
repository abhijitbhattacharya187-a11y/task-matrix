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
  w.appendChild(document.createTextNode(" · "+m));
  if(showRetry&&window.TaskMatrixDB&&currentUser){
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
function el(tag,cls,txt){var n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;}
function qOf(id){return Q.filter(function(x){return x.id===id;})[0];}
function byQ(id){return tasks.filter(function(t){return t.q===id;}).sort(function(a,b){return (a.done?1:0)-(b.done?1:0);});}
function fromHash(){var h=location.hash.slice(1);return qOf(h)?h:null;}
var lastModalFocus=null,DEFAULT_TITLE=document.title||"Task Matrix | Eisenhower Task Workspace";
var modalCloseTimers={},backdropTimer=null,copilotCloseTimer=null,justAddedId="",justAddedTimer=null,qMobileFilter="all";
function prefersReducedMotion(){
  return !!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}
function fluidDelay(){return prefersReducedMotion()?0:220;}
function runFluidTransition(fn){
  if(typeof fn!=="function")return;
  if(prefersReducedMotion()||typeof document.startViewTransition!=="function"){
    fn();return;
  }
  try{document.startViewTransition(fn);}catch(e){fn();}
}
function vtSafeName(prefix,id){
  var clean=String(id||"").toLowerCase().replace(/[^a-z0-9-]/g,"").slice(0,40);
  return clean?(prefix+clean):"";
}
function markJustAdded(id){
  justAddedId=id||"";
  if(justAddedTimer)clearTimeout(justAddedTimer);
  justAddedTimer=setTimeout(function(){justAddedId="";},420);
}
function showModalBackdrop(){
  var bd=document.getElementById("modal-backdrop");if(!bd)return;
  if(backdropTimer){clearTimeout(backdropTimer);backdropTimer=null;}
  if(bd.hidden){
    bd.hidden=false;bd.classList.remove("is-closing");
    requestAnimationFrame(function(){bd.classList.add("is-open");});
  }else{
    bd.classList.remove("is-closing");bd.classList.add("is-open");
  }
}
function hideModalBackdrop(force){
  var bd=document.getElementById("modal-backdrop");if(!bd||bd.hidden)return;
  if(!force&&(openQ||openD||(window.TaskMatrixHabits&&TaskMatrixHabits.isOpen())))return;
  if(backdropTimer){clearTimeout(backdropTimer);backdropTimer=null;}
  var wait=fluidDelay();
  bd.classList.remove("is-open");bd.classList.add("is-closing");
  if(!wait){bd.hidden=true;bd.classList.remove("is-closing");return;}
  backdropTimer=setTimeout(function(){
    backdropTimer=null;
    if(!openQ&&!openD&&!(window.TaskMatrixHabits&&TaskMatrixHabits.isOpen())){
      bd.hidden=true;bd.classList.remove("is-closing");
    }
  },wait);
}
function animateModalOpen(node){
  if(!node)return;
  var id=node.id;
  if(modalCloseTimers[id]){clearTimeout(modalCloseTimers[id]);delete modalCloseTimers[id];}
  node.classList.remove("is-closing");
  if(node.hidden){
    node.hidden=false;
    requestAnimationFrame(function(){if(!node.classList.contains("is-closing"))node.classList.add("is-open");});
  }else{
    node.classList.add("is-open");
  }
  showModalBackdrop();
}
function animateModalClose(node,done){
  if(!node||node.hidden){if(done)done();return;}
  var id=node.id;
  if(modalCloseTimers[id]){clearTimeout(modalCloseTimers[id]);delete modalCloseTimers[id];}
  var wait=fluidDelay();
  node.classList.remove("is-open");node.classList.add("is-closing");
  if(!wait){
    node.hidden=true;node.classList.remove("is-closing");node.innerHTML="";
    if(done)done();
    hideModalBackdrop(false);
    return;
  }
  modalCloseTimers[id]=setTimeout(function(){
    delete modalCloseTimers[id];
    node.hidden=true;node.classList.remove("is-closing");node.innerHTML="";
    if(done)done();
    hideModalBackdrop(false);
  },wait);
}
var _pillLastTransform={};
function syncSlidingPill(container,activeSel,mode,pillKey){
  if(!container)return;
  var active=container.querySelector(activeSel||".on");
  var ind=container.querySelector(".tab-pill-ind");
  if(!active){if(ind)ind.style.opacity="0";return;}
  if(!ind){
    ind=document.createElement("span");
    ind.className="tab-pill-ind";
    ind.setAttribute("aria-hidden","true");
    container.insertBefore(ind,container.firstChild);
  }
  container.classList.add("has-pill");
  var compute=function(){
    var cr=container.getBoundingClientRect(),ar=active.getBoundingClientRect();
    if(!cr.width||!ar.width)return null;
    var dx=ar.left-cr.left,dy=ar.top-cr.top;
    if(mode==="equal"){
      var bLeft=parseFloat(getComputedStyle(ind).left)||0;
      return {tf:"translate3d("+(dx-bLeft)+"px,0,0)",h:""};
    }
    return {tf:"translate3d("+dx+"px,"+dy+"px,0) scaleX("+(ar.width/100)+")",h:ar.height+"px"};
  };
  var apply=function(){
    var next=compute();
    if(!next)return;
    if(next.h)ind.style.height=next.h;
    var key=pillKey||container.id||container.getAttribute("aria-label")||"";
    var prev=key&&_pillLastTransform[key];
    if(prev&&prev!==next.tf&&!prefersReducedMotion()&&!ind.dataset.placed){
      ind.style.transition="none";
      ind.style.transform=prev;
      ind.style.opacity="1";
      void ind.offsetWidth;
      ind.style.transition="";
      requestAnimationFrame(function(){ind.style.transform=next.tf;});
    }else{
      ind.style.transform=next.tf;
      ind.style.opacity="1";
    }
    ind.dataset.placed="1";
    if(key)_pillLastTransform[key]=next.tf;
  };
  if(!compute())requestAnimationFrame(apply);
  else apply();
}
function syncAllVisiblePills(){
  syncSlidingPill(document.getElementById("q-mobile-tabs"),".on","equal","q-mobile");
  syncSlidingPill(document.getElementById("auth-tabs"),".on","equal","auth");
  document.querySelectorAll(".sug-tabs, .ch-tabs").forEach(function(el,idx){
    if(el.offsetParent!==null){
      var key=el.getAttribute("data-pill-key")||(el.classList.contains("sug-tabs")?"sug":"ch-"+idx);
      syncSlidingPill(el,".on","flex",key);
    }
  });
}
window.TaskMatrixMotion={
  prefersReducedMotion:prefersReducedMotion,
  fluidDelay:fluidDelay,
  showBackdrop:showModalBackdrop,
  hideBackdrop:hideModalBackdrop,
  runFluidTransition:runFluidTransition,
  syncSlidingPill:syncSlidingPill
};
var _mbd=document.getElementById("modal-backdrop");
if(_mbd)_mbd.addEventListener("click",function(){
  if(window.TaskMatrixHabits&&TaskMatrixHabits.isOpen()){TaskMatrixHabits.closeView();return;}
  if(openQ){closeBox();return;}
  if(openD){closeDay();}
});
window.addEventListener("resize",syncAllVisiblePills);
function captureModalFocus(){if(!openQ&&!openD)lastModalFocus=document.activeElement;}
function restoreModalFocus(){if(lastModalFocus&&typeof lastModalFocus.focus==="function"){try{lastModalFocus.focus();}catch(e){}}lastModalFocus=null;}
function openBox(id){
  captureModalFocus();openQ=id;
  try{if(location.hash.slice(1)!==id){location.hash=id;pushed=true;}}catch(e){}
  render();
  var bf=document.querySelector("#full .addin")||document.querySelector("#full .back");if(bf)bf.focus();
}
function closeBox(){
  if(!openQ)return;
  var f=document.getElementById("full");
  openQ=null;
  try{if(pushed&&location.hash){pushed=false;history.back();}else if(location.hash){history.replaceState(null,"",location.pathname+location.search);}}catch(e){}
  animateModalClose(f,function(){
    if(!openQ&&!openD&&!(window.TaskMatrixHabits&&TaskMatrixHabits.isOpen()))document.body.style.overflow="";
    renderGrid();restoreModalFocus();
  });
}
var expanded={};
function prog(t){var s=t.subs||[];if(t.done)return 1;if(!s.length)return 0;return s.filter(function(x){return x.done;}).length/s.length;}
function syncDone(t){if(t.subs&&t.subs.length)t.done=t.subs.every(function(y){return y.done;});}
function rid(){return (window.TaskMatrixDB&&TaskMatrixDB.uuid)?TaskMatrixDB.uuid():(String(Date.now())+Math.random().toString(36).slice(2,6));}
function renderProgress(){
  var box=document.getElementById("prog");if(!box)return;box.innerHTML="";
  var stats=Q.map(function(q){var it=tasks.filter(function(t){return t.q===q.id;}),d=0,full=0;it.forEach(function(t){d+=prog(t);if(t.done)full++;});return {q:q,n:it.length,d:d,full:full};});
  var N=0,D=0;stats.forEach(function(s){N+=s.n;D+=s.d;});
  if(!N){box.hidden=true;return;}
  box.hidden=false;
  var NS="http://www.w3.org/2000/svg",R=70,C=2*Math.PI*R;
  var pct=Math.round(D/N*100);
  box.appendChild(el("h3","","Progress by category"));
  var svg=document.createElementNS(NS,"svg");svg.setAttribute("viewBox","0 0 200 200");svg.setAttribute("class","donut");svg.setAttribute("role","img");
  svg.setAttribute("aria-label","Completion by category, "+pct+" percent overall");
  function arc(len,off,color,op){
    if(len<=0)return;var c=document.createElementNS(NS,"circle");
    c.setAttribute("cx",100);c.setAttribute("cy",100);c.setAttribute("r",R);c.setAttribute("fill","none");c.setAttribute("stroke-width",26);
    c.style.stroke=color;c.style.strokeOpacity=op;
    c.setAttribute("stroke-dasharray",len+" "+(C-len));c.setAttribute("stroke-dashoffset",-off);c.setAttribute("transform","rotate(-90 100 100)");
    svg.appendChild(c);
  }
  if(!N){arc(C,0,"var(--line)",1);}
  else{
    var used=stats.filter(function(s){return s.n;}).length,gap=used>1?3:0,off=0;
    stats.forEach(function(s){
      if(!s.n)return;var seg=s.n/N*C,len=Math.max(seg-gap,0.5),clr="var("+s.q.c+")";
      arc(len,off,clr,0.25);arc(len*s.d/s.n,off,clr,1);off+=seg;
    });
  }
  var t1=document.createElementNS(NS,"text");t1.setAttribute("x",100);t1.setAttribute("y",104);t1.setAttribute("text-anchor","middle");
  t1.style.fill="var(--text)";t1.style.fontSize="30px";t1.style.fontWeight="700";t1.textContent=N?pct+"%":"–";svg.appendChild(t1);
  var t2=document.createElementNS(NS,"text");t2.setAttribute("x",100);t2.setAttribute("y",124);t2.setAttribute("text-anchor","middle");
  t2.style.fill="var(--mute)";t2.style.fontSize="12px";t2.textContent=N?"complete":"no tasks yet";svg.appendChild(t2);
  box.appendChild(svg);
  var lg=el("div","legend");
  stats.forEach(function(s){
    var r=el("div","lg");r.style.setProperty("--k","var("+s.q.c+")");
    r.appendChild(el("i"));r.appendChild(el("span","",s.q.t));
    r.appendChild(el("em","",s.full+"/"+s.n+" done"));
    r.appendChild(el("b","",s.n?Math.round(s.d/s.n*100)+"%":"–"));
    lg.appendChild(r);
  });
  box.appendChild(lg);
}
function buildSubs(task,q){
  var wrap=el("div","subs");task.subs=task.subs||[];
  task.subs.forEach(function(s){
    var r=el("div","sub"+(s.done?" done":"")+(justDoneId===s.id?" just-done":""));
    var c=el("input");c.type="checkbox";c.checked=!!s.done;c.setAttribute("aria-label","Mark subtask done");
    c.addEventListener("change",function(){if(c.checked){s.pts=subShare(task,s);s.done=true;markJustDone(s.id);syncDone(task);save();render();if(window.TaskMatrixCoach)TaskMatrixCoach.celebrateSubtaskComplete(task,s,!!task.done);}else{s.done=false;delete s.pts;syncDone(task);save();render();}});
    var sp=el("span","",s.text);sp.contentEditable="true";sp.spellcheck=false;sp.setAttribute("aria-label","Subtask title");
    sp.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();sp.blur();}});
    sp.addEventListener("blur",function(){var v=sp.textContent.trim();if(v===s.text)return;
      if(!v){dropSub(task,s);}else{s.text=v;}syncDone(task);save();render();});
    var d=el("button","","×");d.type="button";d.setAttribute("aria-label","Delete subtask");
    d.addEventListener("click",function(){dropSub(task,s);syncDone(task);save();render();});
    r.appendChild(c);r.appendChild(sp);r.appendChild(el("em","pt","+"+(s.done?(s.pts||0):subShare(task,s))));r.appendChild(d);wrap.appendChild(r);
  });
  var add=el("div","subadd"),inp=el("input","subin");
  inp.type="text";inp.placeholder="Add a subtask…";inp.maxLength=120;inp.setAttribute("aria-label","New subtask");inp.setAttribute("data-t",task.id);
  var ab=el("button","","+");ab.type="button";ab.setAttribute("aria-label","Add subtask");
  var go=function(){var v=inp.value.trim();if(!v)return;
    task.subs.push({id:rid(),text:v,done:false});syncDone(task);save();render();
    var n=document.querySelector('#full .subin[data-t="'+task.id+'"]');if(n)n.focus();};
  ab.addEventListener("click",go);
  inp.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();go();}});
  add.appendChild(inp);add.appendChild(ab);wrap.appendChild(add);
  return wrap;
}
var calY,calM,calSel=null,calQ="imp-short";
(function(){var n=new Date();calY=n.getFullYear();calM=n.getMonth();})();
function dkey(y,m,d){return y+"-"+String(m+1).padStart(2,"0")+"-"+String(d).padStart(2,"0");}
function todayKey(){var n=new Date();return dkey(n.getFullYear(),n.getMonth(),n.getDate());}
var calView="days",openD=null,pushedD=false,draft=null,draftFor=null;
var CFKEY="task-matrix-clock-v1",clockFmt="12";
function fmtT(v){
  if(!v)return "";
  var p=v.split(":"),h=+p[0],m=p[1]||"00";
  if(clockFmt==="24")return String(h).padStart(2,"0")+":"+m;
  var ap=h>=12?"PM":"AM";
  return (h%12||12)+":"+m+" "+ap;
}
function renderClock(){
  var tm=document.getElementById("clock-time"),dt=document.getElementById("clock-date"),gr=document.getElementById("top-greet");
  if(!tm&&!dt&&!gr)return;
  var n=new Date(),h=n.getHours(),m=String(n.getMinutes()).padStart(2,"0");
  if(tm){
    if(clockFmt==="24"){tm.textContent=String(h).padStart(2,"0")+":"+m;}
    else{tm.textContent=(h%12||12)+":"+m+" "+(h>=12?"PM":"AM");}
    tm.setAttribute("datetime",n.toISOString());
  }
  if(dt){
    dt.textContent=n.toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"});
  }
  if(gr){
    var g=h<12?"Good morning":h<17?"Good afternoon":"Good evening";
    var dn=currentUser?(currentUser.name||currentUser.email.split("@")[0]):"";
    gr.textContent=dn?g+", "+dn:g;
  }
}
function setClockFmt(fmt){
  clockFmt=fmt==="24"?"24":"12";
  sv(CFKEY,clockFmt);
  renderClock();
  render();
  renderReminders();
  if(sec==="settings")renderSettings();
}
function evsOn(k){return events.filter(function(e){return e.date===k;}).sort(function(a,b){return (a.start||"").localeCompare(b.start||"")||a.ts-b.ts;});}
function dayFromHash(){var m=/^day-(\d{4}-\d{2}-\d{2})$/.exec(location.hash.slice(1));if(!m)return null;return isNaN(new Date(m[1]+"T00:00:00").getTime())?null:m[1];}
function setDayFromHash(){var k=dayFromHash();openD=k;if(k){var p=k.split("-");calY=+p[0];calM=+p[1]-1;}}
function openDay(k){
  captureModalFocus();openD=k;calSel=k;
  try{if(location.hash.slice(1)!=="day-"+k){location.hash="day-"+k;pushedD=true;}}catch(e){}
  render();
  var bf=document.querySelector("#day .ev-title")||document.querySelector("#day .back");if(bf)bf.focus();
}
function closeDay(){
  if(!openD)return;
  var dv=document.getElementById("day");
  openD=null;
  try{if(pushedD&&location.hash){pushedD=false;history.back();}else if(location.hash){history.replaceState(null,"",location.pathname+location.search);}}catch(e){}
  animateModalClose(dv,function(){
    if(!openQ&&!openD&&!(window.TaskMatrixHabits&&TaskMatrixHabits.isOpen()))document.body.style.overflow="";
    renderGrid();restoreModalFocus();
  });
}
function newDraft(){return {t:"",s:"",e:"",n:"",type:"event",err:"",tt:"",tq:"imp-short"};}
function evEndTime(ev){
  if(ev.end)return ev.end;
  if(!ev.start)return "";
  var p=ev.start.split(":"),m=(+p[0])*60+(+p[1])+60;
  var hh=Math.min(23,Math.floor(m/60)),mm=m>=1440?59:(m%60);
  return String(hh).padStart(2,"0")+":"+String(mm).padStart(2,"0");
}
function gcalStamp(dateStr,timeStr){
  var d=dateStr.replace(/-/g,"");
  if(!timeStr)return d;
  return d+"T"+timeStr.replace(/:/g,"")+"00";
}
function gcalTemplateUrl(ev){
  var base="https://calendar.google.com/calendar/render?action=TEMPLATE",dates="";
  if(ev.start){
    dates=gcalStamp(ev.date,ev.start)+"/"+gcalStamp(ev.date,evEndTime(ev));
  }else{
    dates=gcalStamp(ev.date,"")+"/"+gcalStamp(addDays(ev.date,1),"");
  }
  var tz="";try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||"";}catch(e){}
  var u=base+"&text="+encodeURIComponent(ev.text||"Event")+"&dates="+encodeURIComponent(dates);
  if(ev.notes)u+="&details="+encodeURIComponent(ev.notes);
  if(tz&&ev.start)u+="&ctz="+encodeURIComponent(tz);
  return u;
}
function icsEsc(s){return String(s||"").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g,"").replace(/\\/g,"\\\\").replace(/\r?\n/g,"\\n").replace(/,/g,"\\,").replace(/;/g,"\\;");}
function downloadIcs(ev){
  var safeUid=String(ev.id||rid()).replace(/[^A-Za-z0-9._-]/g,"")||rid();
  var uid=safeUid+"@taskmatrix.local",nowIso=new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d+Z$/,"Z");
  var dtStart=ev.start?"DTSTART:"+gcalStamp(ev.date,ev.start):"DTSTART;VALUE=DATE:"+gcalStamp(ev.date,"");
  var dtEnd=ev.start?"DTEND:"+gcalStamp(ev.date,evEndTime(ev)):"DTEND;VALUE=DATE:"+gcalStamp(addDays(ev.date,1),"");
  var rawRem=(rset&&typeof rset.evLead==="number"&&isFinite(rset.evLead))?Math.floor(rset.evLead):15;
  var remMin=Math.min(10080,Math.max(0,rawRem));
  var lines=[
    "BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Task Matrix//Calendar//EN","CALSCALE:GREGORIAN",
    "BEGIN:VEVENT","UID:"+uid,"DTSTAMP:"+nowIso,dtStart,dtEnd,
    "SUMMARY:"+icsEsc(ev.text||"Event"),
    ev.notes?"DESCRIPTION:"+icsEsc(ev.notes):"",
    "BEGIN:VALARM","TRIGGER:-PT"+remMin+"M","ACTION:DISPLAY","DESCRIPTION:Upcoming event: "+icsEsc(ev.text||"Event"),"END:VALARM",
    "END:VEVENT","END:VCALENDAR"
  ].filter(Boolean).join("\r\n");
  try{
    var blob=new Blob([lines],{type:"text/calendar;charset=utf-8"}),url=URL.createObjectURL(blob),a=el("a");
    a.href=url;a.download=((ev.text||"event").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"event")+".ics";
    document.body.appendChild(a);a.click();document.body.removeChild(a);
    setTimeout(function(){URL.revokeObjectURL(url);},1000);
    toast("Downloaded .ics calendar file");
  }catch(e){toast("Could not download .ics file");}
}
function addEvent(){
  var t=draft.t.trim();
  if(!t){draft.err="Write a title for the event.";render();var a=document.querySelector("#day .ev-title");if(a)a.focus();return;}
  if(draft.e&&!draft.s){draft.err="Add a start time too, or clear the end time.";render();return;}
  if(draft.s&&draft.e&&draft.e<=draft.s){draft.err="End time must be after the start time.";render();return;}
  var evType=isValidEvType(draft.type)?draft.type:inferEvType({text:t,notes:draft.n});
  var ev={id:"ev-"+rid(),text:t,notes:draft.n.trim(),date:openD,start:draft.s,end:draft.e,type:evType,ts:Date.now(),gcalId:"",syncState:gcalShouldQueue()?"pending":"local",syncErr:""};
  events.push(ev);
  draft=newDraft();save();gcalEnqueueUpsert(ev);render();renderReminders();
  var n=document.querySelector("#day .ev-title");if(n)n.focus();
}
function evSyncBadge(ev){
  var st=ev.syncState||(ev.gcalId?"synced":"local");
  if(st==="synced")return el("span","sync-pill ok","Synced");
  if(st==="pending")return el("span","sync-pill pend","Pending sync");
  if(st==="error"){var s=el("span","sync-pill err","Sync failed");if(ev.syncErr)s.title=ev.syncErr;return s;}
  return el("span","sync-pill","Local only");
}
function evCard(ev){
  var tp=isValidEvType(ev.type)?ev.type:inferEvType(ev);
  var c=el("div","ev type-"+tp),top=el("div","ev-top");
  var tSel=el("select");tSel.setAttribute("aria-label","Event type");
  EV_TYPES.forEach(function(opt){var o=el("option","",opt.label);o.value=opt.id;tSel.appendChild(o);});
  tSel.value=tp;
  tSel.addEventListener("change",function(){ev.type=tSel.value;gcalEnqueueUpsert(ev);save();render();renderReminders();});
  top.appendChild(tSel);
  var s1=el("input");s1.type="time";s1.value=ev.start||"";s1.setAttribute("aria-label","Start time");
  var e1=el("input");e1.type="time";e1.value=ev.end||"";e1.setAttribute("aria-label","End time");
  var chg=function(){
    var ns=s1.value,ne=e1.value;
    if((ne&&!ns)||(ns&&ne&&ne<=ns)){s1.classList.add("bad");e1.classList.add("bad");e1.title="End must be after start";return;}
    ev.start=ns;ev.end=ne;gcalEnqueueUpsert(ev);save();render();renderReminders();
  };
  s1.addEventListener("change",chg);e1.addEventListener("change",chg);
  top.appendChild(s1);top.appendChild(el("span","ev-ad","to"));top.appendChild(e1);
  if(!ev.start)top.appendChild(el("span","ev-ad","(all day)"));
  var x=el("button","x","\u00d7");x.type="button";x.setAttribute("aria-label","Delete event");
  x.addEventListener("click",function(){events=events.filter(function(y){return y!==ev;});gcalEnqueueDelete(ev);save();render();renderReminders();});
  top.appendChild(x);c.appendChild(top);
  var t=el("div","ev-t",ev.text);t.contentEditable="true";t.spellcheck=false;t.setAttribute("aria-label","Event title");
  t.addEventListener("keydown",function(k){if(k.key==="Enter"){k.preventDefault();t.blur();}});
  t.addEventListener("blur",function(){var v=t.textContent.trim();if(v===ev.text)return;
    if(!v){events=events.filter(function(y){return y!==ev;});gcalEnqueueDelete(ev);}else{ev.text=v;gcalEnqueueUpsert(ev);}save();render();renderReminders();});
  c.appendChild(t);
  var n=el("textarea");n.value=ev.notes||"";n.placeholder="Notes";n.rows=2;n.setAttribute("aria-label","Event notes");
  n.addEventListener("change",function(){ev.notes=n.value.trim();gcalEnqueueUpsert(ev);save();render();});
  c.appendChild(n);
  var acts=el("div","ev-acts");
  var gl=el("a","ev-act","Add to Google Calendar");gl.href=gcalTemplateUrl(ev);gl.target="_blank";gl.rel="noopener noreferrer";
  var ic=el("button","ev-act","Download .ics");ic.type="button";ic.addEventListener("click",function(){downloadIcs(ev);});
  acts.appendChild(gl);acts.appendChild(ic);
  acts.appendChild(evSyncBadge(ev));
  if(ev.syncState==="error"){
    var rb=el("button","ev-retry","Retry");rb.type="button";
    rb.addEventListener("click",function(){
      if(gcalConnected()){gcalEnqueueUpsert(ev);gcalFlushQueue(true);}
      else{gcalConnect(false);}
    });
    acts.appendChild(rb);
  }
  c.appendChild(acts);
  return c;
}
function renderDay(){
  var f=document.getElementById("day"),k=openD,d=new Date(k+"T00:00:00");
  if(draftFor!==k||!draft){draft=newDraft();draftFor=k;}
  f.innerHTML="";f.hidden=false;f.style.setProperty("--k","var(--c)");
  var back=el("button","back","\u2190 Back");back.type="button";back.addEventListener("click",closeDay);
  f.appendChild(back);
  f.appendChild(el("h2","",d.toLocaleDateString(undefined,{weekday:"long"})));
  f.appendChild(el("small","",d.toLocaleDateString(undefined,{day:"numeric",month:"long",year:"numeric"})));
  var body=el("div","dbody");
  var pdl=projects.filter(function(q){return dayOf(q.due)===k;});
  if(pdl.length){body.appendChild(el("h3","dh","Project deadlines"));pdl.forEach(function(q){var inf=dueInfo(q.due),rw=el("div","dt-row");rw.appendChild(el("span","",q.name));rw.appendChild(el("span","dchip "+inf.cls,inf.txt));var ob=el("button","","Open");ob.type="button";ob.addEventListener("click",function(){goProject(q.id);});rw.appendChild(ob);body.appendChild(rw);});}
  body.appendChild(el("h3","dh","Events"));
  var form=el("div","evform");
  var ti=el("input","ev-title");ti.type="text";ti.placeholder="Write an event\u2026";ti.maxLength=120;ti.value=draft.t;ti.setAttribute("aria-label","Event title");
  ti.addEventListener("input",function(){draft.t=ti.value;});
  ti.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();addEvent();}});
  var tr=el("div","trow");
  function tl(txt,key,label){
    var l=el("label","",txt+" "),i=el("input");i.type="time";i.value=draft[key];i.setAttribute("aria-label",label);
    i.addEventListener("input",function(){draft[key]=i.value;});i.addEventListener("change",function(){draft[key]=i.value;});
    l.appendChild(i);return l;
  }
  tr.appendChild(tl("From","s","Start time"));tr.appendChild(tl("To","e","End time"));
  var typeLbl=el("label","","Type "),typeSel=el("select");typeSel.setAttribute("aria-label","Event type");
  EV_TYPES.forEach(function(opt){var o=el("option","",opt.label);o.value=opt.id;typeSel.appendChild(o);});
  typeSel.value=isValidEvType(draft.type)?draft.type:"event";
  typeSel.addEventListener("change",function(){draft.type=typeSel.value;});
  typeLbl.appendChild(typeSel);tr.appendChild(typeLbl);
  var nt=el("textarea");nt.placeholder="Notes (optional)";nt.value=draft.n;nt.rows=2;nt.setAttribute("aria-label","Event notes");
  nt.addEventListener("input",function(){draft.n=nt.value;});
  var ab=el("button","go","Add event");ab.type="button";ab.addEventListener("click",addEvent);
  form.appendChild(ti);form.appendChild(tr);form.appendChild(nt);
  if(draft.err)form.appendChild(el("div","err",draft.err));
  form.appendChild(ab);body.appendChild(form);
  var evs=evsOn(k);
  if(!evs.length)body.appendChild(el("div","empty","No events yet."));
  evs.forEach(function(ev){body.appendChild(evCard(ev));});
  body.appendChild(el("h3","dh","Tasks due"));
  var day=tasks.filter(function(t){return t.due===k;});
  if(!day.length)body.appendChild(el("div","empty","No tasks due this day."));
  day.forEach(function(t){
    var q=qOf(t.q)||Q[0],r=el("div","dt-row"+(t.done?" done":""));r.style.setProperty("--k","var("+q.c+")");
    var cb=el("input");cb.type="checkbox";cb.checked=!!t.done;cb.setAttribute("aria-label","Mark done");
    cb.addEventListener("change",function(){setTaskDone(t,cb.checked);save();render();});
    var ns=(t.subs||[]).length,sc=ns?"  ("+t.subs.filter(function(s2){return s2.done;}).length+"/"+ns+")":"";
    var rm=el("button","rm","\u00d7");rm.type="button";rm.setAttribute("aria-label","Remove date");
    rm.addEventListener("click",function(){t.due="";save();render();});
    r.appendChild(cb);r.appendChild(el("span","",t.text+sc));r.appendChild(el("span","chip",q.t));r.appendChild(rm);body.appendChild(r);
  });
  var add=el("div","dt-add"),inp=el("input");
  inp.type="text";inp.placeholder="Add a task for this day\u2026";inp.maxLength=120;inp.value=draft.tt;inp.setAttribute("aria-label","New task for this day");
  inp.addEventListener("input",function(){draft.tt=inp.value;});
  var sel=el("select");sel.setAttribute("aria-label","Category");
  Q.forEach(function(q){var o=el("option","",q.t);o.value=q.id;sel.appendChild(o);});
  sel.value=draft.tq;sel.addEventListener("change",function(){draft.tq=sel.value;});
  var tb=el("button","","+");tb.type="button";tb.setAttribute("aria-label","Add task");
  var go=function(){var v=inp.value.trim();if(!v)return;
    var tk=todayKey();
    tasks.push({id:rid(),text:v,q:sel.value,done:false,ts:Date.now(),day:k>tk?k:tk,subs:[],due:k});
    draft.tt="";save();render();var n=document.querySelector("#day .dt-add input");if(n)n.focus();};
  tb.addEventListener("click",go);
  inp.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();go();}});
  add.appendChild(inp);add.appendChild(sel);add.appendChild(tb);body.appendChild(add);
  f.appendChild(body);
}
function renderCal(){
  var box=document.getElementById("cal");if(!box)return;box.innerHTML="";
  box.appendChild(renderCalSyncBar());
  var tk=todayKey(),now=new Date();if(!calSel)calSel=tk;
  var MN=["January","February","March","April","May","June","July","August","September","October","November","December"];
  var h=el("div","cal-h");
  var mb=el("button","cal-t"+(calView==="months"?" on":""),MN[calM]+" \u25be");mb.type="button";mb.setAttribute("aria-label","Choose month");
  mb.addEventListener("click",function(){calView=calView==="months"?"days":"months";render();});
  var yb=el("button","cal-t"+(calView==="years"?" on":""),calY+" \u25be");yb.type="button";yb.setAttribute("aria-label","Choose year");
  yb.addEventListener("click",function(){calView=calView==="years"?"days":"years";render();});
  h.appendChild(mb);h.appendChild(yb);h.appendChild(el("span","cal-sp"));
  if(calView!=="years"){
    var pv=el("button","","\u2039");pv.type="button";pv.setAttribute("aria-label",calView==="months"?"Previous year":"Previous month");
    pv.addEventListener("click",function(){if(calView==="months"){calY--;}else{calM--;if(calM<0){calM=11;calY--;}}render();});
    var td=el("button","","Today");td.type="button";
    td.addEventListener("click",function(){var n=new Date();calY=n.getFullYear();calM=n.getMonth();calSel=todayKey();calView="days";render();});
    var nx=el("button","","\u203a");nx.type="button";nx.setAttribute("aria-label",calView==="months"?"Next year":"Next month");
    nx.addEventListener("click",function(){if(calView==="months"){calY++;}else{calM++;if(calM>11){calM=0;calY++;}}render();});
    h.appendChild(pv);h.appendChild(td);h.appendChild(nx);
  }
  box.appendChild(h);
  if(calView==="days"){
    var leg=el("div","cal-legend");
    [["var(--cal-class)","Class"],["var(--cal-lab)","Lab"],["var(--cal-holiday)","Holiday"],["var(--cal-event)","Event"],["var(--d)","Project deadline"]].forEach(function(p){
      var s=el("span"),sw=el("i");sw.style.setProperty("--evc",p[0]);s.appendChild(sw);s.appendChild(document.createTextNode(p[1]));leg.appendChild(s);
    });
    box.appendChild(leg);
  }
  if(calView==="months"){
    var mg=el("div","cal-m");
    MN.forEach(function(n,i){
      var b=el("button","cal-mi"+(i===calM?" on":"")+(i===now.getMonth()&&calY===now.getFullYear()?" now":""),n);b.type="button";
      b.addEventListener("click",function(){calM=i;calView="days";render();});mg.appendChild(b);
    });
    box.appendChild(mg);return;
  }
  if(calView==="years"){
    var yl=el("div","cal-y");
    var mkY=function(y){
      var b=el("button","cal-yi"+(y===calY?" on":"")+(y===now.getFullYear()?" now":""),String(y));b.type="button";
      b.addEventListener("click",function(){calY=y;calView="days";render();});yl.appendChild(b);
    };
    for(var yi=0;yi<10;yi++)mkY(now.getFullYear()+yi);
    box.appendChild(yl);return;
  }
  var g=el("div","cal-g");
  ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].forEach(function(w){g.appendChild(el("div","cal-w",w));});
  var start=new Date(calY,calM,1).getDay();
  function mkCell(dt){
    var k=dkey(dt.getFullYear(),dt.getMonth(),dt.getDate());
    var c=el("div","cal-d"+(dt.getMonth()!==calM?" out":"")+(k===tk?" today":"")+(k===calSel?" sel":""));
    c.tabIndex=0;c.setAttribute("role","button");c.setAttribute("aria-label","Open "+dt.toDateString());
    c.appendChild(el("span","cal-n",String(dt.getDate())));
    var evs=evsOn(k),its=tasks.filter(function(t){return t.due===k;}),pds=projects.filter(function(q){return dayOf(q.due)===k;});
    evs.slice(0,2).forEach(function(ev){
      var tp=isValidEvType(ev.type)?ev.type:inferEvType(ev);
      var evEl=el("div","cal-ev type-"+tp,(ev.start?fmtT(ev.start)+" ":"")+ev.text);
      evEl.title=evTypeLabel(tp)+": "+ev.text;
      c.appendChild(evEl);
    });
    if(evs.length>2)c.appendChild(el("div","cal-ev","+"+(evs.length-2)+" more"));
    if(pds.length){var pw=el("div","pds");pds.slice(0,3).forEach(function(q){var e=el("div","cal-pd"+(dueInfo(q.due).cls==="over"?" over":""));e.appendChild(document.createTextNode("\u2691"));e.appendChild(el("span","n"," "+(q.name||"Untitled project")));e.setAttribute("role","button");e.tabIndex=0;e.setAttribute("aria-label","Open project "+(q.name||"Untitled")+" ("+dueInfo(q.due).txt+")");var go=function(ev){ev.stopPropagation();goProject(q.id);};e.addEventListener("click",go);e.addEventListener("keydown",function(ev){if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();go(ev);}});pw.appendChild(e);});c.appendChild(pw);}
    if(evs.length||its.length){
      var dots=el("div","dots");
      evs.slice(0,3).forEach(function(ev){
        var tp=isValidEvType(ev.type)?ev.type:inferEvType(ev);
        var d=el("i","dot ev");
        d.style.setProperty("--evc","var(--cal-"+tp+")");
        dots.appendChild(d);
      });
      
      its.slice(0,5).forEach(function(t){var d=el("i","dot"+(t.done?" done":""));d.style.setProperty("--k","var("+(qOf(t.q)||Q[0]).c+")");dots.appendChild(d);});
      c.appendChild(dots);
    }
    var pick=function(){calY=dt.getFullYear();calM=dt.getMonth();openDay(k);};
    c.addEventListener("click",pick);
    c.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();pick();}});
    return c;
  }
  for(var i=0;i<42;i++)g.appendChild(mkCell(new Date(calY,calM,1-start+i)));
  box.appendChild(g);
}
function bankPts(q,day,p){if(!p)return;bank[q]=(bank[q]||0)+p;bankDays[day]=(bankDays[day]||0)+p;if(!bankDayQ[day])bankDayQ[day]=normBank(null);bankDayQ[day][q]=(bankDayQ[day][q]||0)+p;}
function isOpen(x){return !x.done||typeof x.pts!=="number";}
function subPool(t){var e=t.bp||0;(t.subs||[]).forEach(function(x){if(!isOpen(x))e+=x.pts;});return Math.max((PTS[t.q]||0)-e,0);}
function subShare(t,x){var open=(t.subs||[]).filter(isOpen),k=open.length,i=open.indexOf(x);if(!k||i<0)return 0;var pool=subPool(t),b=Math.floor(pool/k),r=pool%k;return b+(i<r?1:0);}
function fixPts(){tasks.forEach(function(t){(t.subs||[]).forEach(function(x){if(x.done&&typeof x.pts!=="number")x.pts=subShare(t,x);});});}
function taskPts(t){var ss=t.subs||[];if(!ss.length)return t.done?Math.max((PTS[t.q]||0)-(t.bp||0),0):0;var e=0;ss.forEach(function(x){if(!isOpen(x))e+=x.pts;});return e;}
function taskDayPts(t,day){var ss=t.subs||[];if(!ss.length)return (t.done&&t.dn===day)?Math.max((PTS[t.q]||0)-(t.bp||0),0):0;var e=0;ss.forEach(function(x){if(!isOpen(x)&&x.dn===day)e+=x.pts;});return e;}
function taskLeft(t){var ss=t.subs||[];if(!ss.length)return t.done?0:Math.max((PTS[t.q]||0)-(t.bp||0),0);return subPool(t);}
function dropSub(t,x){if(!isOpen(x)){bankPts(t.q,x.dn||todayKey(),x.pts);t.bp=(t.bp||0)+x.pts;}t.subs=t.subs.filter(function(y){return y!==x;});}
function setTaskDone(t,v){
  var ss=t.subs||[];
  if(!ss.length){t.done=v;return;}
  if(v){ss.forEach(function(x){if(!x.done){var sh=subShare(t,x);x.pts=sh;x.done=true;}});t.done=true;}
  else{ss.forEach(function(x){x.done=false;delete x.pts;});t.done=false;}
}
function bankDone(list){fixPts();var tk=todayKey();list.forEach(function(t){
  var ss=t.subs||[];
  if(!ss.length){if(t.done)bankPts(t.q,t.dn||tk,taskPts(t));return;}
  ss.forEach(function(x){if(!isOpen(x))bankPts(t.q,x.dn||tk,x.pts);});
});}
function stamp(){fixPts();var tk=todayKey();tasks.forEach(function(t){
  if(t.done){if(!t.dn)t.dn=tk;}else{t.dn="";}
  (t.subs||[]).forEach(function(x){if(x.done){if(!x.dn)x.dn=tk;}else{x.dn="";}});
});}
function catPts(id){var tk=todayKey(),p=(bankDayQ[tk]&&bankDayQ[tk][id])||0;tasks.forEach(function(t){if(t.q===id)p+=taskDayPts(t,tk);});return p;}
function totalScore(){var s=0;Q.forEach(function(q){s+=catPts(q.id);});return s;}
function cloneScoreState(){
  return {bank:JSON.parse(JSON.stringify(bank)),bankDays:JSON.parse(JSON.stringify(bankDays)),bankDayQ:JSON.parse(JSON.stringify(bankDayQ))};
}
function restoreScoreState(snap){
  if(!snap)return;
  bank=normBank(snap.bank);bankDays=normDays(snap.bankDays);bankDayQ=normDayQ(snap.bankDayQ);
}
function toast(m,opts){
  opts=opts||{};
  var n=document.getElementById("toast");
  if(!n){n=el("div","toast");n.id="toast";n.setAttribute("role","status");n.setAttribute("aria-live","polite");document.body.appendChild(n);}
  n.innerHTML="";
  n.appendChild(el("span","",m));
  if(opts.actionLabel&&typeof opts.onAction==="function"){
    var ab=el("button","toast-undo",opts.actionLabel);ab.type="button";
    ab.addEventListener("click",function(){
      clearTimeout(toastT);n.style.display="none";
      opts.onAction();
    });
    n.appendChild(ab);
  }
  n.style.display="inline-flex";clearTimeout(toastT);
  toastT=setTimeout(function(){n.style.display="none";},opts.duration||(opts.actionLabel?5000:1800));
}
function renderScore(){
  var box=document.getElementById("score");if(!box)return;box.innerHTML="";
  var tk=todayKey();if(lastScoreDay&&lastScoreDay!==tk)lastScore=0;lastScoreDay=tk;
  var tot=totalScore();if(lastScore===null)lastScore=tot;
  var avail=0;tasks.forEach(function(t){avail+=taskLeft(t);});
  var n=el("div","score-n");
  n.appendChild(el("b","",String(tot)));n.appendChild(el("div","","Points earned today"));
  if(avail)n.appendChild(el("div","",avail+" more up for grabs"));
  box.appendChild(n);
  var l=el("div","score-l");
  Q.forEach(function(q){
    var r=el("div","sc");r.style.setProperty("--k","var("+q.c+")");
    r.appendChild(el("i"));r.appendChild(el("span","",q.t));
    r.appendChild(el("em","",PTS[q.id]+" pts per task"));r.appendChild(el("b","",String(catPts(q.id))));
    l.appendChild(r);
  });
  box.appendChild(l);
}
var chRange=7,chType="bar",chSel=null,chBin=null,SVGNS="http://www.w3.org/2000/svg",CKEY="task-matrix-chart-v1";
var CHT=[["bar","Bar","Compare each day side by side"],["line","Line","See your trend over time"],["hist","Histogram","See how often you hit each score"]];
try{var cs=JSON.parse(localStorage.getItem(CKEY)||"null");if(cs){if(["bar","line","hist"].indexOf(cs.type)>=0)chType=cs.type;if([7,14,30].indexOf(cs.range)>=0)chRange=cs.range;}}catch(e){}
function saveChart(){if(!currentUser)return;try{localStorage.setItem(storeKey(CKEY),JSON.stringify({type:chType,range:chRange}));}catch(e){}if(window.TaskMatrixDB&&!cloudHydrating)TaskMatrixDB.syncSettings(currentUser.id,currentSettingsPayload());}
function addDays(k,n){var d=new Date(k+"T00:00:00");d.setDate(d.getDate()+n);return dkey(d.getFullYear(),d.getMonth(),d.getDate());}
function fmtDay(k){return new Date(k+"T00:00:00").toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short"});}
function niceStep(x){var p=Math.pow(10,Math.floor(Math.log(x)/Math.LN10)),f=x/p;return (f<=1?1:f<=2?2:f<=5?5:10)*p;}
function svgEl(tag,a,st){var n=document.createElementNS(SVGNS,tag),k,j;for(k in a)n.setAttribute(k,a[k]);if(st)for(j in st)n.style[j]=st[j];return n;}
function dailyPts(){
  var m={},tk=todayKey();
  Object.keys(bankDays).forEach(function(k){m[k]=bankDays[k];});
  tasks.forEach(function(t){
    var ss=t.subs||[];if(!ss.length){if(t.done){var k=t.dn||tk;m[k]=(m[k]||0)+taskPts(t);}return;}
    ss.forEach(function(x){if(!isOpen(x)){var k2=x.dn||tk;m[k2]=(m[k2]||0)+x.pts;}});
  });
  return m;
}
function sgn(d){return (d>0?"+":d<0?"\u2212":"")+Math.abs(d);}
function gridY(svg,L,W,R,T,ph,ymax,step){
  for(var v=0;v<=ymax+0.001;v+=step){
    var y=T+ph-ph*v/ymax;
    svg.appendChild(svgEl("line",{x1:L,x2:W-R,y1:y,y2:y},{stroke:"var(--line)",strokeWidth:1}));
    var yt=svgEl("text",{x:L-4,y:y+3,"text-anchor":"end"},{fill:"var(--mute)",fontSize:"9px"});
    yt.textContent=String(Math.round(v*100)/100);svg.appendChild(yt);
  }
}
function chartSeries(box,days,vals,best,bi,tk,n){
  var W=360,H=220,L=30,R=6,T=18,B=34,pw=W-L-R,ph=H-T-B;
  var top=Math.max(best,5),step=niceStep(top/4),ymax=Math.ceil(top/step)*step;
  var svg=svgEl("svg",{viewBox:"0 0 "+W+" "+H,"class":"ch-svg",role:"img","aria-label":(chType==="line"?"Line":"Bar")+" chart of points earned per day over the last "+n+" days"});
  gridY(svg,L,W,R,T,ph,ymax,step);
  var slot=pw/n,bw=Math.min(slot*0.64,26);
  function cx(ix){return L+slot*ix+slot/2;}
  function cy(v){return T+ph-ph*v/ymax;}
  if(chType==="line"){
    var pts=vals.map(function(v,ix){return cx(ix)+","+cy(v);});
    svg.appendChild(svgEl("polygon",{points:cx(0)+","+(T+ph)+" "+pts.join(" ")+" "+cx(n-1)+","+(T+ph)},{fill:"var(--c)",opacity:".12"}));
    svg.appendChild(svgEl("polyline",{points:pts.join(" "),fill:"none"},{stroke:"var(--c)",strokeWidth:2,strokeLinejoin:"round",strokeLinecap:"round"}));
  }
  days.forEach(function(k,ix){
    var x0=L+slot*ix,val=vals[ix],dd=new Date(k+"T00:00:00");
    if(chSel===k)svg.appendChild(svgEl("rect",{x:x0,y:T-6,width:slot,height:H-T-2,rx:4},{fill:"var(--line)",opacity:".6"}));
    if(chType==="bar"){
      if(val>0){
        var bh=Math.max(ph*val/ymax,2),col=ix===bi?"var(--b)":(k===tk?"var(--c)":"var(--a)");
        svg.appendChild(svgEl("rect",{x:x0+(slot-bw)/2,y:T+ph-bh,width:bw,height:bh,rx:2},{fill:col}));
        if(n<=14){
          var vt=svgEl("text",{x:x0+slot/2,y:T+ph-bh-3,"text-anchor":"middle"},{fill:"var(--text)",fontSize:"9px",fontWeight:"600"});
          vt.textContent=String(val);svg.appendChild(vt);
        }
      }
    }else{
      var hot=ix===bi&&val>0;
      svg.appendChild(svgEl("circle",{cx:cx(ix),cy:cy(val),r:n>14?2.5:3.5},{fill:hot?"var(--b)":(k===tk?"var(--c)":"var(--card)"),stroke:hot?"var(--b)":"var(--c)",strokeWidth:2}));
      if(n<=14&&val>0){
        var lv=svgEl("text",{x:cx(ix),y:cy(val)-8,"text-anchor":"middle"},{fill:"var(--text)",fontSize:"9px",fontWeight:"600"});
        lv.textContent=String(val);svg.appendChild(lv);
      }
    }
    var l1=null,l2=null;
    if(n<=7){l1=dd.toLocaleDateString(undefined,{weekday:"short"});l2=String(dd.getDate());}
    else if(n<=14||ix%5===0||ix===n-1){l1=String(dd.getDate());}
    [l1,l2].forEach(function(tx,j){
      if(!tx)return;
      var lt=svgEl("text",{x:x0+slot/2,y:T+ph+13+j*12,"text-anchor":"middle"},{fill:k===tk?"var(--text)":"var(--mute)",fontSize:"9px",fontWeight:k===tk?"700":"400"});
      lt.textContent=tx;svg.appendChild(lt);
    });
    var hit=svgEl("rect",{x:x0,y:T-6,width:slot,height:H-T+6,tabindex:0,role:"button","aria-label":fmtDay(k)+": "+val+" points"},{fill:"transparent",cursor:"pointer"});
    var pick=function(){chSel=(chSel===k?null:k);render();};
    hit.addEventListener("click",pick);
    hit.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();pick();}});
    svg.appendChild(hit);
  });
  box.appendChild(svg);
}
function chartHist(box,vals,n){
  var mx=0,i;vals.forEach(function(v){if(v>mx)mx=v;});
  var w=Math.max(1,Math.ceil(niceStep(Math.max(mx,1)/5))),nb=Math.floor(mx/w)+1,cnt=[];
  for(i=0;i<nb;i++)cnt.push(0);
  vals.forEach(function(v){cnt[Math.floor(v/w)]++;});
  var top=Math.max.apply(null,cnt),step=Math.max(1,Math.ceil(niceStep(top/4))),ymax=Math.max(Math.ceil(top/step)*step,1);
  var mode=cnt.indexOf(top),sel=(chBin!==null&&chBin<nb)?chBin:null;
  function lab(j){var lo=j*w,hi=(j+1)*w-1;return w===1?String(lo):lo+"\u2013"+hi;}
  function dn(c){return c+(c===1?" day":" days");}
  var W=360,H=230,L=30,R=6,T=18,B=44,pw=W-L-R,ph=H-T-B;
  var svg=svgEl("svg",{viewBox:"0 0 "+W+" "+H,"class":"ch-svg",role:"img","aria-label":"Histogram showing how many of the last "+n+" days fell in each points range"});
  gridY(svg,L,W,R,T,ph,ymax,step);
  var slot=pw/nb,bw=Math.min(slot*0.92,64);
  cnt.forEach(function(c,j){
    var x0=L+slot*j;
    if(c>0){
      var bh=Math.max(ph*c/ymax,2);
      svg.appendChild(svgEl("rect",{x:x0+(slot-bw)/2,y:T+ph-bh,width:bw,height:bh,rx:2},{fill:sel===j?"var(--b)":"var(--c)"}));
      var vt=svgEl("text",{x:x0+slot/2,y:T+ph-bh-3,"text-anchor":"middle"},{fill:"var(--text)",fontSize:"9px",fontWeight:"600"});
      vt.textContent=String(c);svg.appendChild(vt);
    }
    var lt=svgEl("text",{x:x0+slot/2,y:T+ph+13,"text-anchor":"middle"},{fill:"var(--mute)",fontSize:"9px"});
    lt.textContent=lab(j);svg.appendChild(lt);
    var hit=svgEl("rect",{x:x0,y:T-6,width:slot,height:H-T+6,tabindex:0,role:"button","aria-label":lab(j)+" points: "+dn(c)},{fill:"transparent",cursor:"pointer"});
    var pick=function(){chBin=(chBin===j?null:j);render();};
    hit.addEventListener("click",pick);
    hit.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();pick();}});
    svg.appendChild(hit);
  });
  var cap=svgEl("text",{x:L+pw/2,y:H-6,"text-anchor":"middle"},{fill:"var(--mute)",fontSize:"9px"});
  cap.textContent="Points scored in a day";svg.appendChild(cap);
  var yl=svgEl("text",{x:2,y:10,"text-anchor":"start"},{fill:"var(--mute)",fontSize:"9px"});
  yl.textContent="Days";svg.appendChild(yl);
  box.appendChild(svg);
  var det=el("div","ch-d");
  if(sel!==null){det.appendChild(el("b","",dn(cnt[sel])));det.appendChild(document.createTextNode(" of "+n+" scored "+lab(sel)+" pts"));}
  else{det.appendChild(document.createTextNode("Most common: "));det.appendChild(el("b","",lab(mode)+" pts"));det.appendChild(document.createTextNode(" \u00b7 "+dn(cnt[mode])+" of "+n));}
  box.appendChild(det);
}
function renderChart(){
  var box=document.getElementById("chart");if(!box)return;box.innerHTML="";
  var tk=todayKey(),m=dailyPts(),n=chRange,days=[],i;
  for(i=n-1;i>=0;i--)days.push(addDays(tk,-i));
  var vals=days.map(function(k){return m[k]||0;});
  var total=0,best=0,bi=-1;
  vals.forEach(function(v,ix){total+=v;if(v>best){best=v;bi=ix;}});
  var anyEver=Object.keys(m).some(function(k){return m[k]>0;});
  if(!total&&!anyEver){box.hidden=true;return;}
  box.hidden=false;
  var h=el("div","ch-h");h.appendChild(el("h3","",chType==="hist"?"Days by points scored":"Points per day"));
  var tabs=el("div","ch-tabs");
  [7,14,30].forEach(function(r){
    var b=el("button","ch-t"+(r===chRange?" on":""),r+" days");b.type="button";b.setAttribute("aria-pressed",r===chRange?"true":"false");
    b.addEventListener("click",function(){chRange=r;chSel=null;chBin=null;saveChart();render();});tabs.appendChild(b);
  });
  h.appendChild(tabs);box.appendChild(h);
  var ty=el("div","ch-ty");ty.setAttribute("role","group");ty.setAttribute("aria-label","Graph type");
  CHT.forEach(function(c){
    var b=el("button","ch-t"+(c[0]===chType?" on":""),c[1]);b.type="button";b.setAttribute("aria-pressed",c[0]===chType?"true":"false");
    b.addEventListener("click",function(){chType=c[0];chSel=null;chBin=null;saveChart();render();});ty.appendChild(b);
  });
  box.appendChild(ty);
  box.appendChild(el("p","ch-hint",CHT.filter(function(c){return c[0]===chType;})[0][2]));
  var diff=vals[n-1]-vals[n-2],st=el("div","ch-s");
  function tile(lab,val,cls){var c=el("div","ch-c");c.appendChild(el("small","",lab));c.appendChild(el("b",cls||"",val));st.appendChild(c);}
  tile("Total",String(total));
  tile("Daily average",String(Math.round(total/n*10)/10));
  tile("Best day",bi>=0?fmtDay(days[bi])+" \u00b7 "+best:"\u2013");
  tile("Today vs yesterday",sgn(diff),diff>0?"up":diff<0?"down":"");
  box.appendChild(st);
  if(chType==="hist"){chartHist(box,vals,n);}
  else{
    chartSeries(box,days,vals,best,bi,tk,n);
    var dk=(chSel&&days.indexOf(chSel)>=0)?chSel:tk,dv=m[dk]||0,dl=dv-(m[addDays(dk,-1)]||0);
    var det=el("div","ch-d");
    det.appendChild(document.createTextNode(fmtDay(dk)+": "));det.appendChild(el("b","",dv+" pts"));
    det.appendChild(document.createTextNode(" \u00b7 "));
    det.appendChild(el("span",dl>0?"up":dl<0?"down":"",sgn(dl)+" vs previous day"));
    box.appendChild(det);
  }
  if(!total)box.appendChild(el("div","ch-d empty","No points in this period yet. Finish a task or subtask to see your first data."));
  var key=el("div","ch-k");
  var kk=chType==="hist"?[["var(--c)","Days"],["var(--b)","Selected range"]]:chType==="line"?[["var(--c)","Today"],["var(--b)","Best day"]]:[["var(--a)","Day"],["var(--c)","Today"],["var(--b)","Best day"]];
  kk.forEach(function(p){
    var sp=el("span");var sw=el("i");sw.style.background=p[0];sp.appendChild(sw);sp.appendChild(document.createTextNode(p[1]));key.appendChild(sp);
  });
  key.appendChild(el("span","",chType==="line"?"Tap a point to compare":chType==="hist"?"Tap a bar for details":"Tap a bar to compare"));
  box.appendChild(key);
}
function renderQMobileTabs(){
  var bar=document.getElementById("q-mobile-tabs");if(!bar)return;
  var items=[["all","All"],["imp-long","Do"],["imp-short","Plan"],["low-long","Del"],["low-short","Elim"]];
  if(!bar.dataset.built){
    bar.innerHTML="";
    bar.dataset.built="1";
    items.forEach(function(it){
      var btn=el("button","q-mobile-tab"+(qMobileFilter===it[0]?" on":""),it[1]);
      btn.type="button";btn.setAttribute("role","tab");btn.setAttribute("data-qf",it[0]);
      btn.setAttribute("aria-selected",qMobileFilter===it[0]?"true":"false");
      btn.addEventListener("click",function(){
        if(qMobileFilter===it[0])return;
        qMobileFilter=it[0];
        runFluidTransition(function(){
          renderQMobileTabs();
          var gr=document.getElementById("g");
          if(gr){
            gr.setAttribute("data-qfilter",qMobileFilter);
            gr.classList.remove("fluid-enter");
            if(typeof document.startViewTransition!=="function"){void gr.offsetWidth;gr.classList.add("fluid-enter");}
          }
        });
      });
      bar.appendChild(btn);
    });
  }else{
    bar.querySelectorAll(".q-mobile-tab").forEach(function(btn){
      var on=btn.getAttribute("data-qf")===qMobileFilter;
      btn.classList.toggle("on",on);
      btn.setAttribute("aria-selected",on?"true":"false");
    });
  }
  syncSlidingPill(bar,".on","equal","q-mobile");
}
function renderGrid(){
  renderQMobileTabs();
  var g=document.getElementById("g");g.innerHTML="";
  g.setAttribute("data-qfilter",qMobileFilter);
  var corner=el("div","axis-corner");corner.setAttribute("aria-hidden","true");g.appendChild(corner);
  g.appendChild(el("div","col-h is-urgent","Urgent"));
  g.appendChild(el("div","col-h","Not urgent"));
  [["imp","Important",true],["low","Not important",false]].forEach(function(r){
    g.appendChild(el("div","row-h"+(r[2]?" is-important":""),r[1]));
    ["long","short"].forEach(function(col){
      var q=qOf(r[0]+"-"+col),items=byQ(q.id),b=el("div","box q-"+q.id);
      b.style.setProperty("--k","var("+q.c+")");
      b.style.viewTransitionName="tm-q-"+q.id;
      b.tabIndex=0;b.setAttribute("role","button");b.setAttribute("aria-label","Open "+q.t);
      var top=el("div","box-top");
      var h=el("h2");h.appendChild(el("i","qdot"));h.appendChild(el("span","",q.t));
      top.appendChild(h);
      top.appendChild(el("span","badge",String(items.filter(function(t){return !t.done;}).length)));
      b.appendChild(top);
      var meta=el("div","box-meta");
      meta.appendChild(el("span","box-axis-pill",q.s));
      meta.appendChild(el("span","box-pts",PTS[q.id]+" pts"));
      b.appendChild(meta);
      if(!items.length){
        var emp=el("div","box-empty");
        var hint=q.id==="imp-long"?"Nothing urgent right now.":q.id==="imp-short"?"Plan your next deep-work goal.":q.id==="low-long"?"Quick admin or favors go here.":"Clear space for what doesn\u2019t matter.";
        emp.appendChild(el("span","",hint));
        var ab=el("button","box-add-btn","+ Add task");ab.type="button";
        ab.addEventListener("click",function(e){e.stopPropagation();openBox(q.id);setTimeout(function(){var n=document.querySelector("#full .addin");if(n)n.focus();},20);});
        emp.appendChild(ab);
        b.appendChild(emp);
      }else{
        var pvl=el("div","pv-list");
        items.slice(0,4).forEach(function(t){
          var sc=(t.subs&&t.subs.length)?(t.subs.filter(function(x){return x.done;}).length+"/"+t.subs.length):"";
          var pv=el("div","pv"+(t.done?" done":"")+(justDoneId===t.id?" just-done":"")+(justAddedId===t.id?" fluid-enter":""));
          if(!openQ&&!openD)pv.style.viewTransitionName=vtSafeName("tm-t-",t.id);
          pv.appendChild(el("i","ck"));pv.appendChild(el("span","pv-t",t.text));
          if(sc)pv.appendChild(el("em","pv-s",sc));
          pvl.appendChild(pv);
        });
        if(items.length>4)pvl.appendChild(el("div","more","+"+(items.length-4)+" more"));
        b.appendChild(pvl);
      }
      var bsugs=getBoxSuggestions(q.id);
      if(bsugs.length){
        var bs=el("div","box-sug");bs.appendChild(el("i"));
        var cCarry=bsugs.filter(function(x){return x.kind==="carryover";}).length;
        bs.appendChild(document.createTextNode(cCarry?cCarry+" from earlier \u00b7 "+bsugs.length+" suggested":bsugs.length+" suggestion"+(bsugs.length===1?"":"s")));
        b.appendChild(bs);
      }
      b.addEventListener("click",function(){openBox(q.id);});
      b.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();openBox(q.id);}});
      g.appendChild(b);
    });
  });
  var open=tasks.filter(function(t){return !t.done;}).length;
  document.getElementById("cnt").textContent=open+" open \u00b7 "+(tasks.length-open)+" done";
  renderDashSuggestions();updateSugNavBadge();
  renderScore();renderProgress();renderChart();if(sec==="calendar")renderCal();if(sec==="myday")renderMyDay();if(sec==="suggestions")renderSuggestions();
  syncSlidingPill(document.querySelector("#chart .ch-tabs"),".on","flex","chart-range");
}
var boxSugOpen={};
function renderFull(){
  var f=document.getElementById("full"),q=qOf(openQ),items=byQ(q.id);
  f.innerHTML="";f.style.setProperty("--k","var("+q.c+")");
  var back=el("button","back","← Back");back.type="button";back.addEventListener("click",closeBox);
  f.appendChild(back);f.appendChild(el("h2","",q.t));f.appendChild(el("small","",q.s+" · "+PTS[q.id]+" pts per task, split across its subtasks"));
  if(q.d)f.appendChild(el("p","full-desc",q.d));
  var row=el("div","addrow"),inp=el("input","addin");
  inp.type="text";inp.placeholder="Write a task…";inp.maxLength=120;inp.setAttribute("aria-label","New task");
  var ab=el("button","add-ico","+");ab.type="button";ab.setAttribute("aria-label","Add");
  var go=function(){var v=inp.value.trim();if(!v)return;
    var nt={id:rid(),text:v,q:q.id,done:false,ts:Date.now(),day:todayKey(),subs:[]};
    markJustAdded(nt.id);
    tasks.push(nt);
    save();
    runFluidTransition(function(){render();var n=document.querySelector("#full .addin");if(n)n.focus();});};
  ab.addEventListener("click",go);
  inp.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();go();}});
  row.appendChild(inp);row.appendChild(ab);
  var bsugs=getBoxSuggestions(q.id);
  if(bsugs.length){
    var sbtn=el("button","add-btn-txt",(boxSugOpen[q.id]?"\u25be ":"\u25b8 ")+"Suggestions ("+bsugs.length+")");
    sbtn.type="button";
    sbtn.addEventListener("click",function(){boxSugOpen[q.id]=!boxSugOpen[q.id];render();});
    row.appendChild(sbtn);
  }
  f.appendChild(row);
  if(bsugs.length&&boxSugOpen[q.id]){
    var sp=el("div","box-sug-panel");
    var hd=el("div","box-sug-hd");
    hd.appendChild(el("strong","","Smart suggestions for "+q.t));
    hd.appendChild(el("small","",q.s));
    sp.appendChild(hd);
    bsugs.slice(0,4).forEach(function(item){sp.appendChild(buildSuggestionCard(item,true));});
    f.appendChild(sp);
  }
  var ul=el("ul","list");
  if(!items.length)ul.appendChild(el("div","empty","No tasks yet. Write one above."));
  items.forEach(function(task){
    var li=el("li",(task.done?"done":"")+(justDoneId===task.id?" just-done":"")+(justAddedId===task.id?" fluid-enter":""));
    li.style.viewTransitionName=vtSafeName("tm-t-",task.id);
    var cb=el("input");cb.type="checkbox";cb.checked=!!task.done;cb.setAttribute("aria-label","Mark done");
    cb.addEventListener("change",function(){var prev=totalScore();setTaskDone(task,cb.checked);if(cb.checked)markJustDone(task.id);save();runFluidTransition(render);if(cb.checked&&window.TaskMatrixCoach){TaskMatrixCoach.celebrateTaskComplete(task,Math.max(0,totalScore()-prev));}});
    var sp=el("span","",task.text);sp.contentEditable="true";sp.spellcheck=false;sp.setAttribute("aria-label","Task title");
    sp.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();sp.blur();}});
    sp.addEventListener("blur",function(){var v=sp.textContent.trim();if(v===task.text)return;
      if(!v){bankDone([task]);tasks=tasks.filter(function(y){return y!==task;});}else{task.text=v;}save();render();});
    var sel=el("select");sel.setAttribute("aria-label","Move task");sel.title="Move to another quadrant";
    var o0=el("option","","⇄");o0.value="";sel.appendChild(o0);
    Q.forEach(function(z){if(z.id!==task.q){var o=el("option","",z.t);o.value=z.id;sel.appendChild(o);}});
    sel.addEventListener("change",function(){if(sel.value){(task.subs||[]).forEach(function(x){delete x.pts;});task.q=sel.value;markJustAdded(task.id);fixPts();save();runFluidTransition(render);}});
    var x=el("button","","×");x.setAttribute("aria-label","Delete");
    x.addEventListener("click",function(){
      var idx=tasks.indexOf(task),snap=JSON.parse(JSON.stringify(task)),scSnap=cloneScoreState();
      bankDone([task]);tasks=tasks.filter(function(y){return y!==task;});save();runFluidTransition(render);
      toast("Task deleted",{actionLabel:"Undo",onAction:function(){
        restoreScoreState(scSnap);
        tasks.splice(Math.min(Math.max(idx,0),tasks.length),0,snap);
        lastScore=totalScore();saveLocal();runFluidTransition(render);
      }});
    });
    var ns=(task.subs||[]).length,nd=(task.subs||[]).filter(function(s){return s.done;}).length,open=!!expanded[task.id];
    var tg=el("button","tg",ns?(open?"▾ ":"▸ ")+nd+"/"+ns:(open?"▾ Subtasks":"+ Subtasks"));tg.type="button";tg.setAttribute("aria-expanded",open?"true":"false");
    tg.addEventListener("click",function(){expanded[task.id]=!open;render();if(!open){var n3=document.querySelector('#full .subin[data-t="'+task.id+'"]');if(n3)n3.focus();}});
    var dt=el("input");dt.type="date";dt.value=task.due||"";dt.setAttribute("aria-label","Due date");
    dt.addEventListener("change",function(){task.due=dt.value;save();render();});
    var nbBtn=el("button","tg nb-task-btn","Notebook");nbBtn.type="button";
    nbBtn.setAttribute("aria-label","Open Gemini Notebook for "+task.text);
    nbBtn.addEventListener("click",function(){
      if(window.TaskMatrixNotebook){
        closeBox();
        sec="notebook";sv(SK,sec);showSec();
        TaskMatrixNotebook.openForTask(task);
      }
    });
    li.appendChild(cb);li.appendChild(sp);li.appendChild(tg);li.appendChild(nbBtn);li.appendChild(dt);li.appendChild(sel);li.appendChild(x);
    if(open)li.appendChild(buildSubs(task,q));
    ul.appendChild(li);
  });
  f.appendChild(ul);
  var foot=el("div","foot"),done=items.filter(function(t){return t.done;}).length;
  foot.appendChild(el("span","",(items.length-done)+" open · "+done+" done"));
  var cl=el("button","","Clear completed");cl.type="button";
  cl.addEventListener("click",function(){
    var rem=tasks.filter(function(t){return t.q===q.id&&t.done;});if(!rem.length)return;
    var remSnap=JSON.parse(JSON.stringify(rem)),scSnap=cloneScoreState();
    bankDone(rem);tasks=tasks.filter(function(t){return !(t.q===q.id&&t.done);});save();render();
    toast("Cleared "+remSnap.length+" completed",{actionLabel:"Undo",onAction:function(){
      restoreScoreState(scSnap);
      remSnap.forEach(function(rt){if(!tasks.some(function(t){return t.id===rt.id;}))tasks.push(rt);});
      lastScore=totalScore();saveLocal();render();
    }});
  });
  foot.appendChild(cl);f.appendChild(foot);
}
function render(){
  fixPts();
  var f=document.getElementById("full"),dv=document.getElementById("day");
  if(openQ){
    renderFull();
    animateModalOpen(f);
  }else if(f&&!f.hidden&&!f.classList.contains("is-closing")){
    animateModalClose(f);
  }
  if(openD&&!openQ){
    renderDay();
    animateModalOpen(dv);
  }else if(dv&&!dv.hidden&&!dv.classList.contains("is-closing")){
    animateModalClose(dv);
  }
  document.body.style.overflow=(openQ||openD||(window.TaskMatrixHabits&&TaskMatrixHabits.isOpen()))?"hidden":"";
  renderGrid();
}
var SGK="task-matrix-suggestions-v1",SGDK="task-matrix-sug-dismissed-v1",RLK="task-matrix-rollover-v1";
var suggestions=[],sugDismissed={},lastRolloverDay="",sugFilter="all",sugEditing={},sugExpanded={};
function dayOfTs(ts){var d=new Date(ts||Date.now());return isNaN(d.getTime())?todayKey():dkey(d.getFullYear(),d.getMonth(),d.getDate());}
function normSugList(a){
  if(!Array.isArray(a))return [];
  return a.filter(function(x){return x&&typeof x.text==="string"&&x.text.trim();}).map(function(x){
    return {id:String(x.id||"sg-"+rid()),origId:String(x.origId||""),text:x.text.trim(),q:qOf(x.q)?x.q:"imp-long",subs:normSubs(x.subs),due:typeof x.due==="string"?x.due:"",origDay:typeof x.origDay==="string"?x.origDay:"",movedAt:x.movedAt||Date.now(),deferCount:typeof x.deferCount==="number"?x.deferCount:1,kind:"carryover",reason:typeof x.reason==="string"?x.reason:"Unfinished from earlier"};
  });
}
function rolloverIncompleteTasks(){
  if(!currentUser)return false;
  var tk=todayKey();
  if(!lastRolloverDay){
    var stamped=false;
    tasks.forEach(function(t){if(t&&!t.day){t.day=(t.due&&t.due>tk)?t.due:tk;stamped=true;}});
    lastRolloverDay=tk;sv(RLK,lastRolloverDay);
    if(stamped)saveLocal();
    return false;
  }
  var moved=0,keep=[];
  tasks.forEach(function(t){
    if(!t)return;
    var tDay=t.day||((t.due&&t.due>tk)?t.due:dayOfTs(t.ts));
    if(!t.done&&tDay<tk){
      if(!suggestions.some(function(s){return s.origId&&s.origId===t.id;})){
        suggestions.unshift({
          id:"sg-"+rid(),origId:t.id,text:t.text,q:qOf(t.q)?t.q:"imp-long",
          subs:normSubs(t.subs),due:t.due||"",origDay:tDay,movedAt:Date.now(),
          deferCount:(t.deferCount||0)+1,kind:"carryover",
          reason:"Unfinished from "+fmtDay(tDay)
        });
      }
      moved++;
    }else{
      if(!t.day)t.day=tDay;
      keep.push(t);
    }
  });
  if(moved){tasks=keep;sv(SGK,suggestions);saveLocal();}
  if(lastRolloverDay!==tk){lastRolloverDay=tk;sv(RLK,lastRolloverDay);}
  return moved>0;
}
function isSugDismissed(sig){
  var exp=sugDismissed&&sugDismissed[sig];
  return !!(exp&&exp>Date.now());
}
function hasActiveTaskText(txt){
  var norm=String(txt||"").trim().toLowerCase();
  if(!norm)return true;
  return tasks.some(function(t){return !t.done&&String(t.text||"").trim().toLowerCase()===norm;})||
    suggestions.some(function(s){return String(s.text||"").trim().toLowerCase()===norm;});
}
function getBoxSuggestions(qId){
  var tk=todayKey(),tmr=addDays(tk,1),out=[],seen={};
  function pushCtx(item){
    if(!item||!item.text||!item.sig)return;
    if(seen[item.sig]||isSugDismissed(item.sig))return;
    if(!item.moveTaskId&&hasActiveTaskText(item.text))return;
    seen[item.sig]=1;item.kind="contextual";item.q=qId;item.id=item.sig;
    out.push(item);
  }
  suggestions.forEach(function(s){if(s.q===qId)out.push(s);});
  if(qId==="imp-long"){
    projects.forEach(function(p){
      var inf=dueInfo(p.due);if(!inf||inf.days>2)return;
      var openT=(p.tasks||[]).filter(function(t){return !t.done;})[0];
      if(openT)pushCtx({sig:"pj-urg:"+p.id+":"+openT.id,text:(p.name||"Project")+": "+openT.text,due:dayOf(p.due)||tk,reason:"Project deadline ("+inf.txt+")"});
    });
    events.forEach(function(ev){
      if(ev.date===tk||ev.date===tmr){
        pushCtx({sig:"ev-prep:"+ev.id,text:"Prepare for "+ev.text,due:ev.date,reason:"Upcoming event ("+fmtDay(ev.date)+")"});
      }
    });
    tasks.forEach(function(t){
      if(!t.done&&t.q==="imp-short"&&t.due&&t.due<=tk){
        pushCtx({sig:"prom:"+t.id,text:t.text,due:t.due,moveTaskId:t.id,reason:(t.due<tk?"Overdue":"Due today")+" \u2014 prioritize in Do it now"});
      }
    });
    if(out.length<2&&byQ("imp-long").filter(function(t){return !t.done;}).length<2){
      var hr=new Date().getHours();
      var tipTxt=hr<11?"Finish your top deadline before noon":hr<17?"Finish your top deadline this afternoon":"Wrap up your top priority before calling it a night";
      pushCtx({sig:"tip-imp-long-1",text:tipTxt,due:tk,reason:"Do it now focus recommendation"});
      pushCtx({sig:"tip-imp-long-2",text:"Clear any blocking reply or urgent approval",due:tk,reason:"Unblock urgent work"});
    }
  }else if(qId==="imp-short"){
    projects.forEach(function(p){
      var inf=dueInfo(p.due);if(inf&&inf.days<=2)return;
      var openT=(p.tasks||[]).filter(function(t){return !t.done;})[0];
      if(openT)pushCtx({sig:"pj-sch:"+p.id+":"+openT.id,text:(p.name||"Project")+": "+openT.text,due:dayOf(p.due)||addDays(tk,2),reason:"Next step in "+(p.name||"project")});
    });
    notes.slice(0,5).forEach(function(n){
      if(n&&n.title&&n.title.trim()){
        pushCtx({sig:"note:"+n.id,text:"Action plan: "+n.title.trim(),due:dayOf(n.due)||tmr,reason:"Turn recent note into a scheduled task"});
      }
    });
    if(byQ("imp-long").filter(function(t){return !t.done;}).length>0&&byQ("imp-short").filter(function(t){return !t.done;}).length===0){
      pushCtx({sig:"bal-focus:"+tk,text:"Block 25 min of deep work for long-term goals",due:tmr,reason:"Balance urgent work with strategic progress"});
    }
    if(out.length<2){
      pushCtx({sig:"tip-imp-short-1",text:"Plan tomorrow\u2019s top 3 priorities",due:tmr,reason:"Daily planning recommendation"});
      pushCtx({sig:"tip-imp-short-2",text:"Break a large project into 20-minute steps",due:addDays(tk,2),reason:"Momentum builder"});
    }
  }else if(qId==="low-long"){
    var delRe=/\b(email|mail|call|reply|schedule|send|book|order|invoice|follow up|update|share|ping|errand|confirm|check)\b/i;
    tasks.forEach(function(t){
      if(!t.done&&(t.q==="imp-long"||t.q==="imp-short")&&delRe.test(t.text)){
        pushCtx({sig:"del-t:"+t.id,text:"Delegate or batch: "+t.text,due:t.due||tk,reason:"Routine coordination candidate"});
      }
    });
    if(out.length<2){
      pushCtx({sig:"tip-low-long-1",text:"Batch routine messages & replies into one 15-min slot",due:tk,reason:"Protect deep-work hours"});
      pushCtx({sig:"tip-low-long-2",text:"Hand off repeatable admin work using a quick checklist",due:tmr,reason:"Delegate it recommendation"});
    }
  }else if(qId==="low-short"){
    if(tasks.filter(function(t){return t.done;}).length>=3){
      pushCtx({sig:"cln-done:"+tk,text:"Clear completed tasks & review stale items",due:tk,reason:"Keep your Matrix clutter-free"});
    }
    suggestions.forEach(function(sg){
      if(sg.deferCount>=2){
        pushCtx({sig:"drop-stale:"+sg.id,text:"Re-evaluate or drop: "+sg.text,due:"",reason:"Carried over "+sg.deferCount+" times \u2014 consider eliminating"});
      }
    });
    if(out.length<2){
      pushCtx({sig:"tip-low-short-1",text:"Drop one low-value task from this week",due:"",reason:"Eliminate busywork"});
      pushCtx({sig:"tip-low-short-2",text:"Mute non-essential alerts during your next Focus session",due:tk,reason:"Reduce distractions"});
    }
  }
  return out;
}
function dropCarryoverById(id){
  suggestions=suggestions.filter(function(s){return s.id!==id;});
  sv(SGK,suggestions);
}
function acceptSuggestion(item,opts){
  opts=opts||{};
  var txt=(opts.text!==undefined?opts.text:item.text).trim();if(!txt)return;
  var targetQ=qOf(opts.q)?opts.q:item.q;
  var due=opts.due!==undefined?opts.due:(item.due||"");
  var tk=todayKey();
  if(item.moveTaskId){
    var existing=tasks.filter(function(t){return t.id===item.moveTaskId;})[0];
    if(existing){existing.text=txt;existing.q=targetQ;existing.due=due;existing.day=tk;sugDismissed[item.sig]=Date.now()+7*864e5;sv(SGDK,sugDismissed);save();render();toast("Moved to "+qOf(targetQ).t);return;}
  }
  if(item.kind==="carryover"){
    dropCarryoverById(item.id);
    tasks.push({id:item.origId||rid(),text:txt,q:targetQ,done:false,ts:Date.now(),day:(due&&due>tk)?due:tk,subs:item.subs||[],due:due,deferCount:item.deferCount||0});
  }else{
    sugDismissed[item.sig]=Date.now()+7*864e5;sv(SGDK,sugDismissed);
    tasks.push({id:rid(),text:txt,q:targetQ,done:false,ts:Date.now(),day:(due&&due>tk)?due:tk,subs:[],due:due});
  }
  delete sugEditing[item.id];
  save();render();toast("Added to "+qOf(targetQ).t);
}
function completeSuggestion(item,opts){
  opts=opts||{};
  var txt=(opts.text!==undefined?opts.text:item.text).trim();if(!txt)return;
  var targetQ=qOf(opts.q)?opts.q:item.q;
  var due=opts.due!==undefined?opts.due:(item.due||"");
  var tk=todayKey();
  if(item.kind==="carryover"){dropCarryoverById(item.id);}
  else if(item.sig){sugDismissed[item.sig]=Date.now()+7*864e5;sv(SGDK,sugDismissed);}
  var nt={id:(item.kind==="carryover"&&item.origId)?item.origId:rid(),text:txt,q:targetQ,done:true,dn:tk,ts:Date.now(),day:tk,subs:item.subs||[],due:due};
  setTaskDone(nt,true);
  tasks.push(nt);
  delete sugEditing[item.id];
  save();render();
  if(window.TaskMatrixCoach)TaskMatrixCoach.celebrateTaskComplete(nt,taskPts(nt));
}
function rescheduleSuggestion(item,newDue,opts){
  opts=opts||{};
  var d=newDue||addDays(todayKey(),1);
  acceptSuggestion(item,{text:opts.text,q:opts.q,due:d});
  toast("Rescheduled for "+fmtDay(d));
}
function rejectSuggestion(item){
  if(item.kind==="carryover"){dropCarryoverById(item.id);toast("Task discarded");}
  else if(item.sig){sugDismissed[item.sig]=Date.now()+7*864e5;sv(SGDK,sugDismissed);toast("Suggestion dismissed");}
  delete sugEditing[item.id];
  render();
}
function buildSuggestionCard(item,compact){
  var q=qOf(item.q)||Q[0],c=el("div","sug-c");
  c.style.setProperty("--k","var("+q.c+")");
  var main=el("div","sug-main");
  var top=el("div","sug-top");
  top.appendChild(el("span","sug-kind"+(item.kind==="carryover"?" carry":""),item.kind==="carryover"?"From earlier":q.t));
  if(item.due)top.appendChild(el("span","dchip",fmtDay(item.due)));
  top.appendChild(el("span","sug-reason",item.reason||q.s));
  main.appendChild(top);
  var ed=sugEditing[item.id];
  var curText=ed?ed.text:item.text,curQ=ed?ed.q:item.q,curDue=ed?ed.due:(item.due||"");
  if(ed){
    var er=el("div","sug-edit");
    var ti=el("input");ti.type="text";ti.maxLength=120;ti.value=curText;ti.setAttribute("aria-label","Edit suggested task");
    ti.addEventListener("input",function(){ed.text=ti.value;});
    var qs=el("select");qs.setAttribute("aria-label","Target quadrant");
    Q.forEach(function(z){var o=el("option","",z.t);o.value=z.id;qs.appendChild(o);});
    qs.value=curQ;qs.addEventListener("change",function(){ed.q=qs.value;});
    var di=el("input");di.type="date";di.value=curDue;di.setAttribute("aria-label","Schedule date");
    di.addEventListener("change",function(){ed.due=di.value;});
    er.appendChild(ti);er.appendChild(qs);er.appendChild(di);
    main.appendChild(er);
  }else{
    main.appendChild(el("div","sug-title",item.text));
  }
  c.appendChild(main);
  var acts=el("div","sug-acts");
  var ab=el("button","sug-btn pri",item.kind==="carryover"?"Do today":"Accept");ab.type="button";
  ab.addEventListener("click",function(){acceptSuggestion(item,ed||{});});
  acts.appendChild(ab);
  if(item.kind==="carryover"){
    var cb=el("button","sug-btn done","Done");cb.type="button";
    cb.addEventListener("click",function(){completeSuggestion(item,ed||{});});
    acts.appendChild(cb);
  }
  var eb=el("button","sug-btn",ed?"Save":"Edit");eb.type="button";
  eb.addEventListener("click",function(){
    if(ed){delete sugEditing[item.id];item.text=(ed.text||item.text).trim();item.q=ed.q;item.due=ed.due;if(item.kind==="carryover")sv(SGK,suggestions);}
    else{sugEditing[item.id]={text:item.text,q:item.q,due:item.due||""};}
    render();
  });
  acts.appendChild(eb);
  var rsb=el("button","sug-btn","Tomorrow");rsb.type="button";rsb.title="Reschedule to tomorrow";
  rsb.addEventListener("click",function(){rescheduleSuggestion(item,(ed&&ed.due)||addDays(todayKey(),1),ed||{});});
  acts.appendChild(rsb);
  var rb=el("button","sug-btn rej",item.kind==="carryover"?"Discard":"Dismiss");rb.type="button";
  rb.addEventListener("click",function(){rejectSuggestion(item);});
  acts.appendChild(rb);
  c.appendChild(acts);
  return c;
}
function updateSugNavBadge(){
  var b=document.getElementById("sug-nav-cnt");if(!b)return;
  var n=suggestions.length;
  b.textContent=String(n);b.hidden=n===0;
}
function renderDashSuggestions(){
  var box=document.getElementById("dash-sug");if(!box)return;box.innerHTML="";
  if(!suggestions.length)return;
  var wrap=el("div","dash-sug"),tx=el("div","dash-sug-tx");
  tx.appendChild(el("strong","",suggestions.length+" unfinished task"+(suggestions.length===1?"":"s")+" from earlier moved to Suggestions"));
  tx.appendChild(el("span","","Review them to complete, reschedule, or dismiss."));
  var btn=el("button","dash-sug-go","Review now");btn.type="button";
  btn.addEventListener("click",function(){sec="suggestions";sv(SK,sec);showSec();});
  wrap.appendChild(tx);wrap.appendChild(btn);box.appendChild(wrap);
}
function renderSuggestions(){
  var box=document.getElementById("suggestions");if(!box)return;
  head(box,"Suggestions","Review unfinished tasks and quick recommendations tailored to your schedule.");
  var bar=el("div","sug-bar"),tabs=el("div","sug-tabs");
  var filters=[["all","All"],["carryover","Earlier ("+suggestions.length+")"]].concat(Q.map(function(q){return [q.id,q.t];}));
  filters.forEach(function(f){
    var b=el("button","ch-t"+(sugFilter===f[0]?" on":""),f[1]);b.type="button";
    b.addEventListener("click",function(){sugFilter=f[0];renderSuggestions();});
    tabs.appendChild(b);
  });
  bar.appendChild(tabs);
  var rf=el("button","sug-btn","Reset dismissed");rf.type="button";
  rf.addEventListener("click",function(){sugDismissed={};sv(SGDK,sugDismissed);render();toast("Suggestions refreshed");});
  bar.appendChild(rf);
  box.appendChild(bar);
  syncSlidingPill(tabs,".on","flex","sug");
  if(sugFilter==="carryover"){
    if(!suggestions.length){
      var ec=el("div","empty-state");
      ec.appendChild(el("p","","No unfinished tasks carried over from earlier days."));
      var eb=el("button","empty-btn","Open Dashboard");eb.type="button";
      eb.addEventListener("click",function(){sec="dashboard";sv(SK,sec);showSec();});
      ec.appendChild(eb);box.appendChild(ec);return;
    }
    var list=el("div","sug-list");
    suggestions.forEach(function(item){list.appendChild(buildSuggestionCard(item,false));});
    box.appendChild(list);return;
  }
  var targetQs=sugFilter==="all"?Q:Q.filter(function(q){return q.id===sugFilter;});
  var any=false;
  targetQs.forEach(function(q){
    var items=getBoxSuggestions(q.id);
    if(!items.length)return;
    any=true;
    var secWrap=el("div","sug-sec");
    var sh=el("div","sug-sec-h");sh.style.setProperty("--k","var("+q.c+")");
    sh.appendChild(el("i"));sh.appendChild(document.createTextNode(q.t));
    sh.appendChild(el("small","",q.s));
    secWrap.appendChild(sh);
    var list=el("div","sug-list");
    var showAll=!!sugExpanded[q.id];
    var visible=showAll?items:items.slice(0,2);
    visible.forEach(function(item){list.appendChild(buildSuggestionCard(item,false));});
    secWrap.appendChild(list);
    if(items.length>2){
      var moreBtn=el("button","sug-more",showAll?"Show less":"Show more ("+(items.length-2)+")");
      moreBtn.type="button";
      moreBtn.addEventListener("click",function(){sugExpanded[q.id]=!sugExpanded[q.id];renderSuggestions();});
      secWrap.appendChild(moreBtn);
    }
    box.appendChild(secWrap);
  });
  if(!any){
    var e2=el("div","empty-state");
    e2.appendChild(el("p","","All caught up — no suggestions pending right now."));
    var b2=el("button","empty-btn","Reset dismissed");b2.type="button";
    b2.addEventListener("click",function(){sugDismissed={};sv(SGDK,sugDismissed);render();toast("Suggestions refreshed");});
    e2.appendChild(b2);box.appendChild(e2);
  }
}
var SECS=["settings","dashboard","suggestions","myday","focus","calendar","notes","notebook","projects"],NK="task-matrix-notes-v1",PK="task-matrix-projects-v1",TK="task-matrix-theme-v1",SK="task-matrix-sec-v1";
function ld(k,d){try{var v=JSON.parse(localStorage.getItem(storeKey(k)));return (v===null||v===undefined)?d:v;}catch(e){return d;}}
function sv(k,v){
  if(!currentUser)return;
  if(k===PK)touchP();
  try{localStorage.setItem(storeKey(k),JSON.stringify(v));}catch(e){}
  if(k===TK||k===PLK){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}
  if(!window.TaskMatrixDB||cloudHydrating)return;
  if(k===NK)TaskMatrixDB.syncNotes(currentUser.id,notes,350);
  else if(k===NBK&&TaskMatrixDB.syncNotebooks)TaskMatrixDB.syncNotebooks(currentUser.id,notebooks);
  else if(k===PK)TaskMatrixDB.syncProjects(currentUser.id,projects);
  else if(k===FK){TaskMatrixDB.syncFocusSessions(currentUser.id,fS,tasks);TaskMatrixDB.syncSettings(currentUser.id,currentSettingsPayload());}
  else if(k===SGK)TaskMatrixDB.syncTasksAndSuggestions(currentUser.id,tasks,suggestions);
  else if(k===SGDK)TaskMatrixDB.syncDismissals(currentUser.id,sugDismissed);
  else if(k===RDK)TaskMatrixDB.syncReminders(currentUser.id,rdone);
  else if(k===GCQKEY)TaskMatrixDB.syncGcalQueue(currentUser.id,gcalQueue);
  else if(k===RLK||k===TK||k===SK||k===PLK||k===CFKEY||k===RSK||k===GCKEY||k===COK)TaskMatrixDB.syncSettings(currentUser.id,currentSettingsPayload());
}
var notes=[],projects=[],theme=ld(TK,"auto"),sec="dashboard";
var PLK="task-matrix-palette-v1",palette=ld(PLK,"classic");
/* order: bg, card, line, text, quadrant colors a,b,c,d */
var PAL={classic:{n:"Classic",l:null,d:null},
ocean:{n:"Ocean",l:["#eef4f8","#ffffff","#d3e0ea","#14232e","#147474","#9a6008","#2159a8","#b83b0b"],d:["#0f1a22","#172430","#263a49","#e8f0f5","#4fd1c5","#f0b35a","#6aa9f0","#f08a6b"]},
sunset:{n:"Sunset",l:["#fbf3ee","#ffffff","#ecd9cd","#2a1b14","#2c7554","#9d5e08","#7e41b5","#c4323d"],d:["#1d1512","#291d19","#44312a","#f6ece6","#6fd1a0","#f2a850","#b58aee","#f07a82"]},
forest:{n:"Forest",l:["#f1f4ee","#fdfefb","#d6dccd","#18231b","#266d43","#8f6808","#2d687d","#a23e27"],d:["#121a14","#1a241d","#2c3b30","#e9f0e6","#6fcf8f","#e3b952","#6ab5c9","#e58a6e"]},
lavender:{n:"Lavender",l:["#f4f2fb","#ffffff","#e0dcf0","#1e1a2e","#2a7a5f","#9c6408","#5e4bbf","#ad3866"],d:["#16131f","#211c2e","#373049","#efeaf8","#66cfa6","#eab25a","#a393f5","#f07aa6"]}};
function isDark(){return theme==="dark"||(theme!=="light"&&!!window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches);}
function applyPalette(){
  var r=document.documentElement;
  if(palette&&palette!=="classic"&&PAL[palette]){r.setAttribute("data-palette",palette);}
  else{r.removeAttribute("data-palette");}
  var p=PAL[palette];
  var mc=document.querySelector('meta[name="theme-color"]');
  if(mc){mc.setAttribute("content",(p&&p.l)?(isDark()?p.d[0]:p.l[0]):(isDark()?"#151826":"#F4F6FB"));}
}
try{matchMedia("(prefers-color-scheme: dark)").addEventListener("change",applyPalette);}catch(e){}
function applyTheme(){var r=document.documentElement;if(theme==="light"||theme==="dark")r.setAttribute("data-theme",theme);else r.removeAttribute("data-theme");applyPalette();}
applyTheme();
function setMenu(o){document.getElementById("side").classList.toggle("open",o);document.getElementById("scrim").classList.toggle("on",o);document.getElementById("menu").setAttribute("aria-expanded",o?"true":"false");}
document.getElementById("menu").addEventListener("click",function(){setMenu(!document.getElementById("side").classList.contains("open"));});
document.getElementById("scrim").addEventListener("click",function(){setMenu(false);});
document.addEventListener("keydown",function(e){
  if(e.key!=="Escape")return;
  if(window.TaskMatrixHabits&&TaskMatrixHabits.isOpen()){TaskMatrixHabits.closeView();return;}
  if(openQ){closeBox();return;}
  if(openD){closeDay();return;}
  setMenu(false);
});
document.querySelectorAll(".nv[data-s]").forEach(function(b){b.addEventListener("click",function(){sec=b.getAttribute("data-s");sv(SK,sec);showSec();setMenu(false);});});
function showSec(){
  var apply=function(){
    var activeSec=null;
    document.querySelectorAll("[data-sec]").forEach(function(n){
      var match=n.getAttribute("data-sec")===sec;
      n.hidden=!match;
      if(match)activeSec=n;
      else n.classList.remove("view-enter");
    });
    document.querySelectorAll(".nv[data-s]").forEach(function(b){if(b.getAttribute("data-s")===sec)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
    var isDash=sec==="dashboard";
    var gr=document.getElementById("top-greet"),tb=document.getElementById("topbar");
    if(gr)gr.hidden=!isDash;
    if(tb)tb.classList.toggle("no-greet",!isDash);
    document.getElementById("main").scrollTop=0;
    if(sec==="focus")renderFocus();if(sec==="calendar")renderCal();if(sec==="settings")renderSettings();if(sec==="myday")renderMyDay();if(sec==="notes")renderNotes();if(sec==="notebook"&&window.TaskMatrixNotebook)TaskMatrixNotebook.render();if(sec==="projects")renderProjects();if(sec==="suggestions")renderSuggestions();
    if(activeSec&&!prefersReducedMotion()&&typeof document.startViewTransition!=="function"){
      activeSec.classList.remove("view-enter");void activeSec.offsetWidth;activeSec.classList.add("view-enter");
    }
    requestAnimationFrame(syncAllVisiblePills);
  };
  runFluidTransition(apply);
}
function head(box,t,s){box.innerHTML="";box.appendChild(el("h1","",t));box.appendChild(el("p","sub",s));}
var pwOpen=false;
function renderSettings(){
  var box=document.getElementById("settings-content");if(!box)return;head(box,"Settings","Preferences and account for this workspace.");
  if(currentUser){
    var ac=el("div","set-r");ac.appendChild(el("h3","","Account"));
    ac.appendChild(el("p","","Authenticated via Supabase Auth. Your workspace syncs automatically across sessions and devices."));
    var ar=el("div","acct-row"),ai=el("div","acct-info");
    var dn=currentUser.name||currentUser.email.split("@")[0];
    ai.appendChild(el("span","user-av",dn.charAt(0).toUpperCase()));
    var am=el("div","user-meta");
    var nmRow=el("strong","",dn);
    nmRow.appendChild(el("span","acct-badge",currentUser.verified?"Verified":"Unverified"));
    am.appendChild(nmRow);am.appendChild(el("small","",currentUser.email));
    ai.appendChild(am);ar.appendChild(ai);
    var btns=el("div","acct-pw-btns");
    if(!currentUser.verified&&window.TaskMatrixDB){
      var veb=el("button","acct-btn","Resend verification");veb.type="button";
      veb.addEventListener("click",function(){
        TaskMatrixDB.resendVerification({email:currentUser.email}).then(function(){toast("Verification email sent");}).catch(function(ex){toast(uiErr(ex,"Could not send verification email."));});
      });
      btns.appendChild(veb);
    }
    var cpb=el("button","acct-btn",pwOpen?"Close password":"Change password");cpb.type="button";
    cpb.addEventListener("click",function(){pwOpen=!pwOpen;renderSettings();});
    var lob=el("button","acct-btn danger","Log out");lob.type="button";
    lob.addEventListener("click",logoutUser);
    btns.appendChild(cpb);btns.appendChild(lob);ar.appendChild(btns);ac.appendChild(ar);
    if(pwOpen){
      var pf=el("form","acct-pw");
      var nw=el("input");nw.type="password";nw.placeholder="New password (min 6 characters)";nw.autocomplete="new-password";
      var cf=el("input");cf.type="password";cf.placeholder="Confirm new password";cf.autocomplete="new-password";
      var err=el("div","err","");err.hidden=true;
      var pbs=el("div","acct-pw-btns");
      var svb=el("button","acct-btn","Update password");svb.type="submit";
      var cnl=el("button","acct-btn","Cancel");cnl.type="button";cnl.addEventListener("click",function(){pwOpen=false;renderSettings();});
      pbs.appendChild(svb);pbs.appendChild(cnl);
      pf.appendChild(nw);pf.appendChild(cf);pf.appendChild(err);pf.appendChild(pbs);
      pf.addEventListener("submit",function(e){
        e.preventDefault();err.hidden=true;
        changePassword(nw.value,cf.value).then(function(res){
          if(!res.ok){err.textContent=res.error;err.hidden=false;return;}
          pwOpen=false;toast("Password updated");renderSettings();
        });
      });
      ac.appendChild(pf);
    }
    box.appendChild(ac);
  }
  var r=el("div","set-r");r.appendChild(el("h3","","Appearance"));r.appendChild(el("p","","Choose how Task Matrix looks and formats time."));
  var tg1=el("div","set-group");tg1.appendChild(el("span","set-lbl","Theme"));
  var t=el("div","ch-tabs");
  [["auto","Auto"],["light","Light"],["dark","Dark"]].forEach(function(o){
    var b=el("button","ch-t"+(theme===o[0]?" on":""),o[1]);b.type="button";b.setAttribute("aria-pressed",theme===o[0]?"true":"false");
    b.addEventListener("click",function(){theme=o[0];sv(TK,theme);applyTheme();renderSettings();});t.appendChild(b);
  });
  tg1.appendChild(t);r.appendChild(tg1);
  var tg2=el("div","set-group");tg2.appendChild(el("span","set-lbl","Clock format"));
  var ct=el("div","ch-tabs");
  [["12","12-hour"],["24","24-hour"]].forEach(function(o){
    var b=el("button","ch-t"+(clockFmt===o[0]?" on":""),o[1]);b.type="button";b.setAttribute("aria-pressed",clockFmt===o[0]?"true":"false");
    b.addEventListener("click",function(){setClockFmt(o[0]);});ct.appendChild(b);
  });
  tg2.appendChild(ct);r.appendChild(tg2);box.appendChild(r);
  var pr=el("div","set-r");pr.appendChild(el("h3","","Color theme"));pr.appendChild(el("p","","Works across Auto, Light, and Dark modes."));
  var pg=el("div","pal-g");
  Object.keys(PAL).forEach(function(k){
    var p=PAL[k],pvc=p.l?(isDark()?p.d.slice(4):p.l.slice(4)):(isDark()?["#4C9DFF","#8A91A8","#FFB84D","#FF6B6B"]:["#1F6FE5","#616A85","#9C5C00","#D93848"]);
    var b=el("button","pal"+(palette===k?" on":""));b.type="button";b.setAttribute("aria-pressed",palette===k?"true":"false");
    var sw=el("span","pal-sw");pvc.forEach(function(c){var i=el("i");i.style.background=c;sw.appendChild(i);});
    b.appendChild(sw);b.appendChild(el("span","",p.n));
    b.addEventListener("click",function(){palette=k;sv(PLK,palette);applyPalette();renderSettings();});
    pg.appendChild(b);
  });
  pr.appendChild(pg);box.appendChild(pr);if(window.TaskMatrixCoach)box.appendChild(TaskMatrixCoach.renderSettingsSection());box.appendChild(remSettings());box.appendChild(gcalSettings());
  var a=el("div","set-r");a.appendChild(el("h3","","Scoring"));
  a.appendChild(el("p","","Do it now 50 pts \u00b7 Schedule it 30 pts \u00b7 Delegate it 20 pts \u00b7 Eliminate it 10 pts. A task\u2019s points are shared across its subtasks, and your daily score starts fresh at 0 each new day."));
  box.appendChild(a);
  var db=el("div","set-r");db.appendChild(el("h3","","Data & backup"));
  db.appendChild(el("p","","Download a local JSON snapshot of your tasks, notes, projects, calendar events, and focus history."));
  var expBtn=el("button","acct-btn","Export JSON backup");expBtn.type="button";
  expBtn.addEventListener("click",exportWorkspaceBackup);
  db.appendChild(expBtn);
  box.appendChild(db);
}
function exportWorkspaceBackup(){
  try{
    var payload={
      app:"Task Matrix",
      exportedAt:new Date().toISOString(),
      tasks:tasks,
      suggestions:suggestions,
      notes:notes,
      notebooks:notebooks,
      projects:projects,
      events:events,
      focusSessions:fS,
      scoreHistory:{bank:bank,bankDays:bankDays,bankDayQ:bankDayQ},
      preferences:{theme:theme,palette:palette,clockFmt:clockFmt,chart:{type:chType,range:chRange},rset:rset,coachCfg:coachCfg}
    };
    var blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
    var url=URL.createObjectURL(blob),a=el("a");
    a.href=url;a.download="task-matrix-backup-"+todayKey()+".json";
    document.body.appendChild(a);a.click();document.body.removeChild(a);
    setTimeout(function(){URL.revokeObjectURL(url);},1000);
    toast("Backup downloaded");
  }catch(e){toast("Could not export backup");}
}
function dayOf(s){return (s||"").slice(0,10);}
function fmtDT(ts){return new Date(ts).toLocaleString(undefined,{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",hour12:clockFmt!=="24"});}
function dueInfo(s){var m=s?new Date(s).getTime():NaN;if(!isFinite(m))return null;var n=new Date(),b=new Date(m),dd=Math.round((new Date(b.getFullYear(),b.getMonth(),b.getDate())-new Date(n.getFullYear(),n.getMonth(),n.getDate()))/864e5);
  if(m<n.getTime())return{cls:"over",txt:"Overdue",days:dd,ms:m};
  if(dd===0)return{cls:"soon",txt:"Due today",days:0,ms:m};
  return{cls:dd<=1?"soon":"",txt:dd+" day"+(dd===1?"":"s")+" left",days:dd,ms:m};}
var srt={notes:"new",projects:"new"};
function srtd(list,key){if(srt[key]!=="due")return list;return list.slice().sort(function(x,y){return (x.due?new Date(x.due).getTime():Infinity)-(y.due?new Date(y.due).getTime():Infinity);});}
function sortBtn(key,again){var b=el("button","add-btn-txt",srt[key]==="due"?"Sort: Deadline":"Sort: Default");b.type="button";b.addEventListener("click",function(){srt[key]=srt[key]==="due"?"new":"due";again();});return b;}
var psigs={};
function touchP(){projects.forEach(function(q){var s=JSON.stringify([q.name,q.due,q.tasks]);if(psigs[q.id]!==undefined&&psigs[q.id]!==s)q.ts=Date.now();psigs[q.id]=s;});}
function metaBlock(it,save,again){
  var w=el("div","dl"),r=el("div","dl-r"),inf=dueInfo(it.due);
  if(inf){var ch=el("span","dchip "+inf.cls,inf.txt);ch.setAttribute("data-due",it.due);r.appendChild(ch);}
  var lab=el("label","dl-l","Deadline"),i=el("input");i.type="datetime-local";i.value=it.due||"";i.setAttribute("aria-label","Deadline");
  i.addEventListener("change",function(){it.due=i.value;it.ts=Date.now();save();again();renderReminders();});
  lab.appendChild(i);r.appendChild(lab);
  if(it.due){var cl=el("button","dl-x","Clear");cl.type="button";cl.addEventListener("click",function(){it.due="";it.ts=Date.now();save();again();renderReminders();});r.appendChild(cl);}
  w.appendChild(r);
  var cr=it.created||+String(it.id).slice(0,13)||it.ts||Date.now();
  w.appendChild(el("div","dl-m","Created "+fmtDT(cr)+(it.ts&&it.ts>cr+1000?" \u00b7 Last edited "+fmtDT(it.ts):"")));
  return w;}
function goProject(id){try{if(openD)closeDay();}catch(e){}sec="projects";sv(SK,sec);showSec();setTimeout(function(){var n=document.querySelector('[data-pid="'+id+'"]');if(n){n.scrollIntoView({block:"center",behavior:"smooth"});n.classList.add("flash");setTimeout(function(){n.classList.remove("flash");},1500);}},50);}
var GCKEY="task-matrix-gcal-v1",GCQKEY="task-matrix-gcal-queue-v1",TGK="task-matrix-task-gcal-v1";
var RSK="task-matrix-remset-v1",RDK="task-matrix-remdone-v1";
var rset={lead:1,evLead:30,notif:false},rdone={},notified={};
var gcalCfg={autoSync:true,reminderMin:15,lastSync:0,wasConnected:false,connectedEmail:""};
var gcalQueue=[],taskGcalIds={},gcalTaskSigs={},gcalToken="",gcalExp=0,gcalLoading=false,gcalBusy=false,gcalNeedsReauth=false,gcalFlushing=false,gcalRetryTimer=null;
var pendingGoogleOAuthToken=null,taskDiffBusy=false;
function normRset(r){
  var o={lead:1,evLead:30,notif:false};
  if(r&&typeof r==="object"){
    if([0,1,3].indexOf(r.lead)>=0)o.lead=r.lead;
    if([15,30,60,120].indexOf(r.evLead)>=0)o.evLead=r.evLead;
    o.notif=!!r.notif;
  }
  return o;
}
function normGcal(c){
  var o={autoSync:true,reminderMin:15,lastSync:0,wasConnected:false,connectedEmail:""};
  if(c&&typeof c==="object"){
    if(typeof c.autoSync==="boolean")o.autoSync=c.autoSync;
    if([10,15,30,60].indexOf(c.reminderMin)>=0)o.reminderMin=c.reminderMin;
    if(typeof c.lastSync==="number"&&isFinite(c.lastSync))o.lastSync=c.lastSync;
    o.wasConnected=!!c.wasConnected;
    if(typeof c.connectedEmail==="string")o.connectedEmail=c.connectedEmail;
  }
  return o;
}
function normGcalQueue(q){
  if(!Array.isArray(q))return [];
  return q.filter(function(x){
    return x&&(x.op==="upsert"||x.op==="delete")&&(x.eventId||x.taskId);
  }).map(function(x){
    var isTask=x.kind==="task";
    return {
      id:x.id||"",kind:isTask?"task":"event",op:x.op,
      eventId:String(x.eventId||(isTask?("task:"+x.taskId):"")),
      taskId:String(x.taskId||""),
      gcalId:typeof x.gcalId==="string"?x.gcalId:"",
      tries:typeof x.tries==="number"?x.tries:0,
      nextRetry:typeof x.nextRetry==="number"?x.nextRetry:0,
      lastErr:typeof x.lastErr==="string"?x.lastErr:"",
      ts:x.ts||Date.now()
    };
  });
}
function gcalEffectiveClientId(){
  var cfg=window.TASK_MATRIX_CONFIG;
  var fromCfg=(cfg&&typeof cfg.googleClientId==="string")?cfg.googleClientId.trim():"";
  return fromCfg||DEFAULT_GCAL_CLIENT_ID||"";
}
function gcalConnected(){return !!(gcalToken&&Date.now()<gcalExp);}
function gcalShouldQueue(){return !!(gcalConnected()||gcalCfg.wasConnected);}
function gcalTokKey(){return currentUser?"task-matrix-gcal-tok:"+currentUser.id:"";}
function gcalSaveSessionToken(){
  var k=gcalTokKey();if(!k||!gcalToken)return;
  try{sessionStorage.setItem(k,JSON.stringify({token:gcalToken,exp:gcalExp}));}catch(e){}
}
function gcalLoadSessionToken(){
  var k=gcalTokKey();if(!k)return;
  try{
    var d=JSON.parse(sessionStorage.getItem(k)||"null");
    if(d&&d.token&&d.exp&&Date.now()<d.exp){gcalToken=d.token;gcalExp=d.exp;gcalNeedsReauth=false;}
    else{sessionStorage.removeItem(k);}
  }catch(e){}
}
function gcalClearToken(uid){
  gcalToken="";gcalExp=0;
  var k=uid?"task-matrix-gcal-tok:"+uid:gcalTokKey();
  if(k){try{sessionStorage.removeItem(k);}catch(e){}}
}
function gcalStopRetry(){if(gcalRetryTimer){clearTimeout(gcalRetryTimer);gcalRetryTimer=null;}}
function gcalRetryDelay(tries){return Math.min(120000,5000*Math.pow(3,Math.max(0,tries-1)));}
function gcalStatusInfo(){
  var pend=gcalQueue.length,errs=gcalQueue.filter(function(x){return x.tries>0&&x.lastErr;}).length;
  if(gcalBusy||gcalFlushing)return {cls:"pend",text:"Syncing with Google Calendar\u2026"};
  if(gcalConnected()){
    if(errs)return {cls:"err",text:errs+" failed \u00b7 auto-retrying"};
    if(pend)return {cls:"pend",text:pend+" pending sync"};
    return {cls:"ok",text:"Google Calendar synced"+(gcalCfg.connectedEmail?" ("+gcalCfg.connectedEmail+")":"")};
  }
  if(gcalCfg.wasConnected){
    if(pend)return {cls:"pend",text:pend+" pending \u00b7 Reconnect Google to sync"};
    return {cls:"pend",text:"Reconnect Google Calendar to sync"};
  }
  return {cls:"",text:"Google Calendar not connected"};
}
function updateSyncIndicator(){
  if(!currentUser)return;
  var parts=[currentUser.email];
  var dbSt=window.TaskMatrixDB?TaskMatrixDB.getSyncState():null;
  var showRetry=false;
  if(dbSt){
    if(dbSt.status==="syncing"){parts.push("Syncing\u2026");}
    else if(dbSt.status==="offline"){parts.push("Offline"+(dbSt.pending?" ("+dbSt.pending+" queued)":""));showRetry=dbSt.pending>0;}
    else if(dbSt.status==="error"){parts.push(dbSt.error||"Couldn't sync");showRetry=true;}
    else if(dbSt.status==="saved"){parts.push("Saved to cloud");}
  }
  var info=gcalStatusInfo();
  if(gcalConnected()||gcalCfg.wasConnected){parts.push(info.text);}
  setSync(parts.join(" \u00b7 "),showRetry);
}
function renderCalSyncBar(){
  var bar=el("div","cal-gcal"),info=gcalStatusInfo();
  var badge=el("span","sync-pill"+(info.cls?" "+info.cls:""),info.text);
  bar.appendChild(badge);
  var btns=el("div","cal-gcal-btns");
  if(gcalConnected()){
    var sb=el("button","",gcalBusy?"Syncing\u2026":"Sync now");sb.type="button";sb.disabled=gcalBusy;
    sb.addEventListener("click",function(){gcalSyncAll(false);});
    btns.appendChild(sb);
  }else{
    var cb=el("button","",gcalLoading?"Connecting\u2026":(gcalCfg.wasConnected?"Reconnect & sync":"Connect Google Calendar"));
    cb.type="button";cb.disabled=gcalLoading;
    cb.addEventListener("click",function(){gcalConnect(false);});
    btns.appendChild(cb);
  }
  bar.appendChild(btns);
  return bar;
}
function gcalLoadGis(){
  if(window.google&&google.accounts&&google.accounts.oauth2)return Promise.resolve();
  return new Promise(function(res,rej){
    var existing=document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    var s=existing||document.createElement("script");
    var done=false,t=setTimeout(function(){if(!done){done=true;rej(new Error("Google Sign-In timed out."));}},10000);
    function ok(){if(done)return;if(window.google&&google.accounts&&google.accounts.oauth2){done=true;clearTimeout(t);res();}}
    s.addEventListener("load",ok);
    s.addEventListener("error",function(){if(!done){done=true;clearTimeout(t);rej(new Error("Could not load Google Sign-In script."));}});
    if(!existing){s.src="https://accounts.google.com/gsi/client";s.async=true;s.defer=true;document.head.appendChild(s);}
    else{setTimeout(ok,50);}
  });
}
function gcalApi(method,path,body){
  return fetch("https://www.googleapis.com/calendar/v3"+path,{
    method:method,
    headers:{"Authorization":"Bearer "+gcalToken,"Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined
  }).then(function(r){
    if(r.status===401){
      gcalClearToken();gcalNeedsReauth=true;
      var err401=new Error("Google session expired. Please reconnect.");err401.status=401;throw err401;
    }
    if(r.status===204)return null;
    return r.json().catch(function(){return {};}).then(function(d){
      if(!r.ok){
        var err=new Error((d&&d.error&&d.error.message)||("Google Calendar error ("+r.status+")"));
        err.status=r.status;throw err;
      }
      return d;
    });
  });
}
function gcalResource(ev){
  var tz="UTC";try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";}catch(e){}
  var res={
    summary:ev.text||"Event",
    description:ev.notes||"",
    reminders:{useDefault:false,overrides:[{method:"popup",minutes:gcalCfg.reminderMin||15}]},
    extendedProperties:{private:{taskMatrixId:String(ev.id)}}
  };
  if(ev.start){
    res.start={dateTime:ev.date+"T"+ev.start+":00",timeZone:tz};
    res.end={dateTime:ev.date+"T"+evEndTime(ev)+":00",timeZone:tz};
  }else{
    res.start={date:ev.date};
    res.end={date:addDays(ev.date,1)};
  }
  return res;
}
function gcalEnqueueUpsert(ev){
  if(!ev||!ev.id)return;
  if(!gcalShouldQueue()){ev.syncState="local";ev.syncErr="";return;}
  ev.syncState="pending";ev.syncErr="";
  gcalQueue=gcalQueue.filter(function(x){return x.eventId!==ev.id;});
  gcalQueue.push({op:"upsert",eventId:ev.id,gcalId:ev.gcalId||"",tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
  sv(GCQKEY,gcalQueue);updateSyncIndicator();
  if(gcalConnected()&&gcalCfg.autoSync&&navigator.onLine!==false)gcalFlushQueue(false);
}
function gcalEnqueueDelete(ev){
  if(!ev||!ev.id)return;
  gcalQueue=gcalQueue.filter(function(x){return !(x.op==="upsert"&&x.eventId===ev.id);});
  if(ev.gcalId&&gcalShouldQueue()){
    gcalQueue=gcalQueue.filter(function(x){return !(x.op==="delete"&&x.gcalId===ev.gcalId);});
    gcalQueue.push({op:"delete",eventId:ev.id,gcalId:ev.gcalId,tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
  }
  sv(GCQKEY,gcalQueue);updateSyncIndicator();
  if(gcalConnected()&&gcalCfg.autoSync&&navigator.onLine!==false)gcalFlushQueue(false);
}
function gcalFindRemoteByTaskId(taskId,propKey){
  var q=(propKey||"taskMatrixId")+"="+taskId;
  return gcalApi("GET","/calendars/primary/events?maxResults=1&privateExtendedProperty="+encodeURIComponent(q)).then(function(d){
    var items=(d&&Array.isArray(d.items))?d.items:[];
    return items.filter(function(it){return it&&it.status!=="cancelled"&&it.id;})[0]||null;
  });
}
function gcalTaskSig(t){
  var ss=t.subs||[],dn=ss.filter(function(s){return s.done;}).length;
  return JSON.stringify([t.text||"",t.q||"imp-long",t.due||"",!!t.done,ss.length,dn]);
}
function gcalTaskResource(t){
  var q=qOf(t.q)||Q[0],ss=t.subs||[],dn=ss.filter(function(s){return s.done;}).length;
  var desc="Matrix Category: "+q.t+" ("+q.s+")";
  if(ss.length)desc+="\nSubtasks: "+dn+"/"+ss.length+" completed";
  return {
    summary:(t.done?"\u2713 ":"")+(t.text||"Task"),
    description:desc,
    start:{date:t.due},
    end:{date:addDays(t.due,1)},
    reminders:{useDefault:false,overrides:[{method:"popup",minutes:gcalCfg.reminderMin||15}]},
    extendedProperties:{private:{taskMatrixTaskId:String(t.id)}}
  };
}
function addTaskToCalendar(task,quiet){
  if(!task||!task.id||!task.due)return Promise.resolve();
  if(!gcalShouldQueue())return Promise.resolve();
  gcalQueue=gcalQueue.filter(function(x){return !(x.kind==="task"&&x.taskId===task.id);});
  gcalQueue.push({kind:"task",op:"upsert",taskId:task.id,eventId:"task:"+task.id,gcalId:taskGcalIds[task.id]||"",tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
  sv(GCQKEY,gcalQueue);updateSyncIndicator();
  if(gcalConnected()&&gcalCfg.autoSync&&navigator.onLine!==false)return gcalFlushQueue(!!quiet);
  return Promise.resolve();
}
function gcalEnqueueDeleteTask(taskId,gid){
  if(!taskId)return;
  gcalQueue=gcalQueue.filter(function(x){return !(x.kind==="task"&&x.op==="upsert"&&x.taskId===taskId);});
  if(gid&&gcalShouldQueue()){
    gcalQueue=gcalQueue.filter(function(x){return !(x.kind==="task"&&x.op==="delete"&&x.gcalId===gid);});
    gcalQueue.push({kind:"task",op:"delete",taskId:taskId,eventId:"task:"+taskId,gcalId:gid,tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
  }
  delete taskGcalIds[taskId];
  sv(GCQKEY,gcalQueue);updateSyncIndicator();
}
function gcalSeedTaskSigs(){
  gcalTaskSigs={};
  (tasks||[]).forEach(function(t){if(t&&t.id)gcalTaskSigs[t.id]=gcalTaskSig(t);});
}
function gcalSyncTasksDiff(forceAll){
  if(taskDiffBusy)return;
  taskDiffBusy=true;
  try{
    var curMap={},changed=false;
    (tasks||[]).forEach(function(t){
      if(!t||!t.id)return;
      var sig=gcalTaskSig(t);
      curMap[t.id]=sig;
      if(!gcalShouldQueue())return;
      var prevSig=gcalTaskSigs[t.id];
      var isQueued=gcalQueue.some(function(q){return q.kind==="task"&&q.taskId===t.id&&q.op==="upsert";});
      if(t.due){
        if(prevSig!==sig||(forceAll&&!taskGcalIds[t.id]&&!t.done&&!isQueued)){
          gcalQueue=gcalQueue.filter(function(x){return !(x.kind==="task"&&x.taskId===t.id);});
          gcalQueue.push({kind:"task",op:"upsert",taskId:t.id,eventId:"task:"+t.id,gcalId:taskGcalIds[t.id]||"",tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
          changed=true;
        }
      }else if(prevSig!==sig&&taskGcalIds[t.id]){
        gcalEnqueueDeleteTask(t.id,taskGcalIds[t.id]);
        changed=true;
      }
    });
    if(gcalShouldQueue()){
      Object.keys(gcalTaskSigs).forEach(function(oldId){
        if(!curMap[oldId]&&taskGcalIds[oldId]){
          gcalEnqueueDeleteTask(oldId,taskGcalIds[oldId]);
          changed=true;
        }
      });
    }
    gcalTaskSigs=curMap;
    if(changed){
      sv(GCQKEY,gcalQueue);updateSyncIndicator();
      if(!forceAll&&gcalConnected()&&gcalCfg.autoSync&&navigator.onLine!==false)gcalFlushQueue(false);
    }
  }finally{
    taskDiffBusy=false;
  }
}
function gcalProcessItem(item){
  if(item.kind==="task"){
    if(item.op==="delete"){
      if(!item.gcalId)return Promise.resolve();
      return gcalApi("DELETE","/calendars/primary/events/"+encodeURIComponent(item.gcalId)).catch(function(e){
        if(e&&(e.status===404||e.status===410))return null;
        throw e;
      });
    }
    var tkItem=tasks.filter(function(x){return x.id===item.taskId;})[0];
    if(!tkItem||!tkItem.due)return Promise.resolve();
    var tBody=gcalTaskResource(tkItem),existingGid=taskGcalIds[tkItem.id]||item.gcalId||"";
    var runTask=function(){
      if(existingGid){
        return gcalApi("PATCH","/calendars/primary/events/"+encodeURIComponent(existingGid),tBody).catch(function(e){
          if(e&&(e.status===404||e.status===410)){delete taskGcalIds[tkItem.id];return gcalApi("POST","/calendars/primary/events",tBody);}
          throw e;
        });
      }
      return gcalFindRemoteByTaskId(tkItem.id,"taskMatrixTaskId").then(function(existing){
        if(existing&&existing.id){
          taskGcalIds[tkItem.id]=existing.id;
          return gcalApi("PATCH","/calendars/primary/events/"+encodeURIComponent(existing.id),tBody);
        }
        return gcalApi("POST","/calendars/primary/events",tBody);
      });
    };
    return runTask().then(function(d){
      if(d&&d.id)taskGcalIds[tkItem.id]=d.id;
    });
  }
  if(item.op==="delete"){
    if(!item.gcalId)return Promise.resolve();
    return gcalApi("DELETE","/calendars/primary/events/"+encodeURIComponent(item.gcalId)).catch(function(e){
      if(e&&(e.status===404||e.status===410))return null;
      throw e;
    });
  }
  var ev=events.filter(function(x){return x.id===item.eventId;})[0];
  if(!ev||!ev.date)return Promise.resolve();
  var body=gcalResource(ev);
  var run=function(){
    if(ev.gcalId){
      return gcalApi("PATCH","/calendars/primary/events/"+encodeURIComponent(ev.gcalId),body).catch(function(e){
        if(e&&(e.status===404||e.status===410)){ev.gcalId="";return gcalApi("POST","/calendars/primary/events",body);}
        throw e;
      });
    }
    return gcalFindRemoteByTaskId(ev.id).then(function(existing){
      if(existing&&existing.id){
        ev.gcalId=existing.id;
        return gcalApi("PATCH","/calendars/primary/events/"+encodeURIComponent(ev.gcalId),body);
      }
      return gcalApi("POST","/calendars/primary/events",body);
    });
  };
  return run().then(function(d){
    if(d&&d.id)ev.gcalId=d.id;
    ev.syncState="synced";ev.syncErr="";
  });
}
function gcalScheduleRetry(){
  gcalStopRetry();
  if(!currentUser||!gcalQueue.length||!gcalConnected())return;
  var now=Date.now(),soonest=Infinity;
  gcalQueue.forEach(function(it){if(it.tries<5&&it.nextRetry<soonest)soonest=it.nextRetry;});
  if(!isFinite(soonest))return;
  gcalRetryTimer=setTimeout(function(){gcalFlushQueue(false);},Math.max(1000,soonest-now));
}
function gcalFlushQueue(force){
  if(!currentUser||!gcalConnected()||gcalFlushing||!gcalQueue.length)return Promise.resolve();
  if(typeof navigator!=="undefined"&&navigator.onLine===false)return Promise.resolve();
  gcalFlushing=true;gcalStopRetry();updateSyncIndicator();
  var now=Date.now(),snapshot=gcalQueue.slice();
  return snapshot.reduce(function(p,item){
    return p.then(function(){
      if(!gcalConnected())return;
      if(!force&&item.nextRetry&&item.nextRetry>Date.now())return;
      if(!force&&item.tries>=5)return;
      return gcalProcessItem(item).then(function(){
        gcalQueue=gcalQueue.filter(function(x){return !(x.op===item.op&&x.eventId===item.eventId&&x.ts===item.ts);});
      }).catch(function(e){
        if(e&&e.status===401){return;}
        item.tries=(item.tries||0)+1;
        item.lastErr=uiErr(e,"Sync failed — will retry");
        item.nextRetry=Date.now()+gcalRetryDelay(item.tries);
        var ev=events.filter(function(x){return x.id===item.eventId;})[0];
        if(ev){ev.syncState="error";ev.syncErr=item.lastErr;}
      });
    });
  },Promise.resolve()).then(function(){
    gcalFlushing=false;
    sv(GCQKEY,gcalQueue);saveLocal();
    updateSyncIndicator();gcalScheduleRetry();
    if(openD)renderDay();
    if(sec==="calendar")renderCal();
    if(sec==="settings")renderSettings();
    renderReminders();
  });
}
function gcalParseRemoteDate(obj){
  if(!obj)return {date:"",time:""};
  if(obj.date)return {date:obj.date,time:""};
  if(obj.dateTime){
    var d=new Date(obj.dateTime);
    if(!isNaN(d.getTime()))return {date:dkey(d.getFullYear(),d.getMonth(),d.getDate()),time:String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0")};
  }
  return {date:"",time:""};
}
function gcalSyncAll(quiet){
  if(!gcalConnected())return Promise.resolve();
  if(gcalBusy)return Promise.resolve();
  gcalBusy=true;updateSyncIndicator();
  if(sec==="settings")renderSettings();
  if(sec==="calendar")renderCal();
  events.forEach(function(ev){
    if(ev.date&&!ev.gcalId&&!gcalQueue.some(function(q){return q.kind!=="task"&&q.eventId===ev.id&&q.op==="upsert";})){
      ev.syncState="pending";ev.syncErr="";
      gcalQueue.push({kind:"event",op:"upsert",eventId:ev.id,gcalId:"",tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
    }
  });
  gcalSyncTasksDiff(true);
  sv(GCQKEY,gcalQueue);
  var minIso=new Date(todayKey()+"T00:00:00").toISOString();
  return gcalFlushQueue(true).then(function(){
    if(!gcalConnected())throw new Error("Google session expired. Please reconnect.");
    return gcalApi("GET","/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=100&timeMin="+encodeURIComponent(minIso));
  }).then(function(data){
    if(data&&typeof data.summary==="string"&&data.summary)gcalCfg.connectedEmail=data.summary;
    var items=(data&&Array.isArray(data.items))?data.items:[];
    items.forEach(function(it){
      if(!it||it.status==="cancelled"||!it.id)return;
      var priv=(it.extendedProperties&&it.extendedProperties.private)||{};
      var tmTaskId=priv.taskMatrixTaskId||"";
      if(tmTaskId){
        if(tasks.some(function(t){return t.id===tmTaskId;}))taskGcalIds[tmTaskId]=it.id;
              return;
      }
      var tmId=priv.taskMatrixId||"";
      var pendingDel=gcalQueue.some(function(q){return q.op==="delete"&&(q.gcalId===it.id||(tmId&&q.eventId===tmId));});
      if(pendingDel)return;
      var st=gcalParseRemoteDate(it.start),en=gcalParseRemoteDate(it.end);
      if(!st.date)return;
      var loc=events.filter(function(x){return x.gcalId===it.id||(tmId&&x.id===tmId);})[0];
      var endTime=st.time?(en.date===st.date&&en.time>st.time?en.time:""):"";
      if(loc){
        var pendingUp=gcalQueue.some(function(q){return q.op==="upsert"&&q.eventId===loc.id;});
        if(!pendingUp){
          loc.gcalId=it.id;loc.text=it.summary||loc.text||"Event";
          loc.notes=typeof it.description==="string"?it.description:loc.notes;
          loc.date=st.date;loc.start=st.time;loc.end=endTime;
          loc.syncState="synced";loc.syncErr="";
        }
      }else{
        var remoteText=it.summary||"Google event",remoteNotes=it.description||"";
        events.push({id:"ev-"+rid(),text:remoteText,notes:remoteNotes,date:st.date,start:st.time,end:endTime,type:inferEvType({text:remoteText,notes:remoteNotes}),ts:Date.now(),gcalId:it.id,syncState:"synced",syncErr:""});
      }
    });
    gcalCfg.lastSync=Date.now();gcalCfg.wasConnected=true;sv(GCKEY,gcalCfg);saveLocal();
    gcalBusy=false;render();renderReminders();updateSyncIndicator();
    if(sec==="settings")renderSettings();
    if(!quiet)toast("Synced with Google Calendar");
  }).catch(function(e){
    gcalBusy=false;updateSyncIndicator();
    if(sec==="settings")renderSettings();
    if(sec==="calendar")renderCal();
    renderReminders();
    if(!quiet)toast(uiErr(e,"Google Calendar sync failed."));
  });
}
function gcalConnect(silent){
  var cid=gcalEffectiveClientId();
  if(!cid){
    if(!silent&&window.TaskMatrixDB&&TaskMatrixDB.isConfigured()){
      gcalLoading=true;updateSyncIndicator();if(sec==="settings")renderSettings();if(sec==="calendar")renderCal();
      TaskMatrixDB.signInWithGoogle({prompt:"consent"}).catch(function(e){
        gcalLoading=false;toast(uiErr(e,"Could not start Google Calendar sign-in."));
        updateSyncIndicator();if(sec==="settings")renderSettings();if(sec==="calendar")renderCal();
      });
            return;
    }
    if(!silent)toast("Google Calendar is not configured by the app owner yet");
    return;
  }
  if(location.protocol==="file:"){if(!silent)toast("Open the deployed web URL (or http://localhost) to connect Google Calendar");return;}
  gcalLoading=true;updateSyncIndicator();if(sec==="settings")renderSettings();if(sec==="calendar")renderCal();
  gcalLoadGis().then(function(){
    var tc=google.accounts.oauth2.initTokenClient({
      client_id:cid,
      scope:"https://www.googleapis.com/auth/calendar.events",
      error_callback:function(err){
        gcalLoading=false;
        if(silent)gcalNeedsReauth=true;
        else toast(uiErr(err,"Google sign-in popup was closed or blocked."));
        updateSyncIndicator();renderReminders();
        if(sec==="settings")renderSettings();
        if(sec==="calendar")renderCal();
      },
      callback:function(resp){
        gcalLoading=false;
        if(resp&&resp.access_token){
          gcalToken=resp.access_token;
          gcalExp=Date.now()+((Number(resp.expires_in)||3500)*1000)-30000;
          gcalNeedsReauth=false;gcalCfg.wasConnected=true;
          gcalSaveSessionToken();sv(GCKEY,gcalCfg);
          gcalSyncAll(!!silent);
        }else{
          if(silent)gcalNeedsReauth=true;
          else toast("Google sign-in was cancelled");
          updateSyncIndicator();renderReminders();
          if(sec==="settings")renderSettings();
          if(sec==="calendar")renderCal();
        }
      }
    });
    tc.requestAccessToken({prompt:silent?"":(gcalCfg.wasConnected?"":"select_account")});
  }).catch(function(e){
    gcalLoading=false;if(silent)gcalNeedsReauth=true;else toast(uiErr(e,"Could not start Google sign-in."));
    updateSyncIndicator();renderReminders();
    if(sec==="settings")renderSettings();
    if(sec==="calendar")renderCal();
  });
}
function gcalOnAppOpen(){
  if(!currentUser)return;
  if(gcalConnected()){
    gcalSyncAll(true);
    return;
  }
  if(gcalCfg.wasConnected&&gcalEffectiveClientId()&&location.protocol!=="file:"){
    gcalConnect(true);
  }
}
function gcalDisconnect(){
  var tk=gcalToken;gcalClearToken();gcalStopRetry();
  gcalCfg.wasConnected=false;gcalCfg.connectedEmail="";gcalNeedsReauth=false;
  gcalQueue=[];taskGcalIds={};gcalSeedTaskSigs();sv(GCKEY,gcalCfg);sv(GCQKEY,gcalQueue);
  events.forEach(function(ev){if(!ev.gcalId)ev.syncState="local";ev.syncErr="";});
  saveLocal();
  try{if(tk&&window.google&&google.accounts&&google.accounts.oauth2)google.accounts.oauth2.revoke(tk);}catch(e){}
  updateSyncIndicator();render();renderReminders();if(sec==="settings")renderSettings();
  toast("Disconnected Google Calendar");
}
function gcalSettings(){
  var r=el("div","set-r");
  r.appendChild(el("h3","","Google Calendar"));
  r.appendChild(el("p","","Connect your Google account once to automatically sync scheduled tasks and events and receive reminders."));
  var ar=el("div","acct-row");
  if(gcalConnected()){
    var ai=el("div","acct-info");
    var em=gcalCfg.connectedEmail||"Primary Google Calendar";
    ai.appendChild(el("span","user-av","G"));
    var am=el("div","user-meta");
    var sr=el("strong","",em);sr.appendChild(el("span","acct-badge","Connected"));
    am.appendChild(sr);
    am.appendChild(el("small","",gcalCfg.lastSync?"Last synced "+fmtDT(gcalCfg.lastSync):"Google Calendar linked"));
    ai.appendChild(am);ar.appendChild(ai);
    var btns=el("div","acct-pw-btns");
    var sb=el("button","acct-btn",gcalBusy?"Syncing\u2026":"Sync now");sb.type="button";sb.disabled=gcalBusy;
    sb.addEventListener("click",function(){gcalSyncAll(false);});
    var db=el("button","acct-btn danger","Disconnect");db.type="button";db.addEventListener("click",gcalDisconnect);
    btns.appendChild(sb);btns.appendChild(db);ar.appendChild(btns);
  }else{
    var ai2=el("div","acct-info");
    ai2.appendChild(el("span","user-av","G"));
    var canOAuth=!!(gcalEffectiveClientId()||(window.TaskMatrixDB&&TaskMatrixDB.isConfigured()));
    var am2=el("div","user-meta");
    am2.appendChild(el("strong","",gcalCfg.wasConnected?"Reconnect Google Calendar":"Not connected"));
    am2.appendChild(el("small","",canOAuth?(location.protocol==="file:"?"Available when hosted over HTTPS or localhost":"Sign in with Google to sync your tasks & events"):"Waiting for app owner Google OAuth setup"));
    ai2.appendChild(am2);ar.appendChild(ai2);
    var cb=el("button","acct-btn",gcalLoading?"Connecting\u2026":(gcalCfg.wasConnected?"Reconnect Google Calendar":"Connect Google Calendar"));
    cb.type="button";cb.disabled=gcalLoading||!canOAuth||location.protocol==="file:";
    cb.addEventListener("click",function(){gcalConnect(false);});
    ar.appendChild(cb);
  }
  r.appendChild(ar);
  var rg=el("div","set-group");rg.appendChild(el("span","set-lbl","Google alert"));
  var rt=el("div","ch-tabs");
  [[10,"10m"],[15,"15m"],[30,"30m"],[60,"1h"]].forEach(function(o){
    var b=el("button","ch-t"+(gcalCfg.reminderMin===o[0]?" on":""),o[1]);b.type="button";b.setAttribute("aria-pressed",gcalCfg.reminderMin===o[0]?"true":"false");
    b.addEventListener("click",function(){gcalCfg.reminderMin=o[0];sv(GCKEY,gcalCfg);renderSettings();});
    rt.appendChild(b);
  });
  rg.appendChild(rt);r.appendChild(rg);
  var info=gcalStatusInfo();
  if(gcalQueue.length||gcalNeedsReauth){
    r.appendChild(el("div","gcal-st",info.text));
  }
  return r;
}
function eventAlertInfo(ev,now,tk){
  if(!ev||ev.date!==tk)return null;
  if(!ev.start)return {cls:"soon",txt:"All day today",ms:new Date(tk+"T00:00:00").getTime()};
  var stMs=new Date(ev.date+"T"+ev.start+":00").getTime();
  if(!isFinite(stMs))return null;
  if(ev.end){var enMs=new Date(ev.date+"T"+ev.end+":00").getTime();if(isFinite(enMs)&&now>enMs)return null;}
  var diffMin=Math.round((stMs-now)/60000);
  if(diffMin>rset.evLead||diffMin<-60)return null;
  if(diffMin>0)return {cls:"soon",txt:"In "+diffMin+" min \u00b7 "+fmtT(ev.start),ms:stMs};
  if(diffMin===0)return {cls:"over",txt:"Starting now \u00b7 "+fmtT(ev.start),ms:stMs};
  return {cls:"over",txt:"Started "+(-diffMin)+"m ago \u00b7 "+fmtT(ev.start),ms:stMs};
}
function renderReminders(){
  var box=document.getElementById("rem");if(!box)return;box.innerHTML="";var now=Date.now(),tk=todayKey();
  if(!gcalConnected()&&gcalCfg.wasConnected&&(gcalQueue.length>0||gcalNeedsReauth)&&location.protocol!=="file:"){
    var gr=el("div","rem-i gcal");gr.setAttribute("role","status");
    gr.appendChild(el("b","","Google Calendar sync paused"));
    gr.appendChild(el("span","dchip soon",gcalQueue.length?gcalQueue.length+" pending change"+(gcalQueue.length===1?"":"s"):"Session expired"));
    gr.appendChild(el("span","sp"));
    var rb=el("button","",gcalLoading?"Connecting\u2026":"Reconnect & sync");rb.type="button";rb.disabled=gcalLoading;
    rb.addEventListener("click",function(){gcalConnect(false);});
    gr.appendChild(rb);
    box.appendChild(gr);
  }
  events.forEach(function(ev){
    var info=eventAlertInfo(ev,now,tk);if(!info)return;
    var key="ev|"+ev.id+"|"+ev.date+"|"+(ev.start||"all");
    if(rdone[key]&&rdone[key]>now)return;
    var r=el("div","rem-i ev");r.setAttribute("role","status");
    r.appendChild(el("b","",ev.text||"Upcoming event"));r.appendChild(el("span","dchip "+info.cls,info.txt));r.appendChild(el("span","sp"));
    [["Open",function(){openDay(ev.date);}],["Snooze 10m",function(){rdone[key]=Date.now()+600000;sv(RDK,rdone);renderReminders();}],["Dismiss",function(){rdone[key]=8e15;sv(RDK,rdone);renderReminders();}]].forEach(function(o){var b=el("button","",o[0]);b.type="button";b.addEventListener("click",o[1]);r.appendChild(b);});
    box.appendChild(r);
    if(rset.notif&&!notified[key]&&("Notification" in window)&&Notification.permission==="granted"){notified[key]=1;try{new Notification("Upcoming event",{body:(ev.text||"Event")+" \u2014 "+info.txt});}catch(e){}}
  });
  projects.forEach(function(q){
    var inf=dueInfo(q.due);if(!inf||!(inf.cls==="over"||inf.days<=rset.lead||inf.ms-now<=864e5))return;
    var key=q.id+"|"+q.due;if(rdone[key]&&rdone[key]>now)return;
    var r=el("div","rem-i");r.setAttribute("role","status");
    r.appendChild(el("b","",q.name||"Untitled project"));r.appendChild(el("span","dchip "+inf.cls,inf.txt+" \u00b7 "+fmtDT(inf.ms)));r.appendChild(el("span","sp"));
    [["Open",function(){goProject(q.id);}],["Snooze 1h",function(){rdone[key]=Date.now()+36e5;sv(RDK,rdone);renderReminders();}],["Dismiss",function(){rdone[key]=8e15;sv(RDK,rdone);renderReminders();}]].forEach(function(o){var b=el("button","",o[0]);b.type="button";b.addEventListener("click",o[1]);r.appendChild(b);});
    box.appendChild(r);
    if(rset.notif&&!notified[key]&&("Notification" in window)&&Notification.permission==="granted"){notified[key]=1;try{new Notification("Project deadline",{body:(q.name||"Project")+" \u2014 "+inf.txt});}catch(e){}}
  });
}
function remSettings(){
  var r=el("div","set-r");r.appendChild(el("h3","","Deadline & event reminders"));r.appendChild(el("p","","Choose how early to show alerts for upcoming events and project deadlines."));
  var pg=el("div","set-group");pg.appendChild(el("span","set-lbl","Projects"));
  var t=el("div","ch-tabs");
  [[0,"Same day"],[1,"1 day before"],[3,"3 days before"]].forEach(function(o){var b=el("button","ch-t"+(rset.lead===o[0]?" on":""),o[1]);b.type="button";b.setAttribute("aria-pressed",rset.lead===o[0]?"true":"false");b.addEventListener("click",function(){rset.lead=o[0];sv(RSK,rset);renderSettings();renderReminders();});t.appendChild(b);});
  pg.appendChild(t);r.appendChild(pg);
  var eg=el("div","set-group");eg.appendChild(el("span","set-lbl","Events"));
  var et=el("div","ch-tabs");
  [[15,"15 min before"],[30,"30 min before"],[60,"1 hour before"],[120,"2 hours before"]].forEach(function(o){var b=el("button","ch-t"+(rset.evLead===o[0]?" on":""),o[1]);b.type="button";b.setAttribute("aria-pressed",rset.evLead===o[0]?"true":"false");b.addEventListener("click",function(){rset.evLead=o[0];sv(RSK,rset);renderSettings();renderReminders();});et.appendChild(b);});
  eg.appendChild(et);r.appendChild(eg);
  var ng=el("div","set-group");ng.appendChild(el("span","set-lbl","Browser notifications"));
  var nt=el("div","ch-tabs");
  [[true,"On"],[false,"Off"]].forEach(function(o){
    var b=el("button","ch-t"+(rset.notif===o[0]?" on":""),o[1]);b.type="button";b.setAttribute("aria-pressed",rset.notif===o[0]?"true":"false");
    b.addEventListener("click",function(){
      if(!o[0]){rset.notif=false;sv(RSK,rset);renderSettings();return;}
      if(!("Notification" in window)){toast("Notifications aren\u2019t available here");return;}
      Notification.requestPermission().then(function(p){rset.notif=p==="granted";if(!rset.notif)toast("Notifications blocked");sv(RSK,rset);renderSettings();}).catch(function(){toast("Notifications aren\u2019t available here");});
    });
    nt.appendChild(b);
  });
  ng.appendChild(nt);r.appendChild(ng);return r;}
function renderMyDay(){
  var box=document.getElementById("myday");if(!box)return;
  head(box,"My Day","Your schedule as a timeline grouped by date.");
  var tk=todayKey(),tmr=addDays(tk,1);
  var qOrder={"imp-long":0,"imp-short":1,"low-long":2,"low-short":3};
  function tmLabel(ev){return ev.start?fmtT(ev.start)+(ev.end?" \u2013 "+fmtT(ev.end):""):"All day";}
  var groups={};
  function pushTo(dk,item){
    if(!groups[dk])groups[dk]=[];
    groups[dk].push(item);
  }
  tasks.forEach(function(t){
    if(!t)return;
    var td=t.day||dayOfTs(t.ts);
    if(td===tk||t.due===tk||(t.done&&t.dn===tk)){
      pushTo(tk,{kind:"task",sort:"2",time:t.due===tk?"Today":"Task",task:t});
    }else if(!t.done&&t.due&&t.due<tk){
      pushTo("overdue",{kind:"task",sort:"0",time:"Overdue",task:t});
    }else if(!t.done&&t.due&&t.due>tk&&t.due<=addDays(tk,14)){
      pushTo(t.due,{kind:"task",sort:"2",time:"Due",task:t});
    }
  });
  for(var dOff=0;dOff<=14;dOff++){
    var dk=addDays(tk,dOff);
    evsOn(dk).forEach(function(ev){
      pushTo(dk,{kind:"event",sort:ev.start?("0-"+ev.start):"1",time:tmLabel(ev),ev:ev,date:dk});
    });
  }
  projects.forEach(function(p){
    var inf=dueInfo(p.due);if(!inf)return;
    var pd=dayOf(p.due);
    if(inf.cls==="over"&&pd<tk){
      pushTo("overdue",{kind:"proj",sort:"0",time:inf.txt,proj:p,inf:inf});
    }else if(pd>=tk&&pd<=addDays(tk,14)){
      var tStr=new Date(inf.ms).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit",hour12:clockFmt!=="24"});
      pushTo(pd,{kind:"proj",sort:"1-p",time:tStr,proj:p,inf:inf});
    }
  });
  var keys=Object.keys(groups).sort(function(a,b){
    if(a==="overdue")return -1;
    if(b==="overdue")return 1;
    return a.localeCompare(b);
  });
  if(!keys.length){
    var emp=el("div","empty-state");
    emp.appendChild(el("p","","Nothing scheduled for the next two weeks."));
    var ebtn=el("button","empty-btn","Open Calendar");ebtn.type="button";
    ebtn.addEventListener("click",function(){sec="calendar";sv(SK,sec);showSec();});
    emp.appendChild(ebtn);box.appendChild(emp);return;
  }
  var wrap=el("div","md-groups");
  keys.forEach(function(gk){
    var grp=el("div","md-group");
    var label=gk==="overdue"?"Overdue":gk===tk?"Today":gk===tmr?"Tomorrow":fmtDay(gk);
    var sub=gk==="overdue"?"Needs attention":(gk===tk||gk===tmr)?fmtDay(gk):"";
    var gh=el("div","md-group-h"+(gk===tk?" is-today":""));
    gh.appendChild(el("h3","",label));
    if(sub)gh.appendChild(el("span","",sub));
    grp.appendChild(gh);
    var tl=el("div","md-timeline");
    groups[gk].sort(function(a,b){
      if(a.sort!==b.sort)return a.sort.localeCompare(b.sort);
      if(a.kind==="task"&&b.kind==="task"){
        return (a.task.done?1:0)-(b.task.done?1:0)||((qOrder[a.task.q]||0)-(qOrder[b.task.q]||0));
      }
      return 0;
    });
    groups[gk].forEach(function(item){
      if(item.kind==="task"){
        var t=item.task,q=qOf(t.q)||Q[0];
        var row=el("div","md-item"+(t.done?" is-done":"")+(gk==="overdue"?" over":"")+(justDoneId===t.id?" just-done":""));
        row.style.setProperty("--k","var("+q.c+")");
        var cb=el("input");cb.type="checkbox";cb.checked=!!t.done;cb.setAttribute("aria-label","Mark "+t.text+" done");
        cb.addEventListener("change",function(){setTaskDone(t,cb.checked);if(cb.checked)markJustDone(t.id);save();render();});
        var body=el("div","md-body");
        var ns=(t.subs||[]).length;
        body.appendChild(el("span","md-item-title",t.text));
        body.appendChild(el("span","md-item-sub",q.t+(ns?" \u00b7 "+t.subs.filter(function(x){return x.done;}).length+"/"+ns+" subtasks":"")));
        var ch=el("button","chip",q.t);ch.type="button";ch.setAttribute("aria-label","Open "+q.t);
        ch.addEventListener("click",function(){openBox(q.id);});
        row.appendChild(cb);row.appendChild(body);row.appendChild(ch);
        tl.appendChild(row);
      }else if(item.kind==="event"){
        var ev=item.ev,tp=isValidEvType(ev.type)?ev.type:inferEvType(ev);
        var er=el("div","md-item");
        er.style.setProperty("--k","var(--cal-"+tp+")");
        var eb=el("button","md-item-btn");eb.type="button";
        eb.appendChild(el("span","md-time",item.time));
        var ebd=el("div","md-body");
        ebd.appendChild(el("span","md-item-title",ev.text));
        ebd.appendChild(el("span","md-item-sub",evTypeLabel(tp)+(ev.notes?" \u00b7 "+ev.notes:"")));
        eb.appendChild(ebd);
        eb.addEventListener("click",function(){openDay(item.date);});
        er.appendChild(eb);tl.appendChild(er);
      }else{
        var p=item.proj,pr=el("div","md-item"+(item.inf.cls==="over"?" over":""));
        pr.style.setProperty("--k","var(--d)");
        var pb=el("button","md-item-btn");pb.type="button";
        pb.appendChild(el("span","md-time",item.time));
        var pbd=el("div","md-body");
        pbd.appendChild(el("span","md-item-title",p.name||"Untitled project"));
        pbd.appendChild(el("span","md-item-sub","Project deadline \u00b7 "+item.inf.txt));
        pb.appendChild(pbd);
        pb.addEventListener("click",function(){goProject(p.id);});
        pr.appendChild(pb);tl.appendChild(pr);
      }
    });
    grp.appendChild(tl);wrap.appendChild(grp);
  });
  box.appendChild(wrap);
}
var FK='task-matrix-focus-v1',fd=ld(FK,{}),fUI={sel:'',nt:'',nq:'',len:25,cust:'',rev:false,auto:'',r:{q:0,p:50,d:-1,n:'',done:false}};
if(!Array.isArray(fd.sessions))fd.sessions=[];
var fS=fd.sessions,fC=(fd.cur&&typeof fd.cur==='object')?fd.cur:null;
var FLV=[['Bronze',0,'#b9773d'],['Silver',150,'#8c96a3'],['Gold',500,'#c99a12'],['Platinum',1200,'#2f9aab'],['Diamond',2500,'#5b6df0']];
function fSave(){fd.sessions=fS;fd.cur=fC;sv(FK,fd);}
function fEl(){return fC?(fC.acc||0)+(fC.since?Math.floor((Date.now()-fC.since)/1000):0):0;}
function fFmt(s){s=Math.max(0,Math.floor(s));var h=Math.floor(s/3600),m=Math.floor(s%3600/60);return (h?h+':'+String(m).padStart(2,'0'):String(m).padStart(2,'0'))+':'+String(s%60).padStart(2,'0');}
function fMin(s){var m=Math.round(s/60);return m>=60?Math.floor(m/60)+'h '+(m%60)+'m':m+'m';}
function fSug(t){t=t.toLowerCase();if(/submit|call|pay|email|mail|reply|send|fix|book|urgent|today|print/.test(t))return 'imp-long';if(/project|assignment|exam|study|prepare|write|build|report|thesis|revise|learn|code|essay|practice/.test(t))return 'imp-short';if(/clean|buy|tidy|check|organi|watch|browse/.test(t))return 'low-short';return 'imp-short';}
function fPts(s){var q=s.qual?s.qual/5:.5,p=typeof s.pct==='number'?s.pct/100:.5,m=(.6*q+.4*p)*(1-Math.min(.3,.04*(s.dist||0)));return Math.round(s.dur/60*(.25+.75*m));}
function fDay(k){var o={n:0,sec:0,pts:0,q:0,qn:0,p:0,pn:0,dist:0,cat:{}};fS.forEach(function(s){if(s.d!==k)return;o.n++;o.sec+=s.dur;o.pts+=fPts(s);if(s.qual){o.q+=s.qual;o.qn++;}if(typeof s.pct==='number'){o.p+=s.pct;o.pn++;}o.dist+=s.dist||0;o.cat[s.q||'']=(o.cat[s.q||'']||0)+s.dur;});return o;}
function fStreak(){var k=todayKey(),n=0;if(!fDay(k).n)k=addDays(k,-1);while(fDay(k).n){n++;k=addDays(k,-1);}return n;}
function fTotal(){var t=fStreak()*5;fS.forEach(function(s){t+=fPts(s);});return t;}
function fWk(o){var k=todayKey(),p=0,q=0,n=0;for(var i=0;i<7;i++){var d=fDay(addDays(k,-(i+o)));p+=d.pts;q+=d.q;n+=d.qn;}return {p:p,q:n?q/n:0};}
var FC_CIRC=2*Math.PI*108;
function fRingEl(initialText,statusText,accentVar){
  var wrap=el('div','fc-ring-wrap');
  if(accentVar)wrap.style.setProperty('--k','var('+accentVar+')');
  var svg=svgEl('svg',{viewBox:'0 0 240 240','class':'fc-ring','aria-hidden':'true'});
  svg.appendChild(svgEl('circle',{cx:120,cy:120,r:108,'class':'fc-ring-track'}));
  var prog=svgEl('circle',{cx:120,cy:120,r:108,'class':'fc-ring-prog','id':'fc-ring-prog','stroke-dasharray':String(FC_CIRC),'stroke-dashoffset':'0'});
  svg.appendChild(prog);wrap.appendChild(svg);
  var center=el('div','fc-ring-center');
  var tm=el('div','fc-time',initialText);tm.id='fc-time';tm.setAttribute('role','timer');center.appendChild(tm);
  var ms=el('div','fc-status',statusText);ms.id='fc-msg';center.appendChild(ms);
  wrap.appendChild(center);return wrap;
}
function syncFocusTitle(){
  if(fC&&!fC.stopped&&fC.since){
    var e=fEl(),L=fC.len;
    document.title=(L?fFmt(Math.max(0,L-e)):fFmt(e))+" \u00b7 Focus | Task Matrix";
  }else if(document.title!==DEFAULT_TITLE){
    document.title=DEFAULT_TITLE;
  }
}
function fTick(){
  syncFocusTitle();
  if(!fC||fC.stopped)return;
  var e=fEl(),L=fC.len;
  if(L&&e>=L&&fC.since&&!fC.notifiedDone){
    fC.notifiedDone=true;
    fSave();
    toast("Focus session complete \u2014 stop when ready",{duration:4500});
    if(rset.notif&&("Notification" in window)&&Notification.permission==="granted"){
      try{new Notification("Focus session complete",{body:(fC.task||"Timer finished")+" \u2014 stop & reflect when ready."});}catch(err){}
    }
  }
  var n=document.getElementById('fc-time');if(!n)return;
  n.textContent=L?fFmt(Math.max(0,L-e)):fFmt(e);
  var m=document.getElementById('fc-msg');
  if(m)m.textContent=(L&&e>=L)?'Time\u2019s up. Stop when ready.':(fC.since?'Focusing\u2026':'Paused');
  var rp=document.getElementById('fc-ring-prog');
  if(rp){
    if(L){var ratio=Math.min(1,Math.max(0,e/L));rp.setAttribute('stroke-dashoffset',String(FC_CIRC*ratio));}
    else{rp.setAttribute('stroke-dashoffset','0');}
  }
}
setInterval(function(){if(currentUser&&(sec==='focus'||(fC&&fC.since)))fTick();},1000);
function fSetup(){
 var c=el('div','fc-card fc-hero'),open=tasks.filter(function(t){return !t.done;});
 var selQ=fUI.sel&&fUI.sel!=='new'&&fUI.sel!=='none'?(tasks.filter(function(t){return t.id===fUI.sel;})[0]||{}).q:fUI.nq;
 var qObj=qOf(selQ);
 var previewSec=fUI.len==='c'?Math.max(0,Math.round((parseFloat(fUI.cust)||25)*60)):fUI.len*60;
 var previewTxt=fUI.len===0?'00:00':fFmt(previewSec);
 c.appendChild(fRingEl(previewTxt,fUI.len===0?'Stopwatch':'Ready to focus',qObj?qObj.c:'--a'));
 var grid=el('div','fc-setup-grid');
 var row1=el('div','fc-setup-row');
 row1.appendChild(el('h3','','What will you work on?'));
 var sel=el('select');sel.setAttribute('aria-label','Task');
 [['','Choose a task\u2026']].concat(open.map(function(t){return [t.id,t.text+' \u00b7 '+(qOf(t.q)||Q[0]).t];}),[['new','+ New task\u2026'],['none','No specific task']]).forEach(function(p){var o=el('option','',p[1]);o.value=p[0];sel.appendChild(o);});
 sel.value=fUI.sel;sel.addEventListener('change',function(){fUI.sel=sel.value;renderFocus();});row1.appendChild(sel);
 if(fUI.sel==='new'){
  var ti=el('input');ti.type='text';ti.placeholder='Task name\u2026';ti.maxLength=120;ti.value=fUI.nt;ti.style.marginTop='8px';ti.setAttribute('aria-label','New task name');
  var qs=el('select');qs.style.marginTop='8px';qs.setAttribute('aria-label','Category');Q.forEach(function(q){var o=el('option','',q.t+' \u00b7 '+q.s);o.value=q.id;qs.appendChild(o);});qs.value=fUI.nq||'imp-short';
  ti.addEventListener('input',function(){fUI.nt=ti.value;fUI.nq=fSug(ti.value);qs.value=fUI.nq;});qs.addEventListener('change',function(){fUI.nq=qs.value;});
  row1.appendChild(ti);row1.appendChild(qs);
 }
 grid.appendChild(row1);
 var row2=el('div','fc-setup-row');
 row2.appendChild(el('h3','','Session length'));var lt=el('div','ch-tabs');
 [[25,'25 min'],[45,'45 min'],[60,'60 min'],['c','Custom'],[0,'Stopwatch']].forEach(function(p){var b=el('button','ch-t'+(fUI.len===p[0]?' on':''),p[1]);b.type='button';b.setAttribute('aria-pressed',fUI.len===p[0]?'true':'false');b.addEventListener('click',function(){fUI.len=p[0];renderFocus();});lt.appendChild(b);});
 row2.appendChild(lt);
 if(fUI.len==='c'){var cu=el('input');cu.type='number';cu.min=1;cu.max=600;cu.placeholder='Minutes';cu.value=fUI.cust;cu.style.marginTop='8px';cu.setAttribute('aria-label','Custom minutes');cu.addEventListener('input',function(){fUI.cust=cu.value;var tEl=document.getElementById('fc-time');if(tEl)tEl.textContent=fFmt(Math.max(0,Math.round((parseFloat(cu.value)||0)*60)));});row2.appendChild(cu);}
 grid.appendChild(row2);
 var btns=el('div','fc-btns');
 var go=el('button','fc-go','Start focus');go.type='button';
 go.addEventListener('click',function(){
  var tid=fUI.sel,name='',q='';
  if(!tid){toast('Choose a task first');return;}
  var L=fUI.len==='c'?Math.round((parseFloat(fUI.cust)||0)*60):fUI.len*60;
  if(fUI.len==='c'&&L<60){toast('Enter at least 1 minute');return;}
  if(tid==='new'){name=fUI.nt.trim();if(!name){toast('Name the task first');return;}q=fUI.nq||'imp-short';var nt={id:rid(),text:name,q:q,done:false,ts:Date.now(),day:todayKey(),subs:[]};tasks.push(nt);tid=nt.id;save();render();}
  else if(tid!=='none'){var t1=tasks.filter(function(t){return t.id===tid;})[0];if(!t1){toast('Task not found');return;}name=t1.text;q=t1.q;}else tid='';
  fC={task:name,tid:tid,q:q,len:L,acc:0,since:Date.now(),start:Date.now()};fUI.sel='';fUI.nt='';fUI.nq='';fSave();renderFocus();
 });
 btns.appendChild(go);grid.appendChild(btns);c.appendChild(grid);return c;}
function fRun(){
 var c=el('div','fc-card fc-hero');
 var qObj=qOf(fC.q);
 c.appendChild(el('div','fc-task-label',(fC.task||'No specific task')+(qObj?' \u00b7 '+qObj.t:'')));
 if(qObj)c.lastChild.style.setProperty('--k','var('+qObj.c+')');
 var e=fEl(),L=fC.len;
 c.appendChild(fRingEl(L?fFmt(Math.max(0,L-e)):fFmt(e),fC.since?'Focusing\u2026':'Paused',qObj?qObj.c:'--a'));
 var bs=el('div','fc-btns'),pb=el('button','fc-sec',fC.since?'Pause':'Resume');pb.type='button';
 pb.addEventListener('click',function(){if(fC.since){fC.acc=fEl();fC.since=0;}else fC.since=Date.now();fSave();renderFocus();});
 var sb=el('button','fc-go','Stop & reflect');sb.type='button';
 sb.addEventListener('click',function(){var elp=fEl();fC.acc=elp;fC.since=0;fC.dur=fC.len?Math.min(elp,fC.len):elp;if(fC.dur<60){fC=null;toast('Under a minute, not logged');}else fC.stopped=true;fSave();syncFocusTitle();renderFocus();});
 var db=el('button','fc-discard','Discard');db.type='button';
 db.addEventListener('click',function(){fC=null;fSave();syncFocusTitle();toast('Focus session discarded');renderFocus();});
 bs.appendChild(pb);bs.appendChild(sb);bs.appendChild(db);c.appendChild(bs);return c;}
function fRefl(){
 var c=el('div','set-r'),r=fUI.r,cb=null;
 c.appendChild(el('h3','','Nice. '+fMin(fC.dur)+' of focus'));
 c.appendChild(el('p','',(fC.task||'No specific task')+'. Four quick questions, or skip.'));
 function grp(t,items,key){c.appendChild(el('b','',t));var g=el('div','fc-q');items.forEach(function(p){var b=el('button','ch-t'+(r[key]===p[0]?' on':''),p[1]);b.type='button';b.setAttribute('aria-pressed',r[key]===p[0]?'true':'false');b.addEventListener('click',function(){r[key]=p[0];renderFocus();});g.appendChild(b);});c.appendChild(g);}
 grp('1. How well did you use this time?',[[1,'1 Poor'],[2,'2'],[3,'3 OK'],[4,'4'],[5,'5 Great']],'q');
 c.appendChild(el('b','','2. How much of the task did you complete? '));var pv=el('b','',r.p+'%');c.appendChild(pv);
 var rg=el('input');rg.type='range';rg.min=0;rg.max=100;rg.step=5;rg.value=r.p;rg.setAttribute('aria-label','Percent complete');
 rg.addEventListener('input',function(){r.p=+rg.value;pv.textContent=r.p+'%';if(r.p>=100&&cb){cb.checked=true;r.done=true;}});c.appendChild(rg);
 var sp=el('div');sp.style.height='12px';c.appendChild(sp);
 grp('3. How many distractions?',[[0,'None'],[2,'1\u20132'],[4,'3\u20135'],[7,'6+']],'d');
 c.appendChild(el('b','','4. What got in the way, and what\u2019s next?'));
 var ni=el('input');ni.type='text';ni.maxLength=160;ni.value=r.n;ni.style.marginTop='6px';ni.setAttribute('aria-label','Blockers and next step');ni.addEventListener('input',function(){r.n=ni.value;});c.appendChild(ni);
 if(fC.tid){var lab=el('label','dl-l');cb=el('input');cb.type='checkbox';cb.checked=!!r.done;cb.addEventListener('change',function(){r.done=cb.checked;});lab.appendChild(cb);lab.appendChild(document.createTextNode(' Mark this task done'));lab.style.margin='12px 0 0';c.appendChild(lab);}
 function fin(skip){
  var sd=new Date(fC.start),s={id:rid(),d:dkey(sd.getFullYear(),sd.getMonth(),sd.getDate()),start:fC.start,dur:fC.dur,task:fC.task,tid:fC.tid,q:fC.q,qual:skip?0:r.q,pct:skip?null:r.p,dist:skip?0:Math.max(r.d,0),note:skip?'':r.n.trim()};
  fS.push(s);
  if(!skip&&r.done&&fC.tid){var t=tasks.filter(function(x){return x.id===fC.tid;})[0];if(t){setTaskDone(t,true);save();render();}}
  fC=null;fUI.r={q:0,p:50,d:-1,n:'',done:false};fSave();toast('+'+fPts(s)+' focus pts');renderFocus();
  if(window.TaskMatrixCoach)TaskMatrixCoach.celebrateFocusComplete(s,fPts(s));
 }
 var bs=el('div','fc-btns');bs.style.marginTop='14px';
 var sv1=el('button','fc-go','Save session');sv1.type='button';sv1.addEventListener('click',function(){fin(false);});
 var sk=el('button','','Skip');sk.type='button';sk.addEventListener('click',function(){fin(true);});
 bs.appendChild(sv1);bs.appendChild(sk);c.appendChild(bs);return c;}
function fStats(){
 var c=el('div','set-r'),k=todayKey(),d=fDay(k),days=[],mx=1,i;
 c.appendChild(el('h3','','Today'));c.appendChild(el('div','fc-big',fMin(d.sec)));
 c.appendChild(el('p','',d.n+' session'+(d.n===1?'':'s')+' \u00b7 '+d.pts+' focus pts'));
 if(!fS.length){c.appendChild(el('p','dl-m','Complete your first session to unlock the 7-day focus chart.'));return c;}
 for(i=6;i>=0;i--)days.push(addDays(k,-i));
 var secs=days.map(function(x){var s=fDay(x).sec;if(s>mx)mx=s;return s;});
 var w=el('div','fc-wk');w.setAttribute('role','img');w.setAttribute('aria-label','Focus minutes for the last 7 days');
 days.forEach(function(x,j){var col=el('div','fc-c'),b=el('i');b.style.height=Math.max(3,Math.round(secs[j]/mx*70))+'px';if(!secs[j])b.style.opacity='.25';b.title=fMin(secs[j]);col.appendChild(el('small','',secs[j]?fMin(secs[j]):''));col.appendChild(b);col.appendChild(el('small','',new Date(x+'T00:00:00').toLocaleDateString(undefined,{weekday:'narrow'})));w.appendChild(col);});
 c.appendChild(w);return c;}
function fEmblem(){
 var c=el('div','set-r'),tot=fTotal(),i=0;FLV.forEach(function(l,j){if(tot>=l[1])i=j;});var cu=FLV[i],nx=FLV[i+1],st=fStreak();
 c.appendChild(el('h3','','Focus emblem'));
 var row=el('div','fc-em'),bd=el('div','fc-badge',cu[0][0]);bd.style.background=cu[2];bd.setAttribute('aria-hidden','true');row.appendChild(bd);
 var tx=el('div');tx.appendChild(el('b','',cu[0]+' level'));tx.appendChild(el('div','dl-m',tot+' pts total'+(st?' \u00b7 '+st+'-day streak':'')));row.appendChild(tx);c.appendChild(row);
 if(nx){var bar=el('div','pbar'),f=el('i');f.style.width=Math.round((tot-cu[1])/(nx[1]-cu[1])*100)+'%';bar.appendChild(f);c.appendChild(bar);c.appendChild(el('p','dl-m',(nx[1]-tot)+' pts to '+nx[0]));}else c.appendChild(el('p','dl-m','Top level reached. Keep it up.'));
 var a=fWk(0),b=fWk(7),df=a.p-b.p,tr=el('p','');
 tr.appendChild(document.createTextNode('This week: '+a.p+' pts, '));tr.appendChild(el('span',df>=0?'up':'down',(df>=0?'\u25b2 +':'\u25bc ')+Math.abs(df)+' pts'));
 tr.appendChild(document.createTextNode(' vs last week.'+(a.q&&b.q?' Avg quality '+a.q.toFixed(1)+' vs '+b.q.toFixed(1)+'.':'')));c.appendChild(tr);
 var ul=el('ul');['Points come from minutes, scaled by your quality rating, how much of the task you finished, and fewer distractions','A long session with low quality or low completion earns far less than a shorter productive one','Each day of your streak adds 5 pts, and a broken streak takes them away','Levels: Silver 150, Gold 500, Platinum 1200, Diamond 2500'].forEach(function(t){ul.appendChild(el('li','',t));});c.appendChild(ul);return c;}
function fCmt(d,k){
 if(!d.n)return 'No focus sessions today. Tomorrow, pick one small task and give it a single 25-minute session.';
 var m=d.sec/60,aq=d.qn?d.q/d.qn:0,ap=d.pn?d.p/d.pn:null,nf=tasks.filter(function(t){return t.done&&t.dn===k;}).length,a=[];
 a.push(m>=120?'Strong day: '+fMin(d.sec)+' of real focus.':m>=45?'Solid work: '+fMin(d.sec)+' of focus.':'You showed up for '+fMin(d.sec)+' of focus, and that counts.');
 if(aq>=4)a.push('You rated your focus quality highly ('+aq.toFixed(1)+'/5).');else if(d.qn&&aq<3)a.push('Quality felt low ('+aq.toFixed(1)+'/5).');
 if(ap!==null)a.push(ap>=70?'You finished most of each task ('+Math.round(ap)+'%).':ap<40?'Only about '+Math.round(ap)+'% of each task got done.':'About '+Math.round(ap)+'% of each task got done.');
 if(nf)a.push(nf+' task'+(nf===1?'':'s')+' finished.');
 var tip=(d.qn&&aq<3)?'Tomorrow, put your phone out of reach before you start.':(ap!==null&&ap<50)?'Tomorrow, pick a smaller slice of the task so each session finishes something.':d.dist>=6?'Tomorrow, note what interrupts you and block it for one session.':(!d.cat['imp-long']&&!d.cat['imp-short'])?'Tomorrow, give your first session to an important task.':m<60?'Tomorrow, aim for one more session.':'Tomorrow, keep the streak going and start with your hardest task.';
 return a.join(' ')+' '+tip;}
function fReview(){
 var c=el('div','set-r'),k=todayKey(),d=fDay(k);
 c.appendChild(el('h3','','End-of-day review'));
 var b=el('button','ch-t'+(fUI.rev?' on':''),fUI.rev?'Hide review':'Review my day');b.type='button';b.setAttribute('aria-pressed',fUI.rev?'true':'false');b.addEventListener('click',function(){fUI.rev=!fUI.rev;renderFocus();});c.appendChild(b);
 if(fUI.rev){
  var ul=el('ul');ul.style.color='var(--text)';
  function li(t){ul.appendChild(el('li','',t));}
  li('Total focus: '+fMin(d.sec)+' in '+d.n+' session'+(d.n===1?'':'s'));
  Q.forEach(function(q){if(d.cat[q.id])li(q.t+': '+fMin(d.cat[q.id]));});if(d.cat[''])li('No category: '+fMin(d.cat['']));
  li('Average quality: '+(d.qn?(d.q/d.qn).toFixed(1)+'/5':'not rated'));li('Average task completion: '+(d.pn?Math.round(d.p/d.pn)+'%':'not rated'));
  li('Tasks finished today: '+tasks.filter(function(t){return t.done&&t.dn===k;}).length);
  c.appendChild(ul);c.appendChild(el('div','fc-cm',fCmt(d,k)));
 }
 return c;}
function renderFocus(){
 var box=document.getElementById('focus');if(!box)return;head(box,'Focus','Track focused time, reflect on it, and level up.');
 var k=todayKey();if(new Date().getHours()>=20&&fUI.auto!==k){fUI.auto=k;fUI.rev=true;}
 box.appendChild(!fC?fSetup():fC.stopped?fRefl():fRun());box.appendChild(fStats());box.appendChild(fEmblem());box.appendChild(fReview());fTick();}
var noteQuery="",projQuery="";
function renderNotesList(){
  var listEl=document.getElementById("notes-list");if(!listEl)return;
  listEl.innerHTML="";
  if(!notes.length){
    var emp=el("div","empty-state");
    emp.appendChild(el("p","","No notes yet \u2014 capture lecture highlights or quick ideas."));
    var eb=el("button","empty-btn","+ New note");eb.type="button";eb.addEventListener("click",function(){
      notes.unshift({id:rid(),title:"",body:"",ts:Date.now(),created:Date.now(),due:""});noteQuery="";sv(NK,notes);renderNotes();
      var f=document.querySelector("#notes-content .nc-top input");if(f)f.focus();
    });
    emp.appendChild(eb);listEl.appendChild(emp);return;
  }
  var q=noteQuery.trim().toLowerCase();
  var filtered=srtd(notes,"notes").filter(function(n){
    if(!q)return true;
    return String(n.title||"").toLowerCase().indexOf(q)>=0||String(n.body||"").toLowerCase().indexOf(q)>=0;
  });
  if(!filtered.length){
    var nm=el("div","empty-state");
    nm.appendChild(el("p","","No notes match \u201c"+noteQuery.trim()+"\u201d."));
    var clr=el("button","empty-btn","Clear search");clr.type="button";
    clr.addEventListener("click",function(){noteQuery="";var si=document.getElementById("notes-search");if(si)si.value="";renderNotesList();});
    nm.appendChild(clr);listEl.appendChild(nm);return;
  }
  filtered.forEach(function(n){
    var c=el("div","nc"),top=el("div","nc-top"),t=el("input");t.type="text";t.placeholder="Title";t.maxLength=80;t.value=n.title||"";t.setAttribute("aria-label","Note title");
    t.addEventListener("input",function(){n.title=t.value;n.ts=Date.now();sv(NK,notes);});
    var x=el("button","x","\u00d7");x.type="button";x.setAttribute("aria-label","Delete note");
    x.addEventListener("click",function(){
      var idx=notes.indexOf(n),snap=JSON.parse(JSON.stringify(n));
      notes=notes.filter(function(y){return y!==n;});sv(NK,notes);renderNotesList();
      toast("Note deleted",{actionLabel:"Undo",onAction:function(){
        notes.splice(Math.min(Math.max(idx,0),notes.length),0,snap);
        sv(NK,notes);renderNotesList();
      }});
    });
    top.appendChild(t);top.appendChild(x);
    var a=el("textarea");a.rows=5;a.placeholder="Write your note\u2026";a.value=n.body||"";a.setAttribute("aria-label","Note text");
    a.addEventListener("input",function(){n.body=a.value;n.ts=Date.now();sv(NK,notes);});
    c.appendChild(top);c.appendChild(a);c.appendChild(metaBlock(n,function(){sv(NK,notes);},renderNotesList));listEl.appendChild(c);
  });
}
function renderNotes(){
  var box=document.getElementById("notes-content");if(!box)return;head(box,"Notes","Quick personal notes synced automatically to your account.");
  var createNote=function(){noteQuery="";notes.unshift({id:rid(),title:"",body:"",ts:Date.now(),created:Date.now(),due:""});sv(NK,notes);renderNotes();var f=box.querySelector(".nc-top input");if(f)f.focus();};
  var row=el("div","addrow"),nb=el("button","add-btn-txt add-btn-pri","+ New note");nb.type="button";
  nb.addEventListener("click",createNote);
  var si=el("input","list-search");si.type="search";si.id="notes-search";si.placeholder="Search notes\u2026";si.value=noteQuery;si.setAttribute("aria-label","Search notes");
  si.addEventListener("input",function(){noteQuery=si.value;renderNotesList();});
  row.appendChild(nb);row.appendChild(si);row.appendChild(sortBtn("notes",renderNotesList));box.appendChild(row);
  var listEl=el("div");listEl.id="notes-list";box.appendChild(listEl);
  renderNotesList();
}
function renderProjectsList(){
  var listEl=document.getElementById("projects-list");if(!listEl)return;
  listEl.innerHTML="";
  if(!projects.length){
    var emp=el("div","empty-state");
    emp.appendChild(el("p","","No projects yet \u2014 group assignments or group-work milestones here."));
    var eb=el("button","empty-btn","Create a project");eb.type="button";eb.addEventListener("click",function(){var pi=document.getElementById("proj-new-in");if(pi)pi.focus();});
    emp.appendChild(eb);listEl.appendChild(emp);return;
  }
  var q=projQuery.trim().toLowerCase();
  var filtered=srtd(projects,"projects").filter(function(p){
    if(!q)return true;
    if(String(p.name||"").toLowerCase().indexOf(q)>=0)return true;
    return (p.tasks||[]).some(function(pt){return String(pt.text||"").toLowerCase().indexOf(q)>=0;});
  });
  if(!filtered.length){
    var nm=el("div","empty-state");
    nm.appendChild(el("p","","No projects match \u201c"+projQuery.trim()+"\u201d."));
    var clr=el("button","empty-btn","Clear search");clr.type="button";
    clr.addEventListener("click",function(){projQuery="";var si=document.getElementById("proj-search");if(si)si.value="";renderProjectsList();});
    nm.appendChild(clr);listEl.appendChild(nm);return;
  }
  filtered.forEach(function(p){
    p.tasks=p.tasks||[];
    var c=el("div","nc"),h=el("div","pj-h"),nm=el("span","nm",p.name);nm.contentEditable="true";nm.spellcheck=false;nm.setAttribute("aria-label","Project name");
    nm.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();nm.blur();}});
    nm.addEventListener("blur",function(){var v=nm.textContent.trim();if(!v){nm.textContent=p.name;return;}p.name=v;sv(PK,projects);});
    var nd=p.tasks.filter(function(t){return t.done;}).length;
    var x=el("button","x","\u00d7");x.type="button";x.setAttribute("aria-label","Delete project");
    x.addEventListener("click",function(){
      var idx=projects.indexOf(p),snap=JSON.parse(JSON.stringify(p));
      projects=projects.filter(function(y){return y!==p;});sv(PK,projects);renderProjectsList();renderReminders();
      toast("Project deleted",{actionLabel:"Undo",onAction:function(){
        projects.splice(Math.min(Math.max(idx,0),projects.length),0,snap);
        sv(PK,projects);renderProjectsList();renderReminders();
      }});
    });
    c.setAttribute("data-pid",p.id);h.appendChild(nm);h.appendChild(el("em","",nd+"/"+p.tasks.length));h.appendChild(x);c.appendChild(h);c.appendChild(metaBlock(p,function(){sv(PK,projects);},renderProjectsList));
    var bar=el("div","pbar"),fl=el("i");fl.style.width=(p.tasks.length?Math.round(nd/p.tasks.length*100):0)+"%";bar.appendChild(fl);c.appendChild(bar);
    p.tasks.forEach(function(t){
      var r=el("div","pj-t"+(t.done?" done":"")+(justDoneId===t.id?" just-done":"")),cb=el("input");cb.type="checkbox";cb.checked=!!t.done;cb.setAttribute("aria-label","Mark done");
      cb.addEventListener("change",function(){t.done=cb.checked;if(cb.checked)markJustDone(t.id);sv(PK,projects);renderProjectsList();});
      var d=el("button","x","\u00d7");d.type="button";d.setAttribute("aria-label","Delete task");
      d.addEventListener("click",function(){p.tasks=p.tasks.filter(function(y){return y!==t;});sv(PK,projects);renderProjectsList();});
      r.appendChild(cb);r.appendChild(el("span","",t.text));r.appendChild(d);c.appendChild(r);
    });
    var add=el("div","pj-add"),ti=el("input");ti.type="text";ti.placeholder="Add a task\u2026";ti.maxLength=120;ti.setAttribute("aria-label","New project task");ti.setAttribute("data-p",p.id);
    var tb=el("button","","+");tb.type="button";tb.setAttribute("aria-label","Add task");
    var addT=function(){var v=ti.value.trim();if(!v)return;p.tasks.push({id:rid(),text:v,done:false});sv(PK,projects);renderProjectsList();var n=listEl.querySelector('input[data-p="'+p.id+'"]');if(n)n.focus();};
    tb.addEventListener("click",addT);ti.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();addT();}});
    add.appendChild(ti);add.appendChild(tb);c.appendChild(add);listEl.appendChild(c);
  });
}
function renderProjects(){
  var box=document.getElementById("projects-content");if(!box)return;head(box,"Projects","Group related tasks and track deadlines across your devices.");
  var row=el("div","addrow"),pi=el("input");pi.type="text";pi.id="proj-new-in";pi.placeholder="New project name\u2026";pi.maxLength=80;pi.setAttribute("aria-label","New project");
  var pb=el("button","add-ico","+");pb.type="button";pb.setAttribute("aria-label","Add project");
  var addP=function(){var v=pi.value.trim();if(!v){pi.focus();return;}projQuery="";projects.push({id:rid(),name:v,tasks:[],created:Date.now(),ts:Date.now(),due:""});sv(PK,projects);renderProjects();};
  pb.addEventListener("click",addP);pi.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();addP();}});
  var si=el("input","list-search");si.type="search";si.id="proj-search";si.placeholder="Search projects\u2026";si.value=projQuery;si.setAttribute("aria-label","Search projects");
  si.addEventListener("input",function(){projQuery=si.value;renderProjectsList();});
  row.appendChild(pi);row.appendChild(pb);row.appendChild(si);row.appendChild(sortBtn("projects",renderProjectsList));box.appendChild(row);
  var listEl=el("div");listEl.id="projects-list";box.appendChild(listEl);
  renderProjectsList();
}
var LEGACY_KEYS=[KEY,EKEY,BKEY,BDKEY,BDQKEY,CKEY,NK,PK,TK,SK,PLK,CFKEY,RSK,RDK,GCKEY,GCQKEY,SGK,SGDK,RLK,FK];
function normEmail(e){return String(e||"").trim().toLowerCase();}
function validEmail(e){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);}
function hasLegacyData(){
  try{if(localStorage.getItem(MIGK))return false;}catch(e){return false;}
  return [KEY,EKEY,NK,PK,FK].some(function(k){
    try{var v=JSON.parse(localStorage.getItem(k)||"null");if(Array.isArray(v))return v.length>0;if(v&&typeof v==="object"&&Array.isArray(v.sessions))return v.sessions.length>0||!!v.cur;}catch(e){}
    return false;
  });
}
function readLegacySnapshot(uid){
  var rd=function(k,d){try{var v=JSON.parse(localStorage.getItem(k));return (v===null||v===undefined)?d:v;}catch(e){return d;}};
  var lTasks=(rd(KEY,[])||[]).map(function(t){
    var tid=TaskMatrixDB.ensureUuid(t.id,"task:"+uid);
    return {
      id:tid,text:String(t.text||""),q:qOf(t.q)?t.q:"imp-long",done:!!t.done,dn:t.dn||"",
      pts:t.pts,ts:t.ts||Date.now(),day:t.day||"",due:t.due||"",
      subs:(t.subs||[]).map(function(s){return {id:TaskMatrixDB.ensureUuid(s.id,"sub:"+tid),text:s.text,done:!!s.done,dn:s.dn||"",pts:s.pts};}),
      deferCount:t.deferCount||0
    };
  });
  var lSug=normSugList(rd(SGK,[])).map(function(sg){
    var sid=TaskMatrixDB.ensureUuid(sg.origId||sg.id,"task:"+uid);
    sg.id=sid;sg.origId=sid;
    sg.subs=(sg.subs||[]).map(function(s){return {id:TaskMatrixDB.ensureUuid(s.id,"sub:"+sid),text:s.text,done:!!s.done,dn:s.dn||"",pts:s.pts};});
    return sg;
  });
  var lProj=(rd(PK,[])||[]).map(function(p){
    var pid=TaskMatrixDB.ensureUuid(p.id,"proj:"+uid);
    return {
      id:pid,name:p.name||"Untitled project",due:p.due||"",ts:p.ts||Date.now(),created:p.created||Date.now(),
      tasks:(p.tasks||[]).map(function(pt){return {id:TaskMatrixDB.ensureUuid(pt.id,"ptask:"+pid),text:pt.text,done:!!pt.done};})
    };
  });
  var lNotes=(rd(NK,[])||[]).map(function(n){
    return {id:TaskMatrixDB.ensureUuid(n.id,"note:"+uid),title:n.title||"",body:n.body||"",due:n.due||"",ts:n.ts||Date.now(),created:n.created||Date.now()};
  });
  var lEvents=(rd(EKEY,[])||[]).map(function(ev){
    var nev=normEv(ev);nev.id=TaskMatrixDB.ensureUuid(ev.id,"ev:"+uid);return nev;
  });
  var lFocus=rd(FK,{});
  var lSess=Array.isArray(lFocus.sessions)?lFocus.sessions.map(function(s){
    return Object.assign({},s,{id:TaskMatrixDB.ensureUuid(s.id,"focus:"+uid),tid:s.tid?TaskMatrixDB.ensureUuid(s.tid,"task:"+uid):""});
  }):[];
  var cs=rd(CKEY,null);
  return {
    tasks:lTasks,suggestions:lSug,projects:lProj,notes:lNotes,events:lEvents,
    bank:normBank(rd(BKEY,null)),bankDays:normDays(rd(BDKEY,null)),bankDayQ:normDayQ(rd(BDQKEY,null)),
    focusSessions:lSess,sugDismissed:rd(SGDK,{}),rdone:rd(RDK,{}),
    settings:{
      theme:rd(TK,"auto"),palette:rd(PLK,"classic"),clockFmt:rd(CFKEY,"12"),
      sec:rd(SK,"dashboard"),chart:(cs&&cs.type)?cs:{type:"bar",range:7},
      rset:normRset(rd(RSK,null)),gcalCfg:normGcal(rd(GCKEY,null)),
      focusCur:lFocus.cur||null,lastRolloverDay:rd(RLK,""),bank:normBank(rd(BKEY,null))
    }
  };
}
function resetUserState(){
  gcalStopRetry();
  tasks=[];events=[];bank=normBank(null);bankDays={};bankDayQ={};lastScore=null;lastScoreDay=null;expanded={};
  openQ=null;openD=null;pushed=false;pushedD=false;draft=null;draftFor=null;
  chRange=7;chType="bar";chSel=null;chBin=null;
  notes=[];projects=[];sec="dashboard";psigs={};srt={notes:"new",projects:"new"};
  rset={lead:1,evLead:30,notif:false};rdone={};notified={};pwOpen=false;clockFmt="12";
  suggestions=[];sugDismissed={};lastRolloverDay="";sugFilter="all";sugEditing={};sugExpanded={};boxSugOpen={};
  gcalCfg={autoSync:true,reminderMin:15,lastSync:0,wasConnected:false,connectedEmail:""};
  gcalQueue=[];taskGcalIds={};gcalTaskSigs={};gcalToken="";gcalExp=0;gcalLoading=false;gcalBusy=false;gcalNeedsReauth=false;gcalFlushing=false;
  fd={};fS=[];fC=null;fUI={sel:"",nt:"",nq:"",len:25,cust:"",rev:false,auto:"",r:{q:0,p:50,d:-1,n:"",done:false}};
  coachCfg=window.TaskMatrixCoach?TaskMatrixCoach.defaultCfg():null;
  notebooks=[];notebooksCloudAvailable=false;
}
function captureSupabaseGoogleToken(session,user){
  if(!session||!session.provider_token)return false;
  var email=(user&&user.email)||(session.user&&session.user.email)||"";
  pendingGoogleOAuthToken={token:session.provider_token,email:email};
  if(currentUser&&(!email||normEmail(currentUser.email)===normEmail(email))){
    if(applyPendingGoogleToken()){
      sv(GCKEY,gcalCfg);
      updateSyncIndicator();
      gcalSyncAll(true);
    }
  }
  return true;
}
function applyPendingGoogleToken(){
  if(!pendingGoogleOAuthToken||!currentUser)return false;
  var tok=pendingGoogleOAuthToken;
  if(tok.email&&normEmail(tok.email)!==normEmail(currentUser.email))return false;
  gcalToken=tok.token;
  gcalExp=Date.now()+3300000;
  gcalNeedsReauth=false;
  gcalCfg.wasConnected=true;
  if(tok.email&&!gcalCfg.connectedEmail)gcalCfg.connectedEmail=tok.email;
  pendingGoogleOAuthToken=null;
  gcalSaveSessionToken();
  return true;
}
function cacheStateToLocal(){
  if(!currentUser)return;
  writeLocalCacheOnly();
  try{localStorage.setItem(storeKey(CKEY),JSON.stringify({type:chType,range:chRange}));}catch(e){}
  try{localStorage.setItem(storeKey(NK),JSON.stringify(notes));}catch(e){}
  try{localStorage.setItem(storeKey(PK),JSON.stringify(projects));}catch(e){}
  try{localStorage.setItem(storeKey(TK),JSON.stringify(theme));}catch(e){}
  try{localStorage.setItem(storeKey(PLK),JSON.stringify(palette));}catch(e){}
  try{localStorage.setItem(storeKey(CFKEY),JSON.stringify(clockFmt));}catch(e){}
  try{localStorage.setItem(storeKey(SK),JSON.stringify(sec));}catch(e){}
  try{localStorage.setItem(storeKey(RSK),JSON.stringify(rset));}catch(e){}
  try{localStorage.setItem(storeKey(RDK),JSON.stringify(rdone));}catch(e){}
  try{localStorage.setItem(storeKey(GCKEY),JSON.stringify(gcalCfg));}catch(e){}
  try{localStorage.setItem(storeKey(GCQKEY),JSON.stringify(gcalQueue));}catch(e){}
  try{localStorage.setItem(storeKey(FK),JSON.stringify({sessions:fS,cur:fC}));}catch(e){}
  try{localStorage.setItem(storeKey(SGK),JSON.stringify(suggestions));}catch(e){}
  try{localStorage.setItem(storeKey(SGDK),JSON.stringify(sugDismissed));}catch(e){}
  try{localStorage.setItem(storeKey(RLK),JSON.stringify(lastRolloverDay));}catch(e){}
  try{if(coachCfg)localStorage.setItem(storeKey(COK),JSON.stringify(coachCfg));}catch(e){}
  try{localStorage.setItem(storeKey(NBK),JSON.stringify(notebooks));}catch(e){}
}
function loadLocalCacheData(){
  resetUserState();
  try{var s=localStorage.getItem(storeKey(KEY));if(s)tasks=JSON.parse(s)||[];}catch(e){tasks=[];}
  if(!Array.isArray(tasks))tasks=[];
  try{var se=localStorage.getItem(storeKey(EKEY));if(se)events=(JSON.parse(se)||[]).map(normEv);}catch(e){events=[];}
  if(!Array.isArray(events))events=[];
  try{var sb=localStorage.getItem(storeKey(BKEY));bank=normBank(sb?JSON.parse(sb):null);}catch(e){bank=normBank(null);}
  try{var sbd=localStorage.getItem(storeKey(BDKEY));bankDays=normDays(sbd?JSON.parse(sbd):null);}catch(e){bankDays={};}
  try{var sbdq=localStorage.getItem(storeKey(BDQKEY));bankDayQ=normDayQ(sbdq?JSON.parse(sbdq):null);}catch(e){bankDayQ={};}
  try{var cs=JSON.parse(localStorage.getItem(storeKey(CKEY))||"null");if(cs){if(["bar","line","hist"].indexOf(cs.type)>=0)chType=cs.type;if([7,14,30].indexOf(cs.range)>=0)chRange=cs.range;}}catch(e){}
  notes=ld(NK,[]);projects=ld(PK,[]);
  if(!Array.isArray(notes))notes=[];if(!Array.isArray(projects))projects=[];
  var ch=false,now=Date.now();
  [notes,projects].forEach(function(L){L.forEach(function(x){if(x&&!x.created){var g=+String(x.id).slice(0,13);x.created=(g>9e11&&g<=now)?g:(x.ts&&x.ts<=now?x.ts:now);ch=true;}});});
  if(ch){sv(NK,notes);sv(PK,projects);}
  touchP();
  var ut=ld(TK,null),up=ld(PLK,null);
  if(ut){theme=ut;}else{try{theme=JSON.parse(localStorage.getItem(TK))||"auto";}catch(e){theme="auto";}}
  if(up){palette=up;}else{try{palette=JSON.parse(localStorage.getItem(PLK))||"classic";}catch(e){palette="classic";}}
  applyTheme();
  clockFmt=ld(CFKEY,"12")==="24"?"24":"12";
  sec=ld(SK,"dashboard");if(SECS.indexOf(sec)<0)sec="dashboard";
  if(fromHash())sec="dashboard";else if(dayFromHash())sec="calendar";
  rset=normRset(ld(RSK,null));
  rdone=safePlainMap(ld(RDK,{}));
  gcalCfg=normGcal(ld(GCKEY,null));
  gcalQueue=normGcalQueue(ld(GCQKEY,[]));
  taskGcalIds=safePlainMap(ld(TGK,{}));
  gcalLoadSessionToken();
  applyPendingGoogleToken();
  gcalSeedTaskSigs();
  fd=ld(FK,{});if(!Array.isArray(fd.sessions))fd.sessions=[];
  fS=fd.sessions;fC=(fd.cur&&typeof fd.cur==="object")?fd.cur:null;
  suggestions=normSugList(ld(SGK,[]));
  sugDismissed=safePlainMap(ld(SGDK,{}));
  lastRolloverDay=typeof ld(RLK,"")==="string"?ld(RLK,""):"";
  coachCfg=window.TaskMatrixCoach?TaskMatrixCoach.normCfg(ld(COK,null)):ld(COK,null);
  var lnb=ld(NBK,[]);notebooks=Array.isArray(lnb)?lnb:[];notebooksCloudAvailable=false;
  rolloverIncompleteTasks();
}
function applyCloudBundle(data){
  cloudHydrating=true;
  resetUserState();
  var st=data.settings||{};
  tasks=Array.isArray(data.tasks)?data.tasks:[];
  suggestions=normSugList(data.suggestions||[]);
  events=(Array.isArray(data.events)?data.events:[]).map(normEv);
  bank=normBank(data.bank||st.bank||null);
  bankDays=normDays(data.bankDays||{});
  bankDayQ=normDayQ(data.bankDayQ||{});
  notes=Array.isArray(data.notes)?data.notes:[];
  projects=Array.isArray(data.projects)?data.projects:[];
  touchP();
  theme=(["auto","light","dark"].indexOf(st.theme)>=0)?st.theme:"auto";
  palette=(st.palette&&PAL[st.palette])?st.palette:"classic";
  applyTheme();
  clockFmt=st.clockFmt==="24"?"24":"12";
  sec=SECS.indexOf(st.sec)>=0?st.sec:"dashboard";
  if(fromHash())sec="dashboard";else if(dayFromHash())sec="calendar";
  if(st.chart){
    if(["bar","line","hist"].indexOf(st.chart.type)>=0)chType=st.chart.type;
    if([7,14,30].indexOf(st.chart.range)>=0)chRange=st.chart.range;
  }
  rset=normRset(st.rset||null);
  rdone=safePlainMap(data.rdone);
  gcalCfg=normGcal(st.gcalCfg||null);
  gcalQueue=normGcalQueue(data.gcalQueue||[]);
  taskGcalIds=safePlainMap(st.taskGcalIds);
  gcalLoadSessionToken();
  var gotOAuthTok=applyPendingGoogleToken();
  gcalSeedTaskSigs();
  fS=Array.isArray(data.focusSessions)?data.focusSessions:[];
  fC=(st.focusCur&&typeof st.focusCur==="object")?st.focusCur:null;
  fd={sessions:fS,cur:fC};
  sugDismissed=safePlainMap(data.sugDismissed);
  lastRolloverDay=typeof st.lastRolloverDay==="string"?st.lastRolloverDay:"";
  var rawCoach=st.coachCfg||ld(COK,null);
  coachCfg=window.TaskMatrixCoach?TaskMatrixCoach.normCfg(rawCoach):rawCoach;
  notebooksCloudAvailable=!!data.notebooksCloudAvailable;
  if(notebooksCloudAvailable&&Array.isArray(data.notebooks)){
    notebooks=data.notebooks;
  }else{
    var locNb=ld(NBK,[]);
    notebooks=Array.isArray(locNb)?locNb:[];
  }
  cloudHydrating=false;
  cacheStateToLocal();
  if(gotOAuthTok&&window.TaskMatrixDB&&TaskMatrixDB.isConfigured())TaskMatrixDB.syncSettings(currentUser.id,currentSettingsPayload());
  rolloverIncompleteTasks();
}
function changePassword(newPw,confPw){
  if(!currentUser||!window.TaskMatrixDB)return Promise.resolve({ok:false,error:"Not signed in."});
  if(newPw.length<6)return Promise.resolve({ok:false,error:"New password must be at least 6 characters."});
  if(newPw!==confPw)return Promise.resolve({ok:false,error:"New passwords do not match."});
  return TaskMatrixDB.updatePassword({newPassword:newPw}).then(function(){
    return {ok:true};
  }).catch(function(err){
    return {ok:false,error:uiErr(err,"Could not update password.")};
  });
}
var authMode="signin",humanChallenge=null,pendingOtp=null,otpTickId=null,pendingImportLegacy=false,enteringApp=false;
function randInt(min,max){
  if(window.crypto&&crypto.getRandomValues){var u=new Uint32Array(1);crypto.getRandomValues(u);return min+(u[0]%(max-min+1));}
  return min+Math.floor(Math.random()*(max-min+1));
}
function newHumanChallenge(){
  var a=randInt(2,14),b=randInt(1,12),add=randInt(0,1)===1;
  if(!add&&b>a){var tmp=a;a=b;b=tmp;}
  humanChallenge={label:a+(add?" + ":" \u2212 ")+b+" = ?",answer:add?a+b:a-b,shownAt:Date.now()};
  var svg=document.getElementById("human-svg");
  if(svg){
    svg.innerHTML="";
    for(var i=0;i<4;i++){
      svg.appendChild(svgEl("line",{x1:randInt(0,30),y1:randInt(2,40),x2:randInt(95,130),y2:randInt(2,40)},{stroke:"var(--line)",strokeWidth:1.5}));
    }
    var tx=svgEl("text",{x:65,y:27,"text-anchor":"middle"},{fill:"var(--text)",fontSize:"17px",fontWeight:"700",fontFamily:"monospace",letterSpacing:"1px"});
    tx.textContent=humanChallenge.label;
    svg.appendChild(tx);
  }
  var ans=document.getElementById("human-ans");if(ans)ans.value="";
  var chk=document.getElementById("human-chk");if(chk)chk.checked=false;
}
function verifyHumanCheck(){
  var hp=document.getElementById("auth-hp");
  if(hp&&hp.value){return {ok:false,error:"Automated submission rejected."};}
  if(!humanChallenge){newHumanChallenge();return {ok:false,error:"Please complete the human verification challenge."};}
  var chk=document.getElementById("human-chk");
  if(!chk||!chk.checked){return {ok:false,error:"Please confirm you are a genuine user, not a bot."};}
  var raw=document.getElementById("human-ans").value.trim();
  if(!/^-?\d+$/.test(raw)||parseInt(raw,10)!==humanChallenge.answer){
    newHumanChallenge();
    return {ok:false,error:"Human verification answer was incorrect. Please try the new challenge."};
  }
  return {ok:true};
}
function stopOtpTimer(){if(otpTickId){clearInterval(otpTickId);otpTickId=null;}}
function updateOtpUi(){
  if(!pendingOtp)return;
  var now=Date.now();
  var tm=document.getElementById("otp-timer");
  if(tm)tm.textContent="Waiting for verification";
  var rs=document.getElementById("otp-resend");
  if(rs){
    var rWait=Math.max(0,Math.ceil((pendingOtp.resendAt-now)/1000));
    rs.disabled=rWait>0;
    rs.textContent=rWait>0?"Resend in "+rWait+"s":"Resend email";
  }
}
function hideAllAuthForms(){
  ["auth-form","auth-oauth","otp-form","reset-form","newpw-form"].forEach(function(id){var n=document.getElementById(id);if(n)n.hidden=true;});
}
function startVerificationFlow(opts){
  stopOtpTimer();
  pendingOtp={email:opts.email,resendAt:Date.now()+30000};
  document.getElementById("auth-tabs").hidden=true;
  hideAllAuthForms();
  document.getElementById("otp-form").hidden=false;
  document.getElementById("otp-sub").textContent="We sent a verification email to "+opts.email+". Click the confirmation link in your inbox or enter the 6-digit code below.";
  var demo=document.getElementById("otp-demo");
  demo.innerHTML="";
  demo.appendChild(document.createTextNode("Check your inbox (and spam folder) for "+opts.email+". After confirming via link, return here and sign in."));
  document.getElementById("otp-code").value="";
  var oerr=document.getElementById("otp-err");oerr.hidden=true;oerr.textContent="";
  updateOtpUi();
  otpTickId=setInterval(updateOtpUi,1000);
}
function exitOtpFlow(){
  stopOtpTimer();pendingOtp=null;
  ["otp-form","reset-form","newpw-form"].forEach(function(id){var n=document.getElementById(id);if(n)n.hidden=true;});
  document.getElementById("auth-tabs").hidden=false;
  document.getElementById("auth-form").hidden=false;
  var oa=document.getElementById("auth-oauth");if(oa)oa.hidden=false;
  newHumanChallenge();
}
function showResetForm(){
  stopOtpTimer();pendingOtp=null;
  document.getElementById("auth-tabs").hidden=true;
  hideAllAuthForms();
  var rf=document.getElementById("reset-form");if(rf)rf.hidden=false;
  var re=document.getElementById("reset-email");if(re){re.value=normEmail(document.getElementById("auth-email").value);re.focus();}
  var ri=document.getElementById("reset-info");if(ri)ri.hidden=true;
  var rerr=document.getElementById("reset-err");if(rerr)rerr.hidden=true;
}
function showRecoveryNewPwForm(){
  stopOtpTimer();pendingOtp=null;
  document.getElementById("auth-screen").hidden=false;
  document.getElementById("app").hidden=true;
  document.getElementById("auth-tabs").hidden=true;
  hideAllAuthForms();
  var nf=document.getElementById("newpw-form");if(nf)nf.hidden=false;
  var ni=document.getElementById("newpw-info");if(ni)ni.hidden=true;
  var ne=document.getElementById("newpw-err");if(ne)ne.hidden=true;
  var np=document.getElementById("newpw-pass");if(np){np.value="";np.focus();}
  var nc=document.getElementById("newpw-confirm");if(nc)nc.value="";
}
function setAuthMode(mode){
  stopOtpTimer();pendingOtp=null;
  hideAllAuthForms();
  document.getElementById("auth-tabs").hidden=false;
  document.getElementById("auth-form").hidden=false;
  var oa=document.getElementById("auth-oauth");if(oa)oa.hidden=false;
  authMode=mode==="signup"?"signup":"signin";
  var si=authMode==="signin";
  document.getElementById("tab-signin").classList.toggle("on",si);
  document.getElementById("tab-signin").setAttribute("aria-selected",si?"true":"false");
  document.getElementById("tab-signup").classList.toggle("on",!si);
  document.getElementById("tab-signup").setAttribute("aria-selected",!si?"true":"false");
  document.getElementById("auth-name-wrap").hidden=si;
  document.getElementById("auth-confirm-wrap").hidden=si;
  var fg=document.getElementById("auth-forgot");if(fg)fg.hidden=!si;
  document.getElementById("auth-imp-wrap").hidden=si||!hasLegacyData();
  document.getElementById("auth-pass").autocomplete=si?"current-password":"new-password";
  document.getElementById("auth-pass").placeholder=si?"Enter your password":"At least 6 characters";
  document.getElementById("auth-submit").textContent=si?"Sign in":"Create account";
  var err=document.getElementById("auth-err");err.hidden=true;err.textContent="";
  var info=document.getElementById("auth-info");if(info){info.hidden=true;info.textContent="";}
  syncSlidingPill(document.getElementById("auth-tabs"),".on","equal");
  newHumanChallenge();
}
function showAuthErr(msg){var err=document.getElementById("auth-err");err.textContent=msg;err.hidden=false;}
function showAuthInfo(msg){var info=document.getElementById("auth-info");if(info){info.textContent=msg;info.hidden=false;}}
function showOtpErr(msg){var err=document.getElementById("otp-err");err.textContent=msg;err.hidden=false;}
function showAppShell(user){
  var dn=user.name||user.email.split("@")[0];
  document.getElementById("user-av").textContent=dn.charAt(0).toUpperCase();
  document.getElementById("user-name").textContent=dn;
  document.getElementById("user-email").textContent=user.email;
  document.getElementById("side-foot").hidden=false;
  document.getElementById("auth-screen").hidden=true;
  document.getElementById("app").hidden=false;
  openQ=fromHash();setDayFromHash();
  renderClock();
  showSec();renderReminders();render();
  if(window.TaskMatrixHabits)TaskMatrixHabits.init({
    user:user,
    onToast:toast,
    onHabitComplete:function(info){
      if(window.TaskMatrixCoach)TaskMatrixCoach.celebrateHabitComplete(info);
    },
    onPushToQ2:function(habit){
      tasks.push({id:rid(),text:habit.title,q:"imp-short",done:false,ts:Date.now(),day:todayKey(),due:todayKey(),subs:[]});
      save();render();toast("Added to Schedule it");
    }
  });
  if(window.TaskMatrixCoach)TaskMatrixCoach.init({
    getContext:buildCoachContext,
    getCfg:function(){return coachCfg;},
    saveCfg:function(next){coachCfg=next;sv(COK,coachCfg);},
    sendRequest:sendCopilotOrCoachRequest,
    onOperations:executeCoachOperations,
    onNavigate:navigateFromCoach,
    onStartFocus:startFocusFromCoach,
    onPrioritize:function(){runCopilot("Review my incomplete tasks and recommend which 2 tasks I should prioritize today.");},
    onToast:toast
  });
  if(window.TaskMatrixNotebook){
    TaskMatrixNotebook.init({
      getNotebooks:function(){return notebooks;},
      saveNotebooks:function(list){notebooks=list;sv(NBK,notebooks);},
      getWorkspace:function(){return {tasks:tasks,notes:notes,projects:projects};},
      sendRequest:sendNotebookRequest,
      cloudAvailable:notebooksCloudAvailable,
      rid:rid,
      onToast:toast,
      onAddTask:function(text,qid,due){
        var tk=todayKey(),t={id:rid(),text:String(text||"").trim().slice(0,120),q:qOf(qid)?qid:"imp-short",done:false,ts:Date.now(),day:(due&&due>tk)?due:tk,subs:[],due:due||""};
        if(!t.text)return;
        tasks.push(t);save();render();
        toast("Added to "+(qOf(t.q)||Q[0]).t);
      },
      onAddEvent:function(title,date){
        if(!title||!date)return;
        var ev=normEv({id:rid(),text:String(title).trim().slice(0,120),date:date,type:"event",ts:Date.now(),syncState:"local"});
        events.push(ev);
        if(typeof gcalEnqueueUpsert==="function"&&gcalShouldQueue())gcalEnqueueUpsert(ev);
        save();render();toast("Added event on "+fmtDay(date));
      },
      onOpenTask:function(taskId){
        var t=tasks.filter(function(x){return x&&x.id===taskId;})[0];
        if(t){sec="dashboard";sv(SK,sec);showSec();openBox(t.q);}
        else toast("That linked task is no longer on the board.");
      }
    });
    if(sec==="notebook")TaskMatrixNotebook.render();
  }
  updateSyncIndicator();
  gcalOnAppOpen();
}
function enterApp(user,opts){
  if(!user||!user.id||enteringApp)return Promise.resolve();
  enteringApp=true;
  stopOtpTimer();pendingOtp=null;
  currentUser=user;
  var dbReady=!!(window.TaskMatrixDB&&TaskMatrixDB.isConfigured());
  if(!dbReady){
    loadLocalCacheData();
    showAppShell(user);
    enteringApp=false;
    return Promise.resolve();
  }
  var shouldImport=!!((opts&&opts.importLegacy)||pendingImportLegacy)&&hasLegacyData();
  pendingImportLegacy=false;
  var prep=Promise.resolve();
  if(shouldImport){
    prep=TaskMatrixDB.importLegacySnapshot(user.id,readLegacySnapshot(user.id)).then(function(){
      try{localStorage.setItem(MIGK,"1");}catch(e){}
    }).catch(function(){});
  }
  return prep.then(function(){
    return TaskMatrixDB.loadAllUserData(user).then(function(bundle){
      applyCloudBundle(bundle);
      showAppShell(user);
      return TaskMatrixDB.flushOutbox(user.id);
    }).catch(function(err){
      loadLocalCacheData();
      showAppShell(user);
      toast("Offline mode: showing cached data");
      if(err&&err.message)updateSyncIndicator();
    });
  }).finally(function(){
    enteringApp=false;
  });
}
function resetUiToSignedOut(notice){
  var prevUid=currentUser?currentUser.id:"";
  stopOtpTimer();pendingOtp=null;
  gcalClearToken(prevUid);
  currentUser=null;setMenu(false);
  if(window.TaskMatrixHabits)TaskMatrixHabits.reset();
  if(window.TaskMatrixCoach)TaskMatrixCoach.reset();
  if(window.TaskMatrixNotebook)TaskMatrixNotebook.reset();
  if(typeof resetCopilotUi==="function")resetCopilotUi();
  try{if(location.hash)history.replaceState(null,"",location.pathname+location.search);}catch(e){}
  resetUserState();
  noteQuery="";projQuery="";document.title=DEFAULT_TITLE;
  ["rem","dash-sug","g","cnt","score","prog","chart","cal","myday","suggestions","focus","settings-content","notes-content","notebook-content","projects-content","full","day"].forEach(function(id){var n=document.getElementById(id);if(n)n.innerHTML="";});
  updateSugNavBadge();
  document.getElementById("full").hidden=true;document.getElementById("day").hidden=true;
  document.body.style.overflow="";
  document.getElementById("side-foot").hidden=true;
  document.getElementById("app").hidden=true;
  document.getElementById("auth-screen").hidden=false;
  try{theme=JSON.parse(localStorage.getItem(TK))||"auto";}catch(e){theme="auto";}
  try{palette=JSON.parse(localStorage.getItem(PLK))||"classic";}catch(e){palette="classic";}
  applyTheme();
  document.getElementById("auth-pass").value="";
  document.getElementById("auth-confirm").value="";
  setAuthMode("signin");
  if(notice)showAuthErr(notice);
  document.getElementById("auth-email").focus();
}
function logoutUser(){
  if(window.TaskMatrixDB&&TaskMatrixDB.flushNotes){try{TaskMatrixDB.flushNotes();}catch(e){}}
  var prevUid=currentUser?currentUser.id:"";
  gcalClearToken(prevUid);
  resetUiToSignedOut("");
  toast("Signed out");
  if(window.TaskMatrixDB&&TaskMatrixDB.isConfigured()){
    TaskMatrixDB.signOut().catch(function(){});
  }
}
document.getElementById("tab-signin").addEventListener("click",function(){setAuthMode("signin");});
document.getElementById("tab-signup").addEventListener("click",function(){setAuthMode("signup");});
var ago=document.getElementById("auth-google");
if(ago)ago.addEventListener("click",function(){
  var err=document.getElementById("auth-err");if(err){err.hidden=true;err.textContent="";}
  if(!window.TaskMatrixDB||!TaskMatrixDB.isConfigured()){
    showAuthErr("Supabase credentials are missing. Configure SUPABASE_URL and SUPABASE_ANON_KEY in config.js.");
    return;
  }
  var rememberEl=document.getElementById("auth-remember");
  ago.disabled=true;
  TaskMatrixDB.signInWithGoogle({remember:rememberEl?rememberEl.checked:true}).catch(function(ex){
    ago.disabled=false;
    showAuthErr(uiErr(ex,"Could not start Google sign-in."));
  });
});
var afg=document.getElementById("auth-forgot");if(afg)afg.addEventListener("click",showResetForm);
var rbk=document.getElementById("reset-back");if(rbk)rbk.addEventListener("click",function(){setAuthMode("signin");});
document.getElementById("human-ref").addEventListener("click",function(){newHumanChallenge();document.getElementById("human-ans").focus();});
document.getElementById("auth-pw-tog").addEventListener("click",function(){
  var p=document.getElementById("auth-pass"),b=document.getElementById("auth-pw-tog"),sh=p.type==="password";
  p.type=sh?"text":"password";b.textContent=sh?"Hide":"Show";b.setAttribute("aria-pressed",sh?"true":"false");
});
document.getElementById("logout-btn").addEventListener("click",logoutUser);
document.getElementById("otp-back").addEventListener("click",exitOtpFlow);
document.getElementById("otp-resend").addEventListener("click",function(){
  if(!pendingOtp||Date.now()<pendingOtp.resendAt||!window.TaskMatrixDB)return;
  pendingOtp.resendAt=Date.now()+30000;
  updateOtpUi();
  TaskMatrixDB.resendVerification({email:pendingOtp.email}).then(function(){
    toast("Verification email resent");
  }).catch(function(err){
    showOtpErr(uiErr(err,"Could not resend verification email."));
  });
});
document.getElementById("otp-form").addEventListener("submit",function(e){
  e.preventDefault();
  if(!pendingOtp||!window.TaskMatrixDB)return;
  var oerr=document.getElementById("otp-err");oerr.hidden=true;oerr.textContent="";
  var entered=document.getElementById("otp-code").value.replace(/\s+/g,"");
  if(!/^\d{6}$/.test(entered)){showOtpErr("Enter the 6-digit verification code from your email, or click the confirmation link in your inbox.");return;}
  var btn=document.getElementById("otp-submit");btn.disabled=true;
  TaskMatrixDB.verifyEmailOtp({email:pendingOtp.email,token:entered,type:"signup"}).then(function(res){
    btn.disabled=false;
    if(res&&res.user){
      document.getElementById("auth-pass").value="";
      document.getElementById("auth-confirm").value="";
      enterApp(res.user,{importLegacy:pendingImportLegacy});
      toast("Email verified & signed in");
    }else{
      exitOtpFlow();
      showAuthInfo("Email verified! You can now sign in.");
    }
  }).catch(function(err){
    btn.disabled=false;
    showOtpErr(uiErr(err,"Invalid or expired verification code."));
  });
});
var rfm=document.getElementById("reset-form");
if(rfm)rfm.addEventListener("submit",function(e){
  e.preventDefault();
  var rerr=document.getElementById("reset-err"),rinfo=document.getElementById("reset-info");
  rerr.hidden=true;rinfo.hidden=true;
  var email=normEmail(document.getElementById("reset-email").value);
  if(!validEmail(email)){rerr.textContent="Please enter a valid email ID.";rerr.hidden=false;return;}
  if(!window.TaskMatrixDB||!TaskMatrixDB.isConfigured()){rerr.textContent="Supabase is not configured.";rerr.hidden=false;return;}
  var btn=document.getElementById("reset-submit");btn.disabled=true;
  TaskMatrixDB.resetPassword({email:email}).then(function(){
    btn.disabled=false;
    rinfo.textContent="If an account exists for "+email+", a password reset link has been sent to your inbox.";
    rinfo.hidden=false;
  }).catch(function(err){
    btn.disabled=false;
    rerr.textContent=uiErr(err,"Could not send reset email.");
    rerr.hidden=false;
  });
});
var npfm=document.getElementById("newpw-form");
if(npfm)npfm.addEventListener("submit",function(e){
  e.preventDefault();
  var err=document.getElementById("newpw-err"),info=document.getElementById("newpw-info");
  err.hidden=true;info.hidden=true;
  var np=document.getElementById("newpw-pass").value,cf=document.getElementById("newpw-confirm").value;
  if(np.length<6){err.textContent="Password must be at least 6 characters.";err.hidden=false;return;}
  if(np!==cf){err.textContent="Passwords do not match.";err.hidden=false;return;}
  var btn=document.getElementById("newpw-submit");btn.disabled=true;
  TaskMatrixDB.updatePassword({newPassword:np}).then(function(res){
    btn.disabled=false;
    toast("Password updated");
    if(res&&res.user){enterApp(res.user);}else{setAuthMode("signin");showAuthInfo("Password updated. Sign in with your new password.");}
  }).catch(function(ex){
    btn.disabled=false;
    err.textContent=uiErr(ex,"Could not update password.");
    err.hidden=false;
  });
});
document.getElementById("auth-form").addEventListener("submit",function(e){
  e.preventDefault();
  var err=document.getElementById("auth-err");err.hidden=true;err.textContent="";
  var info=document.getElementById("auth-info");if(info){info.hidden=true;info.textContent="";}
  if(!window.TaskMatrixDB||!TaskMatrixDB.isConfigured()){
    showAuthErr("Supabase credentials are missing. Configure SUPABASE_URL and SUPABASE_ANON_KEY in config.js.");
    return;
  }
  var email=normEmail(document.getElementById("auth-email").value);
  var pw=document.getElementById("auth-pass").value;
  var remember=document.getElementById("auth-remember").checked;
  if(!validEmail(email)){showAuthErr("Please enter a valid email ID.");document.getElementById("auth-email").focus();return;}
  if(!pw){showAuthErr("Please enter your password.");document.getElementById("auth-pass").focus();return;}
  var hc=verifyHumanCheck();
  if(!hc.ok){showAuthErr(hc.error);return;}
  var btn=document.getElementById("auth-submit");btn.disabled=true;
  if(authMode==="signin"){
    TaskMatrixDB.signIn({email:email,password:pw,remember:remember}).then(function(res){
      btn.disabled=false;
      document.getElementById("auth-pass").value="";
      enterApp(res.user);
      toast("Signed in as "+(res.user.name||res.user.email));
    }).catch(function(ex){
      btn.disabled=false;
      newHumanChallenge();
      var rawMsg=String((ex&&ex.message)||"");
      if(rawMsg.toLowerCase().indexOf("email not confirmed")>=0){
        startVerificationFlow({email:email});
              return;
      }
      showAuthErr(uiErr(ex,"Could not sign in. Check your email and password."));
    });
    return;
  }
  var conf=document.getElementById("auth-confirm").value;
  var name=document.getElementById("auth-name").value.trim();
  if(pw.length<6){btn.disabled=false;showAuthErr("Password must be at least 6 characters.");document.getElementById("auth-pass").focus();return;}
  if(pw!==conf){btn.disabled=false;showAuthErr("Passwords do not match.");document.getElementById("auth-confirm").focus();return;}
  var imp=document.getElementById("auth-import").checked;
  pendingImportLegacy=imp;
  TaskMatrixDB.signUp({email:email,password:pw,fullName:name||email.split("@")[0],remember:remember}).then(function(res){
    btn.disabled=false;
    document.getElementById("auth-pass").value="";
    document.getElementById("auth-confirm").value="";
    if(res.session&&res.user){
      enterApp(res.user,{importLegacy:imp});
      toast("Account created & signed in");
            return;
    }
    startVerificationFlow({email:email});
    toast("Verification email sent");
  }).catch(function(ex){
    btn.disabled=false;
    newHumanChallenge();
    showAuthErr(uiErr(ex,"Could not create account. Please try again."));
  });
});
document.getElementById("clr").addEventListener("click",function(){
  if(!currentUser)return;
  var rem=tasks.filter(function(t){return t.done;});if(!rem.length)return;
  var remSnap=JSON.parse(JSON.stringify(rem)),scSnap=cloneScoreState();
  bankDone(rem);tasks=tasks.filter(function(t){return !t.done;});save();render();
  toast("Cleared "+remSnap.length+" completed",{actionLabel:"Undo",onAction:function(){
    restoreScoreState(scSnap);
    remSnap.forEach(function(rt){if(!tasks.some(function(t){return t.id===rt.id;}))tasks.push(rt);});
    lastScore=totalScore();saveLocal();render();
  }});
});
var copilotBusy=false;
function setCopilotLoading(loading){
  copilotBusy=!!loading;
  var inp=document.getElementById("copilot-in"),go=document.getElementById("copilot-go"),rev=document.getElementById("copilot-review-btn"),mic=document.getElementById("copilot-mic-btn"),sp=document.getElementById("copilot-spin"),lbl=document.getElementById("copilot-go-lbl");
  if(inp)inp.disabled=copilotBusy;
  if(go)go.disabled=copilotBusy;
  if(rev)rev.disabled=copilotBusy;
  if(mic)mic.disabled=copilotBusy;
  if(sp)sp.hidden=!copilotBusy;
  if(lbl)lbl.textContent=copilotBusy?"Thinking\u2026":"Ask Copilot";
  if(copilotBusy){
    showCopilotBanner({kind:"loading",tag:"Copilot",reply:"Analyzing your request\u2026"});
  }
}
function clearCopilotBanner(){
  var b=document.getElementById("copilot-banner"),body=document.getElementById("copilot-banner-body");
  if(!b||b.hidden)return;
  if(copilotCloseTimer){clearTimeout(copilotCloseTimer);copilotCloseTimer=null;}
  var wait=fluidDelay();
  b.classList.remove("is-open");b.classList.add("is-closing");
  if(!wait){
    if(body)body.innerHTML="";
    b.hidden=true;b.classList.remove("is-loading","is-err","is-closing");
    return;
  }
  copilotCloseTimer=setTimeout(function(){
    copilotCloseTimer=null;
    if(body)body.innerHTML="";
    b.hidden=true;b.classList.remove("is-loading","is-err","is-closing");
  },wait);
}
function resetCopilotUi(){
  copilotBusy=false;
  var inp=document.getElementById("copilot-in"),go=document.getElementById("copilot-go"),rev=document.getElementById("copilot-review-btn"),mic=document.getElementById("copilot-mic-btn"),sp=document.getElementById("copilot-spin"),lbl=document.getElementById("copilot-go-lbl");
  if(inp){inp.value="";inp.disabled=false;}
  if(go)go.disabled=false;
  if(rev)rev.disabled=false;
  if(mic)mic.disabled=false;
  if(sp)sp.hidden=true;
  if(lbl)lbl.textContent="Ask Copilot";
  clearCopilotBanner();
}
function showCopilotBanner(opts){
  var b=document.getElementById("copilot-banner"),body=document.getElementById("copilot-banner-body"),cl=document.getElementById("copilot-close");
  if(!b||!body)return;
  body.innerHTML="";
  b.classList.remove("is-loading","is-err");
  if(opts.kind==="loading")b.classList.add("is-loading");
  else if(opts.kind==="error")b.classList.add("is-err");
  if(cl)cl.hidden=opts.kind==="loading";
  var hd=el("div","copilot-banner-head");
  hd.appendChild(el("span","copilot-tag",opts.tag||"Copilot"));
  if(opts.meta)hd.appendChild(el("small","",opts.meta));
  body.appendChild(hd);
  body.appendChild(el("p","copilot-reply",opts.reply||""));
  if(Array.isArray(opts.picks)&&opts.picks.length){
    var pk=el("div","copilot-picks");
    opts.picks.forEach(function(item){
      var q=qOf(item.q)||Q[0];
      var btn=el("button","copilot-pick",item.label);
      btn.type="button";
      btn.style.setProperty("--k","var("+q.c+")");
      btn.addEventListener("click",function(){openBox(q.id);});
      pk.appendChild(btn);
    });
    body.appendChild(pk);
  }
  if(opts.confirmAction&&opts.confirmAction.onConfirm){
    var cfRow=el("div","copilot-picks");
    var cy=el("button","coach-btn-danger","Confirm ("+opts.confirmAction.count+")");
    cy.type="button";
    cy.addEventListener("click",function(){
      var res=opts.confirmAction.onConfirm();
      showCopilotBanner({kind:"success",tag:"Confirmed",meta:res&&res.summary||"",reply:res&&res.summary?res.summary+".":"Done.",undo:res&&res.undo,undoLabel:res&&res.undoLabel});
    });
    var cn=el("button","coach-btn-soft","Keep tasks");
    cn.type="button";
    cn.addEventListener("click",function(){
      showCopilotBanner({kind:"success",tag:"Cancelled",reply:"Kept all your tasks safe."});
    });
    cfRow.appendChild(cy);cfRow.appendChild(cn);body.appendChild(cfRow);
  }else if(typeof opts.undo==="function"){
    var uRow=el("div","copilot-picks");
    var ub=el("button","coach-btn-soft",opts.undoLabel||"Undo");
    ub.type="button";
    ub.addEventListener("click",function(){
      opts.undo();
      showCopilotBanner({kind:"success",tag:"Undone",reply:"Reverted that change."});
    });
    uRow.appendChild(ub);body.appendChild(uRow);
  }
  if(copilotCloseTimer){clearTimeout(copilotCloseTimer);copilotCloseTimer=null;}
  b.classList.remove("is-closing");
  if(b.hidden){
    b.hidden=false;
    requestAnimationFrame(function(){if(!b.classList.contains("is-closing"))b.classList.add("is-open");});
  }else{
    b.classList.add("is-open");
  }
}
function taskStreakCount(){
  var tk=todayKey(),dayTotals={};
  Object.keys(bankDays||{}).forEach(function(d){dayTotals[d]=(dayTotals[d]||0)+bankDays[d];});
  var tPts=totalScore();
  if(tPts>0)dayTotals[tk]=tPts;
  var k=tk,n=0;
  if(!(dayTotals[k]>0))k=addDays(k,-1);
  while(dayTotals[k]>0){n++;k=addDays(k,-1);if(n>3650)break;}
  return n;
}
function maxBankDayPoints(){
  var mx=totalScore(),tk=todayKey();
  Object.keys(bankDays||{}).forEach(function(d){
    if(d!==tk&&bankDays[d]>mx)mx=bankDays[d];
  });
  return mx;
}
function buildCoachContext(){
  var tk=todayKey();
  var fToday=fDay(tk);
  var hStats=(window.TaskMatrixHabits&&TaskMatrixHabits.getStats)?TaskMatrixHabits.getStats():{totalHabits:0,dueToday:0,completedToday:0,bestStreak:0};
  var dn=currentUser?(currentUser.name||currentUser.email.split("@")[0]):"";
  return {
    tasks:tasks,
    events:events,
    focusSessions:fS,
    today:tk,
    userName:dn||"friend",
    todayPoints:totalScore(),
    taskStreak:taskStreakCount(),
    focusStreak:fStreak(),
    focusMinutesToday:Math.round((fToday.sec||0)/60),
    habitStats:hStats,
    maxDayPoints:maxBankDayPoints(),
    signedIn:!!currentUser
  };
}
function buildCopilotStats(){
  var ctx=buildCoachContext();
  var open=tasks.filter(function(t){return t&&!t.done;});
  return {
    todayPoints:ctx.todayPoints,
    openTasks:open.length,
    doneTasks:tasks.length-open.length,
    overdueTasks:open.filter(function(t){return t.due&&t.due<ctx.today;}).length,
    urgentOpen:open.filter(function(t){return t.q==="imp-long";}).length,
    focusMinutesToday:ctx.focusMinutesToday,
    taskStreak:ctx.taskStreak,
    habitDoneToday:ctx.habitStats.completedToday||0,
    habitTotalToday:ctx.habitStats.dueToday||0
  };
}
function buildCopilotTasksPayload(){
  var open=tasks.filter(function(t){return t&&!t.done;});
  var done=tasks.filter(function(t){return t&&t.done;}).sort(function(a,b){return (b.ts||0)-(a.ts||0);});
  var mapTask=function(t){
    var ss=Array.isArray(t.subs)?t.subs:[];
    return {
      id:t.id,text:t.text,q:t.q,due:t.due||"",done:!!t.done,
      subsTotal:ss.length,subsDone:ss.filter(function(s){return s.done;}).length,
      subs:ss.slice(0,20).map(function(s){return {id:s.id,text:s.text,done:!!s.done};})
    };
  };
  return {
    allTasks:open.concat(done).slice(0,120).map(mapTask),
    incompleteTasks:open.slice(0,100).map(mapTask)
  };
}
function navigateFromCoach(target){
  if(!target)return;
  if(qOf(target)){
    if(sec!=="dashboard"){sec="dashboard";sv(SK,sec);showSec();}
    openBox(target);
    return;
  }
  if(SECS.indexOf(target)>=0){
    if(openQ)closeBox();
    if(openD)closeDay();
    sec=target;sv(SK,sec);showSec();
  }
}
function startFocusFromCoach(taskId,durMin){
  var mins=Number.isFinite(durMin)?Math.min(180,Math.max(5,Math.round(durMin))):25;
  var t=taskId?tasks.filter(function(x){return x&&x.id===taskId;})[0]:null;
  if(openQ)closeBox();
  if(openD)closeDay();
  fC={
    start:Date.now(),acc:0,since:Date.now(),len:mins*60,paused:false,stopped:false,
    tid:t?t.id:"",task:t?t.text:"Focused work",q:t?t.q:"imp-short"
  };
  fSave();syncFocusTitle();
  sec="focus";sv(SK,sec);showSec();
}
function applyOperationsNow(ops,skipConfirm){
  var tk=todayKey();
  var tasksSnap=JSON.parse(JSON.stringify(tasks));
  var eventsSnap=JSON.parse(JSON.stringify(events));
  var scSnap=cloneScoreState();
  var changedData=false;
  var counts={added:0,updated:0,completed:0,reopened:0,deleted:0,cleared:0,subtasks:0,events:0,focus:0,nav:0};
  var picks=[];
  var deleteOps=ops.filter(function(o){return o&&o.op==="delete_task";});
  if(!skipConfirm&&deleteOps.length>3){
    return {
      needsConfirm:{
        count:deleteOps.length,
        onConfirm:function(){
          return applyOperationsNow(ops,true);
        }
      }
    };
  }
  ops.forEach(function(op){
    if(!op||!op.op)return;
    if(op.op==="add_task"){
      var text=String(op.text||"").trim().slice(0,120);
      if(!text)return;
      var qid=qOf(op.q)?op.q:"imp-short";
      var due=isRealDateStr(op.due_date)?op.due_date:"";
      var subs=Array.isArray(op.subtasks)?op.subtasks.filter(Boolean).slice(0,8).map(function(st){
        return {id:rid(),text:String(st).trim().slice(0,120),done:false};
      }):[];
      var nt={id:rid(),text:text,q:qid,done:false,ts:Date.now(),day:(due&&due>tk)?due:tk,subs:subs,due:due};
      tasks.push(nt);
      counts.added++;changedData=true;
      var qObj=qOf(qid)||Q[0];
      picks.push({q:qObj.id,label:qObj.t+": "+nt.text+(nt.due?" ("+fmtDay(nt.due)+")":"")});
    }else if(op.op==="complete_task"){
      var t=tasks.filter(function(x){return x&&x.id===op.task_id;})[0];
      if(!t)return;
      var doneVal=op.completed!==false;
      setTaskDone(t,doneVal);
      if(doneVal){markJustDone(t.id);counts.completed++;}else{counts.reopened++;}
      changedData=true;
      var cq=qOf(t.q)||Q[0];
      picks.push({q:cq.id,label:(doneVal?"Done: ":"Reopened: ")+t.text});
    }else if(op.op==="update_task"){
      var ut=tasks.filter(function(x){return x&&x.id===op.task_id;})[0];
      if(!ut)return;
      if(op.text)ut.text=String(op.text).trim().slice(0,120);
      if(op.q&&qOf(op.q)){(ut.subs||[]).forEach(function(x){delete x.pts;});ut.q=op.q;fixPts();}
      if(op.clear_due)ut.due="";
      else if(isRealDateStr(op.due_date)){ut.due=op.due_date;if(ut.due>tk)ut.day=ut.due;}
      counts.updated++;changedData=true;
      var uq=qOf(ut.q)||Q[0];
      picks.push({q:uq.id,label:"Updated: "+ut.text+(ut.due?" ("+fmtDay(ut.due)+")":"")});
    }else if(op.op==="delete_task"){
      var dt=tasks.filter(function(x){return x&&x.id===op.task_id;})[0];
      if(!dt)return;
      bankDone([dt]);
      tasks=tasks.filter(function(x){return x!==dt;});
      counts.deleted++;changedData=true;
    }else if(op.op==="clear_completed"){
      var rem=tasks.filter(function(x){return x&&x.done&&(!op.q||x.q===op.q);});
      if(!rem.length)return;
      bankDone(rem);
      tasks=tasks.filter(function(x){return !(x&&x.done&&(!op.q||x.q===op.q));});
      counts.cleared+=rem.length;changedData=true;
    }else if(op.op==="add_subtask"){
      var pt=tasks.filter(function(x){return x&&x.id===op.task_id;})[0];
      if(!pt||!op.text)return;
      pt.subs=pt.subs||[];
      pt.subs.push({id:rid(),text:String(op.text).trim().slice(0,120),done:false});
      syncDone(pt);
      counts.subtasks++;changedData=true;
    }else if(op.op==="toggle_subtask"){
      var spt=tasks.filter(function(x){return x&&x.id===op.task_id;})[0];
      if(!spt||!Array.isArray(spt.subs))return;
      var sub=spt.subs.filter(function(s){return s&&s.id===op.subtask_id;})[0];
      if(!sub)return;
      var sDone=op.completed!==false;
      if(sDone&&!sub.done){sub.pts=subShare(spt,sub);sub.done=true;markJustDone(sub.id);}
      else if(!sDone){sub.done=false;delete sub.pts;}
      syncDone(spt);
      counts.subtasks++;changedData=true;
    }else if(op.op==="add_event"){
      if(!op.text||!isRealDateStr(op.date))return;
      var timeRe=/^([01]\d|2[0-3]):[0-5]\d$/;
      var ev=normEv({
        id:rid(),text:String(op.text).trim().slice(0,120),date:op.date,
        start:(typeof op.start_time==="string"&&timeRe.test(op.start_time))?op.start_time:"",
        end:(typeof op.end_time==="string"&&timeRe.test(op.end_time))?op.end_time:"",
        type:op.event_type||"event",ts:Date.now(),syncState:"local"
      });
      events.push(ev);
      if(typeof gcalEnqueueUpsert==="function"&&gcalShouldQueue())gcalEnqueueUpsert(ev);
      counts.events++;changedData=true;
    }else if(op.op==="start_focus"){
      startFocusFromCoach(op.task_id,op.duration_min);
      counts.focus++;
    }else if(op.op==="navigate"){
      navigateFromCoach(op.target);
      counts.nav++;
    }
  });
  var parts=[];
  if(counts.added)parts.push("+"+counts.added+" added");
  if(counts.completed)parts.push(counts.completed+" completed");
  if(counts.reopened)parts.push(counts.reopened+" reopened");
  if(counts.updated)parts.push(counts.updated+" updated");
  if(counts.deleted)parts.push(counts.deleted+" deleted");
  if(counts.cleared)parts.push(counts.cleared+" cleared");
  if(counts.subtasks)parts.push(counts.subtasks+" subtask"+(counts.subtasks===1?"":"s"));
  if(counts.events)parts.push("+"+counts.events+" event"+(counts.events===1?"":"s"));
  if(counts.focus)parts.push("Focus started");
  if(counts.nav)parts.push("Opened view");
  var summary=parts.join(" \u00b7 ")||"";
  var undoFn=null;
  if(changedData){
    save();render();
    undoFn=function(){
      tasks=tasksSnap;
      events=eventsSnap;
      restoreScoreState(scSnap);
      lastScore=totalScore();
      saveLocal();render();
    };
    toast(summary||"Updated",{actionLabel:"Undo",onAction:undoFn});
  }
  return {summary:summary,picks:picks,undo:undoFn,undoLabel:"Undo"};
}
function executeCoachOperations(ops,data){
  var res=applyOperationsNow(Array.isArray(ops)?ops:[],false);
  if(data&&Array.isArray(data.priority_task_ids)&&data.priority_task_ids.length&&(!res.picks||!res.picks.length)){
    res.picks=[];
    data.priority_task_ids.forEach(function(pid){
      var match=tasks.filter(function(t){return t&&t.id===pid;})[0];
      if(match){
        var q=qOf(match.q)||Q[0];
        res.picks.push({q:q.id,label:q.t+": "+match.text+(match.due?" ("+fmtDay(match.due)+")":"")});
      }
    });
  }
  return res;
}
function callApiEndpoint(path,token,payload,timeoutMs,label){
  var ctrl=(typeof AbortController==="function")?new AbortController():null;
  var timer=ctrl?setTimeout(function(){ctrl.abort();},timeoutMs||35000):null;
  var opts={
    method:"POST",
    headers:{"Content-Type":"application/json","Authorization":"Bearer "+token},
    body:JSON.stringify(payload)
  };
  if(ctrl)opts.signal=ctrl.signal;
  return fetch(path,opts).catch(function(e){
    if(e&&e.name==="AbortError"){
      var te=new Error((label||"AI request")+" timed out. Please try again.");
      te.userSafe=true;throw te;
    }
    throw e;
  }).then(function(res){
    return res.text().then(function(txt){
      var data=null;
      try{data=txt?JSON.parse(txt):null;}catch(e){}
      if(res.status===404||res.status===405){
        var nf=new Error((label||"API")+" isn't available on this address yet. Deploy the Worker or run locally with Wrangler.");
        nf.status=res.status;nf.userSafe=true;throw nf;
      }
      if(!res.ok){
        var err=new Error((data&&data.error)||((label||"Request")+" failed ("+res.status+")."));
        err.status=res.status;
        if(data&&data.fallback)err.fallback=true;
        if(data&&data.error&&(res.status<500||data.fallback))err.userSafe=true;
        throw err;
      }
      if(!data||typeof data!=="object"){throw new Error("Invalid response from server.");}
      return data;
    });
  }).finally(function(){if(timer)clearTimeout(timer);});
}
function callWithAuthRefresh(path,payload,timeoutMs,label){
  return TaskMatrixDB.getSession().then(function(sessRes){
    var token=sessRes&&sessRes.session&&sessRes.session.access_token;
    if(!token){
      if(sessRes&&sessRes.expired){
        resetUiToSignedOut("Your session expired. Please sign in again.");
        return null;
      }
      throw new Error("Could not retrieve an active Supabase session token. Please sign in again.");
    }
    return callApiEndpoint(path,token,payload,timeoutMs,label).catch(function(err){
      var client=TaskMatrixDB.getClient&&TaskMatrixDB.getClient();
      if(err&&err.status===401&&client&&client.auth&&typeof client.auth.refreshSession==="function"){
        return client.auth.refreshSession().then(function(ref){
          var fresh=ref&&ref.data&&ref.data.session&&ref.data.session.access_token;
          if(!fresh)throw err;
          return callApiEndpoint(path,fresh,payload,timeoutMs,label);
        });
      }
      throw err;
    });
  });
}
function callCopilotEndpoint(token,payload){
  return callApiEndpoint("/api/copilot",token,payload,35000,"AI Copilot");
}
function sendCopilotOrCoachRequest(opts){
  opts=opts||{};
  if(!currentUser){
    var ae=new Error("Please sign in to use AI Copilot and voice commands.");
    ae.userSafe=true;return Promise.reject(ae);
  }
  if(!window.TaskMatrixDB||!TaskMatrixDB.isConfigured()){
    var ce=new Error("Supabase authentication must be configured to use AI Copilot.");
    ce.userSafe=true;return Promise.reject(ce);
  }
  var tz="UTC";
  try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";}catch(e){}
  var taskData=buildCopilotTasksPayload();
  var payload={
    mode:opts.mode||"auto",
    prompt:opts.prompt||"",
    today:todayKey(),
    timezone:tz,
    allTasks:taskData.allTasks,
    incompleteTasks:taskData.incompleteTasks,
    stats:buildCopilotStats(),
    coachName:opts.coachName||(coachCfg&&coachCfg.name)||"Maya",
    userName:opts.userName||(currentUser&&(currentUser.name||currentUser.email.split("@")[0]))||"friend",
    persona:opts.persona||(coachCfg&&coachCfg.persona)||"supportive",
    langHint:opts.langHint||((coachCfg&&coachCfg.voiceLang&&coachCfg.voiceLang!=="auto")?coachCfg.voiceLang:"")
  };
  if(opts.audio)payload.audio=opts.audio;
  return callWithAuthRefresh("/api/copilot",payload,35000,"AI Copilot");
}
function sendNotebookRequest(payload){
  if(!currentUser){
    var ae=new Error("Please sign in to use Gemini Notebook Studio.");
    ae.userSafe=true;return Promise.reject(ae);
  }
  if(!window.TaskMatrixDB||!TaskMatrixDB.isConfigured()){
    var ce=new Error("Supabase authentication must be configured to use Gemini Notebook Studio.");
    ce.userSafe=true;return Promise.reject(ce);
  }
  var timeoutMs=(payload&&payload.action==="audio_tts")?50000:40000;
  return callWithAuthRefresh("/api/notebook",payload,timeoutMs,"Gemini Notebook");
}
function runCopilot(rawPrompt){
  if(copilotBusy)return;
  var inp=document.getElementById("copilot-in");
  var prompt=String(rawPrompt!==undefined?rawPrompt:(inp?inp.value:"")).trim();
  if(!prompt){if(inp)inp.focus();return;}
  if(!currentUser){showCopilotBanner({kind:"error",tag:"Auth required",reply:"Please sign in to use AI Copilot."});return;}
  if(!window.TaskMatrixDB||!TaskMatrixDB.isConfigured()){
    showCopilotBanner({kind:"error",tag:"Not configured",reply:"Supabase authentication must be configured to use AI Copilot."});
    return;
  }
  setCopilotLoading(true);
  sendCopilotOrCoachRequest({mode:"auto",prompt:prompt}).then(function(data){
    setCopilotLoading(false);
    if(!data)return;
    var tk=todayKey(),added=[],picks=[],meta="",undoFn=null,confirmAction=null;
    if((data.action==="voice_command"||data.action==="coach_guidance")&&Array.isArray(data.operations)){
      var opRes=executeCoachOperations(data.operations,data);
      picks=opRes.picks||[];
      meta=opRes.summary||(data.detected_language||"");
      undoFn=opRes.undo||null;
      confirmAction=opRes.needsConfirm||null;
    }else if(data.action!=="board_review"&&Array.isArray(data.tasks)&&data.tasks.length){
      var tasksSnap=JSON.parse(JSON.stringify(tasks)),scSnap=cloneScoreState();
      data.tasks.forEach(function(item){
        var text=String((item&&item.text)||"").trim().slice(0,120);
        if(!text)return;
        var qid=qOf(item.q)?item.q:"imp-short";
        var due=(typeof item.due_date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(item.due_date))?item.due_date:"";
        var nt={id:rid(),text:text,q:qid,done:false,ts:Date.now(),day:(due&&due>tk)?due:tk,subs:[],due:due};
        tasks.push(nt);
        added.push(nt);
      });
      if(added.length){
        save();
        render();
        undoFn=function(){tasks=tasksSnap;restoreScoreState(scSnap);lastScore=totalScore();saveLocal();render();};
        toast("Added "+added.length+" task"+(added.length===1?"":"s"),{actionLabel:"Undo",onAction:undoFn});
        added.forEach(function(nt){
          var q=qOf(nt.q)||Q[0];
          picks.push({q:q.id,label:q.t+": "+nt.text+(nt.due?" ("+fmtDay(nt.due)+")":"")});
        });
        meta="+"+added.length+" task"+(added.length===1?"":"s")+" saved";
      }
    }else if(data.action==="board_review"&&Array.isArray(data.priority_task_ids)){
      data.priority_task_ids.forEach(function(pid){
        var match=tasks.filter(function(t){return t&&t.id===pid;})[0];
        if(match){
          var q=qOf(match.q)||Q[0];
          picks.push({q:q.id,label:q.t+": "+match.text+(match.due?" ("+fmtDay(match.due)+")":"")});
        }
      });
    }
    if(inp&&rawPrompt===undefined)inp.value="";
    var tag=data.action==="board_review"?"Board review"
      :(data.action==="task_breakdown"?"Task breakdown"
      :(data.action==="voice_command"?"Command executed"
      :(data.action==="coach_guidance"?((coachCfg&&coachCfg.name)||"Coach"):"Brain dump")));
    showCopilotBanner({kind:"success",tag:tag,meta:meta,reply:data.reply,picks:picks,undo:undoFn,confirmAction:confirmAction});
  }).catch(function(err){
    setCopilotLoading(false);
    showCopilotBanner({kind:"error",tag:"Copilot error",reply:uiErr(err,"Could not reach AI Copilot right now.")});
  });
}
var copForm=document.getElementById("copilot-form");
if(copForm)copForm.addEventListener("submit",function(e){e.preventDefault();runCopilot();});
var copMicBtn=document.getElementById("copilot-mic-btn");
if(copMicBtn)copMicBtn.addEventListener("click",function(){if(window.TaskMatrixCoach)TaskMatrixCoach.toggleVoice("copilot");});
var copRevBtn=document.getElementById("copilot-review-btn");
if(copRevBtn)copRevBtn.addEventListener("click",function(){runCopilot("Review my incomplete tasks and recommend which 2 tasks I should prioritize today.");});
var copClose=document.getElementById("copilot-close");
if(copClose)copClose.addEventListener("click",clearCopilotBanner);
window.addEventListener("hashchange",function(){if(!currentUser)return;openQ=fromHash();setDayFromHash();render();});
window.addEventListener("pagehide",function(){if(window.TaskMatrixDB&&TaskMatrixDB.flushNotes)TaskMatrixDB.flushNotes();});
document.addEventListener("visibilitychange",function(){if(document.hidden&&window.TaskMatrixDB&&TaskMatrixDB.flushNotes)TaskMatrixDB.flushNotes();});
window.addEventListener("online",function(){
  if(!currentUser)return;
  if(window.TaskMatrixDB&&TaskMatrixDB.isConfigured()){TaskMatrixDB.flushOutbox(currentUser.id);}
  if(gcalConnected()&&gcalQueue.length){gcalFlushQueue(true);}else if(gcalCfg.wasConnected&&!gcalConnected()){gcalOnAppOpen();}
});
setInterval(function(){if(currentUser)renderClock();},1000);
setInterval(function(){if(!currentUser)return;var tkNow=todayKey();if(!lastScoreDay){lastScoreDay=tkNow;}else if(lastScoreDay!==tkNow){lastScore=0;lastScoreDay=tkNow;render();}if(lastRolloverDay&&lastRolloverDay!==tkNow){if(rolloverIncompleteTasks())render();}if(gcalConnected()&&gcalQueue.length){gcalFlushQueue(false);}renderReminders();document.querySelectorAll(".dchip[data-due]").forEach(function(c){var i=dueInfo(c.getAttribute("data-due"));if(i){c.textContent=i.txt;c.className="dchip "+i.cls;}});if(!openQ&&!openD){if(sec==="calendar")renderCal();if(sec==="myday")renderMyDay();}},30000);
(function bootSupabaseApp(){
  var ready=window.TaskMatrixDB&&TaskMatrixDB.init();
  if(window.TaskMatrixDB){
    TaskMatrixDB.onSyncChange(function(){updateSyncIndicator();});
    TaskMatrixDB.onSessionExpired(function(msg){
      if(currentUser)resetUiToSignedOut(msg||"Your session expired. Please sign in again.");
    });
  }
  if(!ready){
    setAuthMode("signin");
    document.getElementById("auth-screen").hidden=false;
    showAuthErr("Supabase is not configured yet. Add your Project URL and Anon Key in config.js (or .env + scripts/generate-config.mjs).");
    return;
  }
  TaskMatrixDB.onAuthStateChange(function(event,session,user){
    captureSupabaseGoogleToken(session,user);
    if(event==="PASSWORD_RECOVERY"){showRecoveryNewPwForm();return;}
    if(event==="SIGNED_OUT"){if(currentUser)resetUiToSignedOut("");return;}
    if((event==="SIGNED_IN"||event==="INITIAL_SESSION")&&user&&!currentUser&&!enteringApp){enterApp(user);return;}
    if(event==="TOKEN_REFRESHED"&&user&&currentUser){TaskMatrixDB.flushOutbox(user.id);}
  });
  TaskMatrixDB.getSession().then(function(res){
    if(res&&res.session)captureSupabaseGoogleToken(res.session,res.user);
    if(res&&res.user){
      enterApp(res.user);
    }else{
      document.getElementById("app").hidden=true;
      setAuthMode("signin");
      document.getElementById("auth-screen").hidden=false;
      if(res&&res.expired)showAuthErr("Your previous session expired. Please sign in again.");
    }
  }).catch(function(){
    setAuthMode("signin");
    document.getElementById("auth-screen").hidden=false;
  });
})();
