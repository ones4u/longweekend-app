/* LongWeekend service worker — offline-first app shell (cache-first, network fallback). */
const CACHE = "longweekend-v1.0.6";
const PREFIX = "longweekend-";
const COUNTRIES = ["KR", "US", "GB", "JP", "CA", "AU"];
const YEARS = [2026, 2027, 2028];
const HOLIDAY_FILES = [];
COUNTRIES.forEach((iso) => YEARS.forEach((y) => HOLIDAY_FILES.push("./data/holidays/" + iso + "/" + y + ".json")));
const ASSETS = [
  "./",
  "./index.html",
  "./privacy.html",
  "./css/app.css",
  "./js/planner-core.js",
  "./js/app.js",
  "./manifest.webmanifest",
  "./icon.svg"
].concat(HOLIDAY_FILES);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf(PREFIX) === 0 && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // external sources open directly
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => caches.match("./index.html"));
    })
  );
});
