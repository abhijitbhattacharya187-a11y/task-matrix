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
