// Les données Vinted venues de l'extension Chrome (via le Gist) : relier les
// ventes Vinted aux articles de Resold, retrouver les favoris et vues d'une
// annonce. Module pur, vérifié par les tests.

import { titreAnnonce } from './annonce.js';

/** Un titre comparable : minuscules, sans accents ni ponctuation. */
export function normaliserTitre(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const titresDe = (a) => [normaliserTitre(a.titre), normaliserTitre(titreAnnonce(a))].filter(Boolean);

/** Une vente Vinted annulée (elle ne compte pas). */
export const venteAnnulee = (v) => /annul|cancel|rembours|refund/i.test(`${v.statut} ${v.etape}`);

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
    const t = normaliserTitre(v.titre);
    const jour = (v.date || '').slice(0, 10);
    const deja = vendus.find((a) => !pris.has(a.id) && ((t && titresDe(a).includes(t)) || (Number.isFinite(v.prix) && a.prixVente === v.prix && a.dateVente === jour)));
    if (deja) { dejaVendues.push({ vente: v, article: deja }); pris.add(deja.id); continue; }
    // Les ventes d'avant tes débuts dans Resold ne sont pas à relier.
    if (depuis && jour && jour < depuis) continue;
    const candidats = enVente.filter((a) => !pris.has(a.id) && titresDe(a).includes(t));
    let choisi = t && candidats.length === 1 ? candidats[0] : null;
    // Sinon, le titre le plus ressemblant, s'il est seul et assez proche.
    if (!choisi && t) choisi = tresProche(v, enVente.filter((a) => !pris.has(a.id)));
    if (choisi) { reliees.push({ vente: v, article: choisi }); pris.add(choisi.id); } else aRelier.push(v);
  }
  return { reliees, aRelier, dejaVendues };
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
