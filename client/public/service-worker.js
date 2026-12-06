const SHELL_CACHE = "learnpedia-app-shell-v1";
const LESSON_IMAGE_CACHE = "learnpedia-offline-lesson-images-v1";

async function cacheShellResource(cache, url) {
  const resolvedUrl = new URL(url, self.location.origin);
  if (resolvedUrl.origin !== self.location.origin) return;

  const response = await fetch(resolvedUrl.href, { cache: "reload" });
  if (!response.ok) return;
  await cache.put(resolvedUrl.href, response.clone());

  if (resolvedUrl.pathname.endsWith(".css")) {
    const css = await response.text();
    const referencedAssets = Array.from(css.matchAll(/url\((?:["']?)([^"')]+)(?:["']?)\)/g))
      .map((match) => match[1])
      .filter((assetUrl) => !assetUrl.startsWith("data:"));
    await Promise.all(referencedAssets.map((assetUrl) => cacheShellResource(cache, assetUrl)));
  }
}

async function cacheAppShell() {
  const cache = await caches.open(SHELL_CACHE);
  const response = await fetch("/", { cache: "reload" });
  if (!response.ok) throw new Error("Could not cache the Learnpedia app shell.");
  await cache.put("/", response.clone());

  const html = await response.text();
  const assetUrls = Array.from(html.matchAll(/(?:src|href)=["']([^"']+)["']/g))
    .map((match) => match[1])
    .filter((url) => /\.(?:js|css|woff2?|svg)(?:[?#].*)?$/i.test(url));
  await Promise.all(assetUrls.map((url) => cacheShellResource(cache, url)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith("learnpedia-app-shell-") && name !== SHELL_CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (request.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith((async () => {
      let response;
      try {
        response = await fetch(request);
      } catch {
        try {
          const cache = await caches.open(SHELL_CACHE);
          return await cache.match(request) || await cache.match("/") || Response.error();
        } catch (error) {
          console.error("Could not read the offline app shell:", error);
          return Response.error();
        }
      }

      if (response.ok) {
        try {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(request, response.clone());
          await cache.put("/", response.clone());
        } catch (error) {
          console.error("Could not update the offline app shell cache:", error);
        }
      }
      return response;
    })());
    return;
  }

  if (request.destination === "image") {
    event.respondWith((async () => {
      try {
        const lessonImages = await caches.open(LESSON_IMAGE_CACHE);
        const savedImage = await lessonImages.match(request, { ignoreVary: true });
        if (savedImage) return savedImage;
      } catch (error) {
        console.error("Could not read the offline lesson image cache:", error);
      }
      return fetch(request);
    })());
    return;
  }

  if (url.origin === self.location.origin && (
    request.destination === "script"
    || request.destination === "style"
    || request.destination === "font"
    || url.pathname.startsWith("/assets/")
  )) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          try {
            const cache = await caches.open(SHELL_CACHE);
            await cache.put(request, response.clone());
          } catch (error) {
            console.error("Could not update the offline asset cache:", error);
          }
        }
        return response;
      } catch {
        try {
          const cache = await caches.open(SHELL_CACHE);
          return await cache.match(request) || Response.error();
        } catch (error) {
          console.error("Could not read the offline asset cache:", error);
          return Response.error();
        }
      }
    })());
  }
});
