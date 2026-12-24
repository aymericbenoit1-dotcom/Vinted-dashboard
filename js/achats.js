// Achats : ce que tu as payé pour te procurer des articles (un article seul ou un lot).
// Fonctions pures, sans DOM.
//
// Un achat = { id, date, source, vendeur, montantArticles, fraisPort, fraisProtection, notes }.
// Chaque article porte `achatId` et `prixAchat` = sa part du coût total de l'achat
// (son « coût de revient »). Les calculs du tableau de bord utilisent ce prixAchat.

const n = (v) => (Number.isFinite(v) ? v : 0);
const arrondi = (v) => Math.round(v * 100) / 100;

export const SOURCES = ['Vinted', 'Shein', 'Leboncoin', 'Vide-grenier', 'Friperie', 'Autre'];

/** Coût total d'un achat : articles + port + protection acheteur. */
export function totalAchat(a) {
  return arrondi(n(a.montantArticles) + n(a.fraisPort) + n(a.fraisProtection));
}

/** Répartit un total en `nb` parts égales au centime près (le reste sur les premières). */
export function repartir(total, nb) {
  if (nb <= 0) return [];
  const centimes = Math.round(n(total) * 100);
  const base = Math.floor(centimes / nb);
  const reste = centimes - base * nb;
  return Array.from({ length: nb }, (_, i) => (base + (i < reste ? 1 : 0)) / 100);
}

/**
 * Donne un achat à chaque article qui n'en a pas (anciennes données, import CSV,
 * exemples) et supprime les achats devenus vides. Modifie et renvoie `donnees`.
 */
export function assurerAchats(donnees, creerId) {
  donnees.achats = Array.isArray(donnees.achats) ? donnees.achats : [];
  const ids = new Set(donnees.achats.map((a) => a.id));
  for (const art of donnees.articles) {
    if (art.origine === 'perso') { delete art.achatId; continue; } // article déjà possédé : pas d'achat
    // À acheter après la vente (Shein) : pas encore d'achat, rien à compter.
    // Un achat vide créé par une ancienne version est détaché (puis supprimé plus bas).
    if (art.coutAVenir) {
      const lie = art.achatId && donnees.achats.find((a) => a.id === art.achatId);
      if (!lie || (!n(lie.montantArticles) && !n(lie.fraisPort) && !n(lie.fraisProtection))) delete art.achatId;
      continue;
    }
    if (art.retour && !art.achatId) continue; // renvoyé à Shein et remboursé : plus d'achat à compter
    if (art.achatId && ids.has(art.achatId)) continue;
    const achat = {
      id: creerId(),
      date: art.dateAchat || null,
      source: '',
      vendeur: '',
      montantArticles: n(art.prixAchat),
      fraisPort: 0,
      fraisProtection: 0,
      notes: '',
    };
    donnees.achats.push(achat);
    ids.add(achat.id);
    art.achatId = achat.id;
  }
  const utilises = new Set(donnees.articles.map((a) => a.achatId));
  donnees.achats = donnees.achats.filter((a) => utilises.has(a.id));
  return donnees;
}

/** Bilan d'un achat : ce qu'il a coûté, ce qu'il a déjà rapporté. */
export function statsAchat(achat, articles) {
  const siens = articles.filter((a) => a.achatId === achat.id);
  const vendus = siens.filter((a) => a.statut === 'vendu');
  const cout = totalAchat(achat);
  const recupere = arrondi(vendus.reduce((s, a) => s + n(a.prixVente), 0));
  const frais = arrondi(siens.reduce((s, a) => s + n(a.frais), 0));
  const enStock = siens.filter((a) => a.statut === 'en_vente' || a.statut === 'en_stock');
  return {
    articles: siens,
    nb: siens.length,
    nbVendus: vendus.length,
    nbEnStock: enStock.length,
    cout,
    recupere,
    frais,
    // Bénéfice du lot à ce jour : ventes − coût total de l'achat − frais des articles.
    resultat: arrondi(recupere - cout - frais),
    rembourse: recupere - frais >= cout && siens.length > 0,
    progression: cout > 0 ? Math.min(1, Math.max(0, (recupere - frais) / cout)) : (vendus.length ? 1 : 0),
    valeurRestante: arrondi(enStock.reduce((s, a) => s + n(a.prixAffiche), 0)),
  };
}

/** Synthèse de tous les achats. */
export function syntheseAchats(achats, articles) {
  const stats = achats.map((a) => statsAchat(a, articles));
  return {
    nbAchats: achats.length,
    investi: arrondi(stats.reduce((s, x) => s + x.cout, 0)),
    recupere: arrondi(stats.reduce((s, x) => s + x.recupere, 0)),
    resultat: arrondi(stats.reduce((s, x) => s + x.resultat, 0)),
    nbRembourses: stats.filter((x) => x.rembourse).length,
    nbArticlesEnStock: stats.reduce((s, x) => s + x.nbEnStock, 0),
  };
}

/**
 * Plusieurs articles commandés dans le même panier (Shein) : leurs achats
 * deviennent un seul achat, avec le port et la protection payés une fois.
 * Chaque article garde le prix de ses articles et prend sa part des frais,
 * au prorata de ce prix. Les achats d'avant, s'ils ne servaient qu'à ces
 * articles, disparaissent. Modifie `donnees` et renvoie le nouvel achat.
 */
export function grouperAchats(donnees, articleIds, { port = 0, protection = 0, date = null, source = 'Shein', creerId }) {
  const arts = donnees.articles.filter((a) => articleIds.includes(a.id));
  if (arts.length < 2) return null;
  // Prix des articles seuls : celui de leur achat (hors frais), sinon le coût prévu.
  const prixSeul = (a) => {
    const ach = donnees.achats.find((x) => x.id === a.achatId);
    const partage = ach && donnees.articles.filter((x) => x.achatId === ach.id).length > 1;
    if (ach && !partage) return n(ach.montantArticles);
    if (a.coutPrevu && a.coutPrevu.prix > 0) return n(a.coutPrevu.prix);
    return n(a.prixAchat);
  };
  const prix = arts.map(prixSeul);
  const anciens = new Set(arts.map((a) => a.achatId).filter(Boolean));
  const achat = {
    id: creerId(), date: date || arts.map((a) => a.dateVente || a.dateAchat).filter(Boolean).sort()[0] || null,
    source, vendeur: '', montantArticles: arrondi(prix.reduce((s, x) => s + x, 0)),
    fraisPort: arrondi(n(port)), fraisProtection: arrondi(n(protection)),
    notes: `Commande groupée (${arts.length} articles, frais payés une fois)`,
  };
  donnees.achats.push(achat);
  const frais = achat.fraisPort + achat.fraisProtection;
  const parts = (() => {
    const somme = prix.reduce((s, x) => s + x, 0);
    const centimes = Math.round(frais * 100);
    const p = prix.map((x) => Math.floor((centimes * (somme > 0 ? x : 1)) / (somme > 0 ? somme : prix.length)));
    let reste = centimes - p.reduce((s, x) => s + x, 0);
    for (let i = 0; reste > 0; i = (i + 1) % p.length, reste -= 1) p[i] += 1;
    return p.map((c) => c / 100);
  })();
  arts.forEach((a, i) => {
    a.achatId = achat.id;
    a.origine = 'achat';
    a.prixAchat = arrondi(prix[i] + parts[i]);
    a.dateAchat = achat.date;
    delete a.coutAVenir;
  });
  const utilises = new Set(donnees.articles.map((a) => a.achatId));
  donnees.achats = donnees.achats.filter((x) => !anciens.has(x.id) || utilises.has(x.id));
  return achat;
}
