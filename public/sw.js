// Intentionally unused. The app does not register a service worker.
//
// An earlier draft cached "/" and a few module URLs, which could serve a stale
// shell after deploys. If a browser still has that worker installed, this
// replacement clears those caches and unregisters itself.
//
// Do not call navigator.serviceWorker.register("/sw.js") unless offline
// support is implemented and kept in sync with the Next.js app shell.

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys()
      await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)))
      await self.registration.unregister()
    })()
  )
})
