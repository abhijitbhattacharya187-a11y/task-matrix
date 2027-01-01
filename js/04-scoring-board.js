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
  var tk=todayKey();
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
      var top=el("div","box-top");
      var h=el("h2"),openBtn=el("button","box-open");
      openBtn.type="button";openBtn.setAttribute("aria-label","Open "+q.t+" tasks");
      openBtn.appendChild(el("i","qdot"));openBtn.appendChild(el("span","",q.t));
      openBtn.addEventListener("click",function(e){e.stopPropagation();openBox(q.id);});
      h.appendChild(openBtn);
      top.appendChild(h);
      top.appendChild(el("span","badge",String(items.filter(function(t){return !t.done;}).length)));
      b.appendChild(top);
      var meta=el("div","box-meta");
      meta.appendChild(el("span","box-axis-pill",q.s));
      var overdueCount=items.filter(function(t){return !t.done&&isRealDateStr(t.due)&&t.due<tk;}).length;
      var dueTodayCount=items.filter(function(t){return !t.done&&t.due===tk;}).length;
      if(overdueCount)meta.appendChild(el("span","box-deadline over",overdueCount+" overdue"));
      else if(dueTodayCount)meta.appendChild(el("span","box-deadline",dueTodayCount+" due today"));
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
          if(isRealDateStr(t.due)){
            var dueState=!t.done&&t.due<tk?"over":(t.due===tk?"today":"");
            var dueLabel=dueState==="over"?"Overdue":dueState==="today"?"Today":new Date(t.due+"T00:00:00").toLocaleDateString(undefined,{month:"short",day:"numeric"});
            var dueTag=el("em","pv-due"+(dueState?" "+dueState:""),dueLabel);
            dueTag.title="Due "+fmtDay(t.due);
            pv.appendChild(dueTag);
          }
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
      g.appendChild(b);
    });
  });
  var open=tasks.filter(function(t){return !t.done;}).length;
  document.getElementById("cnt").textContent=open+" open \u00b7 "+(tasks.length-open)+" done";
  renderDashSuggestions();updateSugNavBadge();
  renderScore();renderProgress();renderChart();if(sec==="calendar")renderCal();if(sec==="myday")renderMyDay();if(sec==="suggestions")renderSuggestions();
  syncSlidingPill(document.querySelector("#chart .ch-tabs"),".on","flex","chart-range");
}
function bindQuickAdd(){
  var form=document.getElementById("quick-add-form"),input=document.getElementById("quick-add-text"),quadrant=document.getElementById("quick-add-quadrant"),due=document.getElementById("quick-add-due");
  if(!form||!input||!quadrant||!due)return;
  form.addEventListener("submit",function(e){
    e.preventDefault();
    var text=input.value.trim(),q=qOf(quadrant.value);
    if(!text||!q)return;
    var task={id:rid(),text:text,q:q.id,done:false,ts:Date.now(),day:todayKey(),subs:[]};
    if(isRealDateStr(due.value))task.due=due.value;
    tasks.push(task);
    markJustAdded(task.id);
    save();
    input.value="";
    due.value="";
    render();
    input.focus();
    toast("Added to "+q.t,{actionLabel:"View quadrant",onAction:function(){openBox(q.id);}});
  });
  document.addEventListener("keydown",function(e){
    if(e.key!=="/"||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    var target=e.target;
    if(target&&((target.matches&&target.matches("input,textarea,select"))||target.isContentEditable))return;
    var app=document.getElementById("app");
    if(!app||app.hidden||sec!=="dashboard"||openQ||openD||(window.TaskMatrixHabits&&TaskMatrixHabits.isOpen()))return;
    e.preventDefault();input.focus();
  });
}
bindQuickAdd();
var boxSugOpen={};
var Q_EMPTY_HEAD={
  "imp-long":"Nothing urgent right now",
  "imp-short":"Nothing scheduled yet",
  "low-long":"Nothing to delegate",
  "low-short":"Nothing to eliminate"
};
var Q_GRID_ORDER=["imp-long","imp-short","low-long","low-short"];
function renderFull(){
  var f=document.getElementById("full"),q=qOf(openQ),items=byQ(q.id);
  f.innerHTML="";f.style.setProperty("--k","var("+q.c+")");
  var hero=el("header","q-hero");
  var heroRow=el("div","q-hero-row");
  var back=el("button","back","← Back");back.type="button";back.addEventListener("click",closeBox);
  heroRow.appendChild(back);
  var titleWrap=el("div","q-hero-title");
  titleWrap.appendChild(el("div","q-hero-axis",q.s));
  titleWrap.appendChild(el("h2","",q.t));
  heroRow.appendChild(titleWrap);
  var ptsWrap=el("div","q-hero-pts");
  ptsWrap.appendChild(el("strong","q-pts-num",String(PTS[q.id]||0)));
  ptsWrap.appendChild(el("span","q-pts-lbl","pts per task"));
  heroRow.appendChild(ptsWrap);
  var mini=el("div","q-pos-grid");mini.setAttribute("aria-hidden","true");
  Q_GRID_ORDER.forEach(function(qid){
    mini.appendChild(el("span","q-pos-cell"+(qid===q.id?" is-active":"")));
  });
  heroRow.appendChild(mini);
  hero.appendChild(heroRow);
  f.appendChild(hero);
  var body=el("div","q-body");
  var subInfo=el("div","q-subinfo");
  if(q.d)subInfo.appendChild(el("p","full-desc",q.d));
  subInfo.appendChild(el("small","q-hero-note","Points are split across subtasks."));
  body.appendChild(subInfo);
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
    var sbtn=el("button","add-btn-txt"+(boxSugOpen[q.id]?" is-open":""),(boxSugOpen[q.id]?"\u25be ":"\u25b8 ")+"Suggestions ("+bsugs.length+")");
    sbtn.type="button";
    sbtn.setAttribute("aria-expanded",boxSugOpen[q.id]?"true":"false");
    sbtn.addEventListener("click",function(){boxSugOpen[q.id]=!boxSugOpen[q.id];render();});
    row.appendChild(sbtn);
  }
  body.appendChild(row);
  if(bsugs.length&&boxSugOpen[q.id]){
    var sp=el("div","box-sug-panel");
    var hd=el("div","box-sug-hd");
    hd.appendChild(el("strong","","Smart suggestions for "+q.t));
    hd.appendChild(el("small","",q.s));
    sp.appendChild(hd);
    bsugs.slice(0,4).forEach(function(item){sp.appendChild(buildSuggestionCard(item,true));});
    body.appendChild(sp);
  }
  var ul=el("ul","list");
  if(!items.length){
    var emp=el("div","q-empty");
    var empIco=el("div","q-empty-ico");empIco.setAttribute("aria-hidden","true");
    var tick=svgEl("svg",{viewBox:"0 0 24 24",width:"26",height:"26",fill:"none",stroke:"currentColor","stroke-width":"2.6","stroke-linecap":"round","stroke-linejoin":"round"});
    tick.appendChild(svgEl("path",{d:"M5 12.5l4.5 4.5L19 7.5"}));
    empIco.appendChild(tick);
    emp.appendChild(empIco);
    emp.appendChild(el("h3","q-empty-t",Q_EMPTY_HEAD[q.id]||"No tasks yet"));
    emp.appendChild(el("p","q-empty-sub","Write a task above, or pick a suggestion."));
    ul.appendChild(emp);
  }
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
  body.appendChild(ul);
  f.appendChild(body);
  var foot=el("div","foot q-foot"),done=items.filter(function(t){return t.done;}).length,openCount=items.length-done;
  var counts=el("div","q-counts");
  counts.appendChild(el("span","q-pill q-pill-open",openCount+" open"));
  counts.appendChild(el("span","q-pill q-pill-done",done+" done"));
  foot.appendChild(counts);
  var cl=el("button","q-clear","Clear completed");cl.type="button";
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
