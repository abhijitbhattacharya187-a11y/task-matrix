(function (root) {
  "use strict";

  var MAX_RECORD_MS = 25000;
  var SILENCE_RMS = 0.022;
  var SPEECH_RMS = 0.036;
  var SPEECH_MIN_MS = 260;
  var SILENCE_STOP_MS = 1850;

  var VOICE_LANGS = [
    { code: "auto", label: "Auto-detect any language (AI)" },
    { code: "en-IN", label: "English (India)" },
    { code: "en-US", label: "English (US)" },
    { code: "hi-IN", label: "हिन्दी (Hindi)" },
    { code: "bn-IN", label: "বাংলা (Bengali)" },
    { code: "ta-IN", label: "தமிழ் (Tamil)" },
    { code: "te-IN", label: "తెలుగు (Telugu)" },
    { code: "mr-IN", label: "मराठी (Marathi)" },
    { code: "gu-IN", label: "ગુજરાતી (Gujarati)" },
    { code: "kn-IN", label: "ಕನ್ನಡ (Kannada)" },
    { code: "ml-IN", label: "മലയാളം (Malayalam)" },
    { code: "pa-IN", label: "ਪੰਜਾਬੀ (Punjabi)" },
    { code: "ur-PK", label: "اردو (Urdu)" },
    { code: "es-ES", label: "Español (Spanish)" },
    { code: "fr-FR", label: "Français (French)" },
    { code: "de-DE", label: "Deutsch (German)" },
    { code: "pt-BR", label: "Português (Portuguese)" },
    { code: "ar-SA", label: "العربية (Arabic)" },
    { code: "zh-CN", label: "中文 (Chinese)" },
    { code: "ja-JP", label: "日本語 (Japanese)" },
    { code: "ko-KR", label: "한국어 (Korean)" },
    { code: "ru-RU", label: "Русский (Russian)" },
    { code: "it-IT", label: "Italiano (Italian)" },
    { code: "nl-NL", label: "Nederlands (Dutch)" },
    { code: "tr-TR", label: "Türkçe (Turkish)" },
    { code: "id-ID", label: "Bahasa Indonesia" },
    { code: "vi-VN", label: "Tiếng Việt" },
    { code: "th-TH", label: "ไทย (Thai)" },
    { code: "pl-PL", label: "Polski" },
    { code: "sv-SE", label: "Svenska" },
    { code: "fil-PH", label: "Filipino" }
  ];

  var BADGE_DEFS = [
    { id: "first_step", title: "First Step", icon: "spark", desc: "Complete your first task" },
    { id: "momentum_3", title: "Momentum", icon: "bolt", desc: "Finish 3 tasks in one day" },
    { id: "urgent_hero", title: "Fire Fighter", icon: "shield", desc: "Complete a Do it now task" },
    { id: "quad_clear", title: "Clean Sweep", icon: "check", desc: "Clear all open Do it now tasks" },
    { id: "century", title: "Century Club", icon: "star", desc: "Earn 100+ points in a day" },
    { id: "high_flyer", title: "High Flyer", icon: "trophy", desc: "Earn 200+ points in a day" },
    { id: "focus_start", title: "Deep Diver", icon: "clock", desc: "Finish your first focus session" },
    { id: "focus_streak", title: "Focus Streak", icon: "flame", desc: "Keep a 3-day focus streak" },
    { id: "task_streak_3", title: "On a Roll", icon: "flame", desc: "Earn points 3 days in a row" },
    { id: "task_streak_7", title: "Unstoppable", icon: "crown", desc: "Earn points 7 days in a row" },
    { id: "habit_streak", title: "Habit Builder", icon: "leaf", desc: "Reach a 3-day habit streak" },
    { id: "voice_cmd", title: "Voice Commander", icon: "mic", desc: "Control tasks by voice" }
  ];

  var COACH_VOICES = [
    { id: "Kore", label: "Kore \u2014 Warm & natural" },
    { id: "Aoede", label: "Aoede \u2014 Breezy & friendly" },
    { id: "Leda", label: "Leda \u2014 Gentle & bright" },
    { id: "Zephyr", label: "Zephyr \u2014 Upbeat & crisp" },
    { id: "Puck", label: "Puck \u2014 Friendly & energetic" },
    { id: "Charon", label: "Charon \u2014 Calm & steady" },
    { id: "Orus", label: "Orus \u2014 Clear & grounded" }
  ];
  var VALID_VOICE_IDS = COACH_VOICES.map(function (v) { return v.id; });

  var DEFAULT_CFG = {
    enabled: true,
    name: "Maya",
    persona: "supportive",
    voiceLang: "auto",
    voiceEngine: "natural", // "natural" (Gemini AI TTS) | "browser"
    voiceName: "Kore",
    autoStop: true,
    handsFree: false,
    speakReplies: true,
    celebrations: true,
    sound: true,
    minimized: true,
    voiceCount: 0,
    welcomed: false,
    celebratedDay: "",
    celebratedMilestones: {},
    unlockedBadges: {}
  };

  var state = {
    cfg: cloneDefaults(),
    open: false,
    tab: "guide", // "guide" | "voice" | "badges"
    mood: "idle", // "idle" | "listening" | "thinking" | "speaking" | "celebrating" | "encouraging"
    moodTimer: null,
    bubbleText: "",
    bubbleTitle: "",
    bubbleTimer: null,
    lastReply: "",
    lastReplyMeta: "",
    lastReplyErr: false,
    lastTranscript: "",
    lastLang: "",
    lastUndo: null,
    lastUndoLabel: "",
    pendingConfirm: null,
    liveInterim: "",
    listening: false,
    listenSource: "",
    listenMode: "", // "audio" | "speech"
    busy: false,
    recordStart: 0,
    recordTimer: null,
    audioLevels: [0.16, 0.24, 0.32, 0.24, 0.16],
    audioCtx: null,
    analyser: null,
    mediaStream: null,
    mediaRecorder: null,
    mediaChunks: [],
    rafId: null,
    cancelledCapture: false,
    recognition: null,
    handsFreeTimer: null,
    audioChimeCtx: null,
    ttsAudio: null,
    ttsCache: [],
    speechGen: 0,
    lastPraiseIdx: -1,
    hasWelcomedSession: false,
    callbacks: {
      getContext: null,
      getCfg: null,
      saveCfg: null,
      sendRequest: null,
      sendTtsRequest: null,
      onOperations: null,
      onNavigate: null,
      onStartFocus: null,
      onPrioritize: null,
      onToast: null
    }
  };

  function cloneDefaults() {
    return {
      enabled: DEFAULT_CFG.enabled,
      name: DEFAULT_CFG.name,
      persona: DEFAULT_CFG.persona,
      voiceLang: DEFAULT_CFG.voiceLang,
      voiceEngine: DEFAULT_CFG.voiceEngine,
      voiceName: DEFAULT_CFG.voiceName,
      autoStop: DEFAULT_CFG.autoStop,
      handsFree: DEFAULT_CFG.handsFree,
      speakReplies: DEFAULT_CFG.speakReplies,
      celebrations: DEFAULT_CFG.celebrations,
      sound: DEFAULT_CFG.sound,
      minimized: DEFAULT_CFG.minimized,
      voiceCount: 0,
      welcomed: false,
      celebratedDay: "",
      celebratedMilestones: {},
      unlockedBadges: {}
    };
  }

  var SAFE_LANG_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
  var CTRL_RE = /[\x00-\x1F\x7F]/g;

  function isSafeKey(k) {
    return typeof k === "string" && k.length > 0 && k.length <= 64 &&
      k !== "__proto__" && k !== "constructor" && k !== "prototype";
  }

  function normCfg(raw) {
    var base = cloneDefaults();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
    if (typeof raw.enabled === "boolean") base.enabled = raw.enabled;
    if (typeof raw.name === "string") {
      var cleanName = raw.name.replace(CTRL_RE, "").trim().slice(0, 28);
      if (cleanName) base.name = cleanName;
    }
    if (["supportive", "energetic", "calm"].indexOf(raw.persona) >= 0) base.persona = raw.persona;
    if (typeof raw.voiceLang === "string") {
      var vl = raw.voiceLang.trim().slice(0, 24);
      if (vl === "auto" || SAFE_LANG_RE.test(vl)) base.voiceLang = vl;
    }
    if (raw.voiceEngine === "natural" || raw.voiceEngine === "browser") base.voiceEngine = raw.voiceEngine;
    if (typeof raw.voiceName === "string" && VALID_VOICE_IDS.indexOf(raw.voiceName) >= 0) {
      base.voiceName = raw.voiceName;
    }
    if (typeof raw.autoStop === "boolean") base.autoStop = raw.autoStop;
    if (typeof raw.handsFree === "boolean") base.handsFree = raw.handsFree;
    if (typeof raw.speakReplies === "boolean") base.speakReplies = raw.speakReplies;
    if (typeof raw.celebrations === "boolean") base.celebrations = raw.celebrations;
    if (typeof raw.sound === "boolean") base.sound = raw.sound;
    if (typeof raw.minimized === "boolean") base.minimized = raw.minimized;
    if (typeof raw.voiceCount === "number" && isFinite(raw.voiceCount) && raw.voiceCount >= 0) {
      base.voiceCount = Math.floor(raw.voiceCount);
    }
    if (typeof raw.welcomed === "boolean") base.welcomed = raw.welcomed;
    if (typeof raw.celebratedDay === "string") base.celebratedDay = raw.celebratedDay.slice(0, 12);
    if (raw.celebratedMilestones && typeof raw.celebratedMilestones === "object" && !Array.isArray(raw.celebratedMilestones)) {
      var cm = {};
      Object.keys(raw.celebratedMilestones).slice(0, 60).forEach(function (k) {
        if (isSafeKey(k) && raw.celebratedMilestones[k]) cm[k] = true;
      });
      base.celebratedMilestones = cm;
    }
    if (raw.unlockedBadges && typeof raw.unlockedBadges === "object" && !Array.isArray(raw.unlockedBadges)) {
      var ub = {};
      Object.keys(raw.unlockedBadges).slice(0, 40).forEach(function (k) {
        if (isSafeKey(k) && raw.unlockedBadges[k]) ub[k] = true;
      });
      base.unlockedBadges = ub;
    }
    return base;
  }

  function persistCfg() {
    if (typeof state.callbacks.saveCfg === "function") {
      try { state.callbacks.saveCfg(state.cfg); } catch (e) {}
    }
  }

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    return n;
  }

  function reducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) {
      return false;
    }
  }

  function safeCtx() {
    var fn = state.callbacks.getContext;
    var ctx = typeof fn === "function" ? fn() : null;
    ctx = ctx && typeof ctx === "object" ? ctx : {};
    var tasks = Array.isArray(ctx.tasks) ? ctx.tasks : [];
    var events = Array.isArray(ctx.events) ? ctx.events : [];
    var focusSessions = Array.isArray(ctx.focusSessions) ? ctx.focusSessions : [];
    var today = typeof ctx.today === "string" ? ctx.today : localDateKey();
    var userName = typeof ctx.userName === "string" && ctx.userName.trim() ? ctx.userName.trim() : "friend";
    var todayPoints = Number.isFinite(ctx.todayPoints) ? ctx.todayPoints : 0;
    var taskStreak = Number.isFinite(ctx.taskStreak) ? ctx.taskStreak : 0;
    var focusStreak = Number.isFinite(ctx.focusStreak) ? ctx.focusStreak : 0;
    var focusMinutesToday = Number.isFinite(ctx.focusMinutesToday) ? ctx.focusMinutesToday : 0;
    var habitStats = ctx.habitStats && typeof ctx.habitStats === "object"
      ? ctx.habitStats
      : { totalHabits: 0, dueToday: 0, completedToday: 0, bestStreak: 0 };
    return {
      tasks: tasks,
      events: events,
      focusSessions: focusSessions,
      today: today,
      userName: userName,
      todayPoints: todayPoints,
      taskStreak: taskStreak,
      focusStreak: focusStreak,
      focusMinutesToday: focusMinutesToday,
      habitStats: habitStats,
      maxDayPoints: Number.isFinite(ctx.maxDayPoints) ? ctx.maxDayPoints : todayPoints,
      signedIn: !!ctx.signedIn
    };
  }

  function localDateKey() {
    var d = new Date();
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }

  function ensureMilestoneDay(today) {
    if (state.cfg.celebratedDay !== today) {
      state.cfg.celebratedDay = today;
      state.cfg.celebratedMilestones = {};
    }
  }

  function langDisplayName(code) {
    if (!code || code === "auto") return "Auto";
    for (var i = 0; i < VOICE_LANGS.length; i++) {
      if (VOICE_LANGS[i].code === code) return VOICE_LANGS[i].label.split(" (")[0];
    }
    return code;
  }

  function badgeIconSvg(name) {
    var paths = {
      spark: '<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/>',
      bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
      shield: '<path d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/>',
      check: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
      star: '<path d="M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9z"/>',
      trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      flame: '<path d="M12 3c2 3.2 5 5.4 5 9.2A5 5 0 0 1 7 12c0-2.1 1-3.8 2.2-5 .3 1.4 1 2.2 1.8 2.4C10.8 7.1 11.4 4.9 12 3z"/>',
      crown: '<path d="M3 17l2-9 4.5 4L12 6l2.5 6L19 8l2 9H3z"/>',
      leaf: '<path d="M19 5c-7 0-12 4.5-12 11a3 3 0 0 0 3 3c6.5 0 11-5 11-12a4 4 0 0 0-2-2z"/><path d="M7 19l6-6"/>',
      mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/>'
    };
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || paths.star) + '</svg>';
  }

  var VALID_MOODS = ["idle", "listening", "thinking", "speaking", "celebrating", "encouraging"];

  function avatarSvg(mood) {
    mood = VALID_MOODS.indexOf(mood) >= 0 ? mood : "idle";
    var eye = mood === "celebrating"
      ? '<path d="M23.5 31.2c1.2-1.8 3.8-1.8 5 0" class="ca-stroke"/><path d="M35.5 31.2c1.2-1.8 3.8-1.8 5 0" class="ca-stroke"/>'
      : mood === "listening"
        ? '<circle cx="26" cy="30.5" r="2.2" class="ca-eye"/><circle cx="38" cy="30.5" r="2.2" class="ca-eye"/><circle cx="26.7" cy="29.7" r=".7" fill="#fff"/><circle cx="38.7" cy="29.7" r=".7" fill="#fff"/>'
        : '<circle cx="26" cy="31" r="2" class="ca-eye"/><circle cx="38" cy="31" r="2" class="ca-eye"/><circle cx="26.6" cy="30.3" r=".65" fill="#fff"/><circle cx="38.6" cy="30.3" r=".65" fill="#fff"/>';

    var mouth = mood === "celebrating"
      ? '<path d="M26 38.5c2 4.6 10 4.6 12 0z" fill="#D96B6B" stroke="#7A3229" stroke-width="1.2" stroke-linejoin="round"/>'
      : mood === "speaking"
        ? '<ellipse cx="32" cy="39.5" rx="4.2" ry="2.8" class="ca-mouth-talk"/>'
        : mood === "listening"
          ? '<path d="M27.5 39.2c2.5 2.1 6.5 2.1 9 0" class="ca-stroke"/>'
          : mood === "thinking"
            ? '<path d="M28.5 39.8c2-.9 5-.4 6.8-.1" class="ca-stroke"/>'
            : '<path d="M26.5 38.4c2.8 3.4 8.2 3.4 11 0" class="ca-stroke"/>';

    var extras = "";
    if (mood === "celebrating") {
      extras = '<g class="ca-sparkles">' +
        '<path d="M8 14l1.2 3.1L12.3 18.3l-3.1 1.2L8 22.6l-1.2-3.1L3.7 18.3l3.1-1.2z" fill="#F6C343"/>' +
        '<path d="M55 10l1 2.4L58.4 13.4l-2.4 1L55 16.8l-1-2.4L51.6 13.4l2.4-1z" fill="var(--a)"/>' +
        '<circle cx="11" cy="35" r="2" fill="var(--d)"/>' +
        '<circle cx="54" cy="30" r="2.2" fill="var(--ok)"/>' +
        '</g>';
    } else if (mood === "thinking") {
      extras = '<g class="ca-think-dots"><circle cx="52" cy="18" r="2"/><circle cx="57" cy="12" r="2.6"/><circle cx="60" cy="6" r="1.8"/></g>';
    } else if (mood === "listening") {
      extras = '<g class="ca-listen-arcs"><path d="M7 26a9 9 0 0 0 0 12"/><path d="M57 26a9 9 0 0 1 0 12"/></g>';
    } else if (mood === "speaking") {
      extras = '<g class="ca-speak-bars"><rect x="52" y="29" width="2.4" height="6" rx="1.2"/><rect x="56" y="26" width="2.4" height="12" rx="1.2"/><rect x="60" y="30" width="2.4" height="4" rx="1.2"/></g>';
    }

    return '<svg class="coach-svg mood-' + mood + '" viewBox="0 0 64 64" role="img" aria-label="' +
      escAttr(state.cfg.name) + ' avatar">' +
      '<circle cx="32" cy="32" r="30" class="ca-bg"/>' +
      // Hair back
      '<path d="M16 33c0-13 6.5-21 16-21s16 8 16 21v12c-3 2-6 3-16 3s-13-1-16-3z" class="ca-hair"/>' +
      // Shoulders / jacket
      '<path d="M12 58c2.2-9.5 9.5-13.5 20-13.5S49.8 48.5 52 58" class="ca-shirt"/>' +
      '<path d="M26 45l6 7 6-7" fill="none" stroke="rgba(255,255,255,0.8)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      // Neck
      '<rect x="27.5" y="40.5" width="9" height="9" rx="4" class="ca-skin-shade"/>' +
      // Face
      '<ellipse cx="32" cy="30.5" rx="13.5" ry="14.5" class="ca-skin"/>' +
      // Ears
      '<circle cx="18.2" cy="31.5" r="2.7" class="ca-skin"/>' +
      '<circle cx="45.8" cy="31.5" r="2.7" class="ca-skin"/>' +
      // Soft hair swoop / bangs
      '<path d="M18.2 27.5c2-8.2 8.2-13.5 14.8-13.5 6.8 0 11.8 4.4 13.5 12.2-3.4-2.8-6.4-5.2-11.2-5.4-5.5-.2-11.3 2.5-17.1 6.7z" class="ca-hair"/>' +
      '<path d="M22.5 18.5c3.5-2.6 8.3-3.1 12.8-1.5" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.6" stroke-linecap="round"/>' +
      // Eyebrows
      '<path d="M22.8 26.8c2-.9 4-.9 6 0" class="ca-brow"/>' +
      '<path d="M35.2 26.8c2-.9 4-.9 6 0" class="ca-brow"/>' +
      // Blush
      '<ellipse cx="22.8" cy="36" rx="2.6" ry="1.4" class="ca-blush"/>' +
      '<ellipse cx="41.2" cy="36" rx="2.6" ry="1.4" class="ca-blush"/>' +
      // Eyes + mouth
      eye +
      '<path d="M31.6 32.5c-.5 1.8-.3 2.8.8 3.2" fill="none" stroke="#C98A69" stroke-width="1.2" stroke-linecap="round"/>' +
      mouth +
      extras +
      '</svg>';
  }

  function escAttr(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function computeBadgeStates(ctx) {
    var tasks = ctx.tasks;
    var doneToday = tasks.filter(function (t) { return t && t.done && t.dn === ctx.today; });
    var anyDone = tasks.some(function (t) { return t && t.done; }) || ctx.maxDayPoints > 0;
    var urgentTasks = tasks.filter(function (t) { return t && t.q === "imp-long"; });
    var urgentDone = urgentTasks.some(function (t) { return t.done; }) || !!state.cfg.unlockedBadges.urgent_hero;
    var urgentAllCleared = urgentTasks.length > 0 && urgentTasks.every(function (t) { return t.done; });
    var hasFocus = ctx.focusSessions.length > 0;

    var evals = {
      first_step: { done: anyDone, progress: anyDone ? "1/1" : "0/1" },
      momentum_3: { done: doneToday.length >= 3, progress: Math.min(3, doneToday.length) + "/3" },
      urgent_hero: { done: urgentDone, progress: urgentDone ? "1/1" : "0/1" },
      quad_clear: { done: urgentAllCleared, progress: urgentAllCleared ? "Cleared" : urgentTasks.filter(function (t) { return !t.done; }).length + " left" },
      century: { done: ctx.maxDayPoints >= 100 || ctx.todayPoints >= 100, progress: Math.min(100, Math.max(ctx.maxDayPoints, ctx.todayPoints)) + "/100" },
      high_flyer: { done: ctx.maxDayPoints >= 200 || ctx.todayPoints >= 200, progress: Math.min(200, Math.max(ctx.maxDayPoints, ctx.todayPoints)) + "/200" },
      focus_start: { done: hasFocus, progress: hasFocus ? "1/1" : "0/1" },
      focus_streak: { done: ctx.focusStreak >= 3, progress: Math.min(3, ctx.focusStreak) + "/3d" },
      task_streak_3: { done: ctx.taskStreak >= 3, progress: Math.min(3, ctx.taskStreak) + "/3d" },
      task_streak_7: { done: ctx.taskStreak >= 7, progress: Math.min(7, ctx.taskStreak) + "/7d" },
      habit_streak: { done: (ctx.habitStats.bestStreak || 0) >= 3, progress: Math.min(3, ctx.habitStats.bestStreak || 0) + "/3d" },
      voice_cmd: { done: state.cfg.voiceCount > 0, progress: state.cfg.voiceCount > 0 ? state.cfg.voiceCount + " used" : "0/1" }
    };

    var newlyUnlocked = [];
    BADGE_DEFS.forEach(function (def) {
      var ev = evals[def.id] || { done: false, progress: "" };
      if (ev.done && !state.cfg.unlockedBadges[def.id]) {
        state.cfg.unlockedBadges[def.id] = true;
        newlyUnlocked.push(def);
      }
    });
    return { evals: evals, newlyUnlocked: newlyUnlocked };
  }

  function buildGuidance(ctx) {
    var h = new Date().getHours();
    var open = ctx.tasks.filter(function (t) { return t && !t.done; });
    var urgent = open.filter(function (t) { return t.q === "imp-long"; });
    var sched = open.filter(function (t) { return t.q === "imp-short"; });
    var overdue = open.filter(function (t) { return t.due && t.due < ctx.today; });
    var dueToday = open.filter(function (t) { return t.due === ctx.today; });
    var habitsLeft = Math.max(0, (ctx.habitStats.dueToday || 0) - (ctx.habitStats.completedToday || 0));

    if (!open.length) {
      return {
        tag: "Fresh slate",
        text: "Your matrix is clear, " + ctx.userName + "! Want to speak your next goal in any language and I'll organize it for you?",
        cta: "Speak a task",
        onCta: function () { startListening("dock"); }
      };
    }
    if (overdue.length) {
      var od = overdue[0];
      return {
        tag: "Gentle nudge",
        text: "You have " + overdue.length + " overdue task" + (overdue.length === 1 ? "" : "s") + ". Let's tackle \"" + od.text + "\" first — even 10 minutes gets momentum rolling!",
        cta: "Start 25m focus",
        onCta: function () {
          if (typeof state.callbacks.onStartFocus === "function") state.callbacks.onStartFocus(od.id, 25);
        }
      };
    }
    if (urgent.length) {
      var top = urgent[0];
      return {
        tag: "Top priority",
        text: "\"" + top.text + "\" is in Do it now. Finishing it earns +50 pts and frees up your headspace for the rest of the day.",
        cta: "Open Do it now",
        onCta: function () {
          if (typeof state.callbacks.onNavigate === "function") state.callbacks.onNavigate("imp-long");
        }
      };
    }
    if (dueToday.length) {
      return {
        tag: "Due today",
        text: "You've got " + dueToday.length + " task" + (dueToday.length === 1 ? "" : "s") + " due today. Knock out \"" + dueToday[0].text + "\" next — I'm cheering you on!",
        cta: "Open My Day",
        onCta: function () {
          if (typeof state.callbacks.onNavigate === "function") state.callbacks.onNavigate("myday");
        }
      };
    }
    if (habitsLeft > 0 && h >= 15) {
      return {
        tag: "Daily habits",
        text: "Nice progress today! Just " + habitsLeft + " habit" + (habitsLeft === 1 ? "" : "s") + " left to keep your streak glowing.",
        cta: "See habits",
        onCta: function () {
          if (typeof state.callbacks.onNavigate === "function") state.callbacks.onNavigate("dashboard");
          var strip = document.getElementById("habits-strip");
          if (strip) strip.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      };
    }
    if (sched.length) {
      var sTask = sched[0];
      return {
        tag: "Deep work",
        text: "Your urgent box is clear! Great time to invest in \"" + sTask.text + "\" for long-term growth (+30 pts).",
        cta: "Focus on this",
        onCta: function () {
          if (typeof state.callbacks.onStartFocus === "function") state.callbacks.onStartFocus(sTask.id, 25);
        }
      };
    }
    return {
      tag: h >= 20 ? "Evening wrap" : "Steady pace",
      text: "You've earned " + ctx.todayPoints + " pts today. Tell me whenever you want to add, rename, complete, or reorganize a task.",
      cta: "Ask AI to review",
      onCta: function () {
        if (typeof state.callbacks.onPrioritize === "function") state.callbacks.onPrioritize();
      }
    };
  }

  function playChime(kind) {
    if (!state.cfg.sound) return;
    try {
      var AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      if (!state.audioChimeCtx) state.audioChimeCtx = new AudioCtor();
      var ctx = state.audioChimeCtx;
      if (ctx.state === "suspended") ctx.resume().catch(function () {});
      var now = ctx.currentTime;
      var notes = kind === "big" ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
      notes.forEach(function (freq, i) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.085);
        gain.gain.setValueAtTime(0.0001, now + i * 0.085);
        gain.gain.exponentialRampToValueAtTime(0.06, now + i * 0.085 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.085 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.085);
        osc.stop(now + i * 0.085 + 0.3);
      });
    } catch (e) {}
  }

  function spawnConfetti() {
    if (!state.cfg.celebrations || reducedMotion()) return;
    var host = document.getElementById("coach-confetti");
    if (!host) return;
    host.innerHTML = "";
    var colors = ["var(--a)", "var(--c)", "var(--d)", "var(--ok)", "#F6C343", "#7B4FD6"];
    for (var i = 0; i < 24; i++) {
      var p = document.createElement("i");
      p.className = "coach-cf";
      var angle = (Math.PI * 2 * i) / 24 + (Math.random() * 0.25 - 0.125);
      var dist = 55 + Math.random() * 95;
      p.style.setProperty("--dx", Math.round(Math.cos(angle) * dist) + "px");
      p.style.setProperty("--dy", Math.round(Math.sin(angle) * dist - 55) + "px");
      p.style.setProperty("--rot", Math.round(Math.random() * 540 - 270) + "deg");
      p.style.setProperty("--cf-c", colors[i % colors.length]);
      p.style.animationDelay = (Math.random() * 0.12).toFixed(2) + "s";
      host.appendChild(p);
    }
    setTimeout(function () {
      if (host) host.innerHTML = "";
    }, 1500);
  }

  function pickPraise(pool) {
    var idx = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && idx === state.lastPraiseIdx) {
      idx = (idx + 1) % pool.length;
    }
    state.lastPraiseIdx = idx;
    return pool[idx];
  }

  function setMood(mood, revertMs) {
    state.mood = mood || "idle";
    if (state.moodTimer) {
      clearTimeout(state.moodTimer);
      state.moodTimer = null;
    }
    updateVisuals();
    if (revertMs) {
      state.moodTimer = setTimeout(function () {
        if (!state.listening && !state.busy && state.mood === mood) {
          state.mood = "idle";
          updateVisuals();
        }
      }, revertMs);
    }
  }

  function showBubble(title, text, durationMs) {
    if (!state.cfg.enabled) return;
    state.bubbleTitle = title || state.cfg.name;
    state.bubbleText = text || "";
    if (state.bubbleTimer) {
      clearTimeout(state.bubbleTimer);
      state.bubbleTimer = null;
    }
    renderRoot();
    if (durationMs !== 0) {
      state.bubbleTimer = setTimeout(function () {
        state.bubbleText = "";
        state.bubbleTitle = "";
        renderRoot();
      }, durationMs || 6200);
    }
  }

  var SAFE_BLOB_AUDIO_MIMES = ["audio/wav", "audio/mpeg", "audio/ogg", "audio/webm", "audio/mp4"];
  var MAX_TTS_CACHE = 12;
  var SILENT_WAV_URI = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

  function cleanSpeechText(raw) {
    return String(raw || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[`*_~#>]+/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[^\S\r\n]+/g, " ")
      .trim()
      .slice(0, 500);
  }

  function unlockAudio() {
    try {
      if (typeof Audio !== "function") return;
      if (!state.ttsAudio) state.ttsAudio = new Audio();
      if (state.ttsAudio.paused && !state.ttsAudio.currentSrc) {
        state.ttsAudio.muted = true;
        state.ttsAudio.src = SILENT_WAV_URI;
        var p = state.ttsAudio.play();
        if (p && typeof p.then === "function") {
          p.then(function () {
            if (state.ttsAudio && state.ttsAudio.src === SILENT_WAV_URI) {
              state.ttsAudio.pause();
              state.ttsAudio.muted = false;
            }
          }).catch(function () {
            if (state.ttsAudio) state.ttsAudio.muted = false;
          });
        } else {
          state.ttsAudio.muted = false;
        }
      }
    } catch (e) {}
  }

  function pcm16ToWavBytes(pcmBytes, sampleRate) {
    var rate = (Number.isFinite(sampleRate) && sampleRate >= 8000 && sampleRate <= 48000) ? Math.round(sampleRate) : 24000;
    var header = new ArrayBuffer(44);
    var dv = new DataView(header);
    var writeStr = function (off, s) {
      for (var i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    dv.setUint32(4, 36 + pcmBytes.byteLength, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    dv.setUint32(16, 16, true); // PCM chunk size
    dv.setUint16(20, 1, true);  // linear PCM
    dv.setUint16(22, 1, true);  // mono
    dv.setUint32(24, rate, true);
    dv.setUint32(28, rate * 2, true);
    dv.setUint16(32, 2, true);  // block align
    dv.setUint16(34, 16, true); // bits per sample
    writeStr(36, "data");
    dv.setUint32(40, pcmBytes.byteLength, true);
    var out = new Uint8Array(44 + pcmBytes.byteLength);
    out.set(new Uint8Array(header), 0);
    out.set(pcmBytes, 44);
    return out;
  }

  function audioPayloadToBlobUrl(b64, mime, sampleRate) {
    var cleanMime = String(mime || "audio/wav").split(";")[0].trim().toLowerCase();
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (cleanMime === "audio/l16" || cleanMime === "audio/pcm") {
      bytes = pcm16ToWavBytes(bytes, sampleRate);
      cleanMime = "audio/wav";
    } else if (cleanMime === "audio/x-wav") {
      cleanMime = "audio/wav";
    }
    var safeMime = SAFE_BLOB_AUDIO_MIMES.indexOf(cleanMime) >= 0 ? cleanMime : "audio/wav";
    return URL.createObjectURL(new Blob([bytes], { type: safeMime }));
  }

  function getCachedTtsUrl(key) {
    for (var i = 0; i < state.ttsCache.length; i++) {
      if (state.ttsCache[i].key === key) {
        var hit = state.ttsCache.splice(i, 1)[0];
        state.ttsCache.push(hit);
        return hit.url;
      }
    }
    return "";
  }

  function putCachedTtsUrl(key, url) {
    state.ttsCache.push({ key: key, url: url });
    while (state.ttsCache.length > MAX_TTS_CACHE) {
      var old = state.ttsCache.shift();
      try { if (old && old.url) URL.revokeObjectURL(old.url); } catch (e) {}
    }
  }

  function clearTtsCache() {
    while (state.ttsCache.length) {
      var old = state.ttsCache.pop();
      try { if (old && old.url) URL.revokeObjectURL(old.url); } catch (e) {}
    }
  }

  function scoreBrowserVoice(v, targetLang) {
    if (!v || !v.lang) return -1000;
    var vLang = v.lang.toLowerCase();
    var tLang = (targetLang || "").toLowerCase();
    var tPrefix = tLang.split("-")[0];
    var score = 0;
    if (tLang && vLang === tLang) score += 45;
    else if (tPrefix && vLang.indexOf(tPrefix) === 0) score += 20;
    else return -500;
    var name = (v.name || "").toLowerCase();
    if (/natural|neural|multilingual/.test(name)) score += 100;
    else if (/online/.test(name)) score += 85;
    if (/google/.test(name)) score += 80;
    if (/siri|enhanced|premium|samantha|lekha|rishi|karen|moira|tessa|aria|jenny|ava|andrew|emma|neerja|prabhat/.test(name)) score += 60;
    if (!v.localService) score += 20;
    if (/female|woman|zira|hazel|heera|veena/.test(name)) score += 5;
    if (/espeak|festival|compact|robot/.test(name)) score -= 60;
    return score;
  }

  function pickBestBrowserVoice(voices, targetLang) {
    var best = null;
    var bestScore = -499;
    for (var i = 0; i < voices.length; i++) {
      var sc = scoreBrowserVoice(voices[i], targetLang);
      if (sc > bestScore) {
        bestScore = sc;
        best = voices[i];
      }
    }
    return best;
  }

  function stopSpeaking() {
    state.speechGen = (state.speechGen || 0) + 1;
    try {
      if (state.ttsAudio) {
        state.ttsAudio.onplay = null;
        state.ttsAudio.onended = null;
        state.ttsAudio.onerror = null;
        state.ttsAudio.pause();
      }
    } catch (e) {}
    try {
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    } catch (e) {}
    if (!state.listening && !state.busy && state.mood === "speaking") {
      setMood("idle");
    }
  }

  function speakBrowserFallback(clean, targetLang, finish, gen) {
    if (gen !== state.speechGen || !window.speechSynthesis) {
      finish();
      return;
    }
    try {
      var utter = new SpeechSynthesisUtterance(clean);
      utter.lang = targetLang;
      var voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      if (voices && voices.length) {
        var best = pickBestBrowserVoice(voices, targetLang);
        if (best) utter.voice = best;
      }
      utter.rate = state.cfg.persona === "calm" ? 0.96 : (state.cfg.persona === "energetic" ? 1.04 : 1.0);
      utter.pitch = 1.0;
      utter.onstart = function () {
        if (gen === state.speechGen && !state.listening && !state.busy) setMood("speaking");
      };
      utter.onend = function () { if (gen === state.speechGen) finish(); };
      utter.onerror = function () { if (gen === state.speechGen) finish(); };
      window.speechSynthesis.speak(utter);
    } catch (e) {
      finish();
    }
  }

  function playAudioUrl(url, gen, finish, onFail) {
    try {
      if (typeof Audio !== "function") {
        onFail();
        return;
      }
      if (!state.ttsAudio) state.ttsAudio = new Audio();
      var audio = state.ttsAudio;
      audio.muted = false;
      audio.src = url;
      audio.onplay = function () {
        if (gen === state.speechGen && !state.listening && !state.busy) setMood("speaking");
      };
      audio.onended = function () { if (gen === state.speechGen) finish(); };
      audio.onerror = function () { if (gen === state.speechGen) onFail(); };
      var playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(function () {
          if (gen === state.speechGen) onFail();
        });
      }
    } catch (e) {
      onFail();
    }
  }

  function speakText(text, lang, onDone, opts) {
    opts = opts || {};
    var clean = cleanSpeechText(text);
    if ((!state.cfg.speakReplies && !opts.force) || !clean) {
      if (typeof onDone === "function") onDone();
      return;
    }
    stopSpeaking();
    var gen = state.speechGen;
    var targetLang = (lang && lang !== "auto") ? lang : (state.lastLang || navigator.language || "en-US");
    var finished = false;
    var finish = function () {
      if (finished) return;
      finished = true;
      if (gen === state.speechGen && !state.listening && !state.busy && state.mood === "speaking") {
        setMood("idle");
      }
      if (typeof onDone === "function") onDone();
    };

    var useNatural = (opts.engine || state.cfg.voiceEngine) === "natural" &&
      safeCtx().signedIn &&
      typeof state.callbacks.sendTtsRequest === "function";

    if (!useNatural) {
      speakBrowserFallback(clean, targetLang, finish, gen);
      return;
    }

    var voiceName = opts.voiceName || state.cfg.voiceName || "Kore";
    var cacheLang = (lang && lang !== "auto") ? lang : (state.lastLang || "auto");
    var cacheKey = voiceName + "|" + state.cfg.persona + "|" + cacheLang + "|" + clean;
    var cachedUrl = getCachedTtsUrl(cacheKey);
    if (cachedUrl) {
      playAudioUrl(cachedUrl, gen, finish, function () {
        speakBrowserFallback(clean, targetLang, finish, gen);
      });
      return;
    }

    Promise.resolve(state.callbacks.sendTtsRequest({
      text: clean,
      voiceName: voiceName,
      persona: state.cfg.persona,
      language: cacheLang
    })).then(function (res) {
      if (gen !== state.speechGen) return;
      if (!res || !res.audioBase64) {
        speakBrowserFallback(clean, targetLang, finish, gen);
        return;
      }
      var url = audioPayloadToBlobUrl(res.audioBase64, res.mimeType || "audio/wav", res.sampleRate);
      putCachedTtsUrl(cacheKey, url);
      playAudioUrl(url, gen, finish, function () {
        speakBrowserFallback(clean, targetLang, finish, gen);
      });
    }).catch(function () {
      if (gen !== state.speechGen) return;
      speakBrowserFallback(clean, targetLang, finish, gen);
    });
  }

  function celebrate(title, message, opts) {
    if (!state.cfg.enabled) return;
    opts = opts || {};
    var isBig = !!opts.big;
    setMood("celebrating", isBig ? 4200 : 2800);
    if (isBig) spawnConfetti();
    playChime(isBig ? "big" : "small");
    state.lastReply = message;
    state.lastReplyMeta = title || "Achievement";
    state.lastReplyErr = false;
    state.lastUndo = null;
    state.lastUndoLabel = "";
    if (!state.open) {
      showBubble(title || state.cfg.name, message, isBig ? 7500 : 5800);
    } else {
      renderRoot();
    }
    if (opts.speak !== false && state.cfg.speakReplies) {
      speakText(message, opts.lang || state.lastLang || "en-US");
    }
  }

  function celebrateTaskComplete(task, ptsEarned) {
    if (!state.cfg.enabled || !task) return;
    var ctx = safeCtx();
    ensureMilestoneDay(ctx.today);
    var cm = state.cfg.celebratedMilestones;
    var qUrgent = task.q === "imp-long";
    var badgeInfo = computeBadgeStates(ctx);
    var extraLines = [];
    var isBig = qUrgent;

    var thresholds = [50, 100, 150, 200, 300, 500];
    thresholds.forEach(function (th) {
      var key = "pts" + th;
      if (ctx.todayPoints >= th && !cm[key]) {
        cm[key] = true;
        extraLines.push("You crossed " + th + " pts today!");
        isBig = true;
      }
    });

    var qItems = ctx.tasks.filter(function (t) { return t && t.q === task.q; });
    if (qItems.length > 0 && qItems.every(function (t) { return t.done; })) {
      var qKey = "quad_" + task.q;
      if (!cm[qKey]) {
        cm[qKey] = true;
        var qLabel = task.q === "imp-long" ? "Do it now" : (task.q === "imp-short" ? "Schedule it" : (task.q === "low-long" ? "Delegate it" : "Eliminate it"));
        extraLines.push("Clean sweep — every \"" + qLabel + "\" task is done!");
        isBig = true;
      }
    }

    if (badgeInfo.newlyUnlocked.length) {
      isBig = true;
      extraLines.push("Badge unlocked: " + badgeInfo.newlyUnlocked[0].title + "!");
    }

    persistCfg();

    var pool = state.cfg.persona === "energetic"
      ? [
          "Boom! \"" + task.text + "\" is crushed!",
          "Unstoppable, " + ctx.userName + "! \"" + task.text + "\" is done!",
          "Way to go! You knocked out \"" + task.text + "\"!"
        ]
      : state.cfg.persona === "calm"
        ? [
            "Well done, " + ctx.userName + ". \"" + task.text + "\" is complete.",
            "Steady progress — \"" + task.text + "\" is finished.",
            "Nice focus finishing \"" + task.text + "\"."
          ]
        : [
            "Awesome work, " + ctx.userName + "! You finished \"" + task.text + "\"!",
            "Proud of you for completing \"" + task.text + "\"!",
            "That's a real win — \"" + task.text + "\" is checked off!"
          ];

    var msg = pickPraise(pool);
    if (ptsEarned > 0) msg += " +" + ptsEarned + " pts (" + ctx.todayPoints + " today).";
    if (extraLines.length) msg += " " + extraLines.join(" ");

    var title = badgeInfo.newlyUnlocked.length
      ? "Badge Unlocked!"
      : (extraLines.length ? "Milestone Reached!" : (qUrgent ? "Big Win!" : "Great Job!"));

    celebrate(title, msg, { big: isBig, speak: true });
  }

  function celebrateSubtaskComplete(task, sub, parentCompleted) {
    if (!state.cfg.enabled) return;
    if (parentCompleted) {
      celebrateTaskComplete(task, 0);
      return;
    }
    setMood("encouraging", 2000);
    playChime("small");
    var msg = "Nice step on \"" + (task ? task.text : "your task") + "\"! One more subtask down.";
    if (!state.open) showBubble("Step by step", msg, 3600);
    else renderRoot();
  }

  function celebrateFocusComplete(session, pts) {
    if (!state.cfg.enabled || !session) return;
    var ctx = safeCtx();
    ensureMilestoneDay(ctx.today);
    var mins = Math.max(1, Math.round((session.dur || 0) / 60));
    var badgeInfo = computeBadgeStates(ctx);
    persistCfg();
    var msg = "Amazing focus, " + ctx.userName + "! " + mins + " minute" + (mins === 1 ? "" : "s") +
      " of deep work" + (session.task ? " on \"" + session.task + "\"" : "") +
      " (+" + (pts || 0) + " focus pts).";
    if (ctx.focusStreak >= 2) msg += " That's a " + ctx.focusStreak + "-day focus streak!";
    if (badgeInfo.newlyUnlocked.length) msg += " Unlocked: " + badgeInfo.newlyUnlocked[0].title + "!";
    celebrate("Focus Complete!", msg, { big: mins >= 20 || badgeInfo.newlyUnlocked.length > 0, speak: true });
  }

  function celebrateHabitComplete(info) {
    if (!state.cfg.enabled || !info || !info.habit) return;
    var ctx = safeCtx();
    var badgeInfo = computeBadgeStates(ctx);
    persistCfg();
    var st = info.streak || 1;
    var isMilestone = [3, 7, 14, 21, 30, 50, 100].indexOf(st) >= 0;
    var msg = "You kept up \"" + info.habit.title + "\" today!";
    if (st >= 2) msg += " " + st + "-day streak going strong!";
    if (info.dueToday > 0 && info.completedToday >= info.dueToday) {
      msg += " All habits for today are complete!";
      isMilestone = true;
    }
    if (badgeInfo.newlyUnlocked.length) {
      msg += " Badge unlocked: " + badgeInfo.newlyUnlocked[0].title + "!";
      isMilestone = true;
    }
    celebrate(isMilestone ? "Streak Power!" : "Habit Done!", msg, { big: isMilestone, speak: true });
  }

  function handleBoardChange() {
    if (!state.cfg.enabled) return;
    renderRoot();
  }

  function celebrateRecap() {
    var ctx = safeCtx();
    var doneToday = ctx.tasks.filter(function (t) { return t && t.done && t.dn === ctx.today; }).length;
    var lines = [];
    if (doneToday) lines.push(doneToday + " task" + (doneToday === 1 ? "" : "s") + " finished today");
    if (ctx.todayPoints) lines.push(ctx.todayPoints + " pts earned");
    if (ctx.focusMinutesToday) lines.push(ctx.focusMinutesToday + " min of focus");
    if (ctx.habitStats.completedToday) lines.push(ctx.habitStats.completedToday + " habit" + (ctx.habitStats.completedToday === 1 ? "" : "s") + " checked off");
    var msg = lines.length
      ? "Look at what you've achieved, " + ctx.userName + ": " + lines.join(", ") + ". Keep shining!"
      : "Every great day starts with one small win, " + ctx.userName + ". Pick one tiny task and I'll celebrate right alongside you!";
    celebrate(lines.length ? "Your Wins Today" : "You've Got This", msg, { big: doneToday >= 3 || ctx.todayPoints >= 50, speak: true });
  }

  function chooseAudioMime() {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return "";
    var candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/mp4",
      "audio/ogg"
    ];
    for (var i = 0; i < candidates.length; i++) {
      try {
        if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
      } catch (e) {}
    }
    return "";
  }

  function stopStreamTracks() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.recordTimer) {
      clearTimeout(state.recordTimer);
      state.recordTimer = null;
    }
    if (state.audioCtx) {
      try { state.audioCtx.close(); } catch (e) {}
      state.audioCtx = null;
      state.analyser = null;
    }
    if (state.mediaStream) {
      try {
        state.mediaStream.getTracks().forEach(function (tr) { tr.stop(); });
      } catch (e) {}
      state.mediaStream = null;
    }
    state.audioLevels = [0.16, 0.24, 0.32, 0.24, 0.16];
  }

  function clearHandsFreeTimer() {
    if (state.handsFreeTimer) {
      clearTimeout(state.handsFreeTimer);
      state.handsFreeTimer = null;
    }
  }

  function stopListening(cancel) {
    state.cancelledCapture = !!cancel;
    if (cancel) clearHandsFreeTimer();
    if (state.listenMode === "speech" && state.recognition) {
      try {
        if (cancel && typeof state.recognition.abort === "function") state.recognition.abort();
        else state.recognition.stop();
      } catch (e) {}
      if (cancel) {
        state.recognition = null;
        state.listening = false;
        state.liveInterim = "";
        setMood("idle");
        syncMicButtons();
        renderRoot();
      }
      return;
    }
    if (state.listenMode === "audio" && state.mediaRecorder) {
      try {
        if (state.mediaRecorder.state !== "inactive") state.mediaRecorder.stop();
      } catch (e) {
        stopStreamTracks();
        state.mediaRecorder = null;
        state.listening = false;
        setMood("idle");
        syncMicButtons();
        renderRoot();
      }
      return;
    }
    stopStreamTracks();
    state.listening = false;
    state.liveInterim = "";
    syncMicButtons();
    renderRoot();
  }

  function startAudioRecording(source) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
      startSpeechRecognition(source, navigator.language || "en-US", true);
      return;
    }
    state.cancelledCapture = false;
    state.listenMode = "audio";
    state.listenSource = source || "dock";
    state.liveInterim = "Listening in any language…";
    state.listening = true;
    setMood("listening");
    syncMicButtons();
    renderRoot();

    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      if (state.cancelledCapture) {
        stream.getTracks().forEach(function (tr) { tr.stop(); });
        return;
      }
      state.mediaStream = stream;
      state.mediaChunks = [];
      var chosenMime = chooseAudioMime();
      var opts = { audioBitsPerSecond: 32000 };
      if (chosenMime) opts.mimeType = chosenMime;
      var rec;
      try {
        rec = new MediaRecorder(stream, opts);
      } catch (e) {
        rec = new MediaRecorder(stream);
      }
      state.mediaRecorder = rec;
      state.recordStart = Date.now();

      rec.ondataavailable = function (ev) {
        if (ev && ev.data && ev.data.size > 0) state.mediaChunks.push(ev.data);
      };
      rec.onstop = function () {
        var wasCancelled = state.cancelledCapture;
        var chunks = state.mediaChunks.slice();
        var mime = rec.mimeType || chosenMime || "audio/webm";
        state.mediaChunks = [];
        state.mediaRecorder = null;
        stopStreamTracks();
        state.listening = false;
        state.liveInterim = "";
        if (!state.open) state.bubbleText = "";
        syncMicButtons();
        if (wasCancelled || !chunks.length) {
          setMood("idle");
          renderRoot();
          return;
        }
        var blob = new Blob(chunks, { type: mime });
        if (blob.size < 450) {
          state.lastReply = "I didn't catch any audio. Please tap the mic and speak clearly.";
          state.lastReplyMeta = "Voice";
          state.lastReplyErr = true;
          setMood("idle");
          if (!state.open) showBubble("Voice", state.lastReply, 5000);
          else renderRoot();
          return;
        }
        blobToBase64(blob).then(function (b64) {
          if (!b64) throw new Error("Could not read recorded audio.");
          sendCommand({
            mode: "voice",
            audio: { mimeType: mime, data: b64 },
            langHint: state.cfg.voiceLang !== "auto" ? state.cfg.voiceLang : ""
          });
        }).catch(function () {
          state.lastReply = "Could not process your voice recording. Please try again.";
          state.lastReplyMeta = "Voice error";
          state.lastReplyErr = true;
          setMood("idle");
          if (!state.open) showBubble("Voice error", state.lastReply, 5000);
          else renderRoot();
        });
      };

      try { rec.start(200); } catch (e) { rec.start(); }
      if (!state.open) {
        showBubble("Listening…", "Speak in any language — pause or tap the red mic when done.", 0);
      }

      state.recordTimer = setTimeout(function () {
        if (state.listening && state.listenMode === "audio") stopListening(false);
      }, MAX_RECORD_MS);

      startLevelMonitor(stream);
    }).catch(function (err) {
      stopStreamTracks();
      state.listening = false;
      state.liveInterim = "";
      state.cfg.handsFree = false;
      persistCfg();
      setMood("idle");
      syncMicButtons();
      var denied = err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
      state.lastReply = denied
        ? "Microphone access was blocked. Allow microphone permission in your browser settings to speak commands."
        : "Could not access a microphone on this device. You can also type commands in any language.";
      state.lastReplyMeta = "Microphone";
      state.lastReplyErr = true;
      if (typeof state.callbacks.onToast === "function") state.callbacks.onToast(state.lastReply);
      if (!state.open) showBubble("Microphone needed", state.lastReply, 6500);
      else renderRoot();
    });
  }

  function startLevelMonitor(stream) {
    try {
      var AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      var ac = new AudioCtor();
      var src = ac.createMediaStreamSource(stream);
      var analyser = ac.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      state.audioCtx = ac;
      state.analyser = analyser;
      var buf = new Uint8Array(analyser.frequencyBinCount);
      var speechMs = 0;
      var hasSpoken = false;
      var silenceStart = 0;
      var lastTs = performance.now();

      function tick(ts) {
        if (!state.listening || state.listenMode !== "audio" || !state.analyser) return;
        var dt = Math.min(200, Math.max(0, ts - lastTs));
        lastTs = ts;
        state.analyser.getByteTimeDomainData(buf);
        var sum = 0;
        for (var i = 0; i < buf.length; i++) {
          var v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        var rms = Math.sqrt(sum / buf.length);
        var base = Math.min(1, Math.max(0.12, rms * 5.2));
        state.audioLevels = [
          Math.min(1, base * (0.55 + Math.sin(ts / 110) * 0.18)),
          Math.min(1, base * (0.85 + Math.cos(ts / 95) * 0.15)),
          Math.min(1, base * 1.05),
          Math.min(1, base * (0.82 + Math.sin(ts / 100) * 0.16)),
          Math.min(1, base * (0.5 + Math.cos(ts / 120) * 0.16))
        ];
        updateWaveBars();

        if (state.cfg.autoStop && Date.now() - state.recordStart > 600) {
          if (rms >= SPEECH_RMS) {
            speechMs += dt;
            silenceStart = 0;
            if (speechMs >= SPEECH_MIN_MS) hasSpoken = true;
          } else if (hasSpoken && rms < SILENCE_RMS) {
            if (!silenceStart) silenceStart = ts;
            else if (ts - silenceStart >= SILENCE_STOP_MS) {
              stopListening(false);
              return;
            }
          }
        }
        state.rafId = requestAnimationFrame(tick);
      }
      state.rafId = requestAnimationFrame(tick);
    } catch (e) {}
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var res = String(fr.result || "");
        var comma = res.indexOf(",");
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      fr.onerror = function () { reject(fr.error || new Error("Read failed")); };
      fr.readAsDataURL(blob);
    });
  }

  function startSpeechRecognition(source, lang, isFallback) {
    var RecCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!RecCtor) {
      if (!isFallback) {
        startAudioRecording(source);
      } else {
        state.listening = false;
        setMood("idle");
        syncMicButtons();
        state.lastReply = "Voice recording isn't supported in this browser. You can still type commands in any language!";
        state.lastReplyMeta = "Voice";
        state.lastReplyErr = true;
        renderRoot();
      }
      return;
    }

    var rec = new RecCtor();
    rec.lang = lang && lang !== "auto" ? lang : (navigator.language || "en-US");
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    var finalText = "";
    var failedLang = false;
    state.cancelledCapture = false;
    state.recognition = rec;
    state.listenMode = "speech";
    state.listenSource = source || "dock";
    state.liveInterim = "";
    state.listening = true;
    setMood("listening");
    syncMicButtons();
    renderRoot();

    rec.onresult = function (ev) {
      var interim = "";
      finalText = "";
      for (var i = 0; i < ev.results.length; i++) {
        var txt = ev.results[i][0] ? ev.results[i][0].transcript : "";
        if (ev.results[i].isFinal) finalText += txt + " ";
        else interim += txt;
      }
      state.liveInterim = (finalText + interim).trim();
      var copIn = document.getElementById("copilot-in");
      if (state.listenSource === "copilot" && copIn && state.liveInterim) {
        copIn.value = state.liveInterim;
      }
      updateLiveInterimText();
    };

    rec.onerror = function (ev) {
      var code = ev && ev.error ? ev.error : "";
      if (code === "language-not-supported" && !isFallback) {
        failedLang = true;
        state.recognition = null;
        startAudioRecording(source);
        return;
      }
      if (code === "not-allowed" || code === "service-not-allowed") {
        state.cfg.handsFree = false;
        persistCfg();
        state.lastReply = "Microphone access was blocked. Allow microphone permission to use voice commands.";
        state.lastReplyMeta = "Microphone";
        state.lastReplyErr = true;
      } else if (code !== "aborted" && code !== "no-speech") {
        state.lastReply = "Could not hear clearly. Tap the mic to try again or switch to Auto-detect (AI).";
        state.lastReplyMeta = "Voice";
        state.lastReplyErr = true;
      }
    };

    rec.onend = function () {
      if (failedLang) return;
      var wasCancelled = state.cancelledCapture;
      var text = (finalText || state.liveInterim || "").trim();
      state.recognition = null;
      state.listening = false;
      state.liveInterim = "";
      syncMicButtons();
      if (wasCancelled || !text) {
        setMood("idle");
        renderRoot();
        return;
      }
      sendCommand({
        mode: "voice",
        prompt: text,
        langHint: lang && lang !== "auto" ? lang : ""
      });
    };

    try {
      rec.start();
    } catch (e) {
      state.recognition = null;
      state.listening = false;
      setMood("idle");
      syncMicButtons();
      if (!isFallback) startAudioRecording(source);
    }
  }

  function startListening(source) {
    if (state.busy) return;
    if (state.listening) {
      stopListening(false);
      return;
    }
    var ctx = safeCtx();
    if (!ctx.signedIn) {
      state.lastReply = "Please sign in first to use voice commands.";
      state.lastReplyMeta = "Auth required";
      state.lastReplyErr = true;
      renderRoot();
      return;
    }
    clearHandsFreeTimer();
    stopSpeaking();
    unlockAudio();
    if (source === "dock") {
      state.open = true;
      state.cfg.minimized = false;
      state.tab = "voice";
      persistCfg();
    }
    if (state.cfg.voiceLang === "auto") {
      startAudioRecording(source);
    } else {
      startSpeechRecognition(source, state.cfg.voiceLang, false);
    }
  }

  function sendCommand(payloadOpts) {
    if (state.busy || typeof state.callbacks.sendRequest !== "function") return;
    state.busy = true;
    state.lastReplyErr = false;
    state.pendingConfirm = null;
    state.lastUndo = null;
    state.lastUndoLabel = "";
    if (payloadOpts.mode === "voice") {
      state.lastReply = "Understanding your voice command…";
      state.lastReplyMeta = "Processing";
    } else {
      state.lastReply = "Thinking…";
      state.lastReplyMeta = state.cfg.name;
    }
    setMood("thinking");
    syncMicButtons();
    renderRoot();

    var ctx = safeCtx();
    var reqPayload = {
      mode: payloadOpts.mode || "voice",
      prompt: payloadOpts.prompt || "",
      audio: payloadOpts.audio || null,
      langHint: payloadOpts.langHint || (state.cfg.voiceLang !== "auto" ? state.cfg.voiceLang : ""),
      coachName: state.cfg.name,
      userName: ctx.userName,
      persona: state.cfg.persona
    };

    Promise.resolve(state.callbacks.sendRequest(reqPayload)).then(function (data) {
      state.busy = false;
      if (!data) {
        setMood("idle");
        syncMicButtons();
        renderRoot();
        return;
      }
      if (payloadOpts.mode === "voice" || payloadOpts.audio) {
        state.cfg.voiceCount = (state.cfg.voiceCount || 0) + 1;
        computeBadgeStates(safeCtx());
        persistCfg();
      }
      state.lastTranscript = data.transcript || payloadOpts.prompt || "";
      state.lastLang = data.detected_language || state.lastLang || "";
      state.lastReply = data.reply || "Done!";
      state.lastReplyErr = false;

      var ops = Array.isArray(data.operations) ? data.operations : [];
      var execRes = null;
      if (ops.length && typeof state.callbacks.onOperations === "function") {
        execRes = state.callbacks.onOperations(ops, data);
      }

      if (execRes && execRes.needsConfirm) {
        state.pendingConfirm = execRes.needsConfirm;
        state.lastReplyMeta = "Confirm action";
        state.open = true;
        state.cfg.minimized = false;
        persistCfg();
        setMood("encouraging");
      } else {
        if (execRes && typeof execRes.undo === "function") {
          state.lastUndo = execRes.undo;
          state.lastUndoLabel = execRes.undoLabel || "Undo";
        }
        state.lastReplyMeta = execRes && execRes.summary
          ? execRes.summary
          : (data.action === "coach_guidance" ? "Guidance" : (state.lastLang ? state.lastLang : state.cfg.name));
        var completedSomething = ops.some(function (o) {
          return (o.op === "complete_task" && o.completed !== false) || (o.op === "toggle_subtask" && o.completed !== false);
        });
        if (completedSomething) {
          var badgeInfo = computeBadgeStates(safeCtx());
          if (badgeInfo.newlyUnlocked.length) persistCfg();
          setMood("celebrating", 3800);
          spawnConfetti();
          playChime("big");
        } else if (ops.length) {
          setMood("encouraging", 2400);
          playChime("small");
        } else {
          setMood("idle");
        }
      }

      if (state.listenSource === "copilot") {
        var copIn = document.getElementById("copilot-in");
        if (copIn) copIn.value = "";
      }

      if (!state.open) {
        showBubble(state.lastReplyMeta || state.cfg.name, state.lastReply, 7000);
      } else {
        renderRoot();
      }
      syncMicButtons();

      var canAutoRelisten = state.cfg.handsFree && !state.pendingConfirm && !state.lastReplyErr && !document.hidden;
      speakText(state.lastReply, state.lastLang || state.cfg.voiceLang, function () {
        if (canAutoRelisten && state.cfg.handsFree && !state.listening && !state.busy && !document.hidden) {
          clearHandsFreeTimer();
          state.handsFreeTimer = setTimeout(function () {
            if (state.cfg.handsFree && !state.listening && !state.busy && !document.hidden) {
              startListening("dock");
            }
          }, 650);
        }
      });
    }).catch(function (err) {
      state.busy = false;
      state.lastReply = (err && err.userSafe && err.message) ? err.message : "Could not process that right now. Please try again.";
      state.lastReplyMeta = "Error";
      state.lastReplyErr = true;
      state.cfg.handsFree = false;
      persistCfg();
      setMood("idle");
      syncMicButtons();
      renderRoot();
    });
  }

  function syncMicButtons() {
    var btn = document.getElementById("copilot-mic-btn");
    if (btn) {
      btn.classList.toggle("is-listening", state.listening);
      btn.disabled = state.busy;
      btn.setAttribute("aria-pressed", state.listening ? "true" : "false");
      btn.setAttribute("aria-label", state.listening ? "Stop voice input" : "Speak a command in any language");
      btn.title = state.listening
        ? "Listening… tap to finish"
        : "Voice command in any language (" + langDisplayName(state.cfg.voiceLang) + ") — Alt+V";
    }
    var dockMic = document.getElementById("coach-dock-mic");
    if (dockMic) {
      dockMic.classList.toggle("is-listening", state.listening);
      dockMic.disabled = state.busy;
      dockMic.setAttribute("aria-pressed", state.listening ? "true" : "false");
    }
  }

  function updateWaveBars() {
    var bars = document.querySelectorAll(".coach-wave i");
    if (!bars.length) return;
    for (var i = 0; i < bars.length; i++) {
      var lvl = state.audioLevels[i % state.audioLevels.length] || 0.2;
      bars[i].style.transform = "scaleY(" + Math.max(0.18, lvl).toFixed(2) + ")";
    }
  }

  function updateLiveInterimText() {
    var elNode = document.getElementById("coach-live-text");
    if (elNode) elNode.textContent = state.liveInterim || "Listening… speak in any language";
  }

  function updateVisuals() {
    var avatars = document.querySelectorAll("[data-coach-avatar]");
    for (var i = 0; i < avatars.length; i++) {
      avatars[i].innerHTML = avatarSvg(state.mood);
    }
    var dock = document.getElementById("coach-dock");
    if (dock) {
      dock.classList.remove("mood-idle", "mood-listening", "mood-thinking", "mood-speaking", "mood-celebrating", "mood-encouraging");
      dock.classList.add("mood-" + state.mood);
    }
  }

  function renderReplyCard(parent) {
    if (!state.lastReply) return;
    var box = el("div", "coach-reply" + (state.lastReplyErr ? " is-err" : ""));
    var head = el("div", "coach-reply-hd");
    head.appendChild(el("span", "coach-reply-tag", state.lastReplyMeta || state.cfg.name));
    if (state.lastLang) head.appendChild(el("span", "coach-lang-pill", state.lastLang));
    if ((window.speechSynthesis || typeof state.callbacks.sendTtsRequest === "function") && !state.lastReplyErr && !state.busy) {
      var sp = el("button", "coach-mini-btn", "Speak");
      sp.type = "button";
      sp.addEventListener("click", function () {
        unlockAudio();
        speakText(state.lastReply, state.lastLang || state.cfg.voiceLang, null, { force: true });
      });
      head.appendChild(sp);
    }
    box.appendChild(head);
    if (state.lastTranscript) {
      box.appendChild(el("div", "coach-heard", "\u201c" + state.lastTranscript + "\u201d"));
    }
    box.appendChild(el("p", "coach-reply-tx", state.lastReply));

    if (state.pendingConfirm) {
      var cRow = el("div", "coach-confirm");
      var yes = el("button", "coach-btn-danger", "Confirm (" + state.pendingConfirm.count + ")");
      yes.type = "button";
      yes.addEventListener("click", function () {
        var fn = state.pendingConfirm && state.pendingConfirm.onConfirm;
        state.pendingConfirm = null;
        var res = typeof fn === "function" ? fn() : null;
        if (res && typeof res.undo === "function") {
          state.lastUndo = res.undo;
          state.lastUndoLabel = res.undoLabel || "Undo";
        }
        state.lastReplyMeta = res && res.summary ? res.summary : "Done";
        setMood("idle");
        renderRoot();
      });
      var no = el("button", "coach-btn-soft", "Keep tasks");
      no.type = "button";
      no.addEventListener("click", function () {
        state.pendingConfirm = null;
        state.lastReply = "No problem — I kept all your tasks safe.";
        state.lastReplyMeta = "Cancelled";
        setMood("idle");
        renderRoot();
      });
      cRow.appendChild(yes);
      cRow.appendChild(no);
      box.appendChild(cRow);
    } else if (state.lastUndo) {
      var uRow = el("div", "coach-reply-acts");
      var ub = el("button", "coach-btn-soft", state.lastUndoLabel || "Undo");
      ub.type = "button";
      ub.addEventListener("click", function () {
        var fn = state.lastUndo;
        state.lastUndo = null;
        if (typeof fn === "function") fn();
        state.lastReply = "Undid that change. Everything is back the way it was.";
        state.lastReplyMeta = "Undone";
        setMood("idle");
        renderRoot();
      });
      uRow.appendChild(ub);
      box.appendChild(uRow);
    }
    parent.appendChild(box);
  }

  function renderGuideTab(body, ctx) {
    var guidance = buildGuidance(ctx);
    var gCard = el("div", "coach-guide-card");
    gCard.appendChild(el("span", "coach-guide-tag", guidance.tag));
    gCard.appendChild(el("p", "coach-guide-tx", guidance.text));
    var cta = el("button", "coach-btn-pri", guidance.cta);
    cta.type = "button";
    cta.addEventListener("click", guidance.onCta);
    gCard.appendChild(cta);
    body.appendChild(gCard);

    var stats = el("div", "coach-stats");
    [
      [String(ctx.todayPoints), "pts today"],
      [ctx.taskStreak + "d", "streak"],
      [ctx.focusMinutesToday + "m", "focus"]
    ].forEach(function (pair) {
      var s = el("div", "coach-stat");
      s.appendChild(el("strong", "", pair[0]));
      s.appendChild(el("small", "", pair[1]));
      stats.appendChild(s);
    });
    body.appendChild(stats);

    var quick = el("div", "coach-quick");
    var qItems = [
      { label: "Guide me now", fn: function () { sendCommand({ mode: "coach", prompt: "Look at my current board and stats, appreciate what I've done so far, and kindly guide me on my best next step." }); } },
      { label: "My wins today", fn: celebrateRecap },
      { label: "Speak command", fn: function () { startListening("dock"); } },
      { label: "25m focus", fn: function () {
        var top = ctx.tasks.filter(function (t) { return t && !t.done && t.q === "imp-long"; })[0]
          || ctx.tasks.filter(function (t) { return t && !t.done && t.q === "imp-short"; })[0]
          || null;
        if (typeof state.callbacks.onStartFocus === "function") state.callbacks.onStartFocus(top ? top.id : null, 25);
      } }
    ];
    qItems.forEach(function (it) {
      var b = el("button", "coach-chip", it.label);
      b.type = "button";
      b.disabled = state.busy && it.label === "Guide me now";
      b.addEventListener("click", it.fn);
      quick.appendChild(b);
    });
    body.appendChild(quick);
    renderReplyCard(body);
  }

  function renderVoiceTab(body) {
    var langWrap = el("div", "coach-lang-row");
    var lbl = el("label", "coach-lbl", "Voice language");
    lbl.htmlFor = "coach-lang-sel";
    var sel = el("select", "coach-select");
    sel.id = "coach-lang-sel";
    VOICE_LANGS.forEach(function (l) {
      var o = el("option", "", l.label);
      o.value = l.code;
      if (state.cfg.voiceLang === l.code) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener("change", function () {
      state.cfg.voiceLang = sel.value;
      persistCfg();
      syncMicButtons();
    });
    langWrap.appendChild(lbl);
    langWrap.appendChild(sel);
    body.appendChild(langWrap);

    if (state.cfg.voiceEngine === "natural") {
      var vWrap = el("div", "coach-lang-row");
      var vLbl = el("label", "coach-lbl", "AI voice (human-like)");
      vLbl.htmlFor = "coach-voice-sel";
      var vSel = el("select", "coach-select");
      vSel.id = "coach-voice-sel";
      COACH_VOICES.forEach(function (v) {
        var o = el("option", "", v.label);
        o.value = v.id;
        if (state.cfg.voiceName === v.id) o.selected = true;
        vSel.appendChild(o);
      });
      vSel.addEventListener("change", function () {
        state.cfg.voiceName = vSel.value;
        persistCfg();
        unlockAudio();
        speakText("Hi! I'm " + state.cfg.name + ", ready whenever you are.", state.cfg.voiceLang, null, { force: true });
      });
      vWrap.appendChild(vLbl);
      vWrap.appendChild(vSel);
      body.appendChild(vWrap);
    }

    var orbBox = el("div", "coach-voice-box" + (state.listening ? " is-listening" : ""));
    var micBtn = el("button", "coach-mic-big" + (state.listening ? " is-listening" : ""));
    micBtn.type = "button";
    micBtn.disabled = state.busy;
    micBtn.setAttribute("aria-label", state.listening ? "Stop and send voice command" : "Start speaking");
    micBtn.innerHTML = badgeIconSvg("mic");
    micBtn.addEventListener("click", function () {
      if (state.listening) stopListening(false);
      else startListening("dock");
    });
    orbBox.appendChild(micBtn);

    if (state.listening) {
      var wave = el("div", "coach-wave");
      wave.setAttribute("aria-hidden", "true");
      for (var w = 0; w < 5; w++) wave.appendChild(document.createElement("i"));
      orbBox.appendChild(wave);
      var live = el("div", "coach-live-tx", state.liveInterim || "Listening… speak in any language");
      live.id = "coach-live-text";
      orbBox.appendChild(live);
      var actRow = el("div", "coach-voice-acts");
      var sendB = el("button", "coach-btn-pri", "Done & run");
      sendB.type = "button";
      sendB.addEventListener("click", function () { stopListening(false); });
      var canB = el("button", "coach-btn-soft", "Cancel");
      canB.type = "button";
      canB.addEventListener("click", function () { stopListening(true); });
      actRow.appendChild(sendB);
      actRow.appendChild(canB);
      orbBox.appendChild(actRow);
    } else {
      orbBox.appendChild(el("div", "coach-voice-hint",
        state.busy
          ? "Running your command…"
          : "Tap & speak in any language — Hindi, Bengali, English, Spanish, Arabic, Japanese & more."
      ));
      var ex = el("div", "coach-examples");
      ex.textContent = "Try: “Add study calculus tomorrow urgent”, “मेरा दूध वाला काम हटा दो”, “Mark report done”, “Move gym to Schedule it”.";
      orbBox.appendChild(ex);
    }
    body.appendChild(orbBox);

    var togRow = el("div", "coach-toggles");
    function mkToggle(label, checked, onChange) {
      var lb = el("label", "coach-tog");
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!checked;
      cb.addEventListener("change", function () { onChange(cb.checked); });
      lb.appendChild(cb);
      lb.appendChild(el("span", "", label));
      return lb;
    }
    togRow.appendChild(mkToggle("Auto-send on pause", state.cfg.autoStop, function (v) {
      state.cfg.autoStop = v; persistCfg();
    }));
    togRow.appendChild(mkToggle("Hands-free loop", state.cfg.handsFree, function (v) {
      state.cfg.handsFree = v;
      if (!v) clearHandsFreeTimer();
      persistCfg();
    }));
    togRow.appendChild(mkToggle("Speak replies", state.cfg.speakReplies, function (v) {
      state.cfg.speakReplies = v;
      if (!v) stopSpeaking();
      persistCfg();
    }));
    body.appendChild(togRow);

    var cmdForm = el("form", "coach-cmd-form");
    var cmdIn = el("input", "coach-cmd-in");
    cmdIn.type = "text";
    cmdIn.maxLength = 1000;
    cmdIn.placeholder = "Or type a command in any language…";
    cmdIn.setAttribute("aria-label", "Type a command in any language");
    var cmdGo = el("button", "coach-btn-pri", "Go");
    cmdGo.type = "submit";
    cmdGo.disabled = state.busy;
    cmdForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var txt = cmdIn.value.trim();
      if (!txt || state.busy) return;
      cmdIn.value = "";
      sendCommand({ mode: "voice", prompt: txt });
    });
    cmdForm.appendChild(cmdIn);
    cmdForm.appendChild(cmdGo);
    body.appendChild(cmdForm);

    renderReplyCard(body);
  }

  function renderBadgesTab(body, ctx) {
    var info = computeBadgeStates(ctx);
    var unlockedCount = BADGE_DEFS.filter(function (d) { return !!state.cfg.unlockedBadges[d.id]; }).length;
    var sum = el("div", "coach-badge-sum");
    sum.appendChild(el("strong", "", unlockedCount + " / " + BADGE_DEFS.length + " unlocked"));
    sum.appendChild(el("small", "", "Keep completing tasks, focus sessions & habits."));
    body.appendChild(sum);

    var grid = el("div", "coach-badge-grid");
    BADGE_DEFS.forEach(function (def) {
      var ev = info.evals[def.id] || { done: false, progress: "" };
      var unlocked = !!state.cfg.unlockedBadges[def.id] || ev.done;
      var card = el("div", "coach-badge" + (unlocked ? " is-on" : ""));
      var ico = el("span", "coach-badge-ico");
      ico.innerHTML = badgeIconSvg(def.icon);
      card.appendChild(ico);
      var meta = el("div", "coach-badge-meta");
      meta.appendChild(el("strong", "", def.title));
      meta.appendChild(el("small", "", def.desc));
      card.appendChild(meta);
      card.appendChild(el("span", "coach-badge-st", unlocked ? "Done" : ev.progress));
      grid.appendChild(card);
    });
    body.appendChild(grid);
  }

  var panelCloseTimer = null;
  var panelWasOpen = false;

  function closeCoachPanel() {
    var panel = document.querySelector("#coach-root .coach-panel");
    var wait = (root.TaskMatrixMotion && root.TaskMatrixMotion.fluidDelay) ? root.TaskMatrixMotion.fluidDelay() : 0;
    if (panelCloseTimer) { clearTimeout(panelCloseTimer); panelCloseTimer = null; }
    var finish = function () {
      panelCloseTimer = null;
      state.open = false;
      state.cfg.minimized = true;
      persistCfg();
      renderRoot();
    };
    if (panel && wait > 0) {
      panel.classList.remove("is-open");
      panel.classList.add("is-closing");
      panelCloseTimer = setTimeout(finish, wait);
    } else {
      finish();
    }
  }

  function renderRoot() {
    var rootEl = document.getElementById("coach-root");
    if (!rootEl) return;
    var justOpened = state.open && !panelWasOpen;
    panelWasOpen = !!state.open;
    if (panelCloseTimer && state.open) { clearTimeout(panelCloseTimer); panelCloseTimer = null; }
    rootEl.innerHTML = "";
    if (!state.cfg.enabled) return;

    var ctx = safeCtx();
    var wrap = el("div", "coach-wrap");

    if (state.open) {
      var panel = el("section", "coach-panel" + (justOpened ? "" : " is-open"));
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", state.cfg.name + " personal guide and voice commands");

      var hd = el("div", "coach-hd");
      var av = el("div", "coach-av-sm");
      av.setAttribute("data-coach-avatar", "1");
      av.innerHTML = avatarSvg(state.mood);
      var titleBox = el("div", "coach-hd-tx");
      titleBox.appendChild(el("strong", "", state.cfg.name));
      var subTxt = state.listening
        ? "Listening…"
        : (state.busy ? "Working on it…" : (state.mood === "celebrating" ? "So proud of you!" : "Your personal guide"));
      titleBox.appendChild(el("small", "", subTxt));
      var hdActs = el("div", "coach-hd-acts");
      var muteBtn = el("button", "coach-ico-btn", state.cfg.speakReplies ? "🔊" : "🔇");
      muteBtn.type = "button";
      muteBtn.title = state.cfg.speakReplies ? "Mute coach voice" : "Unmute coach voice";
      muteBtn.setAttribute("aria-label", muteBtn.title);
      muteBtn.addEventListener("click", function () {
        state.cfg.speakReplies = !state.cfg.speakReplies;
        if (!state.cfg.speakReplies) stopSpeaking();
        persistCfg();
        renderRoot();
      });
      var minBtn = el("button", "coach-ico-btn", "×");
      minBtn.type = "button";
      minBtn.title = "Close panel";
      minBtn.setAttribute("aria-label", "Close guide panel");
      minBtn.addEventListener("click", closeCoachPanel);
      hdActs.appendChild(muteBtn);
      hdActs.appendChild(minBtn);
      hd.appendChild(av);
      hd.appendChild(titleBox);
      hd.appendChild(hdActs);
      panel.appendChild(hd);

      var tabs = el("div", "coach-tabs");
      tabs.setAttribute("role", "tablist");
      [
        ["guide", "Guide"],
        ["voice", "Voice"],
        ["badges", "Badges"]
      ].forEach(function (pair) {
        var tb = el("button", "coach-tab" + (state.tab === pair[0] ? " on" : ""), pair[1]);
        tb.type = "button";
        tb.setAttribute("role", "tab");
        tb.setAttribute("aria-selected", state.tab === pair[0] ? "true" : "false");
        tb.addEventListener("click", function () {
          state.tab = pair[0];
          renderRoot();
        });
        tabs.appendChild(tb);
      });
      panel.appendChild(tabs);

      var body = el("div", "coach-body");
      if (state.tab === "guide") renderGuideTab(body, ctx);
      else if (state.tab === "voice") renderVoiceTab(body);
      else renderBadgesTab(body, ctx);
      panel.appendChild(body);

      wrap.appendChild(panel);
      if (justOpened) {
        requestAnimationFrame(function () {
          if (!panel.classList.contains("is-closing")) panel.classList.add("is-open");
        });
      }
      if (root.TaskMatrixMotion && root.TaskMatrixMotion.syncSlidingPill) {
        requestAnimationFrame(function () {
          root.TaskMatrixMotion.syncSlidingPill(tabs, ".coach-tab.on", "equal", "coach-tabs");
        });
      }
    } else if (state.bubbleText) {
      var bub = el("div", "coach-bubble");
      bub.setAttribute("role", "status");
      bub.setAttribute("aria-live", "polite");
      var bHead = el("div", "coach-bubble-hd");
      bHead.appendChild(el("strong", "", state.bubbleTitle || state.cfg.name));
      var bClose = el("button", "coach-bubble-x", "×");
      bClose.type = "button";
      bClose.setAttribute("aria-label", "Dismiss message");
      bClose.addEventListener("click", function (e) {
        e.stopPropagation();
        state.bubbleText = "";
        renderRoot();
      });
      bHead.appendChild(bClose);
      bub.appendChild(bHead);
      bub.appendChild(el("p", "", state.bubbleText));
      bub.addEventListener("click", function () {
        state.bubbleText = "";
        state.open = true;
        state.cfg.minimized = false;
        persistCfg();
        renderRoot();
      });
      wrap.appendChild(bub);
    }

    var dock = el("div", "coach-dock mood-" + state.mood);
    dock.id = "coach-dock";

    var dockMic = el("button", "coach-dock-mic" + (state.listening ? " is-listening" : ""));
    dockMic.id = "coach-dock-mic";
    dockMic.type = "button";
    dockMic.disabled = state.busy;
    dockMic.setAttribute("aria-label", state.listening ? "Stop voice input" : "Speak a command in any language");
    dockMic.setAttribute("aria-pressed", state.listening ? "true" : "false");
    dockMic.title = "Voice command in any language (Alt+V)";
    dockMic.innerHTML = badgeIconSvg("mic");
    dockMic.addEventListener("click", function (e) {
      e.stopPropagation();
      startListening("dock");
    });

    var dockBtn = el("button", "coach-dock-btn");
    dockBtn.type = "button";
    dockBtn.setAttribute("aria-expanded", state.open ? "true" : "false");
    dockBtn.setAttribute("aria-label", state.open ? "Minimize " + state.cfg.name : "Open " + state.cfg.name + " guide");
    var dockAv = el("span", "coach-dock-av");
    dockAv.setAttribute("data-coach-avatar", "1");
    dockAv.innerHTML = avatarSvg(state.mood);
    dockBtn.appendChild(dockAv);
    dockBtn.appendChild(el("span", "coach-dock-lbl", state.cfg.name));
    dockBtn.addEventListener("click", function () {
      if (state.open) {
        closeCoachPanel();
        return;
      }
      state.open = true;
      state.cfg.minimized = false;
      state.bubbleText = "";
      persistCfg();
      renderRoot();
    });

    dock.appendChild(dockMic);
    dock.appendChild(dockBtn);
    wrap.appendChild(dock);
    rootEl.appendChild(wrap);
  }

  function bindGlobalKeys() {
    if (document.body && document.body.dataset.coachKeyBound) return;
    if (document.body) document.body.dataset.coachKeyBound = "1";
    document.addEventListener("keydown", function (e) {
      if (!state.cfg.enabled) return;
      if (e.altKey && (e.key === "v" || e.key === "V")) {
        var tg = e.target;
        var inEditable = tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA" || tg.tagName === "SELECT" || tg.isContentEditable);
        if (inEditable && tg.id !== "copilot-in") return;
        e.preventDefault();
        startListening(tg && tg.id === "copilot-in" ? "copilot" : "dock");
      } else if (e.key === "Escape" && state.open) {
        if (document.querySelector(".full:not([hidden])")) return;
        if (state.listening) {
          stopListening(true);
        } else {
          closeCoachPanel();
        }
      }
    });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && state.cfg.handsFree) {
        clearHandsFreeTimer();
      }
    });
  }

  function init(options) {
    options = options || {};
    state.callbacks = {
      getContext: options.getContext || null,
      getCfg: options.getCfg || null,
      saveCfg: options.saveCfg || null,
      sendRequest: options.sendRequest || null,
      sendTtsRequest: options.sendTtsRequest || null,
      onOperations: options.onOperations || null,
      onNavigate: options.onNavigate || null,
      onStartFocus: options.onStartFocus || null,
      onPrioritize: options.onPrioritize || null,
      onToast: options.onToast || null
    };
    state.cfg = normCfg(typeof state.callbacks.getCfg === "function" ? state.callbacks.getCfg() : null);
    state.open = false;
    state.hasWelcomedSession = false;
    bindGlobalKeys();

    var ctx = safeCtx();
    ensureMilestoneDay(ctx.today);
    computeBadgeStates(ctx);
    renderRoot();
    syncMicButtons();

    if (state.cfg.enabled && !state.hasWelcomedSession) {
      state.hasWelcomedSession = true;
      var h = new Date().getHours();
      var greet = h < 12 ? "Good morning" : (h < 17 ? "Good afternoon" : "Good evening");
      var openCnt = ctx.tasks.filter(function (t) { return t && !t.done; }).length;
      var text = !state.cfg.welcomed
        ? greet + ", " + ctx.userName + "! I'm " + state.cfg.name + ", your guide. Tap the mic to add, edit, or finish tasks in any language!"
        : greet + ", " + ctx.userName + "! " + (openCnt ? openCnt + " open task" + (openCnt === 1 ? "" : "s") + " today — I'm right here to guide and cheer you on." : "Your board is clear — ready for your next win?");
      state.cfg.welcomed = true;
      persistCfg();
      setTimeout(function () {
        if (!state.open && state.cfg.enabled && !state.listening) {
          showBubble(state.cfg.name, text, 6800);
        }
      }, 900);
    }
  }

  function reset() {
    clearHandsFreeTimer();
    stopListening(true);
    stopSpeaking();
    clearTtsCache();
    if (state.moodTimer) { clearTimeout(state.moodTimer); state.moodTimer = null; }
    if (state.bubbleTimer) { clearTimeout(state.bubbleTimer); state.bubbleTimer = null; }
    state.cfg = cloneDefaults();
    state.open = false;
    state.tab = "guide";
    state.mood = "idle";
    state.bubbleText = "";
    state.bubbleTitle = "";
    state.lastReply = "";
    state.lastReplyMeta = "";
    state.lastReplyErr = false;
    state.lastTranscript = "";
    state.lastLang = "";
    state.lastUndo = null;
    state.lastUndoLabel = "";
    state.pendingConfirm = null;
    state.liveInterim = "";
    state.busy = false;
    state.hasWelcomedSession = false;
    var rootEl = document.getElementById("coach-root");
    if (rootEl) rootEl.innerHTML = "";
    var cf = document.getElementById("coach-confetti");
    if (cf) cf.innerHTML = "";
    syncMicButtons();
  }

  function applyCfg(raw) {
    state.cfg = normCfg(raw);
    if (!state.cfg.enabled) {
      stopListening(true);
      stopSpeaking();
      state.open = false;
      state.bubbleText = "";
    }
    syncMicButtons();
    renderRoot();
  }

  function renderSettingsSection() {
    var box = el("div", "set-r coach-set");
    box.appendChild(el("h3", "", "Personal Guide & Voice"));
    box.appendChild(el("p", "", "Meet your built-in companion who guides you, celebrates wins, and runs voice commands in any language."));

    var row1 = el("div", "set-group");
    row1.appendChild(el("span", "set-lbl", "Guide status"));
    var enTabs = el("div", "ch-tabs");
    [[true, "Enabled"], [false, "Hidden"]].forEach(function (pair) {
      var b = el("button", "ch-t" + (state.cfg.enabled === pair[0] ? " on" : ""), pair[1]);
      b.type = "button";
      b.setAttribute("aria-pressed", state.cfg.enabled === pair[0] ? "true" : "false");
      b.addEventListener("click", function () {
        state.cfg.enabled = pair[0];
        if (!pair[0]) { stopListening(true); stopSpeaking(); state.open = false; }
        persistCfg();
        renderRoot();
        syncMicButtons();
        var rerender = box.parentNode;
        if (rerender && typeof state.callbacks.onToast === "function") state.callbacks.onToast(pair[0] ? state.cfg.name + " is back" : "Guide hidden");
        if (pair[0]) setMood("encouraging", 1800);
        // Toggle active styling smoothly
        Array.prototype.forEach.call(enTabs.children, function (ch, idx) {
          var on = (idx === 0) === pair[0];
          ch.classList.toggle("on", on);
          ch.setAttribute("aria-pressed", on ? "true" : "false");
        });
      });
      enTabs.appendChild(b);
    });
    row1.appendChild(enTabs);
    box.appendChild(row1);

    var nameRow = el("div", "set-group coach-set-inline");
    nameRow.appendChild(el("span", "set-lbl", "Guide name"));
    var nameIn = el("input", "coach-set-in");
    nameIn.type = "text";
    nameIn.maxLength = 24;
    nameIn.value = state.cfg.name;
    nameIn.placeholder = "Maya";
    nameIn.addEventListener("change", function () {
      state.cfg.name = nameIn.value.trim().slice(0, 24) || "Maya";
      nameIn.value = state.cfg.name;
      persistCfg();
      renderRoot();
    });
    nameRow.appendChild(nameIn);
    box.appendChild(nameRow);

    var pRow = el("div", "set-group");
    pRow.appendChild(el("span", "set-lbl", "Coaching style"));
    var pTabs = el("div", "ch-tabs");
    [["supportive", "Warm"], ["energetic", "Energetic"], ["calm", "Calm"]].forEach(function (pair) {
      var b = el("button", "ch-t" + (state.cfg.persona === pair[0] ? " on" : ""), pair[1]);
      b.type = "button";
      b.setAttribute("aria-pressed", state.cfg.persona === pair[0] ? "true" : "false");
      b.addEventListener("click", function () {
        state.cfg.persona = pair[0];
        persistCfg();
        Array.prototype.forEach.call(pTabs.children, function (ch, idx) {
          var key = ["supportive", "energetic", "calm"][idx];
          ch.classList.toggle("on", key === pair[0]);
          ch.setAttribute("aria-pressed", key === pair[0] ? "true" : "false");
        });
      });
      pTabs.appendChild(b);
    });
    pRow.appendChild(pTabs);
    box.appendChild(pRow);

    var lRow = el("div", "set-group coach-set-inline");
    lRow.appendChild(el("span", "set-lbl", "Voice language"));
    var lSel = el("select", "coach-select");
    VOICE_LANGS.forEach(function (l) {
      var o = el("option", "", l.label);
      o.value = l.code;
      if (state.cfg.voiceLang === l.code) o.selected = true;
      lSel.appendChild(o);
    });
    lSel.addEventListener("change", function () {
      state.cfg.voiceLang = lSel.value;
      persistCfg();
      syncMicButtons();
    });
    lRow.appendChild(lSel);
    box.appendChild(lRow);

    var engRow = el("div", "set-group");
    engRow.appendChild(el("span", "set-lbl", "Voice engine"));
    var engTabs = el("div", "ch-tabs");
    [["natural", "Natural AI (human-like)"], ["browser", "Browser (instant)"]].forEach(function (pair) {
      var b = el("button", "ch-t" + (state.cfg.voiceEngine === pair[0] ? " on" : ""), pair[1]);
      b.type = "button";
      b.setAttribute("aria-pressed", state.cfg.voiceEngine === pair[0] ? "true" : "false");
      b.addEventListener("click", function () {
        state.cfg.voiceEngine = pair[0];
        persistCfg();
        Array.prototype.forEach.call(engTabs.children, function (ch, idx) {
          var key = ["natural", "browser"][idx];
          ch.classList.toggle("on", key === pair[0]);
          ch.setAttribute("aria-pressed", key === pair[0] ? "true" : "false");
        });
        vRow.hidden = pair[0] !== "natural";
      });
      engTabs.appendChild(b);
    });
    engRow.appendChild(engTabs);
    box.appendChild(engRow);

    var vRow = el("div", "set-group coach-set-inline");
    vRow.hidden = state.cfg.voiceEngine !== "natural";
    vRow.appendChild(el("span", "set-lbl", "AI voice"));
    var vSel = el("select", "coach-select");
    COACH_VOICES.forEach(function (v) {
      var o = el("option", "", v.label);
      o.value = v.id;
      if (state.cfg.voiceName === v.id) o.selected = true;
      vSel.appendChild(o);
    });
    vSel.addEventListener("change", function () {
      state.cfg.voiceName = vSel.value;
      persistCfg();
    });
    vRow.appendChild(vSel);
    box.appendChild(vRow);

    var tWrap = el("div", "coach-set-togs");
    function addSetTog(label, val, cb) {
      var lb = el("label", "coach-tog");
      var ip = document.createElement("input");
      ip.type = "checkbox";
      ip.checked = !!val;
      ip.addEventListener("change", function () { cb(ip.checked); persistCfg(); });
      lb.appendChild(ip);
      lb.appendChild(el("span", "", label));
      tWrap.appendChild(lb);
    }
    addSetTog("Speak replies aloud", state.cfg.speakReplies, function (v) { state.cfg.speakReplies = v; if (!v) stopSpeaking(); });
    addSetTog("Celebration confetti", state.cfg.celebrations, function (v) { state.cfg.celebrations = v; });
    addSetTog("Gentle achievement chimes", state.cfg.sound, function (v) { state.cfg.sound = v; });
    addSetTog("Auto-send when I stop speaking", state.cfg.autoStop, function (v) { state.cfg.autoStop = v; });
    addSetTog("Continuous hands-free mode", state.cfg.handsFree, function (v) { state.cfg.handsFree = v; if (!v) clearHandsFreeTimer(); });
    box.appendChild(tWrap);

    var testBtn = el("button", "acct-btn", "Test celebration & voice");
    testBtn.type = "button";
    testBtn.style.marginTop = "10px";
    testBtn.addEventListener("click", function () {
      unlockAudio();
      celebrate("You're Awesome!", "Hi! I'm " + state.cfg.name + ". I'll cheer on every task you finish and understand your voice in any language!", { big: true, speak: true });
    });
    box.appendChild(testBtn);

    return box;
  }

  var api = {
    init: init,
    reset: reset,
    applyCfg: applyCfg,
    getCfg: function () { return state.cfg; },
    normCfg: normCfg,
    defaultCfg: cloneDefaults,
    toggleVoice: startListening,
    stopVoice: stopListening,
    speak: function (text, lang, onDone) { unlockAudio(); return speakText(text, lang, onDone, { force: true }); },
    stopSpeaking: stopSpeaking,
    celebrateTaskComplete: celebrateTaskComplete,
    celebrateSubtaskComplete: celebrateSubtaskComplete,
    celebrateFocusComplete: celebrateFocusComplete,
    celebrateHabitComplete: celebrateHabitComplete,
    handleBoardChange: handleBoardChange,
    renderSettingsSection: renderSettingsSection,
    openPanel: function (tab) {
      if (!state.cfg.enabled) state.cfg.enabled = true;
      state.open = true;
      state.cfg.minimized = false;
      if (tab) state.tab = tab;
      state.bubbleText = "";
      persistCfg();
      renderRoot();
    },
    isListening: function () { return state.listening; },
    VOICE_LANGS: VOICE_LANGS,
    COACH_VOICES: COACH_VOICES
  };

  root.TaskMatrixCoach = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
