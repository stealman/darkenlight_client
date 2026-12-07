import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

const gameScope = new URL(self.registration.scope)
registerRoute(new NavigationRoute(createHandlerBoundToURL(new URL('index.html', gameScope).href)))
registerRoute(({sameOrigin, url}) => sameOrigin && url.pathname.startsWith(gameScope.pathname)
    && /^world\/caverns\/\d+\/(LOW|MEDIUM|HIGH)\/[a-f0-9]+\.dlc$/.test(url.pathname.slice(gameScope.pathname.length)),
    new CacheFirst({cacheName: 'darkenlight-cavern-regions', plugins: [new ExpirationPlugin({maxEntries: 64})]}))

self.addEventListener('message', (event) => {
    if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting()
})
