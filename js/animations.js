// Animations de l'interface. Règles suivies :
// - seulement `transform` et `opacity` (fluides même sur un téléphone modeste) ;
// - courtes (150 à 800 ms), courbes « ease-out » : ça arrive vite et se pose doucement ;
// - jouées à l'arrivée sur un onglet, pas à chaque frappe ;
// - tout est coupé si le téléphone demande de réduire les animations.

const reduit = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtEuro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const fmtNb = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const fmtPct = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });
const FORMATS = { euro: (v) => fmtEuro.format(v), nb: (v) => fmtNb.format(Math.round(v)), pct: (v) => fmtPct.format(v) };

/** Les blocs d'un onglet arrivent les uns après les autres. */
export function animerEntree(vue) {
  if (reduit() || !vue) return;
  const blocs = vue.querySelectorAll('.barre-filtres, .kpi, .carte, .titre-section, .carte-article, .carte-achat, .mode-exemple');
  blocs.forEach((b, i) => b.style.setProperty('--i', Math.min(i, 14)));
  vue.classList.remove('entree');
  void vue.offsetWidth; // relance l'animation
  vue.classList.add('entree');
  clearTimeout(vue.minuteurEntree);
  vue.minuteurEntree = setTimeout(() => vue.classList.remove('entree'), 1400);
}

/** Les grands chiffres défilent de 0 jusqu'à leur valeur. */
export function compterValeurs(vue) {
  if (reduit() || !vue) return;
  vue.querySelectorAll('[data-anim]').forEach((el, i) => {
    const cible = Number(el.dataset.anim);
    const format = FORMATS[el.dataset.format];
    if (!Number.isFinite(cible) || !format || el.textContent.includes('•')) return;
    const final = el.textContent;
    const duree = 750;
    const debut = performance.now() + i * 40;
    const etape = (t) => {
      const p = Math.min(1, Math.max(0, (t - debut) / duree));
      const doux = 1 - (1 - p) ** 3;
      el.textContent = p >= 1 ? final : format(cible * doux);
      if (p < 1) requestAnimationFrame(etape);
    };
    requestAnimationFrame(etape);
  });
}

/** Petite pluie de confettis aux couleurs du thème, pour fêter une vente. */
export function feuDArtifice() {
  if (reduit()) return;
  const styles = getComputedStyle(document.documentElement);
  const couleurs = [styles.getPropertyValue('--accent').trim(), styles.getPropertyValue('--texte').trim(), styles.getPropertyValue('--serie-1').trim()];
  const scene = document.createElement('div');
  scene.className = 'confettis';
  document.body.appendChild(scene);
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight * 0.62;
  for (let k = 0; k < 46; k++) {
    const p = document.createElement('i');
    const taille = 5 + Math.random() * 6;
    p.style.cssText = `left:${cx}px;top:${cy}px;width:${taille}px;height:${taille * (Math.random() < .5 ? 1 : 2.2)}px;background:${couleurs[k % couleurs.length]};border-radius:${Math.random() < .4 ? '50%' : '2px'}`;
    scene.appendChild(p);
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    const vitesse = 220 + Math.random() * 260;
    const dx = Math.cos(angle) * vitesse;
    const dy = Math.sin(angle) * vitesse;
    const rot = (Math.random() - 0.5) * 900;
    p.animate([
      { transform: 'translate(-50%, -50%) rotate(0deg) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${rot / 2}deg) scale(1)`, opacity: 1, offset: 0.45 },
      { transform: `translate(calc(-50% + ${dx * 1.3}px), calc(-50% + ${dy + 380}px)) rotate(${rot}deg) scale(.6)`, opacity: 0 },
    ], { duration: 1100 + Math.random() * 500, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' });
  }
  setTimeout(() => scene.remove(), 1800);
}
