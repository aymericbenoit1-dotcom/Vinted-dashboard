// Service worker : met l'application en cache pour qu'elle s'ouvre et fonctionne
// sans connexion. Les données, elles, restent dans le navigateur (localStorage).
// À chaque modification des fichiers, augmenter VERSION pour forcer la mise à jour.
const VERSION = 'v123';
const CACHE = `vinted-dashboard-${VERSION}`;
const FICHIERS = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/achats.js',
  'js/sync.js',
  'js/animations.js',
  'js/annonce.js',
  'js/plan.js',
  'js/urssaf.js',
  'js/photos.js',
  'js/vinted.js',
  'js/taches.js',
  'js/radar.js',
  'js/programme.js',
  'js/notifications.js',
  'js/notifs.js',
  'js/stats-favoris.js',
  'js/vente-boom.js',
  'js/config.js',
  'js/calculs.js',
  'js/csv.js',
  'js/exemple.js',
  'js/graphiques.js',
  'js/icones.js',
  'js/stockage.js',
  'polices/unbounded-latin-700-normal.woff2',
  'polices/manrope-latin-400-normal.woff2',
  'polices/manrope-latin-500-normal.woff2',
  'polices/manrope-latin-600-normal.woff2',
  'polices/manrope-latin-700-normal.woff2',
  'icones/icone-192.png',
  'icones/icone-512.png',
  'icones/apple-touch-icon.png',
  'icones/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((k) => k.startsWith('vinted-dashboard-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Réseau d'abord (pour recevoir les mises à jour), cache si hors ligne.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // L'API GitHub (synchro) ne passe jamais par le cache.
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((rep) => {
        if (rep.ok) {
          const copie = rep.clone();
          caches.open(CACHE).then((c) => c.put(req, copie));
        }
        return rep;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});

// Notifications envoyées par la tâche GitHub (notifications/envoyer.mjs).
self.addEventListener('push', (e) => {
  let donnees = {};
  try { donnees = e.data ? e.data.json() : {}; } catch { donnees = { corps: e.data ? e.data.text() : '' }; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(donnees.titre || 'Resold', {
      body: donnees.corps || '',
      icon: 'icones/icone-192.png',
      badge: 'icones/icone-192.png',
      data: { url: './' },
    }),
    garderNotif(donnees),
  ]));
});

/** Garde la notification pour le centre des notifications de Resold (100 dernières). */
async function garderNotif(donnees) {
  try {
    const c = await caches.open('resold-notifs');
    const r = await c.match('liste');
    const liste = r ? await r.json() : [];
    liste.unshift({ le: new Date().toISOString(), titre: donnees.titre || 'Resold', corps: donnees.corps || '' });
    await c.put('liste', new Response(JSON.stringify(liste.slice(0, 100)), { headers: { 'Content-Type': 'application/json' } }));
    const fenetres = await self.clients.matchAll({ type: 'window' });
    for (const f of fenetres) f.postMessage({ type: 'notif' });
  } catch { /* stockage indisponible : la notification s'affiche quand même */ }
}

// Un toucher sur la notification ouvre l'application (ou la ramène devant).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (fenetres.length) return fenetres[0].focus();
    return self.clients.openWindow('./');
  })());
});
