/* Task Matrix — Supabase Auth & PostgreSQL Persistence Layer (db.js)
 * Runs directly in browser (via @supabase/supabase-js UMD CDN) and exports cleanly for Node tests.
 * Never embeds privileged admin keys or client secrets. Uses RLS + auth.uid() for all database operations.
 */
(function (root) {
  "use strict";

  var OUTBOX_PREFIX = "task-matrix-sb-outbox-v1:";
  var REMEMBER_KEY = "task-matrix-sb-remember-v1";
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  function safeStorage(kind) {
    try {
      return kind === "session" ? root.sessionStorage : root.localStorage;
    } catch (e) {
      return null;
    }
  }

  function uuid() {
    if (root.crypto && typeof root.crypto.randomUUID === "function") {
      return root.crypto.randomUUID();
    }
    var bytes = new Uint8Array(16);
    if (root.crypto && typeof root.crypto.getRandomValues === "function") {
      root.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    var hex = [];
    for (var j = 0; j < 16; j++) hex.push(("0" + bytes[j].toString(16)).slice(-2));
    return (
      hex.slice(0, 4).join("") + "-" +
      hex.slice(4, 6).join("") + "-" +
      hex.slice(6, 8).join("") + "-" +
      hex.slice(8, 10).join("") + "-" +
      hex.slice(10, 16).join("")
    );
  }

  function isUuid(v) {
    return typeof v === "string" && UUID_RE.test(v);
  }

  // Deterministic RFC 4122-shaped UUID from legacy non-UUID IDs so repeated migrations never duplicate rows.
  function ensureUuid(v, namespace) {
    if (isUuid(v)) return v.toLowerCase();
    var seed = String(namespace || "tm") + ":" + String(v || uuid());
    var h1 = 0x811c9dc5, h2 = 0x9e3779b9, h3 = 0x85ebca6b, h4 = 0xc2b2ae35;
    for (var i = 0; i < seed.length; i++) {
      var ch = seed.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
      h3 = Math.imul(h3 ^ (ch * 31), 0xc2b2ae35) >>> 0;
      h4 = Math.imul(h4 ^ (ch ^ (i << 3)), 0x27d4eb2f) >>> 0;
    }
    function hex8(n) { return ("00000000" + (n >>> 0).toString(16)).slice(-8); }
    var raw = hex8(h1) + hex8(h2) + hex8(h3) + hex8(h4);
    var b6 = ((parseInt(raw.slice(12, 14), 16) & 0x0f) | 0x40).toString(16);
    if (b6.length < 2) b6 = "0" + b6;
    var b8 = ((parseInt(raw.slice(16, 18), 16) & 0x3f) | 0x80).toString(16);
    if (b8.length < 2) b8 = "0" + b8;
    return (
      raw.slice(0, 8) + "-" +
      raw.slice(8, 12) + "-" +
      b6 + raw.slice(14, 16) + "-" +
      b8 + raw.slice(18, 20) + "-" +
      raw.slice(20, 32)
    );
  }

  function dateOnly(val) {
    if (!val || typeof val !== "string") return null;
    var m = val.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  }

  function isSafeKey(k) {
    return typeof k === "string" && k !== "__proto__" && k !== "constructor" && k !== "prototype";
  }

  function safeAssignOwn(target, src) {
    if (!src || typeof src !== "object" || Array.isArray(src)) return target;
    Object.keys(src).forEach(function (k) {
      if (isSafeKey(k)) target[k] = src[k];
    });
    return target;
  }

  function safeHttpUrl(raw) {
    if (typeof raw !== "string") return null;
    var s = raw.trim();
    if (!s || s.length > 2048 || /[\x00-\x1F\x7F]/.test(s) || !/^https?:\/\//i.test(s)) return null;
    return s;
  }

  function localDateStr(date) {
    var d = date || new Date();
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }

  function quadrantFlags(q) {
    if (q === "imp-long") return { importance: true, urgency: true, horizon: "long", priority_level: "critical", priority_points: 50 };
    if (q === "imp-short") return { importance: true, urgency: false, horizon: "short", priority_level: "high", priority_points: 30 };
    if (q === "low-long") return { importance: false, urgency: true, horizon: "long", priority_level: "medium", priority_points: 20 };
    return { importance: false, urgency: false, horizon: "short", priority_level: "low", priority_points: 10 };
  }

  function calcDurationMin(start, end) {
    if (!start || !end) return 30;
    var sp = start.split(":"), ep = end.split(":");
    if (sp.length < 2 || ep.length < 2) return 30;
    var sm = parseInt(sp[0], 10) * 60 + parseInt(sp[1], 10);
    var em = parseInt(ep[0], 10) * 60 + parseInt(ep[1], 10);
    if (!isFinite(sm) || !isFinite(em) || em <= sm) return 30;
    return Math.max(5, Math.min(720, em - sm));
  }

  function createAuthStorage() {
    function useSession() {
      try {
        var ls = safeStorage("local");
        return ls && ls.getItem(REMEMBER_KEY) === "0";
      } catch (e) {
        return false;
      }
    }
    return {
      getItem: function (key) {
        var ss = safeStorage("session"), ls = safeStorage("local");
        var v = ss ? ss.getItem(key) : null;
        if (v !== null) return v;
        return ls ? ls.getItem(key) : null;
      },
      setItem: function (key, value) {
        var ss = safeStorage("session"), ls = safeStorage("local");
        if (useSession()) {
          if (ls) ls.removeItem(key);
          if (ss) ss.setItem(key, value);
        } else {
          if (ss) ss.removeItem(key);
          if (ls) ls.setItem(key, value);
        }
      },
      removeItem: function (key) {
        var ss = safeStorage("session"), ls = safeStorage("local");
        if (ss) ss.removeItem(key);
        if (ls) ls.removeItem(key);
      }
    };
  }

  function createTaskMatrixDB() {
    var client = null;
    var config = { supabaseUrl: "", supabaseAnonKey: "", googleClientId: "" };
    var syncListeners = [];
    var expiredListeners = [];
    var syncState = { status: "idle", pending: 0, error: "", lastSyncedAt: 0 };
    var retryTimer = null;
    var retryAttempt = 0;
    var flushing = false;
    var debounceTimers = {};
    var missingTables = {};
    var hasEventTypeCol = true;
    var hasBankedPtsCol = true;
    var pendingNoteFlush = null;
    var VALID_EV_TYPES = ["event", "class", "lab", "holiday"];
    var lastSyncedSnapshots = {
      tasks: {},
      subtasks: {},
      projects: {},
      project_tasks: {},
      notes: {},
      calendar_events: {},
      daily_score_ledger: {},
      focus_sessions: {},
      suggestion_dismissals: {},
      gcal_sync_queue: {},
      notebooks: {},
      notebook_sources: {},
      notebook_artifacts: {}
    };

    function resetSnapshots() {
      Object.keys(lastSyncedSnapshots).forEach(function (k) {
        lastSyncedSnapshots[k] = {};
      });
    }

    function emitSync() {
      syncListeners.forEach(function (fn) {
        try { fn(Object.assign({}, syncState)); } catch (e) {}
      });
    }

    function setSyncState(patch) {
      Object.assign(syncState, patch);
      emitSync();
    }

    function onSyncChange(fn) {
      if (typeof fn === "function") syncListeners.push(fn);
      return function () { syncListeners = syncListeners.filter(function (x) { return x !== fn; }); };
    }

    function onSessionExpired(fn) {
      if (typeof fn === "function") expiredListeners.push(fn);
      return function () { expiredListeners = expiredListeners.filter(function (x) { return x !== fn; }); };
    }

    function notifySessionExpired(msg) {
      expiredListeners.forEach(function (fn) {
        try { fn(msg || "Your session expired. Please sign in again."); } catch (e) {}
      });
    }

    function outboxKey(uid) {
      return OUTBOX_PREFIX + uid;
    }

    function readOutbox(uid) {
      if (!uid) return [];
      var ls = safeStorage("local");
      if (!ls) return [];
      try {
        var arr = JSON.parse(ls.getItem(outboxKey(uid)) || "[]");
        return Array.isArray(arr) ? arr : [];
      } catch (e) {
        return [];
      }
    }

    function writeOutbox(uid, items) {
      if (!uid) return;
      var ls = safeStorage("local");
      if (ls) {
        try {
          if (items && items.length) ls.setItem(outboxKey(uid), JSON.stringify(items));
          else ls.removeItem(outboxKey(uid));
        } catch (e) {}
      }
      setSyncState({ pending: items ? items.length : 0 });
    }

    function init(cfgOverride, clientOverride) {
      var rawCfg = cfgOverride || (root.TASK_MATRIX_CONFIG || {});
      config = {
        supabaseUrl: String(rawCfg.supabaseUrl || "").trim().replace(/\/+$/, ""),
        supabaseAnonKey: String(rawCfg.supabaseAnonKey || "").trim(),
        googleClientId: String(rawCfg.googleClientId || "").trim()
      };
      if (clientOverride) {
        client = clientOverride;
        return true;
      }
      if (!config.supabaseUrl || !config.supabaseAnonKey) {
        client = null;
        return false;
      }
      if (root.supabase && typeof root.supabase.createClient === "function") {
        client = root.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
            storage: createAuthStorage(),
            storageKey: "task-matrix-sb-auth-v1"
          }
        });
        return true;
      }
      client = null;
      return false;
    }

    function isConfigured() {
      return !!client;
    }

    function getClient() {
      return client;
    }

    function setRememberMe(remember) {
      var ls = safeStorage("local");
      if (!ls) return;
      try { ls.setItem(REMEMBER_KEY, remember ? "1" : "0"); } catch (e) {}
    }

    function mapAuthUser(u) {
      if (!u) return null;
      var meta = u.user_metadata || {};
      var email = String(u.email || "").trim().toLowerCase();
      return {
        id: u.id,
        email: email,
        name: String(meta.full_name || meta.name || (email ? email.split("@")[0] : "User")),
        verified: !!(u.email_confirmed_at || u.confirmed_at),
        createdAt: u.created_at ? new Date(u.created_at).getTime() : Date.now()
      };
    }

    function isAuthError(err) {
      if (!err) return false;
      var status = err.status || err.code;
      var msg = String(err.message || err.error_description || "").toLowerCase();
      return status === 401 || status === "PGRST301" || msg.indexOf("jwt expired") >= 0 || msg.indexOf("invalid jwt") >= 0 || msg.indexOf("refresh_token") >= 0;
    }

    function isNetworkError(err) {
      if (!err) return false;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
      var msg = String(err.message || "").toLowerCase();
      return msg.indexOf("failed to fetch") >= 0 || msg.indexOf("network") >= 0 || msg.indexOf("timeout") >= 0 || msg.indexOf("load failed") >= 0 || err.status >= 500 || err.status === 0;
    }

    function isSchemaCacheError(err) {
      if (!err) return false;
      var code = String(err.code || "").toUpperCase();
      var msg = String(err.message || "").toLowerCase();
      return (
        code === "PGRST205" ||
        code === "42P01" ||
        msg.indexOf("schema cache") >= 0 ||
        msg.indexOf("could not find the table") >= 0 ||
        (msg.indexOf("relation") >= 0 && msg.indexOf("does not exist") >= 0)
      );
    }

    function isMissingColumnError(err, colName) {
      if (!err) return false;
      var code = String(err.code || "").toUpperCase();
      var msg = String(err.message || "").toLowerCase();
      var col = String(colName || "").toLowerCase();
      var isColErr = code === "PGRST204" || code === "42703" || msg.indexOf("could not find the") >= 0 || (msg.indexOf("column") >= 0 && msg.indexOf("does not exist") >= 0);
      return isColErr && (!col || msg.indexOf(col) >= 0);
    }

    function friendlyError(err, fallback) {
      var fb = fallback || "Something went wrong. Please try again.";
      if (!err) return fb;
      var raw = String(err.message || err.error_description || "").trim();
      var low = raw.toLowerCase();
      var code = String(err.code || "").toUpperCase();
      if (raw && typeof console !== "undefined" && console.warn) {
        console.warn("[TaskMatrix]", code || err.status || "", raw);
      }
      if (isAuthError(err)) return "Your session expired. Please sign in again.";
      if (isNetworkError(err)) return "You appear to be offline. Check your connection and try again.";
      if (isSchemaCacheError(err) || code === "PGRST204" || code === "42703") {
        return "Cloud sync is still finishing setup. Your changes are saved on this device.";
      }
      if (code === "42501" || low.indexOf("row-level security") >= 0 || low.indexOf("permission denied") >= 0) {
        return "You don't have permission to access that item.";
      }
      if (low.indexOf("invalid login credentials") >= 0) {
        return "Incorrect email or password. Please try again.";
      }
      if (low.indexOf("email not confirmed") >= 0) {
        return "Please confirm your email address before signing in.";
      }
      if (code === "USER_ALREADY_EXISTS" || low.indexOf("already registered") >= 0 || low.indexOf("already exists") >= 0) {
        return "An account with this email already exists. Sign in instead.";
      }
      if (low.indexOf("password should be at least") >= 0 || low.indexOf("password is too short") >= 0) {
        return "Password must be at least 6 characters.";
      }
      if (low.indexOf("rate limit") >= 0 || err.status === 429) {
        return "Too many attempts right now. Please wait a moment and try again.";
      }
      if (low.indexOf("postgres") >= 0 || low.indexOf("pgrst") >= 0 || low.indexOf("public.") >= 0 || low.indexOf("syntax error") >= 0 || low.indexOf("violates") >= 0 || low.indexOf("sql") >= 0 || low.indexOf("relation ") >= 0) {
        return fb;
      }
      if (low.indexOf("duplicate key") >= 0 || code === "23505") {
        return "That item already exists.";
      }
      return fb;
    }

    function getSession() {
      if (!client) return Promise.resolve({ session: null, user: null, error: new Error("Supabase is not configured.") });
      return client.auth.getSession().then(function (res) {
        if (res.error) {
          return { session: null, user: null, expired: isAuthError(res.error), error: res.error };
        }
        var sess = res.data && res.data.session;
        if (!sess || !sess.user) return { session: null, user: null, expired: false, error: null };
        if (sess.expires_at && sess.expires_at * 1000 < Date.now() - 5000) {
          return client.auth.refreshSession().then(function (ref) {
            if (ref.error || !ref.data || !ref.data.session) {
              return { session: null, user: null, expired: true, error: ref.error || new Error("Session expired") };
            }
            return { session: ref.data.session, user: mapAuthUser(ref.data.session.user), expired: false, error: null };
          });
        }
        return { session: sess, user: mapAuthUser(sess.user), expired: false, error: null };
      });
    }

    function onAuthStateChange(cb) {
      if (!client || typeof client.auth.onAuthStateChange !== "function") {
        return { unsubscribe: function () {} };
      }
      var res = client.auth.onAuthStateChange(function (event, session) {
        cb(event, session, session && session.user ? mapAuthUser(session.user) : null);
      });
      return res && res.data && res.data.subscription ? res.data.subscription : { unsubscribe: function () {} };
    }

    function signUp(opts) {
      if (!client) return Promise.reject(new Error("Supabase is not configured."));
      setRememberMe(opts.remember !== false);
      var redirectUrl = "";
      try {
        if (root.location && /^https?:/.test(root.location.protocol)) {
          redirectUrl = root.location.origin + root.location.pathname;
        }
      } catch (e) {}
      var signUpOpts = {
        email: opts.email,
        password: opts.password,
        options: {
          data: { full_name: opts.fullName || "" }
        }
      };
      if (redirectUrl) signUpOpts.options.emailRedirectTo = redirectUrl;
      return client.auth.signUp(signUpOpts).then(function (res) {
        if (res.error) throw res.error;
        var data = res.data || {};
        // Supabase returns empty identities if user already exists when enumeration protection is enabled.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          var dupErr = new Error("An account with this email ID already exists. Sign in instead.");
          dupErr.code = "user_already_exists";
          throw dupErr;
        }
        return {
          user: mapAuthUser(data.user),
          session: data.session || null,
          needsEmailVerification: !data.session
        };
      });
    }

    function signIn(opts) {
      if (!client) return Promise.reject(new Error("Supabase is not configured."));
      setRememberMe(opts.remember !== false);
      return client.auth.signInWithPassword({
        email: opts.email,
        password: opts.password
      }).then(function (res) {
        if (res.error) throw res.error;
        var data = res.data || {};
        return {
          user: mapAuthUser(data.user || (data.session && data.session.user)),
          session: data.session || null
        };
      });
    }

    function signInWithGoogle(opts) {
      opts = opts || {};
      if (!client) return Promise.reject(new Error("Supabase is not configured."));
      setRememberMe(opts.remember !== false);
      var redirectUrl = "";
      try {
        if (root.location && /^https?:/.test(root.location.protocol)) {
          redirectUrl = root.location.origin + root.location.pathname;
        }
      } catch (e) {}
      var oauthOpts = {
        scopes: opts.scopes || "https://www.googleapis.com/auth/calendar.events",
        queryParams: {
          access_type: "offline",
          prompt: opts.prompt || "select_account consent"
        }
      };
      if (redirectUrl) oauthOpts.redirectTo = redirectUrl;
      return client.auth.signInWithOAuth({
        provider: "google",
        options: oauthOpts
      }).then(function (res) {
        if (res && res.error) throw res.error;
        return res ? res.data : {};
      });
    }

    function verifyEmailOtp(opts) {
      if (!client) return Promise.reject(new Error("Supabase is not configured."));
      return client.auth.verifyOtp({
        email: opts.email,
        token: opts.token,
        type: opts.type || "signup"
      }).then(function (res) {
        if (res.error) throw res.error;
        var data = res.data || {};
        return {
          user: mapAuthUser(data.user || (data.session && data.session.user)),
          session: data.session || null
        };
      });
    }

    function resendVerification(opts) {
      if (!client) return Promise.reject(new Error("Supabase is not configured."));
      return client.auth.resend({
        type: "signup",
        email: opts.email
      }).then(function (res) {
        if (res.error) throw res.error;
        return { ok: true };
      });
    }

    function resetPassword(opts) {
      if (!client) return Promise.reject(new Error("Supabase is not configured."));
      var redirectTo = "";
      try {
        if (root.location && /^https?:/.test(root.location.protocol)) {
          redirectTo = root.location.origin + root.location.pathname;
        }
      } catch (e) {}
      return client.auth.resetPasswordForEmail(opts.email, redirectTo ? { redirectTo: redirectTo } : undefined).then(function (res) {
        if (res.error) throw res.error;
        return { ok: true };
      });
    }

    function updatePassword(opts) {
      if (!client) return Promise.reject(new Error("Supabase is not configured."));
      return client.auth.updateUser({ password: opts.newPassword }).then(function (res) {
        if (res.error) throw res.error;
        return { user: mapAuthUser(res.data && res.data.user) };
      });
    }

    function signOut() {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      Object.keys(debounceTimers).forEach(function (k) { clearTimeout(debounceTimers[k]); delete debounceTimers[k]; });
      pendingNoteFlush = null;
      missingTables = {};
      hasEventTypeCol = true;
      hasBankedPtsCol = true;
      resetSnapshots();
      setSyncState({ status: "idle", pending: 0, error: "" });
      if (!client) return Promise.resolve();
      return client.auth.signOut().then(function (res) {
        if (res && res.error) throw res.error;
      });
    }

    function ensureProfileAndSettings(user) {
      if (!client || !user || !user.id) return Promise.resolve();
      var tz = "UTC";
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) {}
      return client.from("profiles").upsert({
        id: user.id,
        email: user.email,
        full_name: user.name || "",
        timezone: tz
      }, { onConflict: "id" }).then(function (r1) {
        if (r1 && r1.error) throw r1.error;
        return client.from("user_settings").upsert({
          user_id: user.id
        }, { onConflict: "user_id", ignoreDuplicates: true });
      });
    }

    // -------------------------------------------------------------------------
    // Row Mappers: PostgreSQL <-> Task Matrix App Shapes
    // -------------------------------------------------------------------------
    function mapTaskFromDb(row, subsByTask) {
      var subs = (subsByTask[row.id] || []).map(function (s) {
        var o = {
          id: s.id,
          text: s.title,
          done: !!s.done,
          dn: s.done_day || ""
        };
        if (s.done && typeof s.pts === "number") o.pts = s.pts;
        return o;
      });
      var ts = row.client_ts || (row.created_at ? new Date(row.created_at).getTime() : Date.now());
      if (row.is_suggestion) {
        return {
          _isSuggestion: true,
          id: row.id,
          origId: row.id,
          text: row.title,
          q: row.quadrant || "imp-long",
          subs: subs,
          due: row.due_date || "",
          origDay: row.rolled_from_date || row.scheduled_date || "",
          movedAt: ts,
          deferCount: row.rollover_count || 1,
          kind: "carryover",
          reason: row.notes || "Unfinished from earlier"
        };
      }
      var task = {
        id: row.id,
        text: row.title,
        q: row.quadrant || "imp-long",
        done: !!row.done,
        dn: row.done_day || "",
        ts: ts,
        day: row.scheduled_date || "",
        due: row.due_date || "",
        subs: subs,
        deferCount: row.rollover_count || 0
      };
      if (typeof row.banked_points === "number" && row.banked_points > 0) task.bp = Math.floor(row.banked_points);
      if (task.done && typeof row.priority_points === "number") task.pts = row.priority_points;
      return task;
    }

    function mapTaskToDb(uid, t, sortIdx, isSuggestion) {
      var q = t.q || "imp-long";
      var fl = quadrantFlags(q);
      var id = ensureUuid(isSuggestion ? (t.origId || t.id) : t.id, "task:" + uid);
      if (isSuggestion) {
        t.origId = id;
        t.id = id;
        var sugRow = {
          id: id,
          user_id: uid,
          title: String(t.text || ""),
          notes: String(t.reason || ""),
          quadrant: q,
          priority_level: fl.priority_level,
          priority_points: fl.priority_points,
          importance: fl.importance,
          urgency: fl.urgency,
          horizon: fl.horizon,
          due_date: dateOnly(t.due),
          scheduled_date: dateOnly(t.origDay),
          done: false,
          is_suggestion: true,
          suggestion_source: "rollover",
          rolled_from_date: dateOnly(t.origDay),
          rollover_count: t.deferCount || 1,
          client_ts: t.movedAt || Date.now(),
          sort_order: sortIdx
        };
        if (hasBankedPtsCol) sugRow.banked_points = 0;
        return sugRow;
      }
      t.id = id;
      var taskRow = {
        id: id,
        user_id: uid,
        title: String(t.text || ""),
        notes: "",
        quadrant: q,
        priority_level: fl.priority_level,
        priority_points: (t.done && typeof t.pts === "number") ? t.pts : fl.priority_points,
        importance: fl.importance,
        urgency: fl.urgency,
        horizon: fl.horizon,
        due_date: dateOnly(t.due),
        scheduled_date: dateOnly(t.day),
        done: !!t.done,
        completed_at: t.done ? new Date(t.ts || Date.now()).toISOString() : null,
        done_day: dateOnly(t.dn),
        is_suggestion: false,
        suggestion_source: null,
        rolled_from_date: null,
        rollover_count: t.deferCount || 0,
        client_ts: t.ts || Date.now(),
        sort_order: sortIdx
      };
      if (hasBankedPtsCol) taskRow.banked_points = Math.max(0, Math.floor(t.bp || 0));
      return taskRow;
    }

    function mapSubtaskToDb(uid, taskId, s, sortIdx) {
      var sid = ensureUuid(s.id, "sub:" + taskId);
      s.id = sid;
      return {
        id: sid,
        user_id: uid,
        task_id: taskId,
        title: String(s.text || ""),
        done: !!s.done,
        done_day: dateOnly(s.dn),
        pts: (s.done && typeof s.pts === "number") ? s.pts : null,
        sort_order: sortIdx
      };
    }

    function mapNoteFromDb(row) {
      var cr = row.created_at ? new Date(row.created_at).getTime() : Date.now();
      return {
        id: row.id,
        title: row.title || "",
        body: row.content || "",
        due: row.due_at || "",
        ts: row.client_ts || (row.updated_at ? new Date(row.updated_at).getTime() : cr),
        created: cr
      };
    }

    function mapNoteToDb(uid, n) {
      var nid = ensureUuid(n.id, "note:" + uid);
      n.id = nid;
      return {
        id: nid,
        user_id: uid,
        title: String(n.title || ""),
        content: String(n.body || ""),
        due_at: String(n.due || ""),
        client_ts: n.ts || Date.now()
      };
    }

    function mapProjectFromDb(row, ptasksByProj) {
      var cr = row.created_at ? new Date(row.created_at).getTime() : Date.now();
      var pts = (ptasksByProj[row.id] || []).map(function (pt) {
        return { id: pt.id, text: pt.title, done: !!pt.done };
      });
      return {
        id: row.id,
        name: row.title || "",
        tasks: pts,
        due: row.due_at || row.due_date || "",
        ts: row.client_ts || (row.updated_at ? new Date(row.updated_at).getTime() : cr),
        created: cr
      };
    }

    function mapProjectToDb(uid, p, sortIdx) {
      var pid = ensureUuid(p.id, "proj:" + uid);
      p.id = pid;
      return {
        id: pid,
        user_id: uid,
        title: String(p.name || "Untitled project"),
        due_date: dateOnly(p.due),
        due_at: String(p.due || ""),
        sort_order: sortIdx,
        client_ts: p.ts || Date.now()
      };
    }

    function mapProjectTaskToDb(uid, projId, pt, sortIdx) {
      var ptid = ensureUuid(pt.id, "ptask:" + projId);
      pt.id = ptid;
      return {
        id: ptid,
        user_id: uid,
        project_id: projId,
        title: String(pt.text || ""),
        done: !!pt.done,
        sort_order: sortIdx
      };
    }

    function mapEventFromDb(row) {
      var et = (row.event_type && VALID_EV_TYPES.indexOf(row.event_type) >= 0) ? row.event_type : "event";
      return {
        id: row.id,
        text: row.title || "",
        notes: row.notes || "",
        date: row.event_date || "",
        start: row.start_time || "",
        end: row.end_time || "",
        type: et,
        ts: row.client_ts || (row.created_at ? new Date(row.created_at).getTime() : Date.now()),
        gcalId: row.gcal_event_id || "",
        syncState: row.sync_state || (row.gcal_event_id ? "synced" : "local"),
        syncErr: row.sync_err || ""
      };
    }

    function mapEventToDb(uid, ev, includeType) {
      var eid = ensureUuid(ev.id, "ev:" + uid);
      ev.id = eid;
      var row = {
        id: eid,
        user_id: uid,
        title: String(ev.text || ""),
        notes: String(ev.notes || ""),
        event_date: dateOnly(ev.date) || localDateStr(),
        start_time: String(ev.start || ""),
        end_time: String(ev.end || ""),
        duration_min: calcDurationMin(ev.start, ev.end),
        gcal_event_id: ev.gcalId ? String(ev.gcalId) : null,
        sync_state: (["local", "synced", "pending", "error"].indexOf(ev.syncState) >= 0) ? ev.syncState : "local",
        sync_err: String(ev.syncErr || ""),
        client_ts: ev.ts || Date.now()
      };
      if (includeType !== false && hasEventTypeCol) {
        row.event_type = (ev.type && VALID_EV_TYPES.indexOf(ev.type) >= 0) ? ev.type : "event";
      }
      return row;
    }

    function mapFocusFromDb(row) {
      return {
        id: row.id,
        d: row.session_date,
        start: row.started_at || (row.created_at ? new Date(row.created_at).getTime() : Date.now()),
        dur: row.duration_sec || ((row.actual_minutes || 0) * 60),
        task: row.task_title || "",
        tid: row.task_id || "",
        q: row.quadrant || "",
        qual: typeof row.quality === "number" ? row.quality : 0,
        pct: typeof row.percent_complete === "number" ? row.percent_complete : null,
        dist: typeof row.distractions === "number" ? row.distractions : 0,
        note: row.reflection || ""
      };
    }

    function mapFocusToDb(uid, s, activeTaskIds) {
      var sid = ensureUuid(s.id, "focus:" + uid);
      s.id = sid;
      var tid = (s.tid && activeTaskIds && activeTaskIds[s.tid]) ? s.tid : null;
      var durSec = Math.max(0, Math.round(s.dur || 0));
      return {
        id: sid,
        user_id: uid,
        task_id: tid,
        task_title: String(s.task || ""),
        quadrant: (["imp-long", "imp-short", "low-long", "low-short"].indexOf(s.q) >= 0) ? s.q : null,
        session_date: dateOnly(s.d) || localDateStr(),
        started_at: s.start || Date.now(),
        duration_sec: durSec,
        planned_minutes: Math.min(360, Math.max(0, Math.round(durSec / 60))),
        actual_minutes: Math.min(360, Math.max(0, Math.round(durSec / 60))),
        quality: typeof s.qual === "number" ? Math.min(5, Math.max(0, s.qual)) : 0,
        percent_complete: typeof s.pct === "number" ? Math.min(100, Math.max(0, s.pct)) : null,
        distractions: Math.max(0, Math.round(s.dist || 0)),
        completed: true,
        reflection: String(s.note || "")
      };
    }

    // -------------------------------------------------------------------------
    // Full Load / Hydration
    // -------------------------------------------------------------------------
    function loadAllUserData(user) {
      if (!client || !user || !user.id) return Promise.reject(new Error("No authenticated user."));
      var uid = user.id;
      setSyncState({ status: "syncing", error: "" });
      return ensureProfileAndSettings(user).then(function () {
        return Promise.all([
          client.from("profiles").select("*").eq("id", uid).maybeSingle(),
          client.from("user_settings").select("*").eq("user_id", uid).maybeSingle(),
          client.from("tasks").select("*").eq("user_id", uid).order("sort_order", { ascending: true }).order("created_at", { ascending: true }),
          client.from("subtasks").select("*").eq("user_id", uid).order("sort_order", { ascending: true }),
          client.from("projects").select("*").eq("user_id", uid).order("sort_order", { ascending: true }).order("created_at", { ascending: true }),
          client.from("project_tasks").select("*").eq("user_id", uid).order("sort_order", { ascending: true }),
          client.from("notes").select("*").eq("user_id", uid).order("created_at", { ascending: false }),
          client.from("calendar_events").select("*").eq("user_id", uid).order("event_date", { ascending: true }),
          client.from("daily_score_ledger").select("*").eq("user_id", uid),
          client.from("focus_sessions").select("*").eq("user_id", uid).order("started_at", { ascending: true }),
          client.from("suggestion_dismissals").select("*").eq("user_id", uid),
          client.from("reminder_states").select("*").eq("user_id", uid),
          client.from("gcal_sync_queue").select("*").eq("user_id", uid).order("created_at", { ascending: true }),
          client.from("notebooks").select("*").eq("user_id", uid).order("updated_at", { ascending: false }),
          client.from("notebook_sources").select("*").eq("user_id", uid).order("sort_order", { ascending: true }),
          client.from("notebook_artifacts").select("*").eq("user_id", uid).order("created_at", { ascending: false })
        ]);
      }).then(function (results) {
        var names = ["profiles", "user_settings", "tasks", "subtasks", "projects", "project_tasks", "notes", "calendar_events", "daily_score_ledger", "focus_sessions", "suggestion_dismissals", "reminder_states", "gcal_sync_queue", "notebooks", "notebook_sources", "notebook_artifacts"];
        var optionalTables = { calendar_events: true, gcal_sync_queue: true, reminder_states: true, suggestion_dismissals: true, notebooks: true, notebook_sources: true, notebook_artifacts: true };
        var partialWarnings = [];
        missingTables = {};
        for (var i = 0; i < results.length; i++) {
          if (results[i] && results[i].error) {
            var err = results[i].error;
            err.table = names[i];
            if (optionalTables[names[i]] && isSchemaCacheError(err)) {
              missingTables[names[i]] = true;
              partialWarnings.push(names[i]);
              if (typeof console !== "undefined" && console.warn) {
                console.warn("[TaskMatrix] Optional table unavailable:", names[i], err.message || err.code);
              }
              results[i] = { data: [], error: null };
              continue;
            }
            throw err;
          }
        }
        resetSnapshots();

        var profile = results[0].data || null;
        var us = results[1].data || {};
        var taskRows = results[2].data || [];
        if (taskRows.length && !Object.prototype.hasOwnProperty.call(taskRows[0], "banked_points")) {
          hasBankedPtsCol = false;
        }
        var subRows = results[3].data || [];
        var projRows = results[4].data || [];
        var ptaskRows = results[5].data || [];
        var noteRows = results[6].data || [];
        var evRows = results[7].data || [];
        if (evRows.length && !Object.prototype.hasOwnProperty.call(evRows[0], "event_type")) {
          hasEventTypeCol = false;
        }
        var scoreRows = results[8].data || [];
        var focusRows = results[9].data || [];
        var dismRows = results[10].data || [];
        var remRows = results[11].data || [];
        var gqRows = results[12].data || [];
        var nbRows = results[13].data || [];
        var nbSrcRows = results[14].data || [];
        var nbArtRows = results[15].data || [];

        var subsByTask = {};
        subRows.forEach(function (sr) {
          lastSyncedSnapshots.subtasks[sr.id] = JSON.stringify({
            id: sr.id, user_id: uid, task_id: sr.task_id, title: sr.title, done: !!sr.done,
            done_day: sr.done_day || null, pts: sr.pts === null || sr.pts === undefined ? null : sr.pts, sort_order: sr.sort_order || 0
          });
          if (!subsByTask[sr.task_id]) subsByTask[sr.task_id] = [];
          subsByTask[sr.task_id].push(sr);
        });

        var tasks = [];
        var suggestions = [];
        taskRows.forEach(function (tr, idx) {
          var mapped = mapTaskFromDb(tr, subsByTask);
          if (mapped._isSuggestion) {
            delete mapped._isSuggestion;
            lastSyncedSnapshots.tasks[tr.id] = JSON.stringify(mapTaskToDb(uid, mapped, idx, true));
            suggestions.push(mapped);
          } else {
            lastSyncedSnapshots.tasks[tr.id] = JSON.stringify(mapTaskToDb(uid, mapped, idx, false));
            tasks.push(mapped);
          }
        });

        var ptasksByProj = {};
        ptaskRows.forEach(function (pr) {
          lastSyncedSnapshots.project_tasks[pr.id] = JSON.stringify({
            id: pr.id, user_id: uid, project_id: pr.project_id, title: pr.title, done: !!pr.done, sort_order: pr.sort_order || 0
          });
          if (!ptasksByProj[pr.project_id]) ptasksByProj[pr.project_id] = [];
          ptasksByProj[pr.project_id].push(pr);
        });

        var projects = projRows.map(function (pr, idx) {
          var mp = mapProjectFromDb(pr, ptasksByProj);
          lastSyncedSnapshots.projects[pr.id] = JSON.stringify(mapProjectToDb(uid, mp, idx));
          return mp;
        });

        var notes = noteRows.map(function (nr) {
          var mn = mapNoteFromDb(nr);
          lastSyncedSnapshots.notes[nr.id] = JSON.stringify(mapNoteToDb(uid, mn));
          return mn;
        });

        var events = evRows.map(function (er) {
          var me = mapEventFromDb(er);
          lastSyncedSnapshots.calendar_events[er.id] = JSON.stringify(mapEventToDb(uid, me));
          return me;
        });

        var extra = (us.extra_prefs && typeof us.extra_prefs === "object" && !Array.isArray(us.extra_prefs)) ? us.extra_prefs : {};
        var bank = safeAssignOwn({ "imp-long": 0, "imp-short": 0, "low-long": 0, "low-short": 0 }, extra.bank);
        var bankDays = {};
        var bankDayQ = {};
        scoreRows.forEach(function (sr) {
          if (!isSafeKey(sr.score_date)) return;
          bankDays[sr.score_date] = sr.total_points || 0;
          bankDayQ[sr.score_date] = safeAssignOwn({ "imp-long": 0, "imp-short": 0, "low-long": 0, "low-short": 0 }, sr.quadrant_points);
          lastSyncedSnapshots.daily_score_ledger[sr.score_date] = JSON.stringify({
            user_id: uid,
            score_date: sr.score_date,
            total_points: sr.total_points || 0,
            quadrant_points: bankDayQ[sr.score_date]
          });
        });

        var focusSessions = focusRows.map(function (fr) {
          var mf = mapFocusFromDb(fr);
          lastSyncedSnapshots.focus_sessions[fr.id] = JSON.stringify(mapFocusToDb(uid, mf, lastSyncedSnapshots.tasks));
          return mf;
        });

        var sugDismissed = {};
        dismRows.forEach(function (dr) {
          if (!isSafeKey(dr.suggestion_key)) return;
          sugDismissed[dr.suggestion_key] = dr.expires_at || (Date.now() + 7 * 864e5);
          lastSyncedSnapshots.suggestion_dismissals[dr.suggestion_key] = JSON.stringify({
            user_id: uid,
            suggestion_key: dr.suggestion_key,
            quadrant: dr.quadrant,
            expires_at: sugDismissed[dr.suggestion_key]
          });
        });

        var rdone = {};
        remRows.forEach(function (rr) {
          safeAssignOwn(rdone, rr.done_keys);
        });

        var gcalQueue = gqRows.map(function (gr) {
          var pl = gr.payload || {};
          var item = {
            id: gr.id,
            kind: pl.kind === "task" ? "task" : "event",
            op: gr.operation === "delete" ? "delete" : "upsert",
            eventId: gr.event_id || pl.eventId || "",
            taskId: pl.taskId || "",
            gcalId: gr.gcal_event_id || pl.gcalId || "",
            tries: gr.attempts || 0,
            nextRetry: pl.nextRetry || 0,
            lastErr: gr.last_error || "",
            ts: pl.ts || (gr.created_at ? new Date(gr.created_at).getTime() : Date.now())
          };
          lastSyncedSnapshots.gcal_sync_queue[gr.id] = JSON.stringify(gr);
          return item;
        });

        var srcByNb = {};
        nbSrcRows.forEach(function (sr) {
          var safeSrcUrl = safeHttpUrl(sr.source_url);
          var rowObj = {
            id: sr.id, user_id: uid, notebook_id: sr.notebook_id,
            source_type: sr.source_type || "text", title: sr.title || "Source",
            content: sr.content || "", source_url: safeSrcUrl,
            mime_type: sr.mime_type || null, selected: sr.selected !== false,
            sort_order: sr.sort_order || 0
          };
          lastSyncedSnapshots.notebook_sources[sr.id] = JSON.stringify(rowObj);
          if (!srcByNb[sr.notebook_id]) srcByNb[sr.notebook_id] = [];
          srcByNb[sr.notebook_id].push({
            id: sr.id, type: rowObj.source_type, title: rowObj.title,
            content: rowObj.content, url: safeSrcUrl || "",
            mimeType: rowObj.mime_type || "", selected: rowObj.selected,
            ts: sr.updated_at ? new Date(sr.updated_at).getTime() : Date.now()
          });
        });

        var artByNb = {};
        nbArtRows.forEach(function (ar) {
          var rowObj = {
            id: ar.id, user_id: uid, notebook_id: ar.notebook_id,
            artifact_type: ar.artifact_type || "note", title: ar.title || "Artifact",
            payload: (ar.payload && typeof ar.payload === "object") ? ar.payload : {},
            language: ar.language || "en-US"
          };
          lastSyncedSnapshots.notebook_artifacts[ar.id] = JSON.stringify(rowObj);
          if (!artByNb[ar.notebook_id]) artByNb[ar.notebook_id] = [];
          artByNb[ar.notebook_id].push({
            id: ar.id, type: rowObj.artifact_type, title: rowObj.title,
            payload: rowObj.payload, language: rowObj.language,
            ts: ar.created_at ? new Date(ar.created_at).getTime() : Date.now()
          });
        });

        var notebooks = nbRows.map(function (nr) {
          var rowObj = {
            id: nr.id, user_id: uid, task_id: nr.task_id || null,
            title: nr.title || "Untitled Notebook", summary: nr.summary || "",
            language: nr.language || "auto",
            chat_history: Array.isArray(nr.chat_history) ? nr.chat_history : []
          };
          lastSyncedSnapshots.notebooks[nr.id] = JSON.stringify(rowObj);
          return {
            id: nr.id, taskId: rowObj.task_id || "", title: rowObj.title,
            summary: rowObj.summary, language: rowObj.language,
            chat: rowObj.chat_history,
            sources: srcByNb[nr.id] || [],
            artifacts: artByNb[nr.id] || [],
            ts: nr.updated_at ? new Date(nr.updated_at).getTime() : Date.now()
          };
        });

        setSyncState({
          status: readOutbox(uid).length ? "offline" : "saved",
          error: missingTables.calendar_events ? "Calendar saved locally" : "",
          calendarLocal: !!missingTables.calendar_events,
          notebooksLocal: !!(missingTables.notebooks || missingTables.notebook_sources || missingTables.notebook_artifacts),
          lastSyncedAt: Date.now()
        });

        return {
          profile: profile,
          partialWarnings: partialWarnings,
          settings: {
            theme: us.theme || "auto",
            palette: us.palette || "classic",
            clockFmt: us.hour_format === "24" ? "24" : "12",
            sec: extra.sec || "dashboard",
            chart: extra.chart || { type: "bar", range: 7 },
            rset: extra.rset || { lead: 1, evLead: 30, notif: false },
            gcalCfg: extra.gcalCfg || { autoSync: us.gcal_auto_sync !== false, reminderMin: 15, lastSync: 0, wasConnected: false, connectedEmail: "" },
            taskGcalIds: safeAssignOwn({}, extra.taskGcalIds),
            focusCur: extra.focusCur || null,
            lastRolloverDay: us.last_rollover_day || "",
            bank: bank,
            coachCfg: (extra.coachCfg && typeof extra.coachCfg === "object" && !Array.isArray(extra.coachCfg)) ? extra.coachCfg : null
          },
          tasks: tasks,
          suggestions: suggestions,
          notes: notes,
          projects: projects,
          events: events,
          notebooks: notebooks,
          notebooksCloudAvailable: !(missingTables.notebooks || missingTables.notebook_sources || missingTables.notebook_artifacts),
          bank: bank,
          bankDays: bankDays,
          bankDayQ: bankDayQ,
          focusSessions: focusSessions,
          sugDismissed: sugDismissed,
          rdone: rdone,
          gcalQueue: gcalQueue
        };
      }).catch(function (err) {
        if (isAuthError(err)) {
          setSyncState({ status: "error", error: "Session expired" });
          notifySessionExpired("Your session expired. Please sign in again.");
        } else {
          setSyncState({
            status: isNetworkError(err) ? "offline" : "error",
            error: isNetworkError(err) ? "Offline — using saved data" : friendlyError(err, "Couldn't sync right now")
          });
        }
        throw err;
      });
    }

    // -------------------------------------------------------------------------
    // Outbox & Resilient Execution Engine
    // -------------------------------------------------------------------------
    function enqueueOps(uid, newOps) {
      if (!uid || !newOps || !newOps.length) return;
      var q = readOutbox(uid);
      newOps.forEach(function (op) {
        // Coalesce same (table, action, key) so rapid edits never pile up duplicates
        q = q.filter(function (existing) {
          return !(existing.table === op.table && existing.opKey && op.opKey && existing.opKey === op.opKey);
        });
        q.push(op);
      });
      writeOutbox(uid, q);
    }

    function stripCol(rows, col) {
      return (rows || []).map(function (r) {
        var copy = Object.assign({}, r);
        delete copy[col];
        return copy;
      });
    }

    function executeOp(op) {
      if (!client) return Promise.reject(new Error("Supabase not configured"));
      if (op.action === "upsert") {
        var payloadRows = op.rows;
        if (op.table === "calendar_events" && !hasEventTypeCol) payloadRows = stripCol(payloadRows, "event_type");
        if (op.table === "tasks" && !hasBankedPtsCol) payloadRows = stripCol(payloadRows, "banked_points");
        return Promise.resolve(client.from(op.table).upsert(payloadRows, { onConflict: op.onConflict || "id" })).then(function (r) {
          if (r && r.error) {
            if (op.table === "calendar_events" && isMissingColumnError(r.error, "event_type")) {
              hasEventTypeCol = false;
              return Promise.resolve(client.from(op.table).upsert(stripCol(payloadRows, "event_type"), { onConflict: op.onConflict || "id" })).then(function (r2) {
                if (r2 && r2.error) throw r2.error;
              });
            }
            if (op.table === "tasks" && isMissingColumnError(r.error, "banked_points")) {
              hasBankedPtsCol = false;
              return Promise.resolve(client.from(op.table).upsert(stripCol(payloadRows, "banked_points"), { onConflict: op.onConflict || "id" })).then(function (r2) {
                if (r2 && r2.error) throw r2.error;
              });
            }
            throw r.error;
          }
        });
      }
      if (op.action === "delete_ids") {
        return Promise.resolve(client.from(op.table).delete().eq("user_id", op.uid).in(op.col || "id", op.ids)).then(function (r) {
          if (r && r.error) throw r.error;
        });
      }
      if (op.action === "delete_keys") {
        return Promise.resolve(client.from(op.table).delete().eq("user_id", op.uid).in(op.col, op.keys)).then(function (r) {
          if (r && r.error) throw r.error;
        });
      }
      return Promise.resolve();
    }

    function scheduleRetry(uid) {
      if (retryTimer) return;
      var delay = Math.min(120000, 5000 * Math.pow(3, Math.min(retryAttempt, 4)));
      retryAttempt++;
      retryTimer = setTimeout(function () {
        retryTimer = null;
        flushOutbox(uid);
      }, delay);
    }

    function flushOutbox(uid) {
      if (!uid || !client || flushing) return Promise.resolve({ ok: false, pending: readOutbox(uid).length });
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      var q = readOutbox(uid);
      if (!q.length) {
        retryAttempt = 0;
        setSyncState({ status: "saved", pending: 0, error: "" });
        return Promise.resolve({ ok: true, pending: 0 });
      }
      flushing = true;
      setSyncState({ status: "syncing", pending: q.length, error: "" });

      function step() {
        var cur = readOutbox(uid);
        if (!cur.length) {
          flushing = false;
          retryAttempt = 0;
          setSyncState({ status: "saved", pending: 0, error: "", lastSyncedAt: Date.now() });
          return Promise.resolve({ ok: true, pending: 0 });
        }
        var nextOp = cur[0];
        if (missingTables[nextOp.table]) {
          var skipped = readOutbox(uid).filter(function (x) { return x.opId !== nextOp.opId; });
          writeOutbox(uid, skipped);
          return step();
        }
        return executeOp(nextOp).then(function () {
          var latest = readOutbox(uid);
          latest = latest.filter(function (x) { return x.opId !== nextOp.opId; });
          writeOutbox(uid, latest);
          return step();
        }).catch(function (err) {
          if (isSchemaCacheError(err) && (nextOp.table === "calendar_events" || nextOp.table === "gcal_sync_queue" || nextOp.table === "reminder_states" || nextOp.table === "suggestion_dismissals" || nextOp.table === "notebooks" || nextOp.table === "notebook_sources" || nextOp.table === "notebook_artifacts")) {
            missingTables[nextOp.table] = true;
            if (typeof console !== "undefined" && console.warn) {
              console.warn("[TaskMatrix] Skipping unavailable table:", nextOp.table, err.message || err.code);
            }
            var filtered = readOutbox(uid).filter(function (x) { return x.table !== nextOp.table; });
            writeOutbox(uid, filtered);
            return step();
          }
          flushing = false;
          if (isAuthError(err)) {
            setSyncState({ status: "error", pending: readOutbox(uid).length, error: "Session expired — sign in to finish syncing" });
            notifySessionExpired("Your session expired while saving changes. Sign in again to sync pending changes.");
            return { ok: false, pending: readOutbox(uid).length, error: "Session expired" };
          }
          var offline = isNetworkError(err);
          var friendly = offline ? "Offline — changes queued safely" : friendlyError(err, "Sync paused — will retry");
          setSyncState({
            status: offline ? "offline" : "error",
            pending: readOutbox(uid).length,
            error: friendly
          });
          if (offline || (err.status && err.status >= 500)) scheduleRetry(uid);
          return { ok: false, pending: readOutbox(uid).length, error: friendly };
        });
      }

      return step();
    }

    function dispatchOps(uid, ops) {
      if (!uid || !ops.length) return Promise.resolve({ ok: true });
      enqueueOps(uid, ops);
      if (!client) {
        setSyncState({ status: "offline", pending: readOutbox(uid).length, error: "Supabase not configured" });
        return Promise.resolve({ ok: false, pending: readOutbox(uid).length });
      }
      return flushOutbox(uid);
    }

    // -------------------------------------------------------------------------
    // Diff-Based Sync Methods (Idempotent Upserts + Only Modified/Removed Rows)
    // -------------------------------------------------------------------------
    function diffUpsertAndDelete(uid, table, rows, idField, opPrefix) {
      var snap = lastSyncedSnapshots[table] || {};
      var ops = [];
      var upserts = [];
      var nextSnap = {};
      rows.forEach(function (r) {
        var k = String(r[idField || "id"]);
        var sig = JSON.stringify(r);
        nextSnap[k] = sig;
        if (snap[k] !== sig) upserts.push(r);
      });
      var removed = Object.keys(snap).filter(function (k) { return !nextSnap[k]; });
      lastSyncedSnapshots[table] = nextSnap;
      if (upserts.length) {
        ops.push({
          opId: uuid(),
          opKey: opPrefix + ":upsert",
          action: "upsert",
          table: table,
          onConflict: idField === "score_date" ? "user_id,score_date" : (idField === "suggestion_key" ? "user_id,suggestion_key" : "id"),
          rows: upserts,
          ts: Date.now()
        });
      }
      if (removed.length) {
        ops.push({
          opId: uuid(),
          opKey: opPrefix + ":delete",
          action: idField && idField !== "id" ? "delete_keys" : "delete_ids",
          table: table,
          uid: uid,
          col: idField || "id",
          ids: removed,
          keys: removed,
          ts: Date.now()
        });
      }
      return ops;
    }

    function syncTasksAndSuggestions(uid, tasks, suggestions) {
      if (!uid) return Promise.resolve();
      var taskRows = [];
      var subRows = [];
      var seenTaskIds = {};
      (tasks || []).forEach(function (t, idx) {
        var tr = mapTaskToDb(uid, t, idx, false);
        if (!seenTaskIds[tr.id]) {
          seenTaskIds[tr.id] = true;
          taskRows.push(tr);
          (t.subs || []).forEach(function (s, sIdx) {
            subRows.push(mapSubtaskToDb(uid, tr.id, s, sIdx));
          });
        }
      });
      (suggestions || []).forEach(function (sg, idx) {
        var sr = mapTaskToDb(uid, sg, (tasks ? tasks.length : 0) + idx, true);
        if (!seenTaskIds[sr.id]) {
          seenTaskIds[sr.id] = true;
          taskRows.push(sr);
          (sg.subs || []).forEach(function (s, sIdx) {
            subRows.push(mapSubtaskToDb(uid, sr.id, s, sIdx));
          });
        }
      });
      // Important: delete removed subtasks or upsert tasks BEFORE subtasks so FK constraints hold cleanly.
      var ops = [];
      var taskOps = diffUpsertAndDelete(uid, "tasks", taskRows, "id", "tasks");
      var subOps = diffUpsertAndDelete(uid, "subtasks", subRows, "id", "subtasks");
      taskOps.forEach(function (o) { if (o.action === "upsert") ops.push(o); });
      subOps.forEach(function (o) { ops.push(o); });
      taskOps.forEach(function (o) { if (o.action !== "upsert") ops.push(o); });
      return dispatchOps(uid, ops);
    }

    function syncProjects(uid, projects) {
      if (!uid) return Promise.resolve();
      var projRows = [];
      var ptRows = [];
      (projects || []).forEach(function (p, idx) {
        var pr = mapProjectToDb(uid, p, idx);
        projRows.push(pr);
        (p.tasks || []).forEach(function (pt, ptIdx) {
          ptRows.push(mapProjectTaskToDb(uid, pr.id, pt, ptIdx));
        });
      });
      var ops = [];
      var pOps = diffUpsertAndDelete(uid, "projects", projRows, "id", "projects");
      var ptOps = diffUpsertAndDelete(uid, "project_tasks", ptRows, "id", "project_tasks");
      pOps.forEach(function (o) { if (o.action === "upsert") ops.push(o); });
      ptOps.forEach(function (o) { ops.push(o); });
      pOps.forEach(function (o) { if (o.action !== "upsert") ops.push(o); });
      return dispatchOps(uid, ops);
    }

    function syncNotes(uid, notes, debounceMs) {
      if (!uid) return Promise.resolve();
      var run = function () {
        clearTimeout(debounceTimers.notes);
        delete debounceTimers.notes;
        pendingNoteFlush = null;
        var rows = (notes || []).map(function (n) { return mapNoteToDb(uid, n); });
        var ops = diffUpsertAndDelete(uid, "notes", rows, "id", "notes");
        return dispatchOps(uid, ops);
      };
      if (debounceMs && debounceMs > 0) {
        pendingNoteFlush = run;
        clearTimeout(debounceTimers.notes);
        debounceTimers.notes = setTimeout(run, debounceMs);
        return Promise.resolve();
      }
      return run();
    }

    function flushNotes() {
      if (typeof pendingNoteFlush === "function") return pendingNoteFlush();
      return Promise.resolve();
    }

    function syncEvents(uid, events) {
      if (!uid || missingTables.calendar_events) return Promise.resolve();
      var rows = (events || []).map(function (ev) { return mapEventToDb(uid, ev); });
      var ops = diffUpsertAndDelete(uid, "calendar_events", rows, "id", "calendar_events");
      return dispatchOps(uid, ops);
    }

    function syncScoreLedger(uid, bankDays, bankDayQ) {
      if (!uid) return Promise.resolve();
      var dates = {};
      Object.keys(bankDays || {}).forEach(function (d) { if (/^\d{4}-\d{2}-\d{2}$/.test(d)) dates[d] = true; });
      Object.keys(bankDayQ || {}).forEach(function (d) { if (/^\d{4}-\d{2}-\d{2}$/.test(d)) dates[d] = true; });
      var rows = Object.keys(dates).sort().map(function (d) {
        return {
          user_id: uid,
          score_date: d,
          total_points: Math.max(0, Math.floor((bankDays && bankDays[d]) || 0)),
          quadrant_points: (bankDayQ && bankDayQ[d]) || { "imp-long": 0, "imp-short": 0, "low-long": 0, "low-short": 0 }
        };
      });
      var ops = diffUpsertAndDelete(uid, "daily_score_ledger", rows, "score_date", "daily_score_ledger");
      return dispatchOps(uid, ops);
    }

    function syncFocusSessions(uid, sessions, tasks) {
      if (!uid) return Promise.resolve();
      var activeIds = {};
      (tasks || []).forEach(function (t) { if (t && t.id) activeIds[t.id] = true; });
      var rows = (sessions || []).map(function (s) { return mapFocusToDb(uid, s, activeIds); });
      var ops = diffUpsertAndDelete(uid, "focus_sessions", rows, "id", "focus_sessions");
      return dispatchOps(uid, ops);
    }

    function syncDismissals(uid, sugDismissed) {
      if (!uid) return Promise.resolve();
      var rows = Object.keys(sugDismissed || {}).filter(function (k) {
        return sugDismissed[k] && sugDismissed[k] > Date.now();
      }).map(function (k) {
        var q = k.split("|")[0];
        if (["imp-long", "imp-short", "low-long", "low-short"].indexOf(q) < 0) q = "imp-long";
        return {
          user_id: uid,
          suggestion_key: k,
          quadrant: q,
          expires_at: sugDismissed[k]
        };
      });
      var ops = diffUpsertAndDelete(uid, "suggestion_dismissals", rows, "suggestion_key", "suggestion_dismissals");
      return dispatchOps(uid, ops);
    }

    function syncReminders(uid, rdone) {
      if (!uid) return Promise.resolve();
      var today = localDateStr();
      return dispatchOps(uid, [{
        opId: uuid(),
        opKey: "reminder_states:" + today,
        action: "upsert",
        table: "reminder_states",
        onConflict: "user_id,reminder_date",
        rows: [{
          user_id: uid,
          reminder_date: today,
          done_keys: rdone || {}
        }],
        ts: Date.now()
      }]);
    }

    function syncGcalQueue(uid, gcalQueue) {
      if (!uid || missingTables.gcal_sync_queue) return Promise.resolve();
      var rows = (gcalQueue || []).map(function (item) {
        var isTask = item.kind === "task";
        var targetRef = isTask ? ("task:" + item.taskId) : item.eventId;
        var qid = ensureUuid(item.id || (item.op + ":" + targetRef), "gq:" + uid);
        item.id = qid;
        return {
          id: qid,
          user_id: uid,
          event_id: (!isTask && isUuid(item.eventId)) ? item.eventId : null,
          gcal_event_id: item.gcalId || null,
          operation: item.op === "delete" ? "delete" : "update",
          payload: {
            kind: isTask ? "task" : "event",
            taskId: item.taskId || "",
            eventId: item.eventId || "",
            gcalId: item.gcalId || "",
            nextRetry: item.nextRetry || 0,
            ts: item.ts || Date.now()
          },
          attempts: item.tries || 0,
          last_error: item.lastErr || null
        };
      });
      var ops = diffUpsertAndDelete(uid, "gcal_sync_queue", rows, "id", "gcal_sync_queue");
      return dispatchOps(uid, ops);
    }

    function syncSettings(uid, settings) {
      if (!uid || !settings) return Promise.resolve();
      var row = {
        user_id: uid,
        theme: (["auto", "light", "dark"].indexOf(settings.theme) >= 0) ? settings.theme : "auto",
        palette: String(settings.palette || "classic"),
        hour_format: settings.clockFmt === "24" ? "24" : "12",
        gcal_auto_sync: !!(settings.gcalCfg && settings.gcalCfg.autoSync !== false),
        last_rollover_day: dateOnly(settings.lastRolloverDay),
        extra_prefs: {
          sec: settings.sec || "dashboard",
          chart: settings.chart || { type: "bar", range: 7 },
          rset: settings.rset || { lead: 1, evLead: 30, notif: false },
          gcalCfg: settings.gcalCfg || { autoSync: true, reminderMin: 15, lastSync: 0, wasConnected: false, connectedEmail: "" },
          taskGcalIds: settings.taskGcalIds || {},
          focusCur: settings.focusCur || null,
          bank: settings.bank || { "imp-long": 0, "imp-short": 0, "low-long": 0, "low-short": 0 },
          coachCfg: (settings.coachCfg && typeof settings.coachCfg === "object") ? settings.coachCfg : null
        }
      };
      return dispatchOps(uid, [{
        opId: uuid(),
        opKey: "user_settings:" + uid,
        action: "upsert",
        table: "user_settings",
        onConflict: "user_id",
        rows: [row],
        ts: Date.now()
      }]);
    }

    function syncNotebooks(uid, notebooks) {
      if (!uid || missingTables.notebooks || missingTables.notebook_sources || missingTables.notebook_artifacts) {
        return Promise.resolve();
      }
      var list = Array.isArray(notebooks) ? notebooks : [];
      var nbRows = [];
      var srcRows = [];
      var artRows = [];
      var validTypes = { text: true, url: true, file: true, task: true, note: true, project: true };
      var validArtTypes = {
        briefing: true, study_guide: true, faq: true, timeline: true,
        quiz: true, flashcards: true, mind_map: true, audio_script: true,
        slides: true, note: true
      };
      list.forEach(function (nb) {
        if (!nb || !nb.id) return;
        var nbId = ensureUuid(nb.id);
        var rawTaskId = nb.taskId ? ensureUuid(nb.taskId) : null;
        var safeTaskId = (rawTaskId && lastSyncedSnapshots.tasks[rawTaskId]) ? rawTaskId : null;
        nbRows.push({
          id: nbId,
          user_id: uid,
          task_id: safeTaskId,
          title: String(nb.title || "Untitled Notebook").trim().slice(0, 160) || "Untitled Notebook",
          summary: String(nb.summary || "").slice(0, 2000),
          language: String(nb.language || "auto").slice(0, 24),
          chat_history: Array.isArray(nb.chat) ? nb.chat.slice(-40) : []
        });
        (Array.isArray(nb.sources) ? nb.sources : []).forEach(function (s, idx) {
          if (!s || !s.id) return;
          var sId = ensureUuid(s.id);
          srcRows.push({
            id: sId,
            user_id: uid,
            notebook_id: nbId,
            source_type: validTypes[s.type] ? s.type : "text",
            title: String(s.title || "Source").trim().slice(0, 180) || "Source",
            content: String(s.content || "").slice(0, 100000),
            source_url: safeHttpUrl(s.url),
            mime_type: s.mimeType ? String(s.mimeType).slice(0, 120) : null,
            selected: s.selected !== false,
            sort_order: idx
          });
        });
        (Array.isArray(nb.artifacts) ? nb.artifacts : []).forEach(function (a) {
          if (!a || !a.id) return;
          var aId = ensureUuid(a.id);
          artRows.push({
            id: aId,
            user_id: uid,
            notebook_id: nbId,
            artifact_type: validArtTypes[a.type] ? a.type : "note",
            title: String(a.title || "Artifact").trim().slice(0, 180) || "Artifact",
            payload: (a.payload && typeof a.payload === "object") ? a.payload : {},
            language: String(a.language || "en-US").slice(0, 24)
          });
        });
      });

      var nbOps = diffUpsertAndDelete(uid, "notebooks", nbRows, "id", "notebooks");
      var srcOps = diffUpsertAndDelete(uid, "notebook_sources", srcRows, "id", "notebook_sources");
      var artOps = diffUpsertAndDelete(uid, "notebook_artifacts", artRows, "id", "notebook_artifacts");
      var ops = [];
      // Upsert parent notebooks before child sources/artifacts; delete children before parents.
      nbOps.filter(function (o) { return o.action === "upsert"; }).forEach(function (o) { ops.push(o); });
      srcOps.forEach(function (o) { ops.push(o); });
      artOps.forEach(function (o) { ops.push(o); });
      nbOps.filter(function (o) { return o.action === "delete"; }).forEach(function (o) { ops.push(o); });
      return dispatchOps(uid, ops);
    }

    function importLegacySnapshot(uid, payload) {
      if (!uid || !payload) return Promise.resolve();
      return Promise.all([
        syncTasksAndSuggestions(uid, payload.tasks || [], payload.suggestions || []),
        syncProjects(uid, payload.projects || []),
        syncNotes(uid, payload.notes || [], 0),
        syncEvents(uid, payload.events || []),
        syncScoreLedger(uid, payload.bankDays || {}, payload.bankDayQ || {}),
        syncFocusSessions(uid, payload.focusSessions || [], payload.tasks || []),
        syncDismissals(uid, payload.sugDismissed || {}),
        syncReminders(uid, payload.rdone || {}),
        syncSettings(uid, payload.settings)
      ]);
    }

    return {
      uuid: uuid,
      isUuid: isUuid,
      ensureUuid: ensureUuid,
      init: init,
      isConfigured: isConfigured,
      getClient: getClient,
      setRememberMe: setRememberMe,
      getSession: getSession,
      onAuthStateChange: onAuthStateChange,
      onSyncChange: onSyncChange,
      onSessionExpired: onSessionExpired,
      getSyncState: function () { return Object.assign({}, syncState); },
      getPendingCount: function (uid) { return readOutbox(uid).length; },
      friendlyError: friendlyError,
      isSchemaCacheError: isSchemaCacheError,
      isCalendarCloudAvailable: function () { return !missingTables.calendar_events; },
      isNotebooksCloudAvailable: function () {
        return !(missingTables.notebooks || missingTables.notebook_sources || missingTables.notebook_artifacts);
      },
      signUp: signUp,
      signIn: signIn,
      signInWithGoogle: signInWithGoogle,
      verifyEmailOtp: verifyEmailOtp,
      resendVerification: resendVerification,
      resetPassword: resetPassword,
      updatePassword: updatePassword,
      signOut: signOut,
      loadAllUserData: loadAllUserData,
      flushOutbox: flushOutbox,
      syncTasksAndSuggestions: syncTasksAndSuggestions,
      syncProjects: syncProjects,
      syncNotes: syncNotes,
      flushNotes: flushNotes,
      syncEvents: syncEvents,
      syncScoreLedger: syncScoreLedger,
      syncFocusSessions: syncFocusSessions,
      syncDismissals: syncDismissals,
      syncReminders: syncReminders,
      syncGcalQueue: syncGcalQueue,
      syncSettings: syncSettings,
      syncNotebooks: syncNotebooks,
      importLegacySnapshot: importLegacySnapshot
    };
  }

  root.TaskMatrixDB = createTaskMatrixDB();
  root.createTaskMatrixDB = createTaskMatrixDB;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      TaskMatrixDB: root.TaskMatrixDB,
      createTaskMatrixDB: createTaskMatrixDB,
      uuid: uuid,
      isUuid: isUuid,
      ensureUuid: ensureUuid
    };
  }
})(typeof window !== "undefined" ? window : globalThis);
