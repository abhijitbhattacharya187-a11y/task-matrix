import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

// 1. JS syntax checks across all client & server modules
for (const rel of [
  "worker.js",
  "functions/quota.js",
  "functions/api/copilot.js",
  "functions/api/notebook.js",
  "config.js",
  "db.js",
  "habits.js",
  "coach.js",
  "notebook.js",
  "js/01-state.js", "js/02-ui.js", "js/03-calendar.js", "js/04-scoring-board.js", "js/05-suggestions.js", "js/06-settings.js", "js/07-google-calendar.js", "js/08-reminders-myday.js", "js/09-focus.js", "js/10-notes-projects.js", "js/11-auth.js", "js/12-copilot-boot.js", "pwa.js", "sw.js"
]) {
  execFileSync(process.execPath, ["--check", path.join(root, rel)]);
}
console.log("PASS syntax check (all JS files)");

// 2. HTML, CSS, wrangler.jsonc, and .assetsignore invariants
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const token of ["copilot-mic-btn", "coach-root", "coach-confetti", "notebook-content", "coach.js", "notebook.js", 'data-s="notebook"']) {
  assert.ok(html.includes(token), `Missing in index.html: ${token}`);
}
assert.equal(/<script(?![^>]*src=)[^>]*>/i.test(html), false, "Inline <script> violates strict CSP");

const css = ["css/01-base.css", "css/02-dashboard.css", "css/03-screens.css", "css/04-coach.css", "css/05-notebook.css", "css/06-overlays-responsive.css"].map((f) => fs.readFileSync(path.join(root, f), "utf8")).join("");
for (const m of html.matchAll(/(?:href|src)="(?!https?:|#)([^"]+)"/g)) assert.ok(fs.existsSync(path.join(root, m[1])), `Missing asset: ${m[1]}`);
let depth = 0;
for (const ch of css) {
  if (ch === "{") depth++;
  else if (ch === "}") depth--;
}
assert.equal(depth, 0, "Unbalanced braces in style.css");

const wranglerRaw = fs.readFileSync(path.join(root, "wrangler.jsonc"), "utf8");
const wrangler = JSON.parse(wranglerRaw);
assert.equal(wrangler.observability?.enabled, true, "Workers Logs must be enabled");
assert.equal(wrangler.observability?.traces?.enabled, true, "Workers Traces must be enabled");
assert.ok(wrangler.assets?.run_worker_first?.includes("/api/*"));

const assetsIgnore = fs.readFileSync(path.join(root, ".assetsignore"), "utf8");
for (const ignored of ["worker.js", "wrangler.jsonc", "functions", "scripts", "supabase", ".env", "config.local.js"]) {
  assert.ok(assetsIgnore.includes(ignored), `.assetsignore missing ${ignored}`);
}
assert.equal(assetsIgnore.includes("coach.js"), false, "coach.js must be served");
assert.equal(assetsIgnore.includes("notebook.js"), false, "notebook.js must be served");
console.log("PASS HTML/CSS/CSP/wrangler/.assetsignore invariants");

// 3. Static secret scan on frontend files & SQL hardening invariants
for (const rel of ["index.html", "config.js", "db.js", "habits.js", "coach.js", "notebook.js", "pwa.js", "sw.js", "js/01-state.js", "js/02-ui.js", "js/03-calendar.js", "js/04-scoring-board.js", "js/05-suggestions.js", "js/06-settings.js", "js/07-google-calendar.js", "js/08-reminders-myday.js", "js/09-focus.js", "js/10-notes-projects.js", "js/11-auth.js", "js/12-copilot-boot.js"]) {
  const txt = fs.readFileSync(path.join(root, rel), "utf8");
  assert.equal(/AIza[0-9A-Za-z_-]{20,}/.test(txt), false, `Potential Google API key in ${rel}`);
  assert.equal(/sb_secret_[0-9A-Za-z_-]+/.test(txt), false, `Supabase secret key in ${rel}`);
  assert.equal(/service_role/i.test(txt) && !rel.startsWith("config"), false, `Unexpected service_role mention in ${rel}`);
  assert.equal(/GEMINI_API_KEY/.test(txt), false, `GEMINI_API_KEY leaked in frontend ${rel}`);
}
const sql001 = fs.readFileSync(path.join(root, "supabase/migrations/001_initial_schema.sql"), "utf8");
const sql003 = fs.readFileSync(path.join(root, "supabase/migrations/003_calendar_events_and_types.sql"), "utf8");
const sql005 = fs.readFileSync(path.join(root, "supabase/migrations/005_notebooks.sql"), "utf8");
assert.ok(sql001.includes("SET search_path = public"), "001 set_updated_at must pin search_path");
assert.ok(sql003.includes("SET search_path = public"), "003 set_updated_at must pin search_path");
assert.ok(sql005.includes("source_url ~* '^https?://'"), "005 must constrain source_url to http(s)");
assert.ok(sql005.includes("FROM public.tasks t"), "005 must verify task_id ownership in RLS");
console.log("PASS frontend secret scan & SQL hardening invariants");

// 4. Worker routes, /api/health, CSP, origin checks, and security headers
const worker = (await import(pathToFileURL(path.join(root, "worker.js")).href)).default;
const { onRequestPost: onCopilotPost } = await import(pathToFileURL(path.join(root, "functions/api/copilot.js")).href);
const { onRequestPost: onNotebookPost } = await import(pathToFileURL(path.join(root, "functions/api/notebook.js")).href);

{
  const req = new Request("https://task-matrix.example/api/health", { method: "GET" });
  const res = await worker.fetch(req, { GEMINI_API_KEY: "secret-x", SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon" }, { waitUntil() {} });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(text.includes("secret-x"), false, "/api/health must never leak secrets");
  const json = JSON.parse(text);
  assert.equal(json.ok, true);
  assert.equal(json.models, undefined, "/api/health should not expose internal model names");
  assert.equal(json.configured.gemini, true);
  assert.equal(json.configured.supabase, true);
  assert.equal(res.headers.get("Permissions-Policy"), "camera=(), microphone=(self), geolocation=()");
  assert.equal(res.headers.get("X-Permitted-Cross-Domain-Policies"), "none");
  assert.equal(res.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
  const csp = res.headers.get("Content-Security-Policy") || "";
  assert.ok(csp.includes("media-src 'self' blob: data:"));
  assert.ok(csp.includes("https://accounts.google.com"));
  assert.ok(csp.includes("https://cdn.jsdelivr.net"));
}
{
  const res = await worker.fetch(new Request("https://task-matrix.example/api/notebook", { method: "GET" }), {}, { waitUntil() {} });
  assert.equal(res.status, 405);
}
{
  const res = await worker.fetch(new Request("https://task-matrix.example/api/notebook", { method: "OPTIONS" }), {}, { waitUntil() {} });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
}
for (const route of ["/api/copilot", "/api/notebook"]) {
  for (const method of ["POST", "OPTIONS"]) {
    const res = await worker.fetch(
      new Request(`https://task-matrix.example${route}`, {
        method,
        headers: { Origin: "https://evil.example" }
      }),
      {},
      { waitUntil() {} }
    );
    assert.equal(res.status, 403, `Cross-origin ${method} ${route} must return 403`);
  }
}
console.log("PASS worker /api/health, origin checks, routing & security headers");

// 5. Mock Supabase Auth + Gemini for Copilot & Notebook endpoints
const origFetch = globalThis.fetch;
const VALID_TEST_TOKEN = "ok-jwt-valid-test-token-12345";
let mockUserId = "u-1";
let mockMode = "ask";
let mockQuotaAllowed = true;
let lastGeminiReq = null;

globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.endsWith("/rest/v1/rpc/consume_ai_quota")) {
    return new Response(JSON.stringify(mockQuotaAllowed), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (u.endsWith("/auth/v1/user")) {
    if (init?.headers?.Authorization === `Bearer ${VALID_TEST_TOKEN}`) {
      return new Response(JSON.stringify({ id: mockUserId }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("{}", { status: 401 });
  }
  if (u === "https://redirect.example/start") {
    return new Response("", { status: 302, headers: { Location: "http://redirect.example/downgraded" } });
  }
  if (u.includes("generativelanguage.googleapis.com")) {
    lastGeminiReq = JSON.parse(init.body);
    if (mockMode === "tts_404_lite_then_flash") {
      if (u.includes("gemini-3.8-flash-lite-tts")) {
        return new Response(JSON.stringify({ error: { message: "not found" } }), { status: 404, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "UklGRg==" } }] } }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (mockMode === "tts_pcm") {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/l16;codec=pcm;rate=24000", data: "AAAA" } }] } }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (mockMode === "tts_bad_mime") {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: "text/html", data: "UklGRg==" } }] } }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (mockMode === "tts") {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "UklGRg==" } }] } }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    const outputs = {
      ask: {
        answer: "Momentum is explained in [1].",
        citations: [{ source_index: 1, quote: "p=mv" }, { source_index: 99, quote: "bogus" }],
        follow_ups: ["What about impulse?"],
        action_items: ["Practice 5 momentum problems"]
      },
      quiz: {
        title: "Physics Quiz",
        questions: [{ question: "What is p?", options: ["mv", "ma"], correct_index: 99, explanation: "p=mv", source_index: 9 }]
      },
      briefing: {
        title: "Brief",
        executive_summary: "Summary",
        key_themes: [{ heading: "T1", summary: "S1" }, { heading: "", summary: "drop" }],
        takeaways: ["Takeaway 1"],
        action_items: ["Action 1"],
        extraEvil: "strip-me"
      },
      study_guide: {
        title: "Guide",
        overview: "Overview",
        glossary: [{ term: "p", definition: "momentum" }, { term: "", definition: "drop" }],
        review_questions: [{ question: "Q1?", answer: "A1" }],
        injected: true
      },
      faq: {
        title: "FAQ",
        items: [{ question: "Q?", answer: "A", source_index: 42 }, { question: "", answer: "drop" }],
        extra: "strip"
      },
      timeline: {
        title: "Timeline",
        events: [
          { when: "Jan 1", iso_date: "2027-01-01", title: "Valid", detail: "OK" },
          { when: "Bad", iso_date: "2026-02-31", title: "Invalid Date", detail: "Should blank iso_date" }
        ]
      },
      flashcards: {
        title: "Deck",
        cards: [{ front: "F", back: "B", tag: "Tag" }, { front: "", back: "drop" }],
        junk: 123
      },
      mind_map: {
        center: "Root",
        summary: "Map",
        branches: [{ title: "B1", detail: "D1", children: ["C1"] }, { title: "", children: ["drop"] }],
        extra: "x"
      },
      slides: {
        title: "Deck",
        slides: [{ title: "S1", bullets: ["b1"], speaker_notes: "n1" }, { title: "", bullets: ["drop"] }],
        bad: true
      },
      audio_script: {
        title: "Deep Dive",
        language: "hi-IN",
        segments: [
          { speaker: "Alex", text: "Chalo shuru karte hain!" },
          { speaker: "Stranger", text: "Should normalize to Alex" },
          { speaker: "Maya", text: "Bahut badhiya!" }
        ]
      },
      copilot: {
        action: "voice_command",
        transcript: "नोटबुक खोलो",
        detected_language: "hi-IN",
        reply: "नोटबुक खोल रही हूँ!",
        tasks: [],
        operations: [
          { op: "navigate", target: "notebook" },
          { op: "navigate", target: "bad_target" }
        ]
      }
    };
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(outputs[mockMode]) }] } }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  throw new Error("Unexpected outbound fetch: " + u);
};

let reqSeq = 0;
const env = { GEMINI_API_KEY: "test-key", SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon" };
const authedPost = (fn, body, uid) => {
  mockUserId = uid || `u-test-${++reqSeq}`;
  return fn({
    request: new Request("https://task-matrix.example/api/test", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${VALID_TEST_TOKEN}` },
      body: JSON.stringify(body)
    }),
    env
  });
};

// Unauth & malformed Bearer tokens rejected
for (const hdr of [{}, { Authorization: "Bearer short" }, { Authorization: "Bearer has space token-1234567890" }]) {
  const resN = await onNotebookPost({
    request: new Request("https://task-matrix.example/api/notebook", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...hdr },
      body: JSON.stringify({ action: "ask" })
    }),
    env
  });
  assert.equal(resN.status, 401);
  const resC = await onCopilotPost({
    request: new Request("https://task-matrix.example/api/copilot", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...hdr },
      body: JSON.stringify({ prompt: "hi" })
    }),
    env
  });
  assert.equal(resC.status, 401);
}

// Missing Content-Type rejected with 415
for (const fn of [onCopilotPost, onNotebookPost]) {
  const res = await fn({
    request: new Request("https://task-matrix.example/api/test", {
      method: "POST",
      headers: { Authorization: `Bearer ${VALID_TEST_TOKEN}`, "Content-Type": "text/plain" },
      body: "{}"
    }),
    env
  });
  assert.equal(res.status, 415);
}

// Streaming body size cap enforced without Content-Length
for (const [fn, limitBytes] of [[onCopilotPost, 5_200_000], [onNotebookPost, 5_500_000]]) {
  const chunk = new Uint8Array(1024 * 1024);
  chunk.fill(65);
  let sent = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (sent > limitBytes + 1024) {
        controller.close();
        return;
      }
      sent += chunk.byteLength;
      controller.enqueue(chunk);
    }
  });
  const res = await fn({
    request: new Request("https://task-matrix.example/api/test", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${VALID_TEST_TOKEN}` },
      body: stream,
      duplex: "half"
    }),
    env
  });
  assert.equal(res.status, 413, "Oversized streaming body must return 413");
}

// SSRF targets must be rejected before any outbound fetch
for (const badUrl of [
  "http://127.0.0.1/secret",
  "http://localhost:8080/admin",
  "http://localhost./admin",
  "http://metadata.google.internal./computeMetadata/v1/",
  "http://127.0.0.1.nip.io/",
  "http://198.51.100.1/",
  "http://100.64.0.1/",
  "http://0x7f000001/",
  "http://2130706433/",
  "http://0177.0.0.1/",
  "http://169.254.169.254/latest/meta-data/",
  "http://192.168.1.10/router",
  "http://10.0.0.1/",
  "http://[::1]/",
  "file:///etc/passwd",
  "https://user:pass@example.com/"
]) {
  const res = await authedPost(onNotebookPost, { action: "fetch_url", url: badUrl });
  assert.equal(res.status, 400, `SSRF URL should be blocked: ${badUrl}`);
}

// HTTPS -> HTTP redirect downgrade must be blocked
{
  const res = await authedPost(onNotebookPost, { action: "fetch_url", url: "https://redirect.example/start" });
  assert.equal(res.status, 400, "HTTPS->HTTP redirect downgrade must be blocked");
}

// Ask grounding + citation sanitization
mockMode = "ask";
{
  const res = await authedPost(onNotebookPost, {
    action: "ask",
    question: "Explain momentum",
    sources: [{ id: "s1", title: "Ch 1", content: "Momentum is p=mv." }]
  });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.data.citations.length, 1);
  assert.equal(j.data.citations[0].source_id, "s1");
}

// Strict per-action output sanitizers
const srcPayload = [{ id: "s1", title: "Ch 1", content: "Momentum is p=mv." }];
for (const action of ["briefing", "study_guide", "faq", "timeline", "flashcards", "mind_map", "slides"]) {
  mockMode = action;
  const res = await authedPost(onNotebookPost, { action, sources: srcPayload });
  assert.equal(res.status, 200, `${action} should succeed`);
  const j = await res.json();
  if (action === "briefing") {
    assert.equal(j.data.extraEvil, undefined);
    assert.equal(j.data.key_themes.length, 1);
  } else if (action === "study_guide") {
    assert.equal(j.data.injected, undefined);
    assert.equal(j.data.glossary.length, 1);
  } else if (action === "faq") {
    assert.equal(j.data.extra, undefined);
    assert.equal(j.data.items.length, 1);
    assert.equal(j.data.items[0].source_index, null);
  } else if (action === "timeline") {
    assert.equal(j.data.events[0].iso_date, "2027-01-01");
    assert.equal(j.data.events[1].iso_date, null);
  } else if (action === "flashcards") {
    assert.equal(j.data.junk, undefined);
    assert.equal(j.data.cards.length, 1);
  } else if (action === "mind_map") {
    assert.equal(j.data.extra, undefined);
    assert.equal(j.data.branches.length, 1);
  } else if (action === "slides") {
    assert.equal(j.data.bad, undefined);
    assert.equal(j.data.slides.length, 1);
  }
}

// Quiz clamping
mockMode = "quiz";
{
  const res = await authedPost(onNotebookPost, { action: "quiz", sources: srcPayload });
  const j = await res.json();
  assert.equal(j.data.questions[0].correct_index, 0);
  assert.equal(j.data.questions[0].source_index, null);
}

// Audio script speaker allowlist
mockMode = "audio_script";
{
  const res = await authedPost(onNotebookPost, { action: "audio_script", language: "hi-IN", sources: srcPayload });
  const j = await res.json();
  assert.deepEqual(j.data.segments.map((s) => s.speaker), ["Alex", "Alex", "Maya"]);
}

// Audio TTS multi-speaker config & safe MIME fallback
mockMode = "tts";
{
  const res = await authedPost(onNotebookPost, {
    action: "audio_tts",
    language: "hi-IN",
    segments: [{ speaker: "Alex", text: "Hello" }, { speaker: "Maya", text: "Hi!" }]
  });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.mimeType, "audio/wav");
  assert.equal(j.audioBase64, "UklGRg==");
  assert.deepEqual(lastGeminiReq.generationConfig.responseModalities, ["AUDIO"]);
  assert.equal(lastGeminiReq.generationConfig.speechConfig.multiSpeakerVoiceConfig.speakerVoiceConfigs.length, 2);
}
mockMode = "tts_bad_mime";
{
  const res = await authedPost(onNotebookPost, {
    action: "audio_tts",
    segments: [{ speaker: "Alex", text: "Hello" }]
  });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.mimeType, "audio/wav", "Unsafe upstream TTS MIME must fall back to audio/wav");
}

// Copilot navigation to notebook
mockMode = "copilot";
{
  const res = await authedPost(onCopilotPost, {
    prompt: "नोटबुक खोलो",
    today: "2026-12-31",
    timezone: "Asia/Kolkata",
    incompleteTasks: []
  });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.operations.length, 1);
  assert.equal(j.operations[0].target, "notebook");
}

// Unsupported extract_source MIME & array file rejected
{
  const res = await authedPost(onNotebookPost, {
    action: "extract_source",
    file: { name: "movie.avi", mimeType: "video/avi", data: "AAAA" }
  });
  assert.equal(res.status, 400);
  const resArr = await authedPost(onNotebookPost, { action: "extract_source", file: ["bad"] });
  assert.equal(resArr.status, 400);
}

// Copilot natural AI voice (mode: "tts")
mockMode = "tts";
{
  const res = await authedPost(onCopilotPost, {
    mode: "tts",
    text: "Great job finishing that task!",
    voiceName: "EvilVoice",
    persona: "energetic",
    language: "auto"
  });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.mimeType, "audio/wav");
  assert.equal(j.voiceName, "Kore", "Disallowed voiceName must fall back to Kore");
  assert.equal(j.model, "gemini-3.8-flash-lite-tts");
  assert.equal(lastGeminiReq.contents[0].parts[0].text, "Great job finishing that task!");
  assert.ok(lastGeminiReq.contents[0].parts[0].speechMetadata.style.includes("upbeat"));
  assert.equal(lastGeminiReq.generationConfig.speechConfig.languageCode, undefined, "auto language must omit languageCode");
  assert.equal(lastGeminiReq.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Kore");
}
{
  const res = await authedPost(onCopilotPost, {
    mode: "tts",
    text: "बहुत बढ़िया काम!",
    voiceName: "Aoede",
    persona: "calm",
    language: "hi-IN"
  });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.voiceName, "Aoede");
  assert.equal(lastGeminiReq.generationConfig.speechConfig.languageCode, "hi-IN");
}
mockMode = "tts_404_lite_then_flash";
{
  const res = await authedPost(onCopilotPost, { mode: "tts", text: "Hello!" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).model, "gemini-3.8-flash-tts", "404 on lite TTS must fall back to gemini-3.8-flash-tts");
}
mockMode = "tts_pcm";
{
  const res = await authedPost(onCopilotPost, { mode: "tts", text: "Hello PCM!" });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.mimeType, "audio/l16");
  assert.equal(j.sampleRate, 24000);
}
mockMode = "tts_bad_mime";
{
  const res = await authedPost(onCopilotPost, { mode: "tts", text: "Hello MIME!" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).mimeType, "audio/wav");
}
{
  const resEmpty = await authedPost(onCopilotPost, { mode: "tts", text: "   " });
  assert.equal(resEmpty.status, 400);
  const resLong = await authedPost(onCopilotPost, { mode: "tts", text: "a".repeat(501) });
  assert.equal(resLong.status, 400);
}

// Daily AI quota: copilot, tts, and notebook stop before calling Gemini
mockQuotaAllowed = false;
for (const [fn, body] of [
  [onCopilotPost, { prompt: "hi" }],
  [onCopilotPost, { mode: "tts", text: "hi" }],
  [onNotebookPost, { action: "ask", question: "q", sources: [{ id: "s1", title: "t", content: "c" }] }]
]) {
  const res = await authedPost(fn, body);
  assert.equal(res.status, 429, "Over-quota request must return 429");
  const j = await res.json();
  assert.match(j.error, /today's AI limit/);
  if (body.mode === "tts") assert.equal(j.fallback, true);
}
mockQuotaAllowed = true;

globalThis.fetch = origFetch;
console.log("PASS API security, SSRF, streaming limits, sanitizers, TTS & copilot checks");

// 6. Module smoke checks for coach.js and notebook.js sanitization
const coach = require(path.join(root, "coach.js"));
const notebook = require(path.join(root, "notebook.js"));
assert.ok(coach.VOICE_LANGS.length >= 30);
assert.ok(coach.COACH_VOICES.length >= 7);
const dirtyCoach = coach.normCfg({
  name: "Maya\x00\x07",
  voiceLang: "bad lang; DROP TABLE",
  voiceEngine: "robot_hack",
  voiceName: "EvilVoice",
  celebratedMilestones: { valid_key: true, constructor: true, prototype: true },
  unlockedBadges: JSON.parse('{"__proto__":true,"constructor":true,"first_step":true}')
});
assert.equal(dirtyCoach.name, "Maya");
assert.equal(dirtyCoach.voiceLang, "auto");
assert.equal(dirtyCoach.voiceEngine, "natural");
assert.equal(dirtyCoach.voiceName, "Kore");
assert.equal(Object.prototype.hasOwnProperty.call(dirtyCoach.unlockedBadges, "__proto__"), false);
assert.equal(Object.prototype.hasOwnProperty.call(dirtyCoach.unlockedBadges, "constructor"), false);
assert.equal(Object.prototype.hasOwnProperty.call(dirtyCoach.celebratedMilestones, "constructor"), false);
assert.equal(dirtyCoach.unlockedBadges.first_step, true);

const dirtyNb = notebook.normNotebook({
  title: "Study",
  language: "bad;lang",
  sources: [
    null,
    { title: "Evil", content: "x", url: "javascript:alert(1)" },
    { title: "Good", content: "Hello", url: "https://example.com/page" }
  ],
  chat: [null, "bad", { role: "user", text: "ok" }],
  artifacts: [null, { id: "a1", type: "briefing", payload: "bad" }]
});
assert.equal(dirtyNb.language, "auto");
assert.equal(dirtyNb.sources.length, 2);
assert.equal(dirtyNb.sources[0].url, "");
assert.equal(dirtyNb.sources[1].url, "https://example.com/page");
assert.equal(dirtyNb.chat.length, 1);
assert.deepEqual(dirtyNb.artifacts[0].payload, {});
console.log("PASS coach.js & notebook.js sanitization checks");
console.log("ALL_PRODUCTION_SMOKE_TESTS_PASSED");
