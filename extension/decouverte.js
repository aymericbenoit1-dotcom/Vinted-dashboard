// Mode découverte (dans la page Vinted) : note quelles adresses internes le
// site Vinted appelle lui-même quand tu navigues (ventes, annonces, messages…),
// pour savoir lesquelles Resold pourra lire. Il ne garde que l'adresse, la
// méthode, le code de réponse et le nom des champs, jamais leur contenu.
// Il n'envoie rien sur le réseau : il passe ces notes à l'extension.
(() => {
  const noter = (methode, url, statut, corps) => {
    try {
      const u = new URL(url, location.href);
      if (u.hostname !== location.hostname || !u.pathname.startsWith('/api/')) return;
      let champs = [];
      if (corps && typeof corps === 'object') champs = Object.keys(Array.isArray(corps) ? (corps[0] || {}) : corps).slice(0, 30);
      window.postMessage({ source: 'resold-decouverte', methode, chemin: u.pathname.replace(/\/\d{3,}(?=\/|$)/g, '/{id}'), requete: [...u.searchParams.keys()], statut, champs }, location.origin);
    } catch { /* rien */ }
  };
  const fetchOrigine = window.fetch;
  window.fetch = async function (entree, options) {
    const rep = await fetchOrigine.apply(this, arguments);
    try {
      const url = typeof entree === 'string' ? entree : entree.url;
      const methode = (options && options.method) || (entree && entree.method) || 'GET';
      if (/\/api\//.test(url)) rep.clone().json().then((j) => noter(methode, url, rep.status, j)).catch(() => noter(methode, url, rep.status, null));
    } catch { /* rien */ }
    return rep;
  };
  const ouvrir = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (methode, url) {
    this.addEventListener('load', () => {
      if (!/\/api\//.test(url)) return;
      let j = null;
      try { j = JSON.parse(this.responseText); } catch { /* pas du JSON */ }
      noter(methode, url, this.status, j);
    });
    return ouvrir.apply(this, arguments);
  };
})();
