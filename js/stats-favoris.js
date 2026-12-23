// Statistiques des favoris sur une période, d'après l'historique jour par jour
// que dépose le PC (extension 0.13.1 et plus). Module pur.

const plus1 = (iso) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Totaux et détail d'une période { debut, fin } (inclusives ; debut null =
 * depuis le premier jour connu). `fin` est ramenée à `ref` (pas de jours à venir).
 */
export function agreger(historique, { debut, fin }, ref) {
  const h = historique || {};
  const jours = Object.keys(h).sort();
  const premier = jours[0] || ref;
  const d0 = debut && debut > premier ? debut : premier;
  const d1 = fin && fin < ref ? fin : ref;
  const parJour = [];
  const annonces = {};
  const tot = { favoris: 0, messages: 0, offres: 0 };
  for (let j = d0; j <= d1; j = plus1(j)) {
    const x = h[j] || { f: 0, m: 0, o: 0, a: {} };
    parJour.push({ jour: j, favoris: x.f || 0, messages: x.m || 0, offres: x.o || 0 });
    tot.favoris += x.f || 0;
    tot.messages += x.m || 0;
    tot.offres += x.o || 0;
    for (const [id, n] of Object.entries(x.a || {})) annonces[id] = (annonces[id] || 0) + n;
    if (parJour.length > 800) break; // garde-fou
  }
  const nbJours = parJour.length || 1;
  const meilleur = parJour.reduce((m, x) => (x.favoris > (m ? m.favoris : 0) ? x : m), null);
  return {
    ...tot,
    nbJours,
    parJourMoyen: Math.round((tot.favoris / nbJours) * 10) / 10,
    meilleur,
    parJour,
    parAnnonce: Object.entries(annonces).map(([id, n]) => ({ id, favoris: n })).sort((a, b) => b.favoris - a.favoris),
    depuis: jours[0] || null,
  };
}

/**
 * Favoris reçus par un article d'après l'historique jour par jour, toutes ses
 * annonces comprises (reposts). Reste lisible après la vente.
 */
/** Premier jour où un message est parti aux favoris, et le nombre de jours depuis (ce jour compris). */
export function debutMessages(historique, ref) {
  const jours = Object.keys(historique || {}).filter((j) => (historique[j] || {}).m > 0).sort();
  if (!jours.length) return null;
  const [a, m, d] = jours[0].split('-').map(Number);
  const [ra, rm, rd] = ref.split('-').map(Number);
  return { le: jours[0], jours: Math.round((Date.UTC(ra, rm - 1, rd) - Date.UTC(a, m - 1, d)) / 86400000) + 1 };
}

export function favorisArticle(historique, ids) {
  const cles = new Set((ids || []).filter(Boolean).map(String));
  let favoris = 0;
  let premier = null;
  let dernier = null;
  for (const [jour, x] of Object.entries(historique || {})) {
    let n = 0;
    for (const [id, k] of Object.entries((x && x.a) || {})) if (cles.has(String(id))) n += k;
    if (!n) continue;
    favoris += n;
    if (!premier || jour < premier) premier = jour;
    if (!dernier || jour > dernier) dernier = jour;
  }
  return { favoris, premier, dernier };
}

/**
 * Classement par vues. `lignes` : { id, statut, favoris, vues, ... }.
 * filtre : 'tous', 'en_vente' ou 'vendu'. Sans vues connues, l'article n'est pas classé.
 */
export function classementVues(lignes, filtre = 'tous') {
  return (lignes || [])
    .filter((x) => Number.isFinite(x.vues) && x.vues > 0 && (filtre === 'tous' || x.statut === filtre))
    .map((x) => ({ ...x, taux: Number.isFinite(x.favoris) ? x.favoris / x.vues : null }))
    .sort((a, b) => b.vues - a.vues || (b.favoris || 0) - (a.favoris || 0));
}
