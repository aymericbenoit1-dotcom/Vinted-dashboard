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
    if (t && candidats.length === 1) { reliees.push({ vente: v, article: candidats[0] }); pris.add(candidats[0].id); } else aRelier.push(v);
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
