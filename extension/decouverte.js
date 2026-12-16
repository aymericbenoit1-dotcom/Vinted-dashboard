// Dans la page Vinted (monde de la page). Deux rôles :
// 1. Découverte : note quelles adresses Vinted la page appelle, avec la seule
//    structure des réponses (noms de champs, jamais les valeurs).
// 2. Agent : fait, à la demande de l'extension, les mêmes appels que la page,
//    avec ta session et les mêmes en-têtes que Vinted (gardés en mémoire dans
//    l'onglet, jamais enregistrés ni envoyés ailleurs).
(() => {
  const STATIQUE = /\.(js|css|png|jpe?g|webp|gif|svg|woff2?|ico|map|mp4)(\?|$)/i;
  const VINTED = /(^|\.)vinted\.[a-z.]+$/;
  const fetchOrigine = window.fetch;
  const adresse = (entree) => {
    if (!entree) return '';
    if (typeof entree === 'string') return entree;
    if (entree instanceof URL) return entree.href;
    return entree.url || String(entree);
  };

  // ---------- Messages vers l'extension (gardés jusqu'à ce qu'elle écoute) ----------
  const tampon = [];
  const envoyer = (note) => { tampon.push(note); if (tampon.length > 200) tampon.shift(); window.postMessage(note, location.origin); };
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.source === 'resold-pret') for (const n of tampon) window.postMessage(n, location.origin);
  });

  // ---------- En-têtes que Vinted utilise, par site (mémoire de l'onglet) ----------
  const entetes = {};
  const retenirEntetes = (url, init, req) => {
    try {
      const u = new URL(url, location.href);
      if (!VINTED.test(u.hostname)) return;
      const h = {};
      const ajouter = (src) => {
        if (!src) return;
        const liste = src instanceof Headers ? [...src.entries()] : Array.isArray(src) ? src : Object.entries(src);
        for (const [k, v] of liste) if (!/^(content-type|content-length|accept)$/i.test(k)) h[k] = v;
      };
      if (req && req.headers) ajouter(req.headers);
      if (init && init.headers) ajouter(init.headers);
      if (Object.keys(h).length) entetes[u.hostname] = { ...(entetes[u.hostname] || {}), ...h };
    } catch { /* rien */ }
  };

  // ---------- Découverte ----------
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
      if (!VINTED.test(u.hostname) || STATIQUE.test(u.pathname)) return;
      // Ton identifiant (ton dressing) et les réglages de la liste des ventes.
      const m = u.pathname.match(/\/wardrobe\/(\d+)\/items/);
      if (m && corps && Array.isArray(corps.items) && corps.items[0] && String(corps.items[0].user_id) === m[1] && corps.items[0].can_edit) envoyer({ source: 'resold-moi', id: m[1] });
      if (/current-user\/escrow-orders/.test(u.pathname)) envoyer({ source: 'resold-param-ventes', type: u.searchParams.get('type'), status: u.searchParams.get('status') });
      // Une annonce publiée ou modifiée depuis ce navigateur : synchro rapide.
      if (/^(POST|PUT|PATCH)$/i.test(String(methode)) && statut >= 200 && statut < 300 && /item_upload\/items|\/items(\/\d+)?$|\/items\/\d+\/(edit|update)/.test(u.pathname)) envoyer({ source: 'resold-annonce-modifiee' });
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

  window.fetch = async function (entree, options) {
    const url = adresse(entree);
    retenirEntetes(url, options, entree instanceof Request ? entree : null);
    const rep = await fetchOrigine.apply(this, arguments);
    try {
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
  const poserEntete = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (methode, url) {
    this.__resoldUrl = adresse(url);
    this.__resoldEntetes = {};
    this.addEventListener('load', () => {
      let j = null;
      try { j = JSON.parse(this.responseText); } catch { /* pas du JSON */ }
      noter(methode, this.__resoldUrl, this.status, j, this.__resoldCorps);
    });
    return ouvrir.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
    if (this.__resoldEntetes) this.__resoldEntetes[k] = v;
    return poserEntete.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (corps) {
    this.__resoldCorps = typeof corps === 'string' ? corps : null;
    retenirEntetes(this.__resoldUrl, { headers: this.__resoldEntetes }, null);
    return envoyerXhr.apply(this, arguments);
  };
  const donneesPage = () => {
    const el = document.getElementById('__NEXT_DATA__');
    if (el) { try { noter('DONNEES', location.href, 200, JSON.parse(el.textContent)); } catch { /* rien */ } }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', donneesPage); else donneesPage();
  noter('PAGE', location.href, 200, null);
  envoyer({ source: 'resold-actif' });

  // ---------- Agent : appels demandés par l'extension ----------
  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'resold-appel') return;
    const { id, url, methode = 'GET', corps, entetesDuSite } = e.data;
    try {
      const u = new URL(url);
      if (!VINTED.test(u.hostname)) throw new Error('adresse refusée');
      // entetesDuSite : seulement les en-têtes vus pour ce site (sinon, ceux de l'API en secours).
      const h = { ...(entetes[u.hostname] || (entetesDuSite ? {} : entetes['api.vinted.fr']) || {}), Accept: 'application/json, text/plain, */*' };
      if (corps !== undefined) h['Content-Type'] = 'application/json';
      const r = await fetchOrigine.call(window, url, { method: methode, credentials: 'include', headers: h, body: corps !== undefined ? JSON.stringify(corps) : undefined });
      let data = null;
      try { data = await r.json(); } catch { /* vide */ }
      window.postMessage({ source: 'resold-reponse', id, statut: r.status, ok: r.ok, data }, location.origin);
    } catch (err) {
      window.postMessage({ source: 'resold-reponse', id, statut: 0, ok: false, erreur: String(err && err.message || err) }, location.origin);
    }
  });
})();
