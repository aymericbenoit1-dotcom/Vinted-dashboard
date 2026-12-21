// L'annonce d'une vente : plein écran, une phrase au hasard, la photo, le prix,
// une pluie de billets. S'éteint toute seule, ou d'un toucher.

export const PHRASES_VENTE = [
  ['💥', 'BOOM ! Nouvelle vente'],
  ['💸', 'Ka-ching !'],
  ['🔥', 'Et une de plus !'],
  ['🚀', 'Ça décolle !'],
  ['🥳', 'VENDU !'],
  ['🤑', 'Ça rentre !'],
  ['⚡', 'Vendu en un éclair'],
  ['👑', 'Le dressing frappe encore'],
  ['🍾', 'On sabre le champagne'],
  ['🎯', 'Dans le mille !'],
  ['💰', 'Le compteur tourne'],
  ['✨', 'Magique : vendu !'],
  ['🛍️', 'Encore une qui part'],
  ['🏆', 'Machine à vendre'],
  ['🎉', 'Jackpot !'],
  ['😎', 'Trop facile'],
  ['📦', 'Un colis de plus, tant mieux !'],
  ['💎', 'Pépite vendue'],
];

const MULTIPLES = [
  ['🌪️', 'Tornade de ventes !'],
  ['🔥', 'C’est la folie !'],
  ['💥', 'Avalanche de ventes !'],
  ['🚀', 'Ça part dans tous les sens !'],
];

/** Une phrase au hasard, jamais deux fois de suite la même. */
export function phraseVente(nb = 1, alea = Math.random, derniere = null) {
  const liste = nb > 1 ? MULTIPLES : PHRASES_VENTE;
  let p = liste[Math.floor(alea() * liste.length) % liste.length];
  if (derniere && p[1] === derniere && liste.length > 1) p = liste[(liste.indexOf(p) + 1) % liste.length];
  return p;
}

const echapper = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Affiche l'annonce. `ventes` : [{ titre, prix, photo, benefice }] ; `options` :
 * euros (format), phrase ([emoji, texte]), rang (« 3e vente aujourd'hui »), voir (rappel du bouton Voir).
 */
export function afficherVentes(ventes, { euros, phrase, rang = '', voir = null } = {}) {
  if (!ventes.length) return;
  document.querySelector('.vente-boom')?.remove();
  const reduit = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const total = ventes.reduce((s, v) => s + (Number.isFinite(v.prix) ? v.prix : 0), 0);
  const benef = ventes.every((v) => Number.isFinite(v.benefice)) ? ventes.reduce((s, v) => s + v.benefice, 0) : null;
  const [emoji, texte] = phrase;
  const photos = ventes.filter((v) => v.photo).slice(0, 3);
  const el = document.createElement('div');
  el.className = `vente-boom${reduit ? ' calme' : ''}`;
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-label', `${texte} ${ventes.length > 1 ? `${ventes.length} ventes` : ventes[0].titre}`);
  el.innerHTML = `
    <div class="vb-rayons" aria-hidden="true"></div>
    <div class="vb-carte">
      <div class="vb-emoji" aria-hidden="true">${emoji}</div>
      <p class="vb-phrase">${echapper(texte)}</p>
      ${photos.length ? `<div class="vb-photos n${photos.length}">${photos.map((v) => `<img src="${echapper(v.photo)}" alt="" referrerpolicy="no-referrer">`).join('')}</div>` : ''}
      <p class="vb-titre">${ventes.length > 1 ? `${ventes.length} ventes d’un coup` : echapper(ventes[0].titre)}</p>
      <p class="vb-prix">+${euros(total)}</p>
      ${benef !== null ? `<p class="vb-benef">${benef >= 0 ? 'dont' : 'soit'} <b>${euros(benef)}</b> de bénéfice</p>` : '<p class="vb-benef">bénéfice à compléter quand tu auras le coût</p>'}
      ${rang ? `<p class="vb-rang">${echapper(rang)}</p>` : ''}
      <div class="vb-boutons">${voir ? '<button type="button" class="principal" data-vb-voir>Voir</button>' : ''}<button type="button" class="secondaire" data-vb-fermer>Trop bien 🙌</button></div>
    </div>`;
  document.body.appendChild(el);
  const fermer = () => {
    if (!el.isConnected) return;
    el.classList.add('sortie');
    setTimeout(() => el.remove(), reduit ? 0 : 260);
  };
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-vb-voir]')) { fermer(); voir(); return; }
    if (e.target.closest('[data-vb-fermer]') || !e.target.closest('.vb-carte')) fermer();
  });
  setTimeout(fermer, 9000);
  try { navigator.vibrate?.([60, 40, 120]); } catch { /* pas de vibreur */ }
  if (!reduit) pluie(el);
}

/** Pluie de billets et de pièces depuis le haut de l'écran. */
function pluie(racine) {
  const signes = ['💸', '💰', '💶', '✨', '🎉', '💵'];
  for (let k = 0; k < 28; k++) {
    const s = document.createElement('span');
    s.className = 'vb-goutte';
    s.textContent = signes[k % signes.length];
    s.style.left = `${Math.random() * 100}%`;
    s.style.fontSize = `${18 + Math.random() * 18}px`;
    racine.appendChild(s);
    s.animate([
      { transform: `translateY(-10vh) rotate(${(Math.random() - 0.5) * 60}deg)`, opacity: 0 },
      { opacity: 1, offset: 0.1 },
      { transform: `translateY(110vh) rotate(${(Math.random() - 0.5) * 540}deg)`, opacity: 0.9 },
    ], { duration: 2200 + Math.random() * 1600, delay: Math.random() * 900, easing: 'cubic-bezier(.3,.1,.6,1)', fill: 'both' });
  }
}
