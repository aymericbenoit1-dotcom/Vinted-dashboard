// Dans l'onglet Vinted, côté extension : relaie entre la page et l'extension.
const attentes = new Map();

window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data) return;
  const d = e.data;
  if (d.source === 'resold-reponse') { const f = attentes.get(d.id); if (f) { attentes.delete(d.id); f(d); } return; }
  if (d.source === 'resold-actif') { chrome.runtime.sendMessage({ type: 'actif', page: location.pathname }).catch(() => {}); return; }
  if (d.source === 'resold-annonce-modifiee') { chrome.runtime.sendMessage({ type: 'annonce-modifiee' }).catch(() => {}); return; }
  if (d.source === 'resold-moi') { chrome.runtime.sendMessage({ type: 'moi', id: d.id }).catch(() => {}); return; }
  if (d.source === 'resold-param-ventes') { chrome.runtime.sendMessage({ type: 'param-ventes', valeurs: { type: d.type, status: d.status } }).catch(() => {}); return; }
  if (d.source !== 'resold-decouverte') return;
  const { methode, chemin, requete, statut, champs, forme, formeEnvoyee } = d;
  chrome.runtime.sendMessage({ type: 'decouverte', note: { methode, chemin, requete, statut, champs, forme, formeEnvoyee, le: new Date().toISOString() } }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, _exp, repondre) => {
  if (msg.type === 'ping') { repondre({ ok: true, page: location.pathname }); return; }
  if (msg.type === 'appel') {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const minuterie = setTimeout(() => { attentes.delete(id); repondre({ ok: false, statut: 0, erreur: 'pas de réponse' }); }, 30000);
    attentes.set(id, (r) => { clearTimeout(minuterie); repondre(r); });
    window.postMessage({ source: 'resold-appel', id, url: msg.url, methode: msg.methode, corps: msg.corps, entetesDuSite: msg.entetesDuSite }, location.origin);
    return true;
  }
});

// Prête : la page renvoie les notes prises avant que l'extension écoute.
window.postMessage({ source: 'resold-pret' }, location.origin);
