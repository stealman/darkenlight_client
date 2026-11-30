import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

// Darkenlight itself needs an active WebSocket connection, so the application
// shell is precached but runtime models, textures and sounds remain
// network-loaded instead of filling the device cache during installation.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')))
registerRoute(({sameOrigin, url}) => sameOrigin && /^\/world\/caverns\/\d+\/(LOW|MEDIUM|HIGH)\/[a-f0-9]+\.dlc$/.test(url.pathname),
    new CacheFirst({cacheName: 'darkenlight-cavern-regions', plugins: [new ExpirationPlugin({maxEntries: 64})]}))

self.addEventListener('message', (event) => {
    if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting()
})
