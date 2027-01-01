// Network first, so updates arrive at once; the cache is only used when offline.
const CACHE = "task-matrix-v1";
const LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js";
const SHELL = [
  "/",
  "/favicon.svg",
  "/css/01-base.css",
  "/css/02-dashboard.css",
  "/css/03-screens.css",
  "/css/04-coach.css",
  "/css/05-notebook.css",
  "/css/06-overlays-responsive.css",
  "/manifest.webmanifest",
  "/icons/icon-180.png",
  "/config.js",
  "/db.js",
  "/habits.js",
  "/coach.js",
  "/notebook.js",
  "/js/01-state.js",
  "/js/02-ui.js",
  "/js/03-calendar.js",
  "/js/04-scoring-board.js",
  "/js/05-suggestions.js",
  "/js/06-settings.js",
  "/js/07-google-calendar.js",
  "/js/08-reminders-myday.js",
  "/js/09-focus.js",
  "/js/10-notes-projects.js",
  "/js/11-auth.js",
  "/js/12-copilot-boot.js",
  "/pwa.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll([...SHELL, LIB])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const isLib = req.url === LIB;
  // Never cache API calls, Supabase, Google or anything else cross-origin.
  if (!isLib && (url.origin !== self.location.origin || url.pathname.startsWith("/api/"))) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && !res.redirected) {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(req, { ignoreSearch: !isLib });
        if (hit) return hit;
        if (req.mode === "navigate") return caches.match("/");
        return Response.error();
      })
  );
});
