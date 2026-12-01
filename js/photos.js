// Photos des articles : une vignette légère par article, gardée sur l'appareil
// (IndexedDB), jamais envoyée sur le réseau ni dans la synchro.

const BASE = 'resold-photos';
const MAGASIN = 'vignettes';
const COTE_MAX = 360; // px, le plus grand côté
const QUALITE = 0.72;

function ouvrir() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(MAGASIN);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}

async function operation(mode, faire) {
  const db = await ouvrir();
  return new Promise((ok, ko) => {
    const tx = db.transaction(MAGASIN, mode);
    const res = faire(tx.objectStore(MAGASIN));
    tx.oncomplete = () => { db.close(); ok(res && 'result' in res ? res.result : undefined); };
    tx.onerror = () => { db.close(); ko(tx.error); };
  });
}

/** Toutes les vignettes : Map id d'article → data URL. */
export async function toutesLesPhotos() {
  try {
    const db = await ouvrir();
    return await new Promise((ok) => {
      const m = new Map();
      const tx = db.transaction(MAGASIN, 'readonly');
      const req = tx.objectStore(MAGASIN).openCursor();
      req.onsuccess = () => { const c = req.result; if (c) { m.set(c.key, c.value); c.continue(); } };
      tx.oncomplete = () => { db.close(); ok(m); };
      tx.onerror = () => { db.close(); ok(m); };
    });
  } catch { return new Map(); }
}

export const enregistrerPhoto = (id, url) => operation('readwrite', (s) => s.put(url, id));
export const supprimerPhoto = (id) => operation('readwrite', (s) => s.delete(id));

/** Réduit une image choisie (fichier) en vignette JPEG (data URL). */
export async function reduirePhoto(fichier) {
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const k = Math.min(1, COTE_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', QUALITE);
  } finally {
    URL.revokeObjectURL(url);
  }
}
