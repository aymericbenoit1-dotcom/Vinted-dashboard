// Centre des notifications : ce qui s'est passé, au même endroit. Module pur.
// Sources : le journal Vinted (ventes, annonces, reposts…), les notifications
// reçues sur le téléphone (gardées par le service worker), et les résumés que
// Resold note à chaque synchro (messages aux favoris, offres, radar).

/** Les familles, par ordre de vérification : icône, nom, vue à ouvrir, importance. */
const FAMILLES = [
  { cle: 'annulee', icone: '⚠️', re: /Vente annulée/i, vue: 'articles' },
  { cle: 'vente', icone: '💰', re: /^Vendu|Vente Vinted ajoutée/i, vue: 'articles' },
  { cle: 'repost', icone: '🔁', re: /Repost|republiée/i, vue: 'articles' },
  { cle: 'annonce', icone: '🆕', re: /Annonce Vinted ajoutée/i, vue: 'articles' },
  { cle: 'visible', icone: '👁️', re: /masquée|de nouveau visible/i, vue: 'articles' },
  { cle: 'offre', icone: '🏷️', re: /offre/i, vue: null },
  { cle: 'favoris', icone: '💬', re: /favori/i, vue: null },
  { cle: 'radar', icone: '🔥', re: /Radar/i, vue: 'radar' },
  { cle: 'prix', icone: '💶', re: /Prix d’annonce|Prix de vente corrigé/i, vue: 'articles', mineur: true },
  { cle: 'doublon', icone: '🧹', re: /Doublon/i, vue: null, mineur: true },
];

/** La famille d'une entrée du journal, d'après son type noté ou son texte. */
export function famille(entree) {
  if (entree.source === 'push') return { cle: 'push', icone: '🔔', vue: null };
  const f = FAMILLES.find((x) => x.cle === entree.type) || FAMILLES.find((x) => x.re.test(entree.texte || ''));
  return f ? { cle: f.cle, icone: f.icone, vue: f.vue, mineur: !!f.mineur } : { cle: 'autre', icone: '•', vue: null };
}

/** Toutes les notifications, de la plus récente à la plus ancienne, sur `jours` jours. */
export function entrees(journal, pushs, maintenant = new Date().toISOString(), jours = 30) {
  const limite = Date.parse(maintenant) - jours * 86400e3;
  const liste = [
    ...(journal || []).map((x) => ({ ...x, source: 'journal' })),
    ...(pushs || []).map((x) => ({ le: x.le, texte: x.corps ? `${x.titre} — ${x.corps}` : x.titre, source: 'push' })),
  ].filter((x) => x && x.le && x.texte && Date.parse(x.le) >= limite);
  return liste.sort((a, b) => b.le.localeCompare(a.le)).map((x) => {
    const f = { ...x, ...famille(x) };
    // Une vente commence par son emoji tiré au hasard (« 💥 BOOM ! … ») : il devient l'icône.
    const m = f.cle === 'vente' && /^(\p{Extended_Pictographic}[\u{FE0F}\u{200D}\p{Extended_Pictographic}]*)\s+(.+)$/u.exec(f.texte);
    return m ? { ...f, icone: m[1], texte: m[2] } : f;
  });
}

/** Non lues : arrivées après la dernière ouverture du centre (les mineures ne comptent pas). */
export const nonLues = (liste, vu) => liste.filter((x) => !x.mineur && (!vu || x.le > vu)).length;

/** Le jour d'une entrée, pour les regrouper : « Aujourd'hui », « Hier », ou la date. */
export function jourLibelle(iso, maintenant = new Date()) {
  const d = new Date(iso);
  const jour = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ecart = Math.round((jour(maintenant) - jour(d)) / 86400e3);
  if (ecart === 0) return 'Aujourd’hui';
  if (ecart === 1) return 'Hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

/**
 * Ce qui a changé côté PC depuis la dernière synchro : messages et offres
 * envoyés aux favoris. Renvoie les textes à noter et les nouveaux compteurs.
 */
export function resumeFavoris(favoris, compteurs = {}) {
  const textes = [];
  if (!favoris) return { textes, compteurs };
  const suivant = { envoyes: favoris.envoyes || 0, offres: favoris.offresEnvoyees || 0 };
  // Premier passage : on prend les compteurs tels quels, sans tout annoncer d'un coup.
  if (compteurs.envoyes === undefined) return { textes, compteurs: suivant };
  const m = suivant.envoyes - compteurs.envoyes;
  const o = suivant.offres - (compteurs.offres || 0);
  if (m > 0) textes.push({ type: 'favoris', texte: `${m} message${m > 1 ? 's' : ''} envoyé${m > 1 ? 's' : ''} aux favoris` });
  if (o > 0) textes.push({ type: 'offre', texte: `${o} offre${o > 1 ? 's' : ''} envoyée${o > 1 ? 's' : ''} aux favoris` });
  return { textes, compteurs: suivant };
}
