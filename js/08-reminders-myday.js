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
