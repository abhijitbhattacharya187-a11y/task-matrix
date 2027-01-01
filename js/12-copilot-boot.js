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
  if(opts.kind==="success"&&opts.reply&&window.TaskMatrixCoach&&typeof TaskMatrixCoach.speak==="function"){
    var spRow=el("div","copilot-picks");
    var spBtn=el("button","coach-btn-soft","Speak reply");
    spBtn.type="button";
    spBtn.addEventListener("click",function(){TaskMatrixCoach.speak(opts.reply,opts.lang||"auto");});
    spRow.appendChild(spBtn);
    body.appendChild(spRow);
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
function sendCoachTtsRequest(opts){
  opts=opts||{};
  if(!currentUser||!window.TaskMatrixDB||!TaskMatrixDB.isConfigured()){
    var e=new Error("Sign in required for AI voice.");
    e.userSafe=true;e.fallback=true;return Promise.reject(e);
  }
  var payload={
    mode:"tts",
    text:String(opts.text||"").slice(0,500),
    voiceName:opts.voiceName||((coachCfg&&coachCfg.voiceName)||"Kore"),
    persona:opts.persona||((coachCfg&&coachCfg.persona)||"supportive"),
    language:(opts.language&&opts.language!=="auto")?opts.language:""
  };
  return callWithAuthRefresh("/api/copilot",payload,25000,"AI Voice");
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
    showCopilotBanner({kind:"success",tag:tag,meta:meta,reply:data.reply,lang:data.detected_language||"auto",picks:picks,undo:undoFn,confirmAction:confirmAction});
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
