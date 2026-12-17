const cacheName = 'crisostomo-recovery-v1';
const scope = new URL(self.registration.scope);
const offlinePage = new URL(scope.pathname === '/' ? 'offline' : 'offline.html', scope).href;
const offlineStyles = new URL('recovery.css', scope).href;

self.addEventListener('install', event => {
    event.waitUntil(caches.open(cacheName).then(cache =>
        cache.addAll([offlinePage, offlineStyles].map(path => new Request(path, { cache: 'reload' })))
    ));
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter(name => name.startsWith('crisostomo-recovery-') && name !== cacheName)
            .map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    const { request } = event;
    const url = new URL(request.url);
    if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || request.method !== 'GET') return;
    const route = url.pathname.slice(scope.pathname.length);

    if (url.href === offlineStyles && request.destination === 'style') {
        event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(offlineStyles)) || fetch(request)));
    } else if (request.mode === 'navigate' && request.destination === 'document' &&
        route !== 'api' && !route.startsWith('api/')) {
        event.respondWith(fetch(request, { signal: AbortSignal.timeout(8000) }).catch(async () => {
            const cache = await caches.open(cacheName);
            return (await cache.match(offlinePage)) || Response.error();
        }));
    }
});
