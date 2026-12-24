// Les données Vinted venues de l'extension Chrome (via le Gist) : relier les
// ventes Vinted aux articles de Resold, retrouver les favoris et vues d'une
// annonce. Module pur, vérifié par les tests.

import { titreAnnonce } from './annonce.js';

/** Un titre comparable : minuscules, sans accents ni ponctuation. */
export function normaliserTitre(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Titre comparable malgré un pluriel : « florale » = « florales ». */
export function titreRacine(t) {
  return normaliserTitre(t).split(' ').map((m) => (m.length > 3 ? m.replace(/(s|x)$/, '') : m)).join(' ');
}

const titresDe = (a) => [normaliserTitre(a.titre), normaliserTitre(titreAnnonce(a))].filter(Boolean);

/** Une vente Vinted annulée (elle ne compte pas). */
export const venteAnnulee = (v) => !!v.annulee || /annul|cancel|rembours|refund/i.test(`${v.statut} ${v.etape} ${v.etatTransaction || ''}`);

/**
 * Relie les ventes Vinted aux articles Resold en vente : même titre (le titre
 * saisi ou celui du générateur d'annonce), et un seul article possible.
 * Renvoie { reliees: [{ vente, article }], aRelier: [vente] }. Ne modifie rien.
 */
export function relierVentes(articles, ventes, { dejaReliees = new Set(), ignorees = new Set(), depuis = null } = {}) {
  const reliees = [];
  const aRelier = [];
  const dejaVendues = [];
  const pris = new Set();
  const enVente = articles.filter((a) => a.statut === 'en_vente');
  // Les ventes déjà notées à la main dans Resold : même titre, ou même prix le même jour.
  const vendus = articles.filter((a) => a.statut === 'vendu' && !a.venteVinted);
  for (const v of ventes || []) {
    if (venteAnnulee(v) || dejaReliees.has(v.id) || ignorees.has(v.id)) continue;
    // D'abord l'annonce exacte (identifiant Vinted), sans ambiguïté possible.
    const ids = (v.articles || []).map(String);
    // Vente par lot (plusieurs annonces dans une commande) : chaque article du
    // lot est vendu, le prix payé est partagé au prorata des prix affichés.
    if (ids.length > 1) {
      const lot = articles.filter((a) => a.annonceVinted && ids.includes(String(a.annonceVinted)) && !pris.has(a.id) && a.statut === 'en_vente');
      if (lot.length) {
        const parts = partagerPrix(v.prix, lot.map((a) => a.prixAffiche));
        lot.forEach((a, i) => { reliees.push({ vente: { ...v, prix: parts[i], lot: { n: ids.length, total: v.prix } }, article: a }); pris.add(a.id); });
        continue;
      }
    }
    if (ids.length) {
      const parId = articles.find((a) => a.annonceVinted && ids.includes(String(a.annonceVinted)) && !pris.has(a.id) && (a.statut === 'en_vente' || (a.statut === 'vendu' && !a.venteVinted)));
      if (parId) { (parId.statut === 'vendu' ? dejaVendues : reliees).push({ vente: v, article: parId }); pris.add(parId.id); continue; }
    }
    // L'annonce exacte est connue mais ne correspond à aucun article relié : on ne
    // devine pas par le titre (risque de marquer vendu le mauvais article), sauf un
    // article sans annonce Vinted connue au titre identique.
    const devinerParTitre = (a) => !ids.length || !a.annonceVinted;
    const t = normaliserTitre(v.titre);
    const jour = (v.date || '').slice(0, 10);
    const deja = vendus.find((a) => !pris.has(a.id) && ((t && titresDe(a).includes(t)) || (Number.isFinite(v.prix) && a.prixVente === v.prix && a.dateVente === jour)));
    if (deja) { dejaVendues.push({ vente: v, article: deja }); pris.add(deja.id); continue; }
    // Les ventes d'avant tes débuts dans Resold ne sont pas à relier.
    if (depuis && jour && jour < depuis) continue;
    const candidats = enVente.filter((a) => !pris.has(a.id) && devinerParTitre(a) && titresDe(a).includes(t));
    let choisi = t && candidats.length === 1 ? candidats[0] : null;
    // Sinon, le titre le plus ressemblant (seulement sans identifiant d'annonce).
    if (!choisi && t && !ids.length) choisi = tresProche(v, enVente.filter((a) => !pris.has(a.id) && !a.annonceVinted));
    if (choisi) { reliees.push({ vente: v, article: choisi }); pris.add(choisi.id); } else aRelier.push(v);
  }
  return { reliees, aRelier, dejaVendues };
}

/**
 * Partage un prix total entre plusieurs articles, au prorata de leurs prix
 * affichés (à parts égales s'ils manquent), au centime près : la somme des
 * parts fait exactement le total.
 */
export function partagerPrix(total, poids) {
  if (!Number.isFinite(total)) return poids.map(() => null);
  const w = poids.map((p) => (Number.isFinite(p) && p > 0 ? p : 0));
  const somme = w.reduce((t, x) => t + x, 0);
  const base = somme > 0 ? w : w.map(() => 1);
  const sb = base.reduce((t, x) => t + x, 0);
  const cents = Math.round(total * 100);
  const parts = base.map((x) => Math.floor((cents * x) / sb));
  let reste = cents - parts.reduce((t, x) => t + x, 0);
  for (let i = 0; reste > 0; i = (i + 1) % parts.length, reste -= 1) parts[i] += 1;
  return parts.map((c) => c / 100);
}

/** Le premier jour où tu as utilisé Resold (première date d'un article). */
export function debutResold(articles) {
  const dates = articles.flatMap((a) => [a.dateMiseEnLigne, a.dateAchat, a.dateVente]).filter(Boolean).sort();
  return dates[0] || null;
}

/** L'annonce Vinted d'un article Resold (favoris, vues), par le titre. */
export function annonceDe(article, annonces) {
  const titres = titresDe(article);
  return (annonces || []).find((x) => titres.includes(normaliserTitre(x.titre))) || null;
}

/** L'article en vente au titre le plus proche (au moins deux mots en commun), ou null. */
export function plusProche(vente, articles) {
  const mots = new Set(normaliserTitre(vente.titre).split(' ').filter((m) => m.length > 2));
  let meilleur = null;
  let score = 0;
  for (const a of articles) {
    const m = new Set(titresDe(a).join(' ').split(' ').filter((x) => x.length > 2));
    const s = [...mots].filter((x) => m.has(x)).length;
    if (s > score) { score = s; meilleur = a; }
  }
  return score >= 2 ? meilleur : null;
}

const mots = (t) => new Set(normaliserTitre(t).split(' ').filter((m) => m.length > 2));

/**
 * Un article dont le titre ressemble nettement à celui de la vente : au moins
 * 60 % des mots de la vente en commun (et 2 mots), et pas d'égalité avec un autre.
 */
export function tresProche(vente, articles) {
  const mv = mots(vente.titre);
  if (mv.size < 2) return null;
  const scores = articles.map((a) => {
    const ma = mots(titresDe(a).join(' '));
    return { a, s: [...mv].filter((x) => ma.has(x)).length };
  }).sort((x, y) => y.s - x.s);
  const [premier, second] = scores;
  if (!premier || premier.s < 2 || premier.s / mv.size < 0.6) return null;
  if (second && second.s === premier.s) return null;
  return premier.a;
}

/** Un article dont il manque l'origine ou le coût (bénéfice provisoire). */
// « À acheter après la vente » n'est à compléter qu'une fois vendu (il faut alors son coût).
export const aCompleter = (a) => !!(a.origineAConfirmer || a.aCompleter || (a.coutAVenir && a.statut === 'vendu'));

/** Une annonce encore en ligne (ni brouillon, ni masquée, ni fermée). */
export const annonceActive = (x) => !x.brouillon && !x.masquee && !x.fermee;

/**
 * Tes annonces Vinted face aux articles de Resold :
 * - liees : annonce reliée à un article en vente de même titre (pas encore relié) ;
 * - nouvelles : annonces qui n'existent pas dans Resold (à créer) ;
 * - prix : articles reliés dont le prix a changé sur Vinted.
 */
export function comparerAnnonces(articles, annonces, { ignorees = new Set() } = {}) {
  const liees = [];
  const nouvelles = [];
  const prix = [];
  const parAnnonce = new Map(articles.filter((a) => a.annonceVinted).map((a) => [String(a.annonceVinted), a]));
  // Les anciennes annonces d'un article republié restent à lui (jamais réimportées).
  const anciennes = new Set(articles.flatMap((a) => a.annoncesPrecedentes || []).map(String));
  const libres = articles.filter((a) => a.statut === 'en_vente' && !a.annonceVinted);
  const pris = new Set();
  for (const x of annonces || []) {
    if (!annonceActive(x) || ignorees.has(String(x.id))) continue;
    if (anciennes.has(String(x.id)) && !parAnnonce.has(String(x.id))) continue;
    const deja = parAnnonce.get(String(x.id));
    if (deja) {
      if (deja.statut === 'en_vente' && Number.isFinite(x.prix) && deja.prixAffiche !== x.prix) prix.push({ article: deja, prix: x.prix });
      continue;
    }
    const t = normaliserTitre(x.titre);
    const exacts = libres.filter((a) => !pris.has(a.id) && titresDe(a).includes(t));
    const choisi = exacts.length === 1 ? exacts[0] : exacts.length ? null : tresProche(x, libres.filter((a) => !pris.has(a.id)));
    if (choisi) { liees.push({ annonce: x, article: choisi }); pris.add(choisi.id); } else nouvelles.push(x);
  }
  return { liees, nouvelles, prix };
}

/**
 * Répartit le port (et la protection) d'une commande entre ses articles, au
 * prorata de leur prix ; renvoie le coût de revient de chacun, au centime.
 */
export function repartirCommande(prix, port = 0, protection = 0) {
  const total = prix.reduce((s, p) => s + (Number(p) || 0), 0);
  const frais = (Number(port) || 0) + (Number(protection) || 0);
  if (!prix.length) return [];
  const parts = prix.map((p) => (total > 0 ? (Number(p) || 0) / total : 1 / prix.length));
  const couts = prix.map((p, i) => Math.round(((Number(p) || 0) + frais * parts[i]) * 100) / 100);
  const ecart = Math.round((total + frais - couts.reduce((s, c) => s + c, 0)) * 100) / 100;
  couts[couts.length - 1] = Math.round((couts[couts.length - 1] + ecart) * 100) / 100;
  return couts;
}

/**
 * Articles en vente dont l'annonce Vinted a disparu de ton dressing sans vente :
 * annonce supprimée ou masquée sur Vinted. Seulement si le dressing a bien été lu.
 */
export function annoncesSupprimees(articles, annonces, ventes) {
  if (!Array.isArray(annonces) || !annonces.length) return [];
  const presentes = new Set(annonces.filter((x) => !x.masquee).map((x) => String(x.id)));
  const vendues = new Set((ventes || []).flatMap((v) => (v.articles || []).map(String)));
  return articles.filter((a) => a.statut === 'en_vente' && a.annonceVinted && !presentes.has(String(a.annonceVinted)) && !vendues.has(String(a.annonceVinted)));
}

/**
 * Doublons d'une même annonce Vinted (deux appareils qui l'ont importée
 * chacun de leur côté avant de se synchroniser). Pour chaque annonce, on garde
 * l'article que tu as complété (sinon le plus ancien) ; seuls les doublons
 * créés tout seuls et jamais complétés sont retirés.
 * Renvoie [{ garde, doublon }].
 */
export function doublonsAnnonces(articles) {
  const groupes = new Map();
  for (const a of articles) {
    if (!a.annonceVinted) continue;
    const k = String(a.annonceVinted);
    if (!groupes.has(k)) groupes.set(k, []);
    groupes.get(k).push(a);
  }
  const res = [];
  // Créé tout seul et pas complété à la main : à trier, ou relié d'office à une vente (repost).
  const touche = (a) => !(a.annonceAuto && (a.origineAConfirmer || (a.repostDe && a.statut === 'en_vente')));
  for (const g of groupes.values()) {
    if (g.length < 2) continue;
    const tries = [...g].sort((x, y) => (touche(y) - touche(x)) || String(x.creeA || '').localeCompare(String(y.creeA || '')));
    const garde = tries[0];
    for (const d of tries.slice(1)) if (!touche(d)) res.push({ garde, doublon: d });
  }
  return res;
}
