// Mode découverte (dans la page Vinted) : note quelles adresses du site Vinted
// la page appelle elle-même quand tu navigues (ventes, annonces, messages…),
// pour savoir lesquelles Resold pourra lire. Il ne garde que l'adresse, la
// méthode, le code de réponse et le nom des champs, jamais leur contenu.
// Il n'envoie rien sur le réseau : il passe ces notes à l'extension.
(() => {
  const STATIQUE = /\.(js|css|png|jpe?g|webp|gif|svg|woff2?|ico|map|mp4)(\?|$)/i;
  const adresse = (entree) => {
    if (!entree) return '';
    if (typeof entree === 'string') return entree;
    if (entree instanceof URL) return entree.href;
    return entree.url || String(entree);
  };
  // Les premières notes peuvent partir avant que l'extension écoute : on les
  // garde, et on les renvoie quand elle se signale prête.
  const tampon = [];
  const envoyer = (note) => { tampon.push(note); if (tampon.length > 200) tampon.shift(); window.postMessage(note, location.origin); };
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.source === 'resold-pret') for (const n of tampon) window.postMessage(n, location.origin);
  });
  const noter = (methode, url, statut, corps) => {
    try {
      const u = new URL(url, location.href);
      if (!/(^|\.)vinted\.[a-z.]+$/.test(u.hostname) || STATIQUE.test(u.pathname)) return;
      let champs = [];
      if (corps && typeof corps === 'object') champs = Object.keys(Array.isArray(corps) ? (corps[0] || {}) : corps).slice(0, 30);
      envoyer({
        source: 'resold-decouverte', methode: String(methode || 'GET').toUpperCase(),
        chemin: `${u.hostname === location.hostname ? '' : u.hostname}${u.pathname.replace(/\/\d{3,}(?=\/|$|-)/g, '/{id}')}`,
        requete: [...u.searchParams.keys()], statut, champs,
      });
    } catch { /* rien */ }
  };
  const fetchOrigine = window.fetch;
  window.fetch = async function (entree, options) {
    const rep = await fetchOrigine.apply(this, arguments);
    try {
      const url = adresse(entree);
      const methode = (options && options.method) || (entree && entree.method) || 'GET';
      const type = rep.headers.get('content-type') || '';
      if (type.includes('json')) rep.clone().json().then((j) => noter(methode, url, rep.status, j)).catch(() => noter(methode, url, rep.status, null));
      else noter(methode, url, rep.status, null);
    } catch { /* rien */ }
    return rep;
  };
  const ouvrir = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (methode, url) {
    this.addEventListener('load', () => {
      let j = null;
      try { j = JSON.parse(this.responseText); } catch { /* pas du JSON */ }
      noter(methode, adresse(url), this.status, j);
    });
    return ouvrir.apply(this, arguments);
  };
  // La page elle-même (données intégrées au chargement).
  noter('PAGE', location.href, 200, null);
  window.postMessage({ source: 'resold-actif' }, location.origin);
})();
