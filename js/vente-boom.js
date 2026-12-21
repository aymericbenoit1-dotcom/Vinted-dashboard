// L'annonce d'une vente, façon « paiement reçu » : sobre, net, satisfaisant.
// Un anneau se dessine et se coche, le prix défile jusqu'à sa valeur, un reflet
// passe sur la photo. Elle reste à l'écran (capture possible) jusqu'à ce que tu
// touches l'écran ; plusieurs ventes défilent une par une.

/** Les phrases, au hasard : courtes, sans émoji. `{n}` = rang de la vente du jour. */
export const PHRASES_VENTE = [
  'Nouvelle vente.', 'Ça rentre.', 'Encore une.', 'Vendu.', 'Bien joué.', 'Joli coup.',
  'Belle vente.', 'Le compteur tourne.', 'Ka-ching.', 'Imparable.', 'Une de plus.', 'Propre.',
  'Ça tourne.', 'Et de {n}.',
];
const MULTIPLES = ['Belle série.', 'Ça s’enchaîne.', 'Plusieurs ventes d’un coup.', 'Quelle journée.'];

/** Une phrase au hasard, jamais deux fois de suite la même. `rang` remplit « Et de {n}. ». */
export function phraseVente(nb = 1, alea = Math.random, derniere = null, rang = 0) {
  const liste = (nb > 1 ? MULTIPLES : PHRASES_VENTE).filter((p) => rang > 1 || !p.includes('{n}'));
  let i = Math.floor(alea() * liste.length) % liste.length;
  const texte = (k) => liste[k].replace('{n}', String(rang));
  if (derniere && texte(i) === derniere && liste.length > 1) i = (i + 1) % liste.length;
  return texte(i);
}

const echapper = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduit = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Le prix qui défile de 0 à sa valeur (1,4 s, freinage doux). */
function defiler(el, valeur, euros) {
  if (reduit() || !Number.isFinite(valeur)) { el.textContent = euros(valeur); return; }
  const debut = performance.now();
  const duree = 1400;
  const pas = (t) => {
    const x = Math.min(1, (t - debut) / duree);
    const e = 1 - (1 - x) ** 4;
    el.textContent = euros(Math.round(valeur * e * 100) / 100);
    if (x < 1 && el.isConnected) requestAnimationFrame(pas);
  };
  setTimeout(() => requestAnimationFrame(pas), 520);
}

/** Une gerbe d'étincelles fines autour de l'anneau, une seule fois. */
function etincelles(racine) {
  if (reduit()) return;
  for (let k = 0; k < 18; k++) {
    const s = document.createElement('i');
    s.className = 'vb-eclat';
    const angle = (k / 18) * Math.PI * 2 + Math.random() * 0.2;
    const dist = 46 + Math.random() * 30;
    racine.appendChild(s);
    s.animate([
      { transform: 'translate(-50%, -50%) scale(0)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(angle) * dist}px), calc(-50% + ${Math.sin(angle) * dist}px)) scale(1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(calc(-50% + ${Math.cos(angle) * dist * 1.25}px), calc(-50% + ${Math.sin(angle) * dist * 1.25}px)) scale(.2)`, opacity: 0 },
    ], { duration: 900, delay: 620, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'both' });
  }
}

/** Le contenu d'une vente dans l'annonce. */
function carte(v, { euros, phrase, rang, quand, index, total, contexte }) {
  return `
    <div class="vb-haut">
      <span class="vb-sur">Nouvelle vente${total > 1 ? ` · ${index + 1} / ${total}` : ''}</span>
      <span class="vb-quand">${echapper(quand)}</span>
    </div>
    <div class="vb-visuel">
      ${v.photo ? `<div class="vb-photo"><img src="${echapper(v.photo)}" alt="" referrerpolicy="no-referrer"><span class="vb-reflet" aria-hidden="true"></span></div>` : '<div class="vb-photo vide" aria-hidden="true"></div>'}
      <div class="vb-sceau" aria-hidden="true">
        <svg viewBox="0 0 64 64"><circle class="vb-cercle" cx="32" cy="32" r="28"/><path class="vb-coche" d="M20 33 l8 8 l16 -18"/></svg>
      </div>
    </div>
    <p class="vb-phrase">${echapper(phrase)}</p>
    <p class="vb-titre">${echapper(v.titre)}</p>
    <p class="vb-prix" data-vb-prix="${Number.isFinite(v.prix) ? v.prix : ''}">${euros(0)}</p>
    <div class="vb-puces">
      ${Number.isFinite(v.benefice) ? `<span class="vb-puce forte">+${euros(v.benefice)} de bénéfice${v.prix > 0 ? ` · ${Math.round((v.benefice / v.prix) * 100)} %` : ''}</span>` : '<span class="vb-puce">Bénéfice à compléter (coût)</span>'}
      ${rang ? `<span class="vb-puce">${echapper(rang)}</span>` : ''}
    </div>
    ${contexte ? `<div class="vb-contexte">${contexte}</div>` : ''}`;
}

/**
 * Affiche l'annonce. `ventes` : [{ titre, prix, photo, benefice }].
 * options : euros (format), phrase (texte), rang (« 2e vente aujourd'hui »),
 * quand (« lun. 21 déc. · 12:04 »), contexte (HTML : chiffres du jour et du mois).
 */
export function afficherVentes(ventes, { euros, phrase, rang = '', quand = '', contexte = '' } = {}) {
  if (!ventes.length) return;
  document.querySelector('.vente-boom')?.remove();
  const el = document.createElement('div');
  el.className = `vente-boom${reduit() ? ' calme' : ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="vb-halo" aria-hidden="true"></div><div class="vb-scene"></div><p class="vb-indice">Touche l’écran pour ${ventes.length > 1 ? 'continuer' : 'fermer'}</p>`;
  document.body.appendChild(el);
  document.body.classList.add('sans-defilement');
  let i = 0;
  let pret = 0;
  const montrer = () => {
    const v = ventes[i];
    const scene = el.querySelector('.vb-scene');
    scene.innerHTML = `<div class="vb-carte">${carte(v, { euros, phrase, rang, quand, index: i, total: ventes.length, contexte: i === ventes.length - 1 ? contexte : '' })}</div>`;
    el.setAttribute('aria-label', `${phrase} ${v.titre}, ${euros(v.prix)}`);
    el.querySelector('.vb-indice').textContent = i < ventes.length - 1 ? 'Touche l’écran pour la vente suivante' : 'Touche l’écran pour fermer';
    defiler(scene.querySelector('.vb-prix'), v.prix, euros);
    etincelles(scene.querySelector('.vb-sceau'));
    pret = performance.now() + 700; // un toucher trop tôt ne ferme rien
    try { navigator.vibrate?.([18, 60, 28]); } catch { /* pas de vibreur */ }
  };
  const fermer = () => {
    el.classList.add('sortie');
    document.body.classList.remove('sans-defilement');
    setTimeout(() => el.remove(), reduit() ? 0 : 280);
  };
  el.addEventListener('click', () => {
    if (performance.now() < pret) return;
    if (i < ventes.length - 1) { i += 1; montrer(); } else fermer();
  });
  document.addEventListener('keydown', function echap(e) {
    if (!el.isConnected) { document.removeEventListener('keydown', echap); return; }
    if (e.key === 'Escape') { fermer(); document.removeEventListener('keydown', echap); }
  });
  montrer();
}
