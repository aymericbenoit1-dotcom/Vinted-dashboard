// Service worker : met l'application en cache pour qu'elle s'ouvre et fonctionne
// sans connexion. Les données, elles, restent dans le navigateur (localStorage).
// À chaque modification des fichiers, augmenter VERSION pour forcer la mise à jour.
const VERSION = 'v11';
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
