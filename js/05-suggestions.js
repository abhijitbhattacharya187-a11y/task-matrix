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
