// Le cœur de l'extension (service worker).
// Étape 1 : réglages, journal de découverte, et lien avec le Gist de Resold
// (le même que la synchro : fichier « vinted-direct.json » à côté de
// « vinted-pro.json »). Rien ne part ailleurs que sur api.github.com.

const FICHIER_RESOLD = 'vinted-pro.json';
export const FICHIER_DIRECT = 'vinted-direct.json';
const MAX_NOTES = 300;
let fileNotes = Promise.resolve();

chrome.runtime.onMessage.addListener((msg, _exp, repondre) => {
  if (msg.type === 'actif') {
    chrome.storage.local.set({ actifLe: new Date().toISOString() });
    return;
  }
  if (msg.type === 'decouverte') {
    // Une note à la fois : deux écritures en même temps s'écraseraient.
    fileNotes = fileNotes.then(() => ajouterNote(msg.note)).catch(() => {});
    return;
  }
  if (msg.type === 'tester-gist') {
    testerGist().then(repondre, (e) => repondre({ ok: false, erreur: e.message }));
    return true;
  }
});

async function ajouterNote(note) {
  const { decouverte = {} } = await chrome.storage.local.get('decouverte');
  const cle = `${note.methode} ${note.chemin}`;
  const avant = decouverte[cle] || { vu: 0 };
  decouverte[cle] = { ...note, vu: avant.vu + 1, requete: [...new Set([...(avant.requete || []), ...(note.requete || [])])] };
  const cles = Object.keys(decouverte);
  if (cles.length > MAX_NOTES) for (const c of cles.slice(0, cles.length - MAX_NOTES)) delete decouverte[c];
  await chrome.storage.local.set({ decouverte });
}

async function github(chemin, options = {}) {
  const { jeton } = await chrome.storage.local.get('jeton');
  if (!jeton) throw new Error('Colle d’abord ton code GitHub.');
  const rep = await fetch(`https://api.github.com${chemin}`, {
    ...options,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${jeton}`, 'X-GitHub-Api-Version': '2022-11-28', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (rep.status === 401) throw new Error('Code GitHub refusé ou expiré.');
  if (!rep.ok) throw new Error(`GitHub a répondu ${rep.status}.`);
  return rep.json();
}

/** Le Gist de Resold : le plus récemment modifié qui contient vinted-pro.json. */
async function gistResold() {
  const liste = await github('/gists?per_page=100');
  const siens = liste.filter((g) => g.files && g.files[FICHIER_RESOLD]).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  if (!siens.length) throw new Error('Gist de Resold introuvable : active la synchro dans Resold.');
  return siens[0].id;
}

/** Vérifie le lien avec Resold en écrivant un petit fichier d'état dans le Gist. */
async function testerGist() {
  const id = await gistResold();
  const contenu = JSON.stringify({ format: 'resold-vinted', version: 1, maj: new Date().toISOString(), etat: 'relié' });
  await github(`/gists/${id}`, { method: 'PATCH', body: JSON.stringify({ files: { [FICHIER_DIRECT]: { content: contenu } } }) });
  return { ok: true, id };
}
