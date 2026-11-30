// Sauvegarde locale dans le navigateur (localStorage) + sauvegarde/restauration JSON.
// Les données ne quittent jamais l'appareil : pense à exporter une sauvegarde régulièrement.

import { assurerAchats } from './achats.js';
import { migrerObjectifs } from './calculs.js';

const CLE = 'vinted-dashboard:v1';

export function donneesVides() {
  return { version: 1, articles: [], achats: [], depenses: [], reglages: { derniereSauvegarde: null, categories: [] } };
}

export function charger() {
  try {
    const brut = localStorage.getItem(CLE);
    if (!brut) return donneesVides();
    const d = JSON.parse(brut);
    const aMigrer = !!(d.reglages && d.reglages.objectif);
    // Le mode exemple doit survivre à la fermeture de l'application.
    const res = { ...normaliser(d), ...(d.exemple ? { exemple: true } : {}) };
    if (aMigrer) enregistrer(res); // l'ancien objectif unique devient celui de son mois
    return res;
  } catch (e) {
    console.error('Lecture des données impossible', e);
    return donneesVides();
  }
}

/** Retourne true si l'écriture a réussi. */
export function enregistrer(donnees) {
  try {
    localStorage.setItem(CLE, JSON.stringify(donnees));
    return true;
  } catch (e) {
    console.error('Écriture des données impossible', e);
    return false;
  }
}

/** Vérifie et complète un objet de données (chargé ou importé). */
export function normaliser(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.articles)) {
    throw new Error("Ce fichier n'est pas une sauvegarde du tableau de bord.");
  }
  const base = donneesVides();
  const res = {
    version: 1,
    articles: d.articles.filter((a) => a && a.id),
    achats: Array.isArray(d.achats) ? d.achats.filter((x) => x && x.id) : [],
    depenses: Array.isArray(d.depenses) ? d.depenses.filter((x) => x && x.id) : [],
    reglages: { ...base.reglages, ...(d.reglages || {}) },
  };
  if (!Array.isArray(res.reglages.categories)) res.reglages.categories = [];
  migrerObjectifs(res.reglages, new Date().toISOString().slice(0, 10));
  // Il n'y a plus de statut « pas encore en ligne » : ces articles passent en vente.
  for (const a of res.articles) {
    if (a.statut === 'en_stock') { a.statut = 'en_vente'; a.dateMiseEnLigne = a.dateMiseEnLigne || a.dateAchat || null; }
  }
  return assurerAchats(res, nouvelId);
}

/** Demande au navigateur de ne pas effacer les données sous pression d'espace disque. */
export async function demanderPersistance() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch { /* sans importance */ }
  return false;
}

export function nouvelId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
