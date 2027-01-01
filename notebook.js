(function (root) {
  "use strict";

  var MAX_LOCAL_NOTEBOOKS = 30;
  var MAX_FILE_BYTES = 3_000_000;
  var LANGS = [
    ["auto", "Auto (match source/prompt)"],
    ["en-IN", "English (India)"],
    ["en-US", "English (US)"],
    ["hi-IN", "हिन्दी (Hindi)"],
    ["bn-IN", "বাংলা (Bengali)"],
    ["ta-IN", "தமிழ் (Tamil)"],
    ["te-IN", "తెలుగు (Telugu)"],
    ["mr-IN", "मराठी (Marathi)"],
    ["es-ES", "Español (Spanish)"],
    ["fr-FR", "Français (French)"],
    ["de-DE", "Deutsch (German)"],
    ["pt-BR", "Português (Portuguese)"],
    ["ar-SA", "العربية (Arabic)"],
    ["zh-CN", "中文 (Chinese)"],
    ["ja-JP", "日本語 (Japanese)"],
    ["ko-KR", "한국어 (Korean)"]
  ];

  var STUDIO_TOOLS = [
    { id: "audio_script", label: "Audio Overview", desc: "2-host podcast" },
    { id: "briefing", label: "Briefing Doc", desc: "Summary & actions" },
    { id: "study_guide", label: "Study Guide", desc: "Glossary & Q&A" },
    { id: "quiz", label: "Quiz", desc: "Interactive MCQs" },
    { id: "flashcards", label: "Flashcards", desc: "Flip deck" },
    { id: "mind_map", label: "Mind Map", desc: "Visual map" },
    { id: "faq", label: "FAQ", desc: "Key questions" },
    { id: "timeline", label: "Timeline", desc: "Dates & steps" },
    { id: "slides", label: "Slide Deck", desc: "Outline & notes" }
  ];

  var state = {
    notebooks: [],
    activeId: "",
    activeArtifactId: "",
    mobilePane: "chat", // "sources" | "chat" | "studio"
    addMode: "", // "" | "text" | "url" | "file" | "workspace"
    previewSourceId: "",
    highlightSourceId: "",
    busy: false,
    busyLabel: "",
    error: "",
    quizState: {}, // artId -> { answers: {}, done: false }
    cardState: {}, // artId -> { idx: 0, flipped: false, mastered: {}, order: [] }
    mapSel: null, // { title, detail }
    ttsAudioUrl: "",
    ttsForId: "",
    ttsBusy: false,
    speechPlaying: false,
    speechIdx: -1,
    speechRate: 1,
    speechArtId: "",
    cloudAvailable: false,
    callbacks: {
      getNotebooks: null,
      saveNotebooks: null,
      getWorkspace: null,
      sendRequest: null,
      onAddTask: null,
      onAddEvent: null,
      onOpenTask: null,
      onToast: null,
      rid: null
    }
  };

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    return n;
  }

  function newId() {
    if (typeof state.callbacks.rid === "function") return state.callbacks.rid();
    if (root.TaskMatrixDB && typeof root.TaskMatrixDB.uuid === "function") return root.TaskMatrixDB.uuid();
    return String(Date.now()) + Math.random().toString(36).slice(2, 8);
  }

  function toast(msg, opts) {
    if (typeof state.callbacks.onToast === "function") state.callbacks.onToast(msg, opts);
  }

  function activeNb() {
    for (var i = 0; i < state.notebooks.length; i++) {
      if (state.notebooks[i].id === state.activeId) return state.notebooks[i];
    }
    if (state.notebooks.length) {
      state.activeId = state.notebooks[0].id;
      return state.notebooks[0];
    }
    return null;
  }

  function persist() {
    if (typeof state.callbacks.saveNotebooks === "function") {
      try { state.callbacks.saveNotebooks(state.notebooks); } catch (e) {}
    }
  }

  var SAFE_LANG_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
  var CTRL_RE = /[\x00-\x1F\x7F]/;

  function safeSourceUrl(raw) {
    if (typeof raw !== "string") return "";
    var s = raw.trim();
    if (!s || s.length > 2048 || CTRL_RE.test(s)) return "";
    if (!/^https?:\/\//i.test(s)) return "";
    try {
      var u = new URL(s);
      if (u.protocol !== "https:" && u.protocol !== "http:") return "";
      return u.toString();
    } catch (e) {
      return "";
    }
  }

  function normNotebook(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var rawLang = typeof raw.language === "string" ? raw.language.trim().slice(0, 24) : "auto";
    var lang = (rawLang === "auto" || SAFE_LANG_RE.test(rawLang)) ? rawLang : "auto";
    return {
      id: String(raw.id || newId()),
      taskId: raw.taskId ? String(raw.taskId) : "",
      title: String(raw.title || "Untitled Notebook").trim().slice(0, 160) || "Untitled Notebook",
      summary: String(raw.summary || "").slice(0, 2000),
      language: lang,
      sources: Array.isArray(raw.sources) ? raw.sources.filter(function (s) { return s && typeof s === "object" && !Array.isArray(s); }).map(function (s, idx) {
        return {
          id: String(s.id || newId()),
          type: String(s.type || "text").slice(0, 24),
          title: String(s.title || ("Source " + (idx + 1))).slice(0, 180),
          content: String(s.content || "").slice(0, 100000),
          url: safeSourceUrl(s.url),
          mimeType: s.mimeType ? String(s.mimeType).slice(0, 120) : "",
          selected: s.selected !== false,
          ts: s.ts || Date.now()
        };
      }) : [],
      chat: Array.isArray(raw.chat) ? raw.chat.filter(function (m) {
        return m && typeof m === "object" && !Array.isArray(m);
      }).slice(-40) : [],
      artifacts: Array.isArray(raw.artifacts) ? raw.artifacts.filter(function (a) {
        return a && typeof a === "object" && !Array.isArray(a);
      }).slice(0, 40).map(function (a) {
        var copy = Object.assign({}, a);
        copy.payload = (a.payload && typeof a.payload === "object" && !Array.isArray(a.payload)) ? a.payload : {};
        return copy;
      }) : [],
      ts: raw.ts || Date.now()
    };
  }

  function revokeTtsAudio() {
    if (state.ttsAudioUrl) {
      try { URL.revokeObjectURL(state.ttsAudioUrl); } catch (e) {}
      state.ttsAudioUrl = "";
      state.ttsForId = "";
    }
  }

  function stopBrowserPodcast() {
    state.speechPlaying = false;
    state.speechIdx = -1;
    state.speechArtId = "";
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
  }

  function createNotebook(opts) {
    opts = opts || {};
    var nb = normNotebook({
      id: newId(),
      taskId: opts.taskId || "",
      title: opts.title || "Untitled Notebook",
      language: opts.language || "auto",
      sources: opts.sources || [],
      chat: [],
      artifacts: [],
      ts: Date.now()
    });
    state.notebooks.unshift(nb);
    if (state.notebooks.length > MAX_LOCAL_NOTEBOOKS) {
      state.notebooks = state.notebooks.slice(0, MAX_LOCAL_NOTEBOOKS);
    }
    state.activeId = nb.id;
    state.activeArtifactId = "";
    state.previewSourceId = "";
    state.error = "";
    persist();
    render();
    return nb;
  }

  function formatTaskAsSource(task) {
    var lines = ["Task: " + task.text];
    if (task.q) {
      var qNames = { "imp-long": "Do it now", "imp-short": "Schedule it", "low-long": "Delegate it", "low-short": "Eliminate it" };
      lines.push("Quadrant: " + (qNames[task.q] || task.q));
    }
    lines.push("Status: " + (task.done ? "Completed" : "Open"));
    if (task.due) lines.push("Due date: " + task.due);
    if (Array.isArray(task.subs) && task.subs.length) {
      lines.push("Subtasks:");
      task.subs.forEach(function (s) {
        lines.push("- [" + (s.done ? "x" : " ") + "] " + s.text);
      });
    }
    return lines.join("\n");
  }

  function openForTask(task) {
    if (!task || !task.id) return null;
    var existing = state.notebooks.filter(function (n) { return n.taskId === task.id; })[0];
    if (existing) {
      state.activeId = existing.id;
      var hasTaskSrc = existing.sources.some(function (s) { return s.type === "task"; });
      if (!hasTaskSrc) {
        existing.sources.unshift({
          id: newId(),
          type: "task",
          title: "Task: " + task.text,
          content: formatTaskAsSource(task),
          url: "",
          mimeType: "text/plain",
          selected: true,
          ts: Date.now()
        });
        persist();
      } else {
        existing.sources.forEach(function (s) {
          if (s.type === "task" && s.title.indexOf("Task: ") === 0) {
            s.title = "Task: " + task.text;
            s.content = formatTaskAsSource(task);
          }
        });
        persist();
      }
      render();
      return existing;
    }
    return createNotebook({
      taskId: task.id,
      title: task.text.slice(0, 80),
      sources: [{
        id: newId(),
        type: "task",
        title: "Task: " + task.text,
        content: formatTaskAsSource(task),
        url: "",
        mimeType: "text/plain",
        selected: true,
        ts: Date.now()
      }]
    });
  }

  function selectedSources(nb) {
    return (nb && nb.sources ? nb.sources : []).filter(function (s) { return s.selected !== false && s.content.trim(); });
  }

  function callApi(payload) {
    if (typeof state.callbacks.sendRequest !== "function") {
      var e = new Error("Notebook API is not connected.");
      e.userSafe = true;
      return Promise.reject(e);
    }
    return Promise.resolve(state.callbacks.sendRequest(payload));
  }

  function sendAsk(nb, rawQuestion) {
    var q = String(rawQuestion || "").trim();
    if (!q || state.busy || !nb) return;
    var srcs = selectedSources(nb);
    if (!srcs.length) {
      state.error = "Add and select at least one source first.";
      render();
      return;
    }
    state.error = "";
    state.busy = true;
    state.busyLabel = "Thinking from your sources…";
    nb.chat.push({ id: newId(), role: "user", text: q, ts: Date.now() });
    nb.ts = Date.now();
    persist();
    render();

    callApi({
      action: "ask",
      notebookTitle: nb.title,
      question: q,
      language: nb.language || "auto",
      sources: srcs.map(function (s) { return { id: s.id, title: s.title, content: s.content }; }),
      history: nb.chat.slice(-7, -1).map(function (m) { return { role: m.role, text: m.text }; })
    }).then(function (res) {
      state.busy = false;
      state.busyLabel = "";
      var d = (res && res.data) || {};
      nb.chat.push({
        id: newId(),
        role: "assistant",
        text: d.answer || "No answer returned.",
        citations: Array.isArray(d.citations) ? d.citations : [],
        follow_ups: Array.isArray(d.follow_ups) ? d.follow_ups : [],
        action_items: Array.isArray(d.action_items) ? d.action_items : [],
        ts: Date.now()
      });
      if (nb.chat.length > 40) nb.chat = nb.chat.slice(-40);
      nb.ts = Date.now();
      persist();
      render();
    }).catch(function (err) {
      state.busy = false;
      state.busyLabel = "";
      state.error = (err && err.userSafe && err.message) ? err.message : "Could not answer from your sources right now.";
      render();
    });
  }

  function generateArtifact(nb, toolId) {
    if (!nb || state.busy) return;
    var srcs = selectedSources(nb);
    if (!srcs.length) {
      state.error = "Add and select at least one source before generating Studio content.";
      render();
      return;
    }
    var tool = STUDIO_TOOLS.filter(function (t) { return t.id === toolId; })[0];
    state.error = "";
    state.busy = true;
    state.busyLabel = "Generating " + (tool ? tool.label : toolId) + "…";
    state.mobilePane = "studio";
    render();

    callApi({
      action: toolId,
      notebookTitle: nb.title,
      language: nb.language || "auto",
      sources: srcs.map(function (s) { return { id: s.id, title: s.title, content: s.content }; })
    }).then(function (res) {
      state.busy = false;
      state.busyLabel = "";
      var data = (res && res.data) || {};
      var art = {
        id: newId(),
        type: toolId,
        title: String(data.title || data.center || (tool ? tool.label : "Artifact")).slice(0, 180),
        payload: data,
        language: nb.language || data.language || "en-US",
        ts: Date.now()
      };
      nb.artifacts.unshift(art);
      if (nb.artifacts.length > 40) nb.artifacts = nb.artifacts.slice(0, 40);
      nb.ts = Date.now();
      state.activeArtifactId = art.id;
      if (toolId === "briefing" && data.executive_summary) {
        nb.summary = String(data.executive_summary).slice(0, 600);
      }
      persist();
      toast((tool ? tool.label : "Artifact") + " ready");
      render();
    }).catch(function (err) {
      state.busy = false;
      state.busyLabel = "";
      state.error = (err && err.userSafe && err.message) ? err.message : "Could not generate that artifact right now.";
      render();
    });
  }

  function artifactToMarkdown(art) {
    var p = (art && art.payload) || {};
    var lines = ["# " + (art.title || "Notebook Artifact"), ""];
    if (art.type === "briefing") {
      if (p.executive_summary) lines.push("## Executive Summary", p.executive_summary, "");
      if (Array.isArray(p.key_themes) && p.key_themes.length) {
        lines.push("## Key Themes");
        p.key_themes.forEach(function (t) { lines.push("- **" + t.heading + "**: " + t.summary); });
        lines.push("");
      }
      if (Array.isArray(p.takeaways) && p.takeaways.length) {
        lines.push("## Takeaways");
        p.takeaways.forEach(function (t) { lines.push("- " + t); });
        lines.push("");
      }
      if (Array.isArray(p.action_items) && p.action_items.length) {
        lines.push("## Action Items");
        p.action_items.forEach(function (t) { lines.push("- [ ] " + t); });
      }
    } else if (art.type === "study_guide") {
      if (p.overview) lines.push(p.overview, "");
      if (Array.isArray(p.glossary)) {
        lines.push("## Glossary");
        p.glossary.forEach(function (g) { lines.push("- **" + g.term + "**: " + g.definition); });
        lines.push("");
      }
      if (Array.isArray(p.review_questions)) {
        lines.push("## Review Questions");
        p.review_questions.forEach(function (q, i) { lines.push((i + 1) + ". **" + q.question + "**\n   " + q.answer); });
      }
    } else if (art.type === "faq") {
      (p.items || []).forEach(function (it) { lines.push("**Q: " + it.question + "**", it.answer, ""); });
    } else if (art.type === "timeline") {
      (p.events || []).forEach(function (ev) { lines.push("- **" + ev.when + "** — " + ev.title + ": " + ev.detail); });
    } else if (art.type === "audio_script") {
      (p.segments || []).forEach(function (s) { lines.push("**" + s.speaker + ":** " + s.text, ""); });
    } else if (art.type === "slides") {
      (p.slides || []).forEach(function (sl, i) {
        lines.push("## Slide " + (i + 1) + ": " + sl.title);
        (sl.bullets || []).forEach(function (b) { lines.push("- " + b); });
        if (sl.speaker_notes) lines.push("\n*Notes:* " + sl.speaker_notes);
        lines.push("");
      });
    } else if (art.type === "quiz") {
      (p.questions || []).forEach(function (q, i) {
        lines.push((i + 1) + ". " + q.question);
        (q.options || []).forEach(function (o, oi) { lines.push("   " + (oi === q.correct_index ? "[x]" : "[ ]") + " " + o); });
        if (q.explanation) lines.push("   *" + q.explanation + "*");
      });
    } else if (art.type === "flashcards") {
      (p.cards || []).forEach(function (c, i) { lines.push((i + 1) + ". **" + c.front + "** → " + c.back); });
    } else if (art.type === "mind_map") {
      lines.push("## " + (p.center || art.title), p.summary || "", "");
      (p.branches || []).forEach(function (b) {
        lines.push("### " + b.title, b.detail || "");
        (b.children || []).forEach(function (c) { lines.push("- " + c); });
        lines.push("");
      });
    } else if (p.text) {
      lines.push(p.text);
    }
    return lines.join("\n");
  }

  function downloadFile(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    } catch (e) {
      toast("Could not download file.");
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast("Copied to clipboard"); }).catch(function () { toast("Copy failed"); });
    } else {
      toast("Clipboard unavailable");
    }
  }

  var SAFE_BLOB_AUDIO_MIMES = ["audio/wav", "audio/mpeg", "audio/ogg", "audio/webm", "audio/mp4"];

  function base64ToBlobUrl(b64, mime) {
    var cleanMime = String(mime || "audio/wav").split(";")[0].trim().toLowerCase();
    var safeMime = SAFE_BLOB_AUDIO_MIMES.indexOf(cleanMime) >= 0 ? cleanMime : "audio/wav";
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: safeMime }));
  }

  function playBrowserPodcast(art) {
    var segs = (art && art.payload && Array.isArray(art.payload.segments)) ? art.payload.segments : [];
    if (!segs.length || !window.speechSynthesis) {
      toast("Speech playback isn't supported in this browser.");
      return;
    }
    stopBrowserPodcast();
    state.speechPlaying = true;
    state.speechArtId = art.id;
    var voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    var targetLang = (art.language && art.language !== "auto") ? art.language.toLowerCase() : "";
    var pref = targetLang ? targetLang.split("-")[0] : "";
    var matched = pref ? voices.filter(function (v) { return v.lang && v.lang.toLowerCase().indexOf(pref) === 0; }) : voices;
    var vA = matched[0] || voices[0] || null;
    var vB = matched[1] || matched[0] || voices[1] || voices[0] || null;

    function speakTurn(idx) {
      if (!state.speechPlaying || idx >= segs.length) {
        stopBrowserPodcast();
        render();
        return;
      }
      state.speechIdx = idx;
      render();
      var seg = segs[idx];
      var u = new SpeechSynthesisUtterance(seg.text);
      if (targetLang) u.lang = targetLang;
      u.voice = seg.speaker === "Maya" ? vB : vA;
      u.rate = state.speechRate || 1;
      u.pitch = seg.speaker === "Maya" ? 1.06 : 0.94;
      u.onend = function () { if (state.speechPlaying) speakTurn(idx + 1); };
      u.onerror = function () { if (state.speechPlaying) speakTurn(idx + 1); };
      window.speechSynthesis.speak(u);
    }
    speakTurn(0);
  }

  function generateStudioTts(art) {
    if (!art || state.ttsBusy) return;
    var segs = (art.payload && Array.isArray(art.payload.segments)) ? art.payload.segments : [];
    if (!segs.length) return;
    state.ttsBusy = true;
    state.error = "";
    render();
    callApi({
      action: "audio_tts",
      language: art.language && art.language !== "auto" ? art.language : "",
      segments: segs
    }).then(function (res) {
      state.ttsBusy = false;
      if (res && res.audioBase64) {
        revokeTtsAudio();
        state.ttsAudioUrl = base64ToBlobUrl(res.audioBase64, res.mimeType || "audio/wav");
        state.ttsForId = art.id;
        toast("Studio WAV audio ready!");
      } else {
        toast("Switching to instant browser voices.");
        playBrowserPodcast(art);
      }
      render();
    }).catch(function (err) {
      state.ttsBusy = false;
      var msg = (err && err.userSafe && err.message) ? err.message : "Studio TTS unavailable — using browser voices.";
      toast(msg);
      playBrowserPodcast(art);
      render();
    });
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var r = String(fr.result || "");
        var c = r.indexOf(",");
        resolve(c >= 0 ? r.slice(c + 1) : r);
      };
      fr.onerror = function () { reject(fr.error || new Error("Read failed")); };
      fr.readAsDataURL(file);
    });
  }

  function renderAddSourceDrawer(nb, parent) {
    if (!state.addMode) return;
    var box = el("div", "nb-add-box");
    var tabs = el("div", "nb-add-tabs");
    [["text", "Text"], ["url", "Web URL"], ["file", "File"], ["workspace", "Tasks/Notes"]].forEach(function (pair) {
      var b = el("button", "ch-t" + (state.addMode === pair[0] ? " on" : ""), pair[1]);
      b.type = "button";
      b.addEventListener("click", function () { state.addMode = pair[0]; render(); });
      tabs.appendChild(b);
    });
    var closeB = el("button", "nb-mini-x", "×");
    closeB.type = "button";
    closeB.setAttribute("aria-label", "Close add source");
    closeB.addEventListener("click", function () { state.addMode = ""; render(); });
    tabs.appendChild(closeB);
    box.appendChild(tabs);

    if (state.addMode === "text") {
      var tIn = el("input", "nb-in"); tIn.type = "text"; tIn.maxLength = 140; tIn.placeholder = "Source title";
      var ta = el("textarea", "nb-ta"); ta.rows = 5; ta.maxLength = 60000; ta.placeholder = "Paste notes, syllabus, article text, or transcript…";
      var addB = el("button", "nb-btn-pri", "Add source"); addB.type = "button";
      addB.addEventListener("click", function () {
        var content = ta.value.trim();
        if (!content) { toast("Paste some text first."); return; }
        nb.sources.push({ id: newId(), type: "text", title: tIn.value.trim() || "Pasted note", content: content, url: "", mimeType: "text/plain", selected: true, ts: Date.now() });
        state.addMode = "";
        nb.ts = Date.now();
        persist();
        render();
      });
      box.appendChild(tIn); box.appendChild(ta); box.appendChild(addB);
    } else if (state.addMode === "url") {
      var uIn = el("input", "nb-in"); uIn.type = "url"; uIn.placeholder = "https://example.com/article";
      var fBtn = el("button", "nb-btn-pri", state.busy ? "Importing…" : "Import page"); fBtn.type = "button"; fBtn.disabled = state.busy;
      fBtn.addEventListener("click", function () {
        var raw = uIn.value.trim();
        if (!raw) return;
        state.busy = true; state.busyLabel = "Reading webpage…"; state.error = ""; render();
        callApi({ action: "fetch_url", url: raw }).then(function (res) {
          state.busy = false; state.busyLabel = "";
          if (!res || !res.content) throw new Error("No readable content returned.");
          nb.sources.push({ id: newId(), type: "url", title: res.title || raw, content: res.content, url: res.url || raw, mimeType: "text/html", selected: true, ts: Date.now() });
          state.addMode = ""; nb.ts = Date.now(); persist(); toast("URL imported"); render();
        }).catch(function (err) {
          state.busy = false; state.busyLabel = "";
          state.error = (err && err.userSafe && err.message) ? err.message : "Could not import that URL.";
          render();
        });
      });
      box.appendChild(uIn);
      box.appendChild(el("small", "nb-hint", "Imports readable text from public web pages. Private/local URLs are blocked."));
      box.appendChild(fBtn);
    } else if (state.addMode === "file") {
      var fi = document.createElement("input");
      fi.type = "file";
      fi.className = "nb-file-in";
      fi.accept = ".txt,.md,.csv,.json,.pdf,image/png,image/jpeg,image/webp,audio/*";
      fi.addEventListener("change", function () {
        var file = fi.files && fi.files[0];
        if (!file) return;
        if (file.size > MAX_FILE_BYTES) {
          state.error = "File is too large (keep uploads under 3 MB).";
          render();
          return;
        }
        var lower = (file.name || "").toLowerCase();
        var isPlain = /\.(txt|md|csv|json)$/.test(lower) || (file.type && file.type.indexOf("text/") === 0);
        if (isPlain) {
          file.text().then(function (txt) {
            nb.sources.push({ id: newId(), type: "file", title: file.name, content: txt.slice(0, 60000), url: "", mimeType: file.type || "text/plain", selected: true, ts: Date.now() });
            state.addMode = ""; nb.ts = Date.now(); persist(); toast("Added " + file.name); render();
          });
        } else {
          state.busy = true; state.busyLabel = "Reading " + file.name + " with Gemini…"; state.error = ""; render();
          fileToBase64(file).then(function (b64) {
            return callApi({ action: "extract_source", file: { name: file.name, mimeType: file.type || "application/pdf", data: b64 } });
          }).then(function (res) {
            state.busy = false; state.busyLabel = "";
            nb.sources.push({ id: newId(), type: "file", title: (res && res.title) || file.name, content: res.content || "", url: "", mimeType: res.mimeType || file.type, selected: true, ts: Date.now() });
            state.addMode = ""; nb.ts = Date.now(); persist(); toast("Extracted " + file.name); render();
          }).catch(function (err) {
            state.busy = false; state.busyLabel = "";
            state.error = (err && err.userSafe && err.message) ? err.message : "Could not extract text from that file.";
            render();
          });
        }
      });
      box.appendChild(el("small", "nb-hint", "Upload TXT, MD, CSV, JSON, PDF, image, or short audio (max 3 MB). Gemini extracts text once so your notebook stays fast."));
      box.appendChild(fi);
    } else if (state.addMode === "workspace") {
      var ws = typeof state.callbacks.getWorkspace === "function" ? state.callbacks.getWorkspace() : { tasks: [], notes: [], projects: [] };
      var list = el("div", "nb-ws-list");
      (ws.tasks || []).slice(0, 12).forEach(function (t) {
        var b = el("button", "nb-ws-item", "Task: " + t.text);
        b.type = "button";
        b.addEventListener("click", function () {
          nb.sources.push({ id: newId(), type: "task", title: "Task: " + t.text, content: formatTaskAsSource(t), url: "", mimeType: "text/plain", selected: true, ts: Date.now() });
          state.addMode = ""; nb.ts = Date.now(); persist(); toast("Task attached"); render();
        });
        list.appendChild(b);
      });
      (ws.notes || []).slice(0, 10).forEach(function (n) {
        var txt = (n.body || n.text || "").trim();
        if (!txt && !n.title) return;
        var b = el("button", "nb-ws-item", "Note: " + (n.title || txt.slice(0, 36)));
        b.type = "button";
        b.addEventListener("click", function () {
          nb.sources.push({ id: newId(), type: "note", title: "Note: " + (n.title || "Quick note"), content: (n.title ? n.title + "\n\n" : "") + txt, url: "", mimeType: "text/plain", selected: true, ts: Date.now() });
          state.addMode = ""; nb.ts = Date.now(); persist(); toast("Note attached"); render();
        });
        list.appendChild(b);
      });
      (ws.projects || []).slice(0, 8).forEach(function (pr) {
        var b = el("button", "nb-ws-item", "Project: " + (pr.name || "Untitled"));
        b.type = "button";
        b.addEventListener("click", function () {
          var body = "Project: " + (pr.name || "") + (pr.due ? "\nDue: " + pr.due : "") + "\n" +
            (pr.tasks || []).map(function (pt) { return "- [" + (pt.done ? "x" : " ") + "] " + (pt.text || pt.title || ""); }).join("\n");
          nb.sources.push({ id: newId(), type: "project", title: "Project: " + (pr.name || "Untitled"), content: body, url: "", mimeType: "text/plain", selected: true, ts: Date.now() });
          state.addMode = ""; nb.ts = Date.now(); persist(); toast("Project attached"); render();
        });
        list.appendChild(b);
      });
      if (!list.children.length) list.appendChild(el("small", "nb-hint", "No tasks, notes, or projects yet."));
      box.appendChild(list);
    }

    parent.appendChild(box);
  }

  function renderMindMap(art, body) {
    var p = art.payload || {};
    var branches = Array.isArray(p.branches) ? p.branches : [];
    var NS = "http://www.w3.org/2000/svg";
    var W = 440;
    var rowH = 74;
    var H = Math.max(240, branches.length * rowH + 60);
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("class", "nb-mind-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Mind map: " + (p.center || art.title));

    function svgNode(tag, attrs) {
      var n = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      return n;
    }

    var cx = 92;
    var cy = Math.round(H / 2);
    branches.forEach(function (br, i) {
      var by = 40 + i * rowH;
      var bx = 248;
      var path = svgNode("path", {
        d: "M" + (cx + 58) + " " + cy + " C " + (cx + 100) + " " + cy + ", " + (bx - 42) + " " + by + ", " + bx + " " + by,
        class: "mm-line"
      });
      svg.appendChild(path);

      var g = svgNode("g", { class: "mm-node" });
      var rect = svgNode("rect", { x: bx, y: by - 19, width: 176, height: 38, rx: 10, class: "mm-branch" });
      var tx = svgNode("text", { x: bx + 10, y: by + 4, class: "mm-tx" });
      tx.textContent = String(br.title || "").slice(0, 26);
      g.appendChild(rect);
      g.appendChild(tx);
      g.addEventListener("click", function () {
        state.mapSel = { title: br.title, detail: br.detail, children: br.children || [] };
        render();
      });
      svg.appendChild(g);
    });

    var cg = svgNode("g", { class: "mm-center-g" });
    cg.appendChild(svgNode("rect", { x: cx - 72, y: cy - 26, width: 144, height: 52, rx: 14, class: "mm-center" }));
    var ct = svgNode("text", { x: cx, y: cy + 5, "text-anchor": "middle", class: "mm-center-tx" });
    ct.textContent = String(p.center || art.title).slice(0, 18);
    cg.appendChild(ct);
    cg.addEventListener("click", function () {
      state.mapSel = { title: p.center || art.title, detail: p.summary || "", children: [] };
      render();
    });
    svg.appendChild(cg);

    body.appendChild(svg);

    var sel = state.mapSel || (branches[0] ? { title: branches[0].title, detail: branches[0].detail, children: branches[0].children || [] } : null);
    if (sel) {
      var detail = el("div", "nb-mm-detail");
      detail.appendChild(el("strong", "", sel.title));
      if (sel.detail) detail.appendChild(el("p", "", sel.detail));
      if (sel.children && sel.children.length) {
        var ul = el("ul", "nb-list");
        sel.children.forEach(function (ch) {
          var li = el("li");
          li.appendChild(el("span", "", ch));
          if (typeof state.callbacks.onAddTask === "function") {
            var tb = el("button", "nb-inline-btn", "+ Task");
            tb.type = "button";
            tb.addEventListener("click", function () { state.callbacks.onAddTask(ch, "imp-short"); });
            li.appendChild(tb);
          }
          ul.appendChild(li);
        });
        detail.appendChild(ul);
      }
      var actRow = el("div", "nb-row-acts");
      var askB = el("button", "nb-btn-soft", "Explain in chat");
      askB.type = "button";
      askB.addEventListener("click", function () {
        var nb = activeNb();
        if (nb) { state.mobilePane = "chat"; sendAsk(nb, "Explain \"" + sel.title + "\" in detail from my sources."); }
      });
      actRow.appendChild(askB);
      detail.appendChild(actRow);
      body.appendChild(detail);
    }
  }

  function renderQuiz(art, body) {
    var qs = (art.payload && Array.isArray(art.payload.questions)) ? art.payload.questions : [];
    if (!qs.length) { body.appendChild(el("p", "nb-hint", "No quiz questions generated.")); return; }
    if (!state.quizState[art.id]) state.quizState[art.id] = { answers: {} };
    var qsState = state.quizState[art.id];
    var answeredCount = Object.keys(qsState.answers).length;
    var rightCount = 0;
    qs.forEach(function (q, i) { if (qsState.answers[i] === q.correct_index) rightCount++; });

    var bar = el("div", "nb-quiz-bar");
    bar.appendChild(el("strong", "", "Score: " + rightCount + " / " + qs.length + " (" + answeredCount + " answered)"));
    var resetB = el("button", "nb-btn-soft", "Retake");
    resetB.type = "button";
    resetB.addEventListener("click", function () { state.quizState[art.id] = { answers: {} }; render(); });
    bar.appendChild(resetB);
    body.appendChild(bar);

    qs.forEach(function (q, qi) {
      var card = el("div", "nb-quiz-q");
      card.appendChild(el("div", "nb-quiz-stem", (qi + 1) + ". " + q.question));
      var picked = qsState.answers[qi];
      var opts = el("div", "nb-quiz-opts");
      (q.options || []).forEach(function (opt, oi) {
        var cls = "nb-quiz-opt";
        if (picked !== undefined) {
          if (oi === q.correct_index) cls += " is-ok";
          else if (oi === picked) cls += " is-bad";
        }
        var b = el("button", cls, opt);
        b.type = "button";
        b.addEventListener("click", function () {
          if (qsState.answers[qi] !== undefined) return;
          qsState.answers[qi] = oi;
          render();
        });
        opts.appendChild(b);
      });
      card.appendChild(opts);
      if (picked !== undefined && q.explanation) {
        card.appendChild(el("p", "nb-quiz-exp", q.explanation + (q.source_index ? " [Source " + q.source_index + "]" : "")));
      }
      body.appendChild(card);
    });
  }

  function renderFlashcards(art, body) {
    var cards = (art.payload && Array.isArray(art.payload.cards)) ? art.payload.cards : [];
    if (!cards.length) { body.appendChild(el("p", "nb-hint", "No flashcards generated.")); return; }
    if (!state.cardState[art.id]) {
      state.cardState[art.id] = { idx: 0, flipped: false, mastered: {}, order: cards.map(function (_, i) { return i; }) };
    }
    var cs = state.cardState[art.id];
    var realIdx = cs.order[cs.idx] !== undefined ? cs.order[cs.idx] : 0;
    var card = cards[realIdx];
    var masteredCnt = Object.keys(cs.mastered).filter(function (k) { return cs.mastered[k]; }).length;

    body.appendChild(el("div", "nb-fc-meta", "Card " + (cs.idx + 1) + " / " + cards.length + " · " + masteredCnt + " mastered"));

    var flipBtn = el("button", "nb-flashcard" + (cs.flipped ? " is-flipped" : ""));
    flipBtn.type = "button";
    flipBtn.setAttribute("aria-label", cs.flipped ? "Show question front" : "Flip to reveal answer");
    flipBtn.appendChild(el("span", "nb-fc-tag", cs.flipped ? "Answer" : (card.tag || "Question")));
    flipBtn.appendChild(el("span", "nb-fc-tx", cs.flipped ? card.back : card.front));
    flipBtn.appendChild(el("small", "nb-fc-tap", "Tap to flip"));
    flipBtn.addEventListener("click", function () { cs.flipped = !cs.flipped; render(); });
    body.appendChild(flipBtn);

    var nav = el("div", "nb-row-acts");
    var prev = el("button", "nb-btn-soft", "← Prev"); prev.type = "button";
    prev.addEventListener("click", function () { cs.idx = (cs.idx - 1 + cs.order.length) % cs.order.length; cs.flipped = false; render(); });
    var got = el("button", "nb-btn-pri", cs.mastered[realIdx] ? "Got it ✓" : "Mark got it"); got.type = "button";
    got.addEventListener("click", function () { cs.mastered[realIdx] = !cs.mastered[realIdx]; render(); });
    var next = el("button", "nb-btn-soft", "Next →"); next.type = "button";
    next.addEventListener("click", function () { cs.idx = (cs.idx + 1) % cs.order.length; cs.flipped = false; render(); });
    var shuf = el("button", "nb-btn-soft", "Shuffle"); shuf.type = "button";
    shuf.addEventListener("click", function () {
      for (var i = cs.order.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = cs.order[i]; cs.order[i] = cs.order[j]; cs.order[j] = tmp;
      }
      cs.idx = 0; cs.flipped = false; render();
    });
    nav.appendChild(prev); nav.appendChild(got); nav.appendChild(next); nav.appendChild(shuf);
    body.appendChild(nav);
  }

  function renderAudioOverview(art, body) {
    var p = art.payload || {};
    var segs = Array.isArray(p.segments) ? p.segments : [];
    if (p.summary) body.appendChild(el("p", "nb-art-p", p.summary));

    var ctrl = el("div", "nb-audio-ctrl");
    var ttsBtn = el("button", "nb-btn-pri", state.ttsBusy ? "Generating WAV…" : "Generate Studio Audio");
    ttsBtn.type = "button";
    ttsBtn.disabled = state.ttsBusy;
    ttsBtn.addEventListener("click", function () { generateStudioTts(art); });
    ctrl.appendChild(ttsBtn);

    var isThisPlaying = state.speechPlaying && state.speechArtId === art.id;
    var playB = el("button", "nb-btn-soft", isThisPlaying ? "Stop voices" : "Play browser voices");
    playB.type = "button";
    playB.addEventListener("click", function () {
      if (isThisPlaying) { stopBrowserPodcast(); render(); }
      else playBrowserPodcast(art);
    });
    ctrl.appendChild(playB);

    var spd = el("select", "nb-spd");
    spd.setAttribute("aria-label", "Playback speed");
    [0.85, 1, 1.2, 1.4].forEach(function (r) {
      var o = el("option", "", r + "×");
      o.value = String(r);
      if (state.speechRate === r) o.selected = true;
      spd.appendChild(o);
    });
    spd.addEventListener("change", function () { state.speechRate = Number(spd.value) || 1; });
    ctrl.appendChild(spd);
    body.appendChild(ctrl);

    if (state.ttsAudioUrl && state.ttsForId === art.id) {
      var aud = document.createElement("audio");
      aud.controls = true;
      aud.className = "nb-audio-el";
      aud.src = state.ttsAudioUrl;
      body.appendChild(aud);
      var dlW = el("button", "nb-btn-soft", "Download .wav");
      dlW.type = "button";
      dlW.addEventListener("click", function () {
        var a = document.createElement("a");
        a.href = state.ttsAudioUrl;
        a.download = ((art.title || "audio-overview").replace(/[^\w\-]+/g, "_") || "audio-overview") + ".wav";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      });
      body.appendChild(dlW);
    }

    var tx = el("div", "nb-transcript");
    segs.forEach(function (seg, i) {
      var row = el("div", "nb-turn" + (seg.speaker === "Maya" ? " is-maya" : "") + (isThisPlaying && state.speechIdx === i ? " is-now" : ""));
      row.appendChild(el("strong", "", seg.speaker));
      row.appendChild(el("p", "", seg.text));
      tx.appendChild(row);
    });
    body.appendChild(tx);
  }

  function renderArtifactView(nb, art, parent) {
    var box = el("div", "nb-art-view");
    var hd = el("div", "nb-art-hd");
    hd.appendChild(el("strong", "", art.title));
    var acts = el("div", "nb-art-acts");
    var cp = el("button", "nb-mini-btn", "Copy"); cp.type = "button";
    cp.addEventListener("click", function () { copyText(artifactToMarkdown(art)); });
    var md = el("button", "nb-mini-btn", ".md"); md.type = "button";
    md.addEventListener("click", function () {
      downloadFile((art.title || "notebook").replace(/[^\w\-]+/g, "_") + ".md", artifactToMarkdown(art), "text/markdown;charset=utf-8");
    });
    var del = el("button", "nb-mini-btn is-del", "×"); del.type = "button";
    del.setAttribute("aria-label", "Delete artifact");
    del.addEventListener("click", function () {
      if (state.ttsForId === art.id) revokeTtsAudio();
      if (state.speechArtId === art.id) stopBrowserPodcast();
      nb.artifacts = nb.artifacts.filter(function (a) { return a.id !== art.id; });
      if (state.activeArtifactId === art.id) state.activeArtifactId = nb.artifacts[0] ? nb.artifacts[0].id : "";
      persist();
      render();
    });
    acts.appendChild(cp); acts.appendChild(md); acts.appendChild(del);
    hd.appendChild(acts);
    box.appendChild(hd);

    var body = el("div", "nb-art-body");
    var p = art.payload || {};
    if (art.type === "quiz") renderQuiz(art, body);
    else if (art.type === "flashcards") renderFlashcards(art, body);
    else if (art.type === "mind_map") renderMindMap(art, body);
    else if (art.type === "audio_script") renderAudioOverview(art, body);
    else if (art.type === "briefing") {
      if (p.executive_summary) body.appendChild(el("p", "nb-art-p", p.executive_summary));
      if (Array.isArray(p.key_themes) && p.key_themes.length) {
        body.appendChild(el("h4", "", "Key themes"));
        p.key_themes.forEach(function (t) {
          var th = el("div", "nb-card-sm");
          th.appendChild(el("strong", "", t.heading));
          th.appendChild(el("p", "", t.summary));
          body.appendChild(th);
        });
      }
      if (Array.isArray(p.takeaways) && p.takeaways.length) {
        body.appendChild(el("h4", "", "Takeaways"));
        var tul = el("ul", "nb-list");
        p.takeaways.forEach(function (t) { tul.appendChild(el("li", "", t)); });
        body.appendChild(tul);
      }
      if (Array.isArray(p.action_items) && p.action_items.length) {
        body.appendChild(el("h4", "", "Action items → Task Matrix"));
        var aul = el("ul", "nb-list");
        p.action_items.forEach(function (t) {
          var li = el("li");
          li.appendChild(el("span", "", t));
          if (typeof state.callbacks.onAddTask === "function") {
            var tb = el("button", "nb-inline-btn", "+ Task"); tb.type = "button";
            tb.addEventListener("click", function () { state.callbacks.onAddTask(t, "imp-short"); });
            li.appendChild(tb);
          }
          aul.appendChild(li);
        });
        body.appendChild(aul);
      }
    } else if (art.type === "study_guide") {
      if (p.overview) body.appendChild(el("p", "nb-art-p", p.overview));
      if (Array.isArray(p.glossary) && p.glossary.length) {
        body.appendChild(el("h4", "", "Glossary"));
        p.glossary.forEach(function (g) {
          var gd = el("div", "nb-card-sm");
          gd.appendChild(el("strong", "", g.term));
          gd.appendChild(el("p", "", g.definition));
          body.appendChild(gd);
        });
      }
      if (Array.isArray(p.review_questions) && p.review_questions.length) {
        body.appendChild(el("h4", "", "Review questions"));
        p.review_questions.forEach(function (q, i) {
          var det = document.createElement("details");
          det.className = "nb-faq";
          var sum = el("summary", "", (i + 1) + ". " + q.question);
          det.appendChild(sum);
          det.appendChild(el("p", "", q.answer));
          body.appendChild(det);
        });
      }
    } else if (art.type === "faq") {
      (p.items || []).forEach(function (it) {
        var det = document.createElement("details");
        det.className = "nb-faq";
        det.open = true;
        det.appendChild(el("summary", "", it.question));
        det.appendChild(el("p", "", it.answer + (it.source_index ? " [Source " + it.source_index + "]" : "")));
        body.appendChild(det);
      });
    } else if (art.type === "timeline") {
      (p.events || []).forEach(function (ev) {
        var row = el("div", "nb-card-sm");
        row.appendChild(el("span", "nb-pill", ev.when || ev.iso_date || "Step"));
        row.appendChild(el("strong", "", ev.title));
        row.appendChild(el("p", "", ev.detail));
        var actsR = el("div", "nb-row-acts");
        if (typeof state.callbacks.onAddTask === "function") {
          var bt = el("button", "nb-inline-btn", "+ Task"); bt.type = "button";
          bt.addEventListener("click", function () { state.callbacks.onAddTask(ev.title, "imp-short", ev.iso_date || ""); });
          actsR.appendChild(bt);
        }
        if (ev.iso_date && typeof state.callbacks.onAddEvent === "function") {
          var be = el("button", "nb-inline-btn", "+ Event"); be.type = "button";
          be.addEventListener("click", function () { state.callbacks.onAddEvent(ev.title, ev.iso_date); });
          actsR.appendChild(be);
        }
        if (actsR.children.length) row.appendChild(actsR);
        body.appendChild(row);
      });
    } else if (art.type === "slides") {
      (p.slides || []).forEach(function (sl, i) {
        var sc = el("div", "nb-card-sm");
        sc.appendChild(el("span", "nb-pill", "Slide " + (i + 1)));
        sc.appendChild(el("strong", "", sl.title));
        var ul = el("ul", "nb-list");
        (sl.bullets || []).forEach(function (b) { ul.appendChild(el("li", "", b)); });
        sc.appendChild(ul);
        if (sl.speaker_notes) sc.appendChild(el("small", "nb-hint", "Notes: " + sl.speaker_notes));
        body.appendChild(sc);
      });
    } else {
      body.appendChild(el("p", "nb-art-p", p.text || ""));
    }

    box.appendChild(body);
    parent.appendChild(box);
  }

  function render() {
    var box = document.getElementById("notebook-content");
    if (!box) return;
    box.innerHTML = "";

    var nb = activeNb();
    var hdr = el("div", "nb-head");
    var tWrap = el("div");
    tWrap.appendChild(el("h1", "", "Gemini Notebook"));
    tWrap.appendChild(el("p", "sub", "NotebookLM-style grounded research, Study Guides, Quizzes, Flashcards, Mind Maps & 2-host Audio Overviews — powered by your Gemini API."));
    hdr.appendChild(tWrap);

    var ext = el("a", "nb-ext-link", "Open official Gemini Notebook \u2197");
    ext.href = "https://notebooklm.google.com/";
    ext.target = "_blank";
    ext.rel = "noopener noreferrer";
    hdr.appendChild(ext);
    box.appendChild(hdr);

    // Toolbar
    var bar = el("div", "nb-bar");
    var sel = el("select", "nb-select");
    sel.setAttribute("aria-label", "Select notebook");
    if (!state.notebooks.length) {
      var opt0 = el("option", "", "No notebooks yet");
      opt0.value = "";
      sel.appendChild(opt0);
    } else {
      state.notebooks.forEach(function (n) {
        var o = el("option", "", n.title + (n.taskId ? " (Task)" : ""));
        o.value = n.id;
        if (nb && n.id === nb.id) o.selected = true;
        sel.appendChild(o);
      });
    }
    sel.addEventListener("change", function () {
      state.activeId = sel.value;
      state.activeArtifactId = "";
      state.previewSourceId = "";
      state.error = "";
      revokeTtsAudio();
      stopBrowserPodcast();
      render();
    });
    bar.appendChild(sel);

    var newB = el("button", "nb-btn-pri", "+ New notebook");
    newB.type = "button";
    newB.addEventListener("click", function () {
      createNotebook({ title: "Notebook " + (state.notebooks.length + 1) });
      state.addMode = "text";
      render();
    });
    bar.appendChild(newB);

    if (nb) {
      var lSel = el("select", "nb-select nb-lang-sel");
      lSel.setAttribute("aria-label", "Output language");
      LANGS.forEach(function (pair) {
        var o = el("option", "", pair[1]);
        o.value = pair[0];
        if ((nb.language || "auto") === pair[0]) o.selected = true;
        lSel.appendChild(o);
      });
      lSel.addEventListener("change", function () { nb.language = lSel.value; persist(); });
      bar.appendChild(lSel);

      var renB = el("button", "nb-btn-soft", "Rename");
      renB.type = "button";
      renB.addEventListener("click", function () {
        var next = window.prompt("Rename notebook:", nb.title);
        if (next && next.trim()) { nb.title = next.trim().slice(0, 140); nb.ts = Date.now(); persist(); render(); }
      });
      bar.appendChild(renB);

      var delB = el("button", "nb-btn-soft is-del", "Delete");
      delB.type = "button";
      delB.addEventListener("click", function () {
        var snap = JSON.parse(JSON.stringify(state.notebooks));
        var oldId = nb.id;
        revokeTtsAudio();
        stopBrowserPodcast();
        state.notebooks = state.notebooks.filter(function (x) { return x.id !== oldId; });
        state.activeId = state.notebooks[0] ? state.notebooks[0].id : "";
        state.activeArtifactId = "";
        persist();
        render();
        toast("Notebook deleted", { actionLabel: "Undo", onAction: function () {
          state.notebooks = snap;
          state.activeId = oldId;
          persist();
          render();
        }});
      });
      bar.appendChild(delB);

      if (nb.taskId && typeof state.callbacks.onOpenTask === "function") {
        var lk = el("button", "nb-btn-soft", "Open linked task");
        lk.type = "button";
        lk.addEventListener("click", function () { state.callbacks.onOpenTask(nb.taskId); });
        bar.appendChild(lk);
      }
    }

    var syncPill = el("span", "nb-sync-pill" + (state.cloudAvailable ? " is-cloud" : ""), state.cloudAvailable ? "Cloud sync" : "Local cache");
    syncPill.title = state.cloudAvailable
      ? "Synced with Supabase (005_notebooks.sql)"
      : "Saved per user on this browser. Run supabase/migrations/005_notebooks.sql to enable cross-device cloud sync.";
    bar.appendChild(syncPill);
    box.appendChild(bar);

    if (state.error) {
      var err = el("div", "nb-err", state.error);
      err.setAttribute("role", "alert");
      box.appendChild(err);
    }
    if (state.busy && state.busyLabel) {
      var bs = el("div", "nb-busy");
      bs.appendChild(el("span", "copilot-spin"));
      bs.appendChild(el("span", "", state.busyLabel));
      box.appendChild(bs);
    }

    if (!nb) {
      var empty = el("div", "nb-empty-hero");
      empty.appendChild(el("h2", "", "Create your first AI research notebook"));
      empty.appendChild(el("p", "", "Attach tasks, notes, PDFs, or web pages, then chat with citations or generate Audio Overviews, Study Guides, Quizzes, Flashcards, Mind Maps, and Slide Decks."));
      var cta = el("button", "nb-btn-pri", "Create notebook");
      cta.type = "button";
      cta.addEventListener("click", function () {
        createNotebook({ title: "My First Notebook" });
        state.addMode = "workspace";
        render();
      });
      empty.appendChild(cta);
      box.appendChild(empty);
      return;
    }

    // Mobile pane switcher
    var mp = el("div", "nb-mp-tabs");
    [["sources", "Sources (" + nb.sources.length + ")"], ["chat", "Chat"], ["studio", "Studio (" + nb.artifacts.length + ")"]].forEach(function (pair) {
      var b = el("button", "ch-t" + (state.mobilePane === pair[0] ? " on" : ""), pair[1]);
      b.type = "button";
      b.addEventListener("click", function () { state.mobilePane = pair[0]; render(); });
      mp.appendChild(b);
    });
    box.appendChild(mp);

    var grid = el("div", "nb-grid pane-" + state.mobilePane);

    // Column 1: Sources
    var srcPane = el("section", "nb-pane nb-sources");
    var sHd = el("div", "nb-pane-hd");
    sHd.appendChild(el("h3", "", "Sources"));
    var addSrcBtn = el("button", "nb-btn-pri", "+ Add");
    addSrcBtn.type = "button";
    addSrcBtn.addEventListener("click", function () { state.addMode = state.addMode ? "" : "text"; render(); });
    sHd.appendChild(addSrcBtn);
    srcPane.appendChild(sHd);
    renderAddSourceDrawer(nb, srcPane);

    if (nb.sources.length) {
      var selRow = el("label", "nb-sel-all");
      var allChk = document.createElement("input");
      allChk.type = "checkbox";
      allChk.checked = nb.sources.every(function (s) { return s.selected !== false; });
      allChk.addEventListener("change", function () {
        nb.sources.forEach(function (s) { s.selected = allChk.checked; });
        persist();
        render();
      });
      selRow.appendChild(allChk);
      selRow.appendChild(el("span", "", selectedSources(nb).length + " / " + nb.sources.length + " selected"));
      srcPane.appendChild(selRow);
    }

    var sList = el("div", "nb-src-list");
    if (!nb.sources.length) {
      sList.appendChild(el("p", "nb-hint", "No sources yet. Paste text, upload a PDF/image/note, import a URL, or attach a Task Matrix item."));
    } else {
      nb.sources.forEach(function (s, idx) {
        var row = el("div", "nb-src-row" + (state.highlightSourceId === s.id ? " is-hi" : ""));
        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = s.selected !== false;
        cb.setAttribute("aria-label", "Use source " + s.title);
        cb.addEventListener("change", function () { s.selected = cb.checked; persist(); render(); });
        var info = el("button", "nb-src-btn");
        info.type = "button";
        info.appendChild(el("span", "nb-src-num", String(idx + 1)));
        var meta = el("span", "nb-src-meta");
        meta.appendChild(el("strong", "", s.title));
        meta.appendChild(el("small", "", s.type.toUpperCase() + " · " + s.content.length + " chars"));
        info.appendChild(meta);
        info.addEventListener("click", function () {
          state.previewSourceId = state.previewSourceId === s.id ? "" : s.id;
          render();
        });
        var rm = el("button", "nb-mini-x", "×"); rm.type = "button";
        rm.setAttribute("aria-label", "Remove source " + s.title);
        rm.addEventListener("click", function () {
          nb.sources = nb.sources.filter(function (x) { return x.id !== s.id; });
          if (state.previewSourceId === s.id) state.previewSourceId = "";
          persist();
          render();
        });
        row.appendChild(cb); row.appendChild(info); row.appendChild(rm);
        sList.appendChild(row);
        if (state.previewSourceId === s.id) {
          sList.appendChild(el("pre", "nb-src-prev", s.content.slice(0, 2200) + (s.content.length > 2200 ? "\n…" : "")));
        }
      });
    }
    srcPane.appendChild(sList);
    grid.appendChild(srcPane);

    // Column 2: Grounded Chat
    var chatPane = el("section", "nb-pane nb-chat");
    var cHd = el("div", "nb-pane-hd");
    cHd.appendChild(el("h3", "", "Grounded Chat"));
    if (nb.chat.length) {
      var clrC = el("button", "nb-mini-btn", "Clear"); clrC.type = "button";
      clrC.addEventListener("click", function () { nb.chat = []; persist(); render(); });
      cHd.appendChild(clrC);
    }
    chatPane.appendChild(cHd);

    var msgs = el("div", "nb-msgs");
    if (!nb.chat.length) {
      var starters = el("div", "nb-starters");
      starters.appendChild(el("p", "nb-hint", "Ask anything grounded strictly in your selected sources — in any language."));
      ["Summarize all selected sources", "What are the key takeaways and deadlines?", "Explain this like I'm a beginner", "Turn this into an action plan"].forEach(function (promptTxt) {
        var sb = el("button", "nb-starter-chip", promptTxt);
        sb.type = "button";
        sb.addEventListener("click", function () { sendAsk(nb, promptTxt); });
        starters.appendChild(sb);
      });
      msgs.appendChild(starters);
    } else {
      nb.chat.forEach(function (m) {
        var b = el("div", "nb-msg is-" + m.role);
        b.appendChild(el("p", "nb-msg-tx", m.text));
        if (m.role === "assistant") {
          if (Array.isArray(m.citations) && m.citations.length) {
            var cits = el("div", "nb-cits");
            m.citations.forEach(function (c) {
              var cb = el("button", "nb-cit", "[" + c.source_index + "] " + (c.source_title || "Source"));
              cb.type = "button";
              cb.title = c.quote || "";
              cb.addEventListener("click", function () {
                state.highlightSourceId = c.source_id || "";
                state.previewSourceId = c.source_id || "";
                state.mobilePane = "sources";
                toast("Source [" + c.source_index + "]: " + (c.quote || "").slice(0, 110));
                render();
                setTimeout(function () { state.highlightSourceId = ""; }, 2600);
              });
              cits.appendChild(cb);
            });
            b.appendChild(cits);
          }
          if (Array.isArray(m.action_items) && m.action_items.length && typeof state.callbacks.onAddTask === "function") {
            var aiWrap = el("div", "nb-act-chips");
            m.action_items.forEach(function (ai) {
              var ab = el("button", "nb-inline-btn", "+ Task: " + ai.slice(0, 42));
              ab.type = "button";
              ab.addEventListener("click", function () { state.callbacks.onAddTask(ai, "imp-short"); });
              aiWrap.appendChild(ab);
            });
            b.appendChild(aiWrap);
          }
          if (Array.isArray(m.follow_ups) && m.follow_ups.length) {
            var fuWrap = el("div", "nb-fus");
            m.follow_ups.forEach(function (fu) {
              var fb = el("button", "nb-starter-chip", fu);
              fb.type = "button";
              fb.addEventListener("click", function () { sendAsk(nb, fu); });
              fuWrap.appendChild(fb);
            });
            b.appendChild(fuWrap);
          }
          var saveNoteB = el("button", "nb-save-note", "Save to Studio");
          saveNoteB.type = "button";
          saveNoteB.addEventListener("click", function () {
            var art = { id: newId(), type: "note", title: m.text.slice(0, 48) + "…", payload: { text: m.text }, language: nb.language || "en-US", ts: Date.now() };
            nb.artifacts.unshift(art);
            state.activeArtifactId = art.id;
            persist();
            toast("Saved to Studio");
            render();
          });
          b.appendChild(saveNoteB);
        }
        msgs.appendChild(b);
      });
    }
    chatPane.appendChild(msgs);

    var askForm = el("form", "nb-ask-form");
    var askIn = el("input", "nb-ask-in");
    askIn.type = "text";
    askIn.maxLength = 2000;
    askIn.placeholder = "Ask about your sources in any language…";
    askIn.setAttribute("aria-label", "Ask your notebook sources");
    askIn.disabled = state.busy;
    var askGo = el("button", "nb-btn-pri", "Ask");
    askGo.type = "submit";
    askGo.disabled = state.busy;
    askForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var txt = askIn.value.trim();
      if (!txt) return;
      askIn.value = "";
      sendAsk(nb, txt);
    });
    askForm.appendChild(askIn);
    askForm.appendChild(askGo);
    chatPane.appendChild(askForm);
    grid.appendChild(chatPane);

    // Column 3: Studio
    var stPane = el("section", "nb-pane nb-studio");
    var stHd = el("div", "nb-pane-hd");
    stHd.appendChild(el("h3", "", "Studio"));
    stPane.appendChild(stHd);

    var toolGrid = el("div", "nb-tool-grid");
    STUDIO_TOOLS.forEach(function (tool) {
      var tb = el("button", "nb-tool-btn");
      tb.type = "button";
      tb.disabled = state.busy;
      tb.appendChild(el("strong", "", tool.label));
      tb.appendChild(el("small", "", tool.desc));
      tb.addEventListener("click", function () { generateArtifact(nb, tool.id); });
      toolGrid.appendChild(tb);
    });
    stPane.appendChild(toolGrid);

    var activeArt = nb.artifacts.filter(function (a) { return a.id === state.activeArtifactId; })[0] || nb.artifacts[0] || null;
    if (activeArt) state.activeArtifactId = activeArt.id;

    if (nb.artifacts.length) {
      var artList = el("div", "nb-art-chips");
      nb.artifacts.forEach(function (a) {
        var ab = el("button", "nb-art-chip" + (activeArt && a.id === activeArt.id ? " on" : ""), a.title.slice(0, 26));
        ab.type = "button";
        ab.addEventListener("click", function () { state.activeArtifactId = a.id; state.mapSel = null; render(); });
        artList.appendChild(ab);
      });
      stPane.appendChild(artList);
      if (activeArt) renderArtifactView(nb, activeArt, stPane);
    } else {
      stPane.appendChild(el("p", "nb-hint", "Click any Studio tool above to turn your sources into a Podcast, Study Guide, Quiz, Flashcards, Mind Map, or Slide Deck."));
    }

    grid.appendChild(stPane);
    box.appendChild(grid);
  }

  function init(options) {
    options = options || {};
    state.callbacks = {
      getNotebooks: options.getNotebooks || null,
      saveNotebooks: options.saveNotebooks || null,
      getWorkspace: options.getWorkspace || null,
      sendRequest: options.sendRequest || null,
      onAddTask: options.onAddTask || null,
      onAddEvent: options.onAddEvent || null,
      onOpenTask: options.onOpenTask || null,
      onToast: options.onToast || null,
      rid: options.rid || null
    };
    state.cloudAvailable = !!options.cloudAvailable;
    var raw = typeof state.callbacks.getNotebooks === "function" ? state.callbacks.getNotebooks() : [];
    state.notebooks = (Array.isArray(raw) ? raw : []).map(normNotebook).filter(Boolean);
    state.activeId = state.notebooks[0] ? state.notebooks[0].id : "";
    state.activeArtifactId = "";
    state.error = "";
    state.busy = false;
  }

  function reset() {
    revokeTtsAudio();
    stopBrowserPodcast();
    state.notebooks = [];
    state.activeId = "";
    state.activeArtifactId = "";
    state.addMode = "";
    state.previewSourceId = "";
    state.highlightSourceId = "";
    state.busy = false;
    state.error = "";
    state.quizState = {};
    state.cardState = {};
    state.mapSel = null;
    state.cloudAvailable = false;
    var box = document.getElementById("notebook-content");
    if (box) box.innerHTML = "";
  }

  var api = {
    init: init,
    reset: reset,
    render: render,
    openForTask: openForTask,
    createNotebook: createNotebook,
    setCloudAvailable: function (v) { state.cloudAvailable = !!v; },
    getNotebooks: function () { return state.notebooks; },
    normNotebook: normNotebook
  };

  root.TaskMatrixNotebook = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
