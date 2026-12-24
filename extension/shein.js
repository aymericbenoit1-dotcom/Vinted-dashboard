// Dans un onglet Shein ouvert par l'extension pour le radar : lit les produits
// affichés (titre, prix, photo, lien), comme tu les vois. Aucun clic, aucun
// achat, aucun compte : la page est seulement parcourue vers le bas pour que
// les produits se chargent, puis lue.
(() => {
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const nombre = (t) => {
    const n = Number(String(t).replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };

  /** Une page de vérification (captcha) plutôt que des produits ? */
  function captcha() {
    const t = `${location.href} ${document.title} ${(document.body && document.body.innerText || '').slice(0, 3000)}`.toLowerCase();
    return /captcha|risk\/challenge|vérification de sécurité|verification de securite|êtes-vous un robot|are you a robot|slide to verify|faites glisser/.test(t);
  }

  function photoDe(img) {
    if (!img) return null;
    const cands = [img.getAttribute('data-src'), img.getAttribute('src'), img.getAttribute('data-original')].filter(Boolean);
    const bonne = cands.find((u) => !/^data:/.test(u) && !/placeholder|bg-grey|loading/i.test(u));
    if (!bonne) return null;
    return bonne.startsWith('//') ? `https:${bonne}` : bonne;
  }

  /** La carte d'un produit : le plus petit bloc autour du lien qui contient un prix. */
  function carteDe(a) {
    let el = a;
    for (let i = 0; i < 6 && el; i += 1) {
      if (/\d[.,]\d{2}\s?€|€\s?\d/.test(el.innerText || '')) return el;
      el = el.parentElement;
    }
    return a;
  }

  /**
   * Les prix d'une carte, sans les montants d'économie (« Économiser 10,13 € »,
   * « -10,13 € », « 10,13 € de réduction ») ni l'écart entre deux autres prix
   * (prix barré − prix soldé), qui passait pour le prix payé.
   */
  function prixDeCarte(texte) {
    const lus = [];
    for (const x of texte.matchAll(/(\d{1,3}(?:[.,]\d{2}))\s?€|€\s?(\d{1,3}(?:[.,]\d{2}))/g)) {
      const v = nombre(x[1] || x[2]);
      if (v === null || v <= 0) continue;
      const avant = texte.slice(Math.max(0, x.index - 24), x.index);
      const apres = texte.slice(x.index + x[0].length, x.index + x[0].length + 16);
      if (/([ée]conomi|save|saving|off|r[ée]duc|remise|jusqu|up to|coupon|bon d)[^\d]*$/i.test(avant) || /-\s*$/.test(avant)) continue;
      if (/^\s*(de\s+)?(r[ée]duc|remise|off|[ée]conomi)/i.test(apres)) continue;
      lus.push(v);
    }
    // Trois montants dont l'un est la somme des deux autres (barré = soldé + économie) :
    // on écarte le dernier affiché des deux petits, Shein montrant le prix soldé d'abord.
    const c = lus.map((v) => Math.round(v * 100));
    const ecartes = new Set();
    for (let a = 0; a < c.length; a += 1) for (let i = 0; i < c.length; i += 1) for (let j = i + 1; j < c.length; j += 1) {
      if (a !== i && a !== j && c[i] + c[j] === c[a]) ecartes.add(j);
    }
    return lus.filter((_, i) => !ecartes.has(i));
  }

  function lire() {
    const vus = new Map();
    for (const a of document.querySelectorAll('a[href*="-p-"]')) {
      const href = a.getAttribute('href') || '';
      const m = href.match(/-p-(\d{4,})(?:-cat-\d+)?\.html/);
      if (!m || vus.has(m[1])) continue;
      const carte = carteDe(a);
      const texte = carte.innerText || '';
      const prix = prixDeCarte(texte);
      if (!prix.length) continue;
      const img = carte.querySelector('img');
      const titre = (a.getAttribute('aria-label') || (img && img.getAttribute('alt')) || a.getAttribute('title') || '').trim();
      const vendus = (texte.match(/(\d[\d\s.,]*\s?k?\+?)\s*(?:vendus?|sold)/i) || [])[1] || null;
      // Note globale (une décimale, de 1 à 5, jamais suivie de « € ») et nombre d'avis s'il est affiché.
      const etoiles = carte.querySelector('[aria-label*="étoile" i], [aria-label*="star" i], [class*="rate" i], [class*="star" i]');
      const noteTexte = (etoiles && (etoiles.getAttribute('aria-label') || etoiles.innerText)) || texte;
      const mNote = noteTexte.match(/(?:^|[^\d.,])([1-5][.,]\d)(?![\d])(?!\s?€)/);
      const mAvis = texte.match(/\((\d[\d\s.,]*k?\+?)\)/i);
      // Entrepôt UE, quand Shein l'écrit sur la carte (sinon : inconnu, à vérifier sur la fiche).
      const ue = /entrep[ôo]t\s*(ue|europ|local)|eu\s*warehouse|exp[ée]di[ée]?\s*(depuis|de)\s*l.?(ue|europe)|stock\s*(ue|europ)/i.test(texte) ? true : null;
      vus.set(m[1], {
        id: m[1],
        titre: titre.slice(0, 160),
        prix: Math.min(...prix), // le prix payé (soldé s'il y en a un)
        prixBarre: prix.length > 1 ? Math.max(...prix) : null,
        photo: photoDe(img),
        lien: new URL(href, location.href).href.split('?')[0],
        vendus: vendus ? vendus.trim() : null,
        note: mNote ? nombre(mNote[1]) : null,
        avis: mAvis ? mAvis[1].trim() : null,
        ue,
      });
      if (vus.size >= 120) break;
    }
    return [...vus.values()];
  }

  chrome.runtime.onMessage.addListener((msg, _exp, repondre) => {
    if (msg.type === 'ping-shein') { repondre({ ok: true }); return; }
    if (msg.type !== 'lire-shein') return;
    (async () => {
      if (captcha()) { repondre({ ok: false, captcha: true, url: location.href }); return; }
      // Descendre doucement : Shein charge les produits au fil du défilement.
      for (let i = 0; i < 6; i += 1) {
        window.scrollBy(0, window.innerHeight * 1.4);
        await pause(900 + Math.random() * 700);
      }
      await pause(800);
      const produits = lire();
      window.scrollTo(0, 0);
      repondre({ ok: true, produits, captcha: !produits.length && captcha(), url: location.href, titre: document.title, liens: document.querySelectorAll('a[href*="-p-"]').length });
    })();
    return true;
  });
})();
