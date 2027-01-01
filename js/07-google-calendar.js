var GCKEY="task-matrix-gcal-v1",GCQKEY="task-matrix-gcal-queue-v1",TGK="task-matrix-task-gcal-v1";
var RSK="task-matrix-remset-v1",RDK="task-matrix-remdone-v1";
var rset={lead:1,evLead:30,notif:false},rdone={},notified={};
var gcalCfg={autoSync:true,reminderMin:15,lastSync:0,wasConnected:false,connectedEmail:""};
var gcalQueue=[],taskGcalIds={},gcalTaskSigs={},gcalToken="",gcalExp=0,gcalLoading=false,gcalBusy=false,gcalNeedsReauth=false,gcalFlushing=false,gcalRetryTimer=null;
var pendingGoogleOAuthToken=null,taskDiffBusy=false;
function normRset(r){
  var o={lead:1,evLead:30,notif:false};
  if(r&&typeof r==="object"){
    if([0,1,3].indexOf(r.lead)>=0)o.lead=r.lead;
    if([15,30,60,120].indexOf(r.evLead)>=0)o.evLead=r.evLead;
    o.notif=!!r.notif;
  }
  return o;
}
function normGcal(c){
  var o={autoSync:true,reminderMin:15,lastSync:0,wasConnected:false,connectedEmail:""};
  if(c&&typeof c==="object"){
    if(typeof c.autoSync==="boolean")o.autoSync=c.autoSync;
    if([10,15,30,60].indexOf(c.reminderMin)>=0)o.reminderMin=c.reminderMin;
    if(typeof c.lastSync==="number"&&isFinite(c.lastSync))o.lastSync=c.lastSync;
    o.wasConnected=!!c.wasConnected;
    if(typeof c.connectedEmail==="string")o.connectedEmail=c.connectedEmail;
  }
  return o;
}
function normGcalQueue(q){
  if(!Array.isArray(q))return [];
  return q.filter(function(x){
    return x&&(x.op==="upsert"||x.op==="delete")&&(x.eventId||x.taskId);
  }).map(function(x){
    var isTask=x.kind==="task";
    return {
      id:x.id||"",kind:isTask?"task":"event",op:x.op,
      eventId:String(x.eventId||(isTask?("task:"+x.taskId):"")),
      taskId:String(x.taskId||""),
      gcalId:typeof x.gcalId==="string"?x.gcalId:"",
      tries:typeof x.tries==="number"?x.tries:0,
      nextRetry:typeof x.nextRetry==="number"?x.nextRetry:0,
      lastErr:typeof x.lastErr==="string"?x.lastErr:"",
      ts:x.ts||Date.now()
    };
  });
}
function gcalEffectiveClientId(){
  var cfg=window.TASK_MATRIX_CONFIG;
  var fromCfg=(cfg&&typeof cfg.googleClientId==="string")?cfg.googleClientId.trim():"";
  return fromCfg||DEFAULT_GCAL_CLIENT_ID||"";
}
function gcalConnected(){return !!(gcalToken&&Date.now()<gcalExp);}
function gcalShouldQueue(){return !!(gcalConnected()||gcalCfg.wasConnected);}
function gcalTokKey(){return currentUser?"task-matrix-gcal-tok:"+currentUser.id:"";}
function gcalSaveSessionToken(){
  var k=gcalTokKey();if(!k||!gcalToken)return;
  try{sessionStorage.setItem(k,JSON.stringify({token:gcalToken,exp:gcalExp}));}catch(e){}
}
function gcalLoadSessionToken(){
  var k=gcalTokKey();if(!k)return;
  try{
    var d=JSON.parse(sessionStorage.getItem(k)||"null");
    if(d&&d.token&&d.exp&&Date.now()<d.exp){gcalToken=d.token;gcalExp=d.exp;gcalNeedsReauth=false;}
    else{sessionStorage.removeItem(k);}
  }catch(e){}
}
function gcalClearToken(uid){
  gcalToken="";gcalExp=0;
  var k=uid?"task-matrix-gcal-tok:"+uid:gcalTokKey();
  if(k){try{sessionStorage.removeItem(k);}catch(e){}}
}
function gcalStopRetry(){if(gcalRetryTimer){clearTimeout(gcalRetryTimer);gcalRetryTimer=null;}}
function gcalRetryDelay(tries){return Math.min(120000,5000*Math.pow(3,Math.max(0,tries-1)));}
function gcalStatusInfo(){
  var pend=gcalQueue.length,errs=gcalQueue.filter(function(x){return x.tries>0&&x.lastErr;}).length;
  if(gcalBusy||gcalFlushing)return {cls:"pend",text:"Syncing with Google Calendar\u2026"};
  if(gcalConnected()){
    if(errs)return {cls:"err",text:errs+" failed \u00b7 auto-retrying"};
    if(pend)return {cls:"pend",text:pend+" pending sync"};
    return {cls:"ok",text:"Google Calendar synced"+(gcalCfg.connectedEmail?" ("+gcalCfg.connectedEmail+")":"")};
  }
  if(gcalCfg.wasConnected){
    if(pend)return {cls:"pend",text:pend+" pending \u00b7 Reconnect Google to sync"};
    return {cls:"pend",text:"Reconnect Google Calendar to sync"};
  }
  return {cls:"",text:"Google Calendar not connected"};
}
function updateSyncIndicator(){
  if(!currentUser)return;
  var parts=[currentUser.email];
  var dbSt=window.TaskMatrixDB?TaskMatrixDB.getSyncState():null;
  var showRetry=false;
  if(dbSt){
    if(dbSt.status==="syncing"){parts.push("Syncing\u2026");}
    else if(dbSt.status==="offline"){parts.push("Offline"+(dbSt.pending?" ("+dbSt.pending+" queued)":""));showRetry=dbSt.pending>0;}
    else if(dbSt.status==="error"){parts.push(dbSt.error||"Couldn't sync");showRetry=true;}
    else if(dbSt.status==="saved"){parts.push("Saved to cloud");}
  }
  var info=gcalStatusInfo();
  if(gcalConnected()||gcalCfg.wasConnected){parts.push(info.text);}
  setSync(parts.join(" \u00b7 "),showRetry);
}
function renderCalSyncBar(){
  var bar=el("div","cal-gcal"),info=gcalStatusInfo();
  var badge=el("span","sync-pill"+(info.cls?" "+info.cls:""),info.text);
  bar.appendChild(badge);
  var btns=el("div","cal-gcal-btns");
  if(gcalConnected()){
    var sb=el("button","",gcalBusy?"Syncing\u2026":"Sync now");sb.type="button";sb.disabled=gcalBusy;
    sb.addEventListener("click",function(){gcalSyncAll(false);});
    btns.appendChild(sb);
  }else{
    var cb=el("button","",gcalLoading?"Connecting\u2026":(gcalCfg.wasConnected?"Reconnect & sync":"Connect Google Calendar"));
    cb.type="button";cb.disabled=gcalLoading;
    cb.addEventListener("click",function(){gcalConnect(false);});
    btns.appendChild(cb);
  }
  bar.appendChild(btns);
  return bar;
}
function gcalLoadGis(){
  if(window.google&&google.accounts&&google.accounts.oauth2)return Promise.resolve();
  return new Promise(function(res,rej){
    var existing=document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    var s=existing||document.createElement("script");
    var done=false,t=setTimeout(function(){if(!done){done=true;rej(new Error("Google Sign-In timed out."));}},10000);
    function ok(){if(done)return;if(window.google&&google.accounts&&google.accounts.oauth2){done=true;clearTimeout(t);res();}}
    s.addEventListener("load",ok);
    s.addEventListener("error",function(){if(!done){done=true;clearTimeout(t);rej(new Error("Could not load Google Sign-In script."));}});
    if(!existing){s.src="https://accounts.google.com/gsi/client";s.async=true;s.defer=true;document.head.appendChild(s);}
    else{setTimeout(ok,50);}
  });
}
function gcalApi(method,path,body){
  return fetch("https://www.googleapis.com/calendar/v3"+path,{
    method:method,
    headers:{"Authorization":"Bearer "+gcalToken,"Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined
  }).then(function(r){
    if(r.status===401){
      gcalClearToken();gcalNeedsReauth=true;
      var err401=new Error("Google session expired. Please reconnect.");err401.status=401;throw err401;
    }
    if(r.status===204)return null;
    return r.json().catch(function(){return {};}).then(function(d){
      if(!r.ok){
        var err=new Error((d&&d.error&&d.error.message)||("Google Calendar error ("+r.status+")"));
        err.status=r.status;throw err;
      }
      return d;
    });
  });
}
function gcalResource(ev){
  var tz="UTC";try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";}catch(e){}
  var res={
    summary:ev.text||"Event",
    description:ev.notes||"",
    reminders:{useDefault:false,overrides:[{method:"popup",minutes:gcalCfg.reminderMin||15}]},
    extendedProperties:{private:{taskMatrixId:String(ev.id)}}
  };
  if(ev.start){
    res.start={dateTime:ev.date+"T"+ev.start+":00",timeZone:tz};
    res.end={dateTime:ev.date+"T"+evEndTime(ev)+":00",timeZone:tz};
  }else{
    res.start={date:ev.date};
    res.end={date:addDays(ev.date,1)};
  }
  return res;
}
function gcalEnqueueUpsert(ev){
  if(!ev||!ev.id)return;
  if(!gcalShouldQueue()){ev.syncState="local";ev.syncErr="";return;}
  ev.syncState="pending";ev.syncErr="";
  gcalQueue=gcalQueue.filter(function(x){return x.eventId!==ev.id;});
  gcalQueue.push({op:"upsert",eventId:ev.id,gcalId:ev.gcalId||"",tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
  sv(GCQKEY,gcalQueue);updateSyncIndicator();
  if(gcalConnected()&&gcalCfg.autoSync&&navigator.onLine!==false)gcalFlushQueue(false);
}
function gcalEnqueueDelete(ev){
  if(!ev||!ev.id)return;
  gcalQueue=gcalQueue.filter(function(x){return !(x.op==="upsert"&&x.eventId===ev.id);});
  if(ev.gcalId&&gcalShouldQueue()){
    gcalQueue=gcalQueue.filter(function(x){return !(x.op==="delete"&&x.gcalId===ev.gcalId);});
    gcalQueue.push({op:"delete",eventId:ev.id,gcalId:ev.gcalId,tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
  }
  sv(GCQKEY,gcalQueue);updateSyncIndicator();
  if(gcalConnected()&&gcalCfg.autoSync&&navigator.onLine!==false)gcalFlushQueue(false);
}
function gcalFindRemoteByTaskId(taskId,propKey){
  var q=(propKey||"taskMatrixId")+"="+taskId;
  return gcalApi("GET","/calendars/primary/events?maxResults=1&privateExtendedProperty="+encodeURIComponent(q)).then(function(d){
    var items=(d&&Array.isArray(d.items))?d.items:[];
    return items.filter(function(it){return it&&it.status!=="cancelled"&&it.id;})[0]||null;
  });
}
function gcalTaskSig(t){
  var ss=t.subs||[],dn=ss.filter(function(s){return s.done;}).length;
  return JSON.stringify([t.text||"",t.q||"imp-long",t.due||"",!!t.done,ss.length,dn]);
}
function gcalTaskResource(t){
  var q=qOf(t.q)||Q[0],ss=t.subs||[],dn=ss.filter(function(s){return s.done;}).length;
  var desc="Matrix Category: "+q.t+" ("+q.s+")";
  if(ss.length)desc+="\nSubtasks: "+dn+"/"+ss.length+" completed";
  return {
    summary:(t.done?"\u2713 ":"")+(t.text||"Task"),
    description:desc,
    start:{date:t.due},
    end:{date:addDays(t.due,1)},
    reminders:{useDefault:false,overrides:[{method:"popup",minutes:gcalCfg.reminderMin||15}]},
    extendedProperties:{private:{taskMatrixTaskId:String(t.id)}}
  };
}
function addTaskToCalendar(task,quiet){
  if(!task||!task.id||!task.due)return Promise.resolve();
  if(!gcalShouldQueue())return Promise.resolve();
  gcalQueue=gcalQueue.filter(function(x){return !(x.kind==="task"&&x.taskId===task.id);});
  gcalQueue.push({kind:"task",op:"upsert",taskId:task.id,eventId:"task:"+task.id,gcalId:taskGcalIds[task.id]||"",tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
  sv(GCQKEY,gcalQueue);updateSyncIndicator();
  if(gcalConnected()&&gcalCfg.autoSync&&navigator.onLine!==false)return gcalFlushQueue(!!quiet);
  return Promise.resolve();
}
function gcalEnqueueDeleteTask(taskId,gid){
  if(!taskId)return;
  gcalQueue=gcalQueue.filter(function(x){return !(x.kind==="task"&&x.op==="upsert"&&x.taskId===taskId);});
  if(gid&&gcalShouldQueue()){
    gcalQueue=gcalQueue.filter(function(x){return !(x.kind==="task"&&x.op==="delete"&&x.gcalId===gid);});
    gcalQueue.push({kind:"task",op:"delete",taskId:taskId,eventId:"task:"+taskId,gcalId:gid,tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
  }
  delete taskGcalIds[taskId];
  sv(GCQKEY,gcalQueue);updateSyncIndicator();
}
function gcalSeedTaskSigs(){
  gcalTaskSigs={};
  (tasks||[]).forEach(function(t){if(t&&t.id)gcalTaskSigs[t.id]=gcalTaskSig(t);});
}
function gcalSyncTasksDiff(forceAll){
  if(taskDiffBusy)return;
  taskDiffBusy=true;
  try{
    var curMap={},changed=false;
    (tasks||[]).forEach(function(t){
      if(!t||!t.id)return;
      var sig=gcalTaskSig(t);
      curMap[t.id]=sig;
      if(!gcalShouldQueue())return;
      var prevSig=gcalTaskSigs[t.id];
      var isQueued=gcalQueue.some(function(q){return q.kind==="task"&&q.taskId===t.id&&q.op==="upsert";});
      if(t.due){
        if(prevSig!==sig||(forceAll&&!taskGcalIds[t.id]&&!t.done&&!isQueued)){
          gcalQueue=gcalQueue.filter(function(x){return !(x.kind==="task"&&x.taskId===t.id);});
          gcalQueue.push({kind:"task",op:"upsert",taskId:t.id,eventId:"task:"+t.id,gcalId:taskGcalIds[t.id]||"",tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
          changed=true;
        }
      }else if(prevSig!==sig&&taskGcalIds[t.id]){
        gcalEnqueueDeleteTask(t.id,taskGcalIds[t.id]);
        changed=true;
      }
    });
    if(gcalShouldQueue()){
      Object.keys(gcalTaskSigs).forEach(function(oldId){
        if(!curMap[oldId]&&taskGcalIds[oldId]){
          gcalEnqueueDeleteTask(oldId,taskGcalIds[oldId]);
          changed=true;
        }
      });
    }
    gcalTaskSigs=curMap;
    if(changed){
      sv(GCQKEY,gcalQueue);updateSyncIndicator();
      if(!forceAll&&gcalConnected()&&gcalCfg.autoSync&&navigator.onLine!==false)gcalFlushQueue(false);
    }
  }finally{
    taskDiffBusy=false;
  }
}
function gcalProcessItem(item){
  if(item.kind==="task"){
    if(item.op==="delete"){
      if(!item.gcalId)return Promise.resolve();
      return gcalApi("DELETE","/calendars/primary/events/"+encodeURIComponent(item.gcalId)).catch(function(e){
        if(e&&(e.status===404||e.status===410))return null;
        throw e;
      });
    }
    var tkItem=tasks.filter(function(x){return x.id===item.taskId;})[0];
    if(!tkItem||!tkItem.due)return Promise.resolve();
    var tBody=gcalTaskResource(tkItem),existingGid=taskGcalIds[tkItem.id]||item.gcalId||"";
    var runTask=function(){
      if(existingGid){
        return gcalApi("PATCH","/calendars/primary/events/"+encodeURIComponent(existingGid),tBody).catch(function(e){
          if(e&&(e.status===404||e.status===410)){delete taskGcalIds[tkItem.id];return gcalApi("POST","/calendars/primary/events",tBody);}
          throw e;
        });
      }
      return gcalFindRemoteByTaskId(tkItem.id,"taskMatrixTaskId").then(function(existing){
        if(existing&&existing.id){
          taskGcalIds[tkItem.id]=existing.id;
          return gcalApi("PATCH","/calendars/primary/events/"+encodeURIComponent(existing.id),tBody);
        }
        return gcalApi("POST","/calendars/primary/events",tBody);
      });
    };
    return runTask().then(function(d){
      if(d&&d.id)taskGcalIds[tkItem.id]=d.id;
    });
  }
  if(item.op==="delete"){
    if(!item.gcalId)return Promise.resolve();
    return gcalApi("DELETE","/calendars/primary/events/"+encodeURIComponent(item.gcalId)).catch(function(e){
      if(e&&(e.status===404||e.status===410))return null;
      throw e;
    });
  }
  var ev=events.filter(function(x){return x.id===item.eventId;})[0];
  if(!ev||!ev.date)return Promise.resolve();
  var body=gcalResource(ev);
  var run=function(){
    if(ev.gcalId){
      return gcalApi("PATCH","/calendars/primary/events/"+encodeURIComponent(ev.gcalId),body).catch(function(e){
        if(e&&(e.status===404||e.status===410)){ev.gcalId="";return gcalApi("POST","/calendars/primary/events",body);}
        throw e;
      });
    }
    return gcalFindRemoteByTaskId(ev.id).then(function(existing){
      if(existing&&existing.id){
        ev.gcalId=existing.id;
        return gcalApi("PATCH","/calendars/primary/events/"+encodeURIComponent(ev.gcalId),body);
      }
      return gcalApi("POST","/calendars/primary/events",body);
    });
  };
  return run().then(function(d){
    if(d&&d.id)ev.gcalId=d.id;
    ev.syncState="synced";ev.syncErr="";
  });
}
function gcalScheduleRetry(){
  gcalStopRetry();
  if(!currentUser||!gcalQueue.length||!gcalConnected())return;
  var now=Date.now(),soonest=Infinity;
  gcalQueue.forEach(function(it){if(it.tries<5&&it.nextRetry<soonest)soonest=it.nextRetry;});
  if(!isFinite(soonest))return;
  gcalRetryTimer=setTimeout(function(){gcalFlushQueue(false);},Math.max(1000,soonest-now));
}
function gcalFlushQueue(force){
  if(!currentUser||!gcalConnected()||gcalFlushing||!gcalQueue.length)return Promise.resolve();
  if(typeof navigator!=="undefined"&&navigator.onLine===false)return Promise.resolve();
  gcalFlushing=true;gcalStopRetry();updateSyncIndicator();
  var now=Date.now(),snapshot=gcalQueue.slice();
  return snapshot.reduce(function(p,item){
    return p.then(function(){
      if(!gcalConnected())return;
      if(!force&&item.nextRetry&&item.nextRetry>Date.now())return;
      if(!force&&item.tries>=5)return;
      return gcalProcessItem(item).then(function(){
        gcalQueue=gcalQueue.filter(function(x){return !(x.op===item.op&&x.eventId===item.eventId&&x.ts===item.ts);});
      }).catch(function(e){
        if(e&&e.status===401){return;}
        item.tries=(item.tries||0)+1;
        item.lastErr=uiErr(e,"Sync failed — will retry");
        item.nextRetry=Date.now()+gcalRetryDelay(item.tries);
        var ev=events.filter(function(x){return x.id===item.eventId;})[0];
        if(ev){ev.syncState="error";ev.syncErr=item.lastErr;}
      });
    });
  },Promise.resolve()).then(function(){
    gcalFlushing=false;
    sv(GCQKEY,gcalQueue);saveLocal();
    updateSyncIndicator();gcalScheduleRetry();
    if(openD)renderDay();
    if(sec==="calendar")renderCal();
    if(sec==="settings")renderSettings();
    renderReminders();
  });
}
function gcalParseRemoteDate(obj){
  if(!obj)return {date:"",time:""};
  if(obj.date)return {date:obj.date,time:""};
  if(obj.dateTime){
    var d=new Date(obj.dateTime);
    if(!isNaN(d.getTime()))return {date:dkey(d.getFullYear(),d.getMonth(),d.getDate()),time:String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0")};
  }
  return {date:"",time:""};
}
function gcalSyncAll(quiet){
  if(!gcalConnected())return Promise.resolve();
  if(gcalBusy)return Promise.resolve();
  gcalBusy=true;updateSyncIndicator();
  if(sec==="settings")renderSettings();
  if(sec==="calendar")renderCal();
  events.forEach(function(ev){
    if(ev.date&&!ev.gcalId&&!gcalQueue.some(function(q){return q.kind!=="task"&&q.eventId===ev.id&&q.op==="upsert";})){
      ev.syncState="pending";ev.syncErr="";
      gcalQueue.push({kind:"event",op:"upsert",eventId:ev.id,gcalId:"",tries:0,nextRetry:0,lastErr:"",ts:Date.now()});
    }
  });
  gcalSyncTasksDiff(true);
  sv(GCQKEY,gcalQueue);
  var minIso=new Date(todayKey()+"T00:00:00").toISOString();
  return gcalFlushQueue(true).then(function(){
    if(!gcalConnected())throw new Error("Google session expired. Please reconnect.");
    return gcalApi("GET","/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=100&timeMin="+encodeURIComponent(minIso));
  }).then(function(data){
    if(data&&typeof data.summary==="string"&&data.summary)gcalCfg.connectedEmail=data.summary;
    var items=(data&&Array.isArray(data.items))?data.items:[];
    items.forEach(function(it){
      if(!it||it.status==="cancelled"||!it.id)return;
      var priv=(it.extendedProperties&&it.extendedProperties.private)||{};
      var tmTaskId=priv.taskMatrixTaskId||"";
      if(tmTaskId){
        if(tasks.some(function(t){return t.id===tmTaskId;}))taskGcalIds[tmTaskId]=it.id;
              return;
      }
      var tmId=priv.taskMatrixId||"";
      var pendingDel=gcalQueue.some(function(q){return q.op==="delete"&&(q.gcalId===it.id||(tmId&&q.eventId===tmId));});
      if(pendingDel)return;
      var st=gcalParseRemoteDate(it.start),en=gcalParseRemoteDate(it.end);
      if(!st.date)return;
      var loc=events.filter(function(x){return x.gcalId===it.id||(tmId&&x.id===tmId);})[0];
      var endTime=st.time?(en.date===st.date&&en.time>st.time?en.time:""):"";
      if(loc){
        var pendingUp=gcalQueue.some(function(q){return q.op==="upsert"&&q.eventId===loc.id;});
        if(!pendingUp){
          loc.gcalId=it.id;loc.text=it.summary||loc.text||"Event";
          loc.notes=typeof it.description==="string"?it.description:loc.notes;
          loc.date=st.date;loc.start=st.time;loc.end=endTime;
          loc.syncState="synced";loc.syncErr="";
        }
      }else{
        var remoteText=it.summary||"Google event",remoteNotes=it.description||"";
        events.push({id:"ev-"+rid(),text:remoteText,notes:remoteNotes,date:st.date,start:st.time,end:endTime,type:inferEvType({text:remoteText,notes:remoteNotes}),ts:Date.now(),gcalId:it.id,syncState:"synced",syncErr:""});
      }
    });
    gcalCfg.lastSync=Date.now();gcalCfg.wasConnected=true;sv(GCKEY,gcalCfg);saveLocal();
    gcalBusy=false;render();renderReminders();updateSyncIndicator();
    if(sec==="settings")renderSettings();
    if(!quiet)toast("Synced with Google Calendar");
  }).catch(function(e){
    gcalBusy=false;updateSyncIndicator();
    if(sec==="settings")renderSettings();
    if(sec==="calendar")renderCal();
    renderReminders();
    if(!quiet)toast(uiErr(e,"Google Calendar sync failed."));
  });
}
function gcalConnect(silent){
  var cid=gcalEffectiveClientId();
  if(!cid){
    if(!silent&&window.TaskMatrixDB&&TaskMatrixDB.isConfigured()){
      gcalLoading=true;updateSyncIndicator();if(sec==="settings")renderSettings();if(sec==="calendar")renderCal();
      TaskMatrixDB.signInWithGoogle({prompt:"consent"}).catch(function(e){
        gcalLoading=false;toast(uiErr(e,"Could not start Google Calendar sign-in."));
        updateSyncIndicator();if(sec==="settings")renderSettings();if(sec==="calendar")renderCal();
      });
            return;
    }
    if(!silent)toast("Google Calendar is not configured by the app owner yet");
    return;
  }
  if(location.protocol==="file:"){if(!silent)toast("Open the deployed web URL (or http://localhost) to connect Google Calendar");return;}
  gcalLoading=true;updateSyncIndicator();if(sec==="settings")renderSettings();if(sec==="calendar")renderCal();
  gcalLoadGis().then(function(){
    var tc=google.accounts.oauth2.initTokenClient({
      client_id:cid,
      scope:"https://www.googleapis.com/auth/calendar.events",
      error_callback:function(err){
        gcalLoading=false;
        if(silent)gcalNeedsReauth=true;
        else toast(uiErr(err,"Google sign-in popup was closed or blocked."));
        updateSyncIndicator();renderReminders();
        if(sec==="settings")renderSettings();
        if(sec==="calendar")renderCal();
      },
      callback:function(resp){
        gcalLoading=false;
        if(resp&&resp.access_token){
          gcalToken=resp.access_token;
          gcalExp=Date.now()+((Number(resp.expires_in)||3500)*1000)-30000;
          gcalNeedsReauth=false;gcalCfg.wasConnected=true;
          gcalSaveSessionToken();sv(GCKEY,gcalCfg);
          gcalSyncAll(!!silent);
        }else{
          if(silent)gcalNeedsReauth=true;
          else toast("Google sign-in was cancelled");
          updateSyncIndicator();renderReminders();
          if(sec==="settings")renderSettings();
          if(sec==="calendar")renderCal();
        }
      }
    });
    tc.requestAccessToken({prompt:silent?"":(gcalCfg.wasConnected?"":"select_account")});
  }).catch(function(e){
    gcalLoading=false;if(silent)gcalNeedsReauth=true;else toast(uiErr(e,"Could not start Google sign-in."));
    updateSyncIndicator();renderReminders();
    if(sec==="settings")renderSettings();
    if(sec==="calendar")renderCal();
  });
}
function gcalOnAppOpen(){
  if(!currentUser)return;
  if(gcalConnected()){
    gcalSyncAll(true);
    return;
  }
  if(gcalCfg.wasConnected&&gcalEffectiveClientId()&&location.protocol!=="file:"){
    gcalConnect(true);
  }
}
function gcalDisconnect(){
  var tk=gcalToken;gcalClearToken();gcalStopRetry();
  gcalCfg.wasConnected=false;gcalCfg.connectedEmail="";gcalNeedsReauth=false;
  gcalQueue=[];taskGcalIds={};gcalSeedTaskSigs();sv(GCKEY,gcalCfg);sv(GCQKEY,gcalQueue);
  events.forEach(function(ev){if(!ev.gcalId)ev.syncState="local";ev.syncErr="";});
  saveLocal();
  try{if(tk&&window.google&&google.accounts&&google.accounts.oauth2)google.accounts.oauth2.revoke(tk);}catch(e){}
  updateSyncIndicator();render();renderReminders();if(sec==="settings")renderSettings();
  toast("Disconnected Google Calendar");
}
function gcalSettings(){
  var r=el("div","set-r");
  r.appendChild(el("h3","","Google Calendar"));
  r.appendChild(el("p","","Connect your Google account once to automatically sync scheduled tasks and events and receive reminders."));
  var ar=el("div","acct-row");
  if(gcalConnected()){
    var ai=el("div","acct-info");
    var em=gcalCfg.connectedEmail||"Primary Google Calendar";
    ai.appendChild(el("span","user-av","G"));
    var am=el("div","user-meta");
    var sr=el("strong","",em);sr.appendChild(el("span","acct-badge","Connected"));
    am.appendChild(sr);
    am.appendChild(el("small","",gcalCfg.lastSync?"Last synced "+fmtDT(gcalCfg.lastSync):"Google Calendar linked"));
    ai.appendChild(am);ar.appendChild(ai);
    var btns=el("div","acct-pw-btns");
    var sb=el("button","acct-btn",gcalBusy?"Syncing\u2026":"Sync now");sb.type="button";sb.disabled=gcalBusy;
    sb.addEventListener("click",function(){gcalSyncAll(false);});
    var db=el("button","acct-btn danger","Disconnect");db.type="button";db.addEventListener("click",gcalDisconnect);
    btns.appendChild(sb);btns.appendChild(db);ar.appendChild(btns);
  }else{
    var ai2=el("div","acct-info");
    ai2.appendChild(el("span","user-av","G"));
    var canOAuth=!!(gcalEffectiveClientId()||(window.TaskMatrixDB&&TaskMatrixDB.isConfigured()));
    var am2=el("div","user-meta");
    am2.appendChild(el("strong","",gcalCfg.wasConnected?"Reconnect Google Calendar":"Not connected"));
    am2.appendChild(el("small","",canOAuth?(location.protocol==="file:"?"Available when hosted over HTTPS or localhost":"Sign in with Google to sync your tasks & events"):"Waiting for app owner Google OAuth setup"));
    ai2.appendChild(am2);ar.appendChild(ai2);
    var cb=el("button","acct-btn",gcalLoading?"Connecting\u2026":(gcalCfg.wasConnected?"Reconnect Google Calendar":"Connect Google Calendar"));
    cb.type="button";cb.disabled=gcalLoading||!canOAuth||location.protocol==="file:";
    cb.addEventListener("click",function(){gcalConnect(false);});
    ar.appendChild(cb);
  }
  r.appendChild(ar);
  var rg=el("div","set-group");rg.appendChild(el("span","set-lbl","Google alert"));
  var rt=el("div","ch-tabs");
  [[10,"10m"],[15,"15m"],[30,"30m"],[60,"1h"]].forEach(function(o){
    var b=el("button","ch-t"+(gcalCfg.reminderMin===o[0]?" on":""),o[1]);b.type="button";b.setAttribute("aria-pressed",gcalCfg.reminderMin===o[0]?"true":"false");
    b.addEventListener("click",function(){gcalCfg.reminderMin=o[0];sv(GCKEY,gcalCfg);renderSettings();});
    rt.appendChild(b);
  });
  rg.appendChild(rt);r.appendChild(rg);
  var info=gcalStatusInfo();
  if(gcalQueue.length||gcalNeedsReauth){
    r.appendChild(el("div","gcal-st",info.text));
  }
  return r;
}
