/* Uygulama dosyalarını telefonda saklar: internet yokken de açılır.
 * Önce ağdan dener (güncel sürüm), olmazsa saklanmış kopyayı verir. Google istekleri hiç saklanmaz.
 * Ayrıca Firebase anlık bildirimlerini (uygulama kapalıyken) gösterir. */
const ONBELLEK = 'imalatkontrol-v4';
const DOSYALAR = ['./', 'index.html', 'app.js', 'styles.css', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

// ---- anlık bildirim (Firebase Cloud Messaging) ----
try {
  importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
  firebase.initializeApp({
    apiKey: 'AIzaSyDdh4C-F6eAkvGaqclD1Kx2R2E8Gs3tLD8', authDomain: 'imalat-kontrol.firebaseapp.com',
    projectId: 'imalat-kontrol', storageBucket: 'imalat-kontrol.firebasestorage.app',
    messagingSenderId: '201296994690', appId: '1:201296994690:web:4cd2e28cebc323b7556f9b'
  });
  // "notification" içeren mesajları Firebase kendisi gösterir; tıklanınca davetler sayfası açılır
  firebase.messaging();
} catch (e) { /* internet yokken ilk kurulum: bildirimler sonra çalışır */ }

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const hedef = new URL('./#/davetler', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const w = l.find(c => c.url.startsWith(self.registration.scope));
    if (w) { w.navigate(hedef).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(hedef);
  }));
});

self.addEventListener('install', e => {
  e.waitUntil(caches.open(ONBELLEK).then(c => c.addAll(DOSYALAR)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== ONBELLEK).map(x => caches.delete(x))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => {
      const kopya = r.clone();
      caches.open(ONBELLEK).then(c => c.put(e.request, kopya));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
