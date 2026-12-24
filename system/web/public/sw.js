const VERSION = "taps-2";
const PAGES = ["/", "/tasks", "/insights", "/settings", "/account", "/login", "/register", "/forgot-password", "/reset-password"];
const ASSET = /\/_next\/static\/[^"'\\\s)<>]+/g;

async function precache() {
  const cache = await caches.open(VERSION);
  const assets = new Set();
  await Promise.all(
    PAGES.map(async (path) => {
      const response = await fetch(path, { cache: "no-cache" });
      if (!response.ok) throw new Error(`${path} answered ${response.status}`);
      await cache.put(path, response.clone());
      for (const [asset] of (await response.text()).matchAll(ASSET)) assets.add(asset);
    }),
  );
  await cache.addAll([...assets]);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("taps-") && name !== VERSION).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

async function saved(key) {
  return (await caches.open(VERSION)).match(key);
}

async function remember(key, response) {
  if (response.ok) {
    const cache = await caches.open(VERSION);
    await cache.put(key, response.clone());
  }
  return response;
}

async function assetFirst(request) {
  return (await saved(request)) ?? remember(request, await fetch(request));
}

async function networkFirst(request, key) {
  try {
    return await remember(key, await fetch(request));
  } catch (error) {
    const page = (await saved(key)) ?? (request.mode === "navigate" ? await saved("/") : undefined);
    if (page) return page;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/admin")) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(assetFirst(request));
  } else if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, url.pathname));
  } else if (url.searchParams.has("_rsc")) {
    event.respondWith(networkFirst(request, request));
  }
});
