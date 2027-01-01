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
