// Graphiques SVG faits main : barres groupées (CA / bénéfice net par mois)
// et barres horizontales (ancienneté du stock). Infobulle au survol et au toucher.

const NS = 'http://www.w3.org/2000/svg';

function el(nom, attrs = {}, parent) {
  const e = document.createElementNS(NS, nom);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

/** Graduations « rondes » couvrant [min, max]. */
function graduations(min, max, nb = 4) {
  if (min === max) max = min + 1;
  const brut = (max - min) / nb;
  const p = 10 ** Math.floor(Math.log10(brut));
  const pas = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= brut);
  const debut = Math.floor(min / pas) * pas;
  const fin = Math.ceil(max / pas) * pas;
  const res = [];
  for (let v = debut; v <= fin + pas / 2; v += pas) res.push(Math.round(v * 100) / 100);
  return res;
}

function infobulle(conteneur) {
  let tip = conteneur.querySelector('.infobulle');
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'infobulle';
    tip.setAttribute('role', 'status');
    conteneur.appendChild(tip);
  }
  return {
    montrer(html, x, y) {
      tip.innerHTML = html;
      tip.style.display = 'block';
      const largeur = conteneur.clientWidth;
      const w = tip.offsetWidth;
      tip.style.left = `${Math.min(Math.max(0, x - w / 2), largeur - w)}px`;
      tip.style.top = `${Math.max(0, y - tip.offsetHeight - 8)}px`;
    },
    cacher() { tip.style.display = 'none'; },
  };
}

/**
 * Barres groupées.
 * donnees : [{ etiquette, valeurs: [v1, v2…], detail: html }]
 * series : [{ nom, classe }] — la classe porte la couleur (CSS).
 */
export function barresGroupees(conteneur, donnees, series, formatValeur) {
  conteneur.innerHTML = '';
  conteneur.classList.add('graphique');
  if (!donnees.length) {
    conteneur.innerHTML = '<p class="vide">Aucune donnée sur cette période.</p>';
    return;
  }
  const L = Math.max(320, conteneur.clientWidth || 640);
  const H = 260;
  const marge = { haut: 12, droite: 8, bas: 28, gauche: 56 };
  const toutes = donnees.flatMap((d) => d.valeurs);
  const ticks = graduations(Math.min(0, ...toutes), Math.max(0, ...toutes));
  const vMin = ticks[0];
  const vMax = ticks[ticks.length - 1];
  const hUtile = H - marge.haut - marge.bas;
  const y = (v) => marge.haut + ((vMax - v) / (vMax - vMin)) * hUtile;
  const lUtile = L - marge.gauche - marge.droite;
  const bande = lUtile / donnees.length;
  const espaceGroupe = Math.min(16, bande * 0.25);
  const lBarre = Math.max(2, Math.min(28, (bande - espaceGroupe - 2 * (series.length - 1)) / series.length));

  const svg = el('svg', { viewBox: `0 0 ${L} ${H}`, width: '100%', height: H, role: 'img' }, conteneur);
  const gGrille = el('g', { class: 'grille' }, svg);
  for (const t of ticks) {
    el('line', { x1: marge.gauche, x2: L - marge.droite, y1: y(t), y2: y(t), class: t === 0 ? 'zero' : '' }, gGrille);
    const txt = el('text', { x: marge.gauche - 6, y: y(t) + 4, 'text-anchor': 'end', class: 'axe' }, gGrille);
    txt.textContent = formatValeur(t, true);
  }
  const pasEtiquette = Math.ceil(donnees.length / Math.floor(lUtile / 44));
  const tip = infobulle(conteneur);

  donnees.forEach((d, i) => {
    const x0 = marge.gauche + i * bande + (bande - (lBarre * series.length + 2 * (series.length - 1))) / 2;
    d.valeurs.forEach((v, s) => {
      const haut = y(Math.max(0, v));
      const bas = y(Math.min(0, v));
      const h = Math.max(v === 0 ? 0 : 1, bas - haut);
      const x = x0 + s * (lBarre + 2);
      const r = Math.min(4, lBarre / 2, h);
      // Extrémité arrondie côté valeur, côté zéro droit.
      const chemin = v >= 0
        ? `M${x},${haut + h} V${haut + r} Q${x},${haut} ${x + r},${haut} H${x + lBarre - r} Q${x + lBarre},${haut} ${x + lBarre},${haut + r} V${haut + h} Z`
        : `M${x},${haut} V${haut + h - r} Q${x},${haut + h} ${x + r},${haut + h} H${x + lBarre - r} Q${x + lBarre},${haut + h} ${x + lBarre},${haut + h - r} V${haut} Z`;
      el('path', { d: chemin, class: `barre ${series[s].classe} ${v < 0 ? 'neg' : ''}`, style: `--i:${i}` }, svg);
    });
    if (i % pasEtiquette === 0) {
      const txt = el('text', { x: marge.gauche + i * bande + bande / 2, y: H - 8, 'text-anchor': 'middle', class: 'axe' }, svg);
      txt.textContent = d.etiquette;
    }
    // Zone de survol plus large que les barres.
    const zone = el('rect', { x: marge.gauche + i * bande, y: marge.haut, width: bande, height: hUtile, class: 'zone-survol', tabindex: 0 }, svg);
    const montrer = () => {
      const echelle = conteneur.clientWidth / L;
      tip.montrer(d.detail, (marge.gauche + i * bande + bande / 2) * echelle, y(Math.max(0, ...d.valeurs)) * echelle);
      zone.classList.add('active');
    };
    const cacher = () => { tip.cacher(); zone.classList.remove('active'); };
    zone.addEventListener('pointerenter', montrer);
    zone.addEventListener('pointerleave', cacher);
    zone.addEventListener('focus', montrer);
    zone.addEventListener('blur', cacher);
  });
}

/** Barres horizontales, une seule série. donnees : [{ etiquette, valeur, texte }] */
export function barresHorizontales(conteneur, donnees, classe) {
  conteneur.innerHTML = '';
  conteneur.classList.add('graphique', 'horizontal');
  const max = Math.max(1, ...donnees.map((d) => d.valeur));
  for (const d of donnees) {
    const ligne = document.createElement('div');
    ligne.className = 'ligne-barre';
    ligne.innerHTML = `
      <span class="etiquette">${d.etiquette}</span>
      <span class="piste"><span class="remplissage ${classe}" style="width:${(d.valeur / max) * 100}%"></span></span>
      <span class="valeur">${d.texte}</span>`;
    conteneur.appendChild(ligne);
  }
}

/**
 * Courbes (cumul depuis le début). Mêmes données que `barresGroupees` :
 * [{ etiquette, valeurs: [v1, v2…], detail }], series : [{ nom, classe }].
 */
export function courbes(conteneur, donnees, series, formatValeur) {
  conteneur.innerHTML = '';
  conteneur.classList.add('graphique');
  if (donnees.length < 2) {
    conteneur.innerHTML = '<p class="vide">Pas encore assez de données pour tracer une courbe.</p>';
    return;
  }
  const L = Math.max(320, conteneur.clientWidth || 640);
  const H = Number(conteneur.dataset.hauteur) || 240;
  const marge = { haut: 14, droite: 12, bas: 28, gauche: 56 };
  const toutes = donnees.flatMap((d) => d.valeurs);
  const ticks = graduations(Math.min(0, ...toutes), Math.max(0, ...toutes));
  const vMin = ticks[0];
  const vMax = ticks[ticks.length - 1];
  const hUtile = H - marge.haut - marge.bas;
  const lUtile = L - marge.gauche - marge.droite;
  const x = (i) => marge.gauche + (i / (donnees.length - 1)) * lUtile;
  const y = (v) => marge.haut + ((vMax - v) / (vMax - vMin)) * hUtile;

  const svg = el('svg', { viewBox: `0 0 ${L} ${H}`, width: '100%', height: H, role: 'img' }, conteneur);
  const gGrille = el('g', { class: 'grille' }, svg);
  for (const t of ticks) {
    el('line', { x1: marge.gauche, x2: L - marge.droite, y1: y(t), y2: y(t), class: t === 0 ? 'zero' : '' }, gGrille);
    const txt = el('text', { x: marge.gauche - 6, y: y(t) + 4, 'text-anchor': 'end', class: 'axe' }, gGrille);
    txt.textContent = formatValeur(t, true);
  }
  series.forEach((serie, s) => {
    const points = donnees.map((d, i) => `${x(i)},${y(d.valeurs[s])}`);
    el('path', { d: `M${points.join(' L')} L${x(donnees.length - 1)},${y(0)} L${x(0)},${y(0)} Z`, class: `aire ${serie.classe}` }, svg);
    el('path', { d: `M${points.join(' L')}`, class: `courbe ${serie.classe}` }, svg);
    const dernier = donnees[donnees.length - 1];
    if (donnees.length <= 16) {
      donnees.forEach((d, i) => el('circle', { cx: x(i), cy: y(d.valeurs[s]), r: 2.5, class: `point petit ${serie.classe}` }, svg));
    }
    el('circle', { cx: x(donnees.length - 1), cy: y(dernier.valeurs[s]), r: 4.5, class: `point ${serie.classe}` }, svg);
  });
  const pas = Math.ceil(donnees.length / Math.floor(lUtile / 50));
  donnees.forEach((d, i) => {
    // Dates comptées depuis la fin : la dernière est toujours lisible, sans chevauchement.
    if ((donnees.length - 1 - i) % pas === 0) {
      const t = el('text', { x: x(i), y: H - 8, 'text-anchor': i === 0 ? 'start' : i === donnees.length - 1 ? 'end' : 'middle', class: 'axe' }, svg);
      t.textContent = d.etiquette;
    }
  });
  // Survol : une bande par point.
  const tip = infobulle(conteneur);
  const ligne = el('line', { y1: marge.haut, y2: marge.haut + hUtile, class: 'repere', style: 'display:none' }, svg);
  const largeurBande = lUtile / Math.max(1, donnees.length - 1);
  donnees.forEach((d, i) => {
    const zone = el('rect', { x: x(i) - largeurBande / 2, y: marge.haut, width: largeurBande, height: hUtile, class: 'zone-survol', tabindex: 0 }, svg);
    const montrer = () => {
      ligne.setAttribute('x1', x(i));
      ligne.setAttribute('x2', x(i));
      ligne.style.display = '';
      const echelle = conteneur.clientWidth / L;
      tip.montrer(d.detail, x(i) * echelle, y(Math.max(...d.valeurs)) * echelle);
    };
    const cacher = () => { tip.cacher(); ligne.style.display = 'none'; };
    zone.addEventListener('pointerenter', montrer);
    zone.addEventListener('pointerleave', cacher);
    zone.addEventListener('focus', montrer);
    zone.addEventListener('blur', cacher);
  });
}
