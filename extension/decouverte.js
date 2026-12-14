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
  // La structure d'une réponse : les noms de champs et leur type, sur 5 niveaux.
  // Valeurs gardées seulement pour les champs de type « code » (type, status,
  // entry_type…), courts, qui disent de quoi il s'agit sans rien de personnel.
  const CODE = /(^|_)(type|status|state|kind|code|entry_type|category|action|reason)$/i;
  const structure = (v, prof = 0) => {
    if (Array.isArray(v)) return v.length ? [structure(v[0], prof)] : [];
    if (v && typeof v === 'object') {
      if (prof >= 5) return '{…}';
      const o = {};
      for (const [k, x] of Object.entries(v).slice(0, 40)) {
        o[k] = CODE.test(k) && (typeof x === 'string' || typeof x === 'number') && String(x).length <= 40 ? `=${x}` : structure(x, prof + 1);
      }
      return o;
    }
    return v === null ? 'null' : typeof v;
  };
  const noter = (methode, url, statut, corps, envoye) => {
    try {
      const u = new URL(url, location.href);
      if (!/(^|\.)vinted\.[a-z.]+$/.test(u.hostname) || STATIQUE.test(u.pathname)) return;
      let champs = [];
      if (corps && typeof corps === 'object') champs = Object.keys(Array.isArray(corps) ? (corps[0] || {}) : corps).slice(0, 30);
      const forme = corps && typeof corps === 'object' ? structure(corps) : null;
      let formeEnvoyee = null;
      if (envoye) { try { formeEnvoyee = structure(typeof envoye === 'string' ? JSON.parse(envoye) : envoye); } catch { formeEnvoyee = 'non-JSON'; } }
      envoyer({
        source: 'resold-decouverte', methode: String(methode || 'GET').toUpperCase(),
        chemin: `${u.hostname === location.hostname ? '' : u.hostname}${u.pathname.replace(/\/\d{3,}(?=\/|$|-)/g, '/{id}')}`,
        requete: [...u.searchParams.keys()], statut, champs, forme, formeEnvoyee,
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
      const envoye = options && options.body;
      if (type.includes('json')) rep.clone().json().then((j) => noter(methode, url, rep.status, j, envoye)).catch(() => noter(methode, url, rep.status, null, envoye));
      else noter(methode, url, rep.status, null, envoye);
    } catch { /* rien */ }
    return rep;
  };
  const ouvrir = XMLHttpRequest.prototype.open;
  const envoyerXhr = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (methode, url) {
    this.addEventListener('load', () => {
      let j = null;
      try { j = JSON.parse(this.responseText); } catch { /* pas du JSON */ }
      noter(methode, adresse(url), this.status, j, this.__resoldCorps);
    });
    return ouvrir.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (corps) {
    this.__resoldCorps = typeof corps === 'string' ? corps : null;
    return envoyerXhr.apply(this, arguments);
  };
  // Les données que la page apporte avec elle (page « Mes commandes » par exemple).
  const donneesPage = () => {
    const el = document.getElementById('__NEXT_DATA__');
    if (el) { try { noter('DONNEES', location.href, 200, JSON.parse(el.textContent)); } catch { /* rien */ } }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', donneesPage); else donneesPage();
  // La page elle-même (données intégrées au chargement).
  noter('PAGE', location.href, 200, null);
  window.postMessage({ source: 'resold-actif' }, location.origin);
})();
