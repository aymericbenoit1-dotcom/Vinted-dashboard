// Côté extension, dans l'onglet Vinted : relaie les notes de découverte vers
// l'extension, et (étape suivante) lira tes données quand l'extension le demande.
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data) return;
  if (e.data.source === 'resold-actif') { chrome.runtime.sendMessage({ type: 'actif', page: location.pathname }).catch(() => {}); return; }
  if (e.data.source !== 'resold-decouverte') return;
  const { methode, chemin, requete, statut, champs, forme, formeEnvoyee } = e.data;
  chrome.runtime.sendMessage({ type: 'decouverte', note: { methode, chemin, requete, statut, champs, forme, formeEnvoyee, le: new Date().toISOString() } }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, _exp, repondre) => {
  if (msg.type === 'ping') { repondre({ ok: true, page: location.pathname }); return; }
  // La lecture des ventes et annonces arrive à l'étape 2, une fois les adresses
  // de Vinted confirmées par la découverte.
  if (msg.type === 'collecter') { repondre({ ok: false, raison: 'pas encore disponible' }); }
});

// Prête : la page renvoie les notes prises avant que l'extension écoute.
window.postMessage({ source: 'resold-pret' }, location.origin);
