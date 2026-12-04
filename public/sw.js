// Service worker of the installed app. It keeps the app shell available when
// the network is slow or gone; the API and the chat socket are never cached.
const CACHE = 'kurlik-v2';
const STATIC = /^\/(assets|fonts|icons|smileys|landing)\//;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((names) => Promise.all(
                names.filter((name) => name !== CACHE).map((name) => caches.delete(name)),
            ))
            .then(() => self.clients.claim()),
    );
});

const putInCache = async (request, response) => {
    if (response.ok) {
        const cache = await caches.open(CACHE);
        await cache.put(request, response.clone());
    }
    return response;
};

self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin
        || url.pathname.startsWith('/api/')) {
        return;
    }

    // Pages: fresh from the network, the cached shell when it is unreachable.
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then((response) => putInCache('/', response))
                .catch(() => caches.match('/')),
        );
        return;
    }

    // Static files rarely change: answer from the cache and refresh it behind.
    if (STATIC.test(url.pathname)) {
        event.respondWith(
            caches.match(request).then((cached) => {
                const fresh = fetch(request).then((response) => putInCache(request, response));
                return cached || fresh;
            }),
        );
    }
});

// A new message for someone who does not have the chat open.
self.addEventListener('push', (event) => {
    const message = event.data ? event.data.json() : {};
    event.waitUntil(
        self.registration.showNotification(message.title || 'Kurlik', {
            body: message.body || 'New message',
            tag: message.tag,
            icon: '/icons/icon-192.png',
            badge: '/favicon.png',
        }),
    );
});

// A click on the notification brings the messenger to the front.
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
            const messenger = windows
                .find((client) => new URL(client.url).pathname === '/messenger');
            if (messenger) {
                return messenger.focus();
            }
            if (windows[0]) {
                return windows[0].navigate('/messenger').then((client) => client?.focus());
            }
            return self.clients.openWindow('/messenger');
        }),
    );
});
