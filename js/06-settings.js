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
