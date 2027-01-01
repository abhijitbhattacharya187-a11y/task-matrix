function el(tag,cls,txt){var n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;}
function qOf(id){return Q.filter(function(x){return x.id===id;})[0];}
function byQ(id){
  return tasks.filter(function(t){return t.q===id;}).sort(function(a,b){
    if(!!a.done!==!!b.done)return a.done?1:-1;
    if(!a.done){
      var ad=isRealDateStr(a.due)?a.due:"9999-12-31",bd=isRealDateStr(b.due)?b.due:"9999-12-31";
      if(ad!==bd)return ad<bd?-1:1;
      return (a.ts||0)-(b.ts||0);
    }
    return String(b.dn||"").localeCompare(String(a.dn||""))||(b.ts||0)-(a.ts||0);
  });
}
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
