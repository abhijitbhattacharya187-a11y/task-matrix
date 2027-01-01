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
    sendTtsRequest:sendCoachTtsRequest,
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
