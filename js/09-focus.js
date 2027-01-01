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
