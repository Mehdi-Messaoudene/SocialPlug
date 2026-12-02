// Seuls les fichiers publics ci-dessous sont conservés. Aucune donnée de compte.
const CACHE = "socialplug-pwa-static-v1";
const OFFLINE = "/offline.html";
const FILES = [
  OFFLINE,
  "/icons/socialplug.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/favicon.ico",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("socialplug-pwa-static-") && key !== CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Ne jamais intercepter API, OAuth ou les soumissions de formulaires.
  if (
    url.pathname === "/api" ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/oauth/")
  )
    return;
  if (FILES.includes(url.pathname)) {
    event.respondWith(
      caches.match(url.pathname).then((cached) => cached || fetch(request)),
    );
  } else if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if ([502, 503, 504].includes(response.status))
            return (await caches.match(OFFLINE)) || response;
          return response;
        })
        .catch(
          async () =>
            (await caches.match(OFFLINE)) ||
            new Response("SocialPlug est indisponible.", { status: 503 }),
        ),
    );
  }
});
