// Le plan, version dropshipping : le programme du jour, où on en est vers
// l'objectif, la santé des annonces, ce qui marche. Tout se déduit des
// articles et des annonces Vinted relevées par l'extension ; rien n'est
// stocké en plus, sauf ce que tu as fait (republiée le, offre faite le).
//
// Les seuils (7 jours sans favori, règle ×2, ordre des remèdes) sont des
// règles choisies pour le plan, pas des vérités : l'écran le dit.
//
// Module pur (ni DOM, ni réseau), vérifié par les tests.

import { joursEntre, margeArticle, bilanPeriode, derniereBaisse, DELAI_APRES_BAISSE } from './calculs.js';
import { progression } from './plan.js';
import { annonceActive, normaliserTitre } from './vinted.js';

export const SEUIL_DORT = 7;          // jours sans favori : l'annonce dort
export const DELAI_OFFRE = 7;         // une offre aux favoris au plus tous les 7 jours
export const DELAI_REPUBLIER = 30;    // republiée il y a moins de 30 jours : remède suivant
export const COEF_MIN = 2;            // règle de prix : au moins ×2 le coût

const n = (v) => (Number.isFinite(v) ? v : 0);
const arrondi = (v) => Math.round(v * 100) / 100;

/** Le jour local (AAAA-MM-JJ) d'une date ISO. */
export function jourLocal(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Le coût d'un article : son prix d'achat, sinon le coût Shein prévu. */
export function coutDe(a) {
  if (n(a.prixAchat) > 0) return a.prixAchat;
  const c = a.coutPrevu;
  if (c && n(c.prix) > 0) return arrondi(n(c.prix) + n(c.port) + n(c.protection));
  return null;
}

// ---------- Type d'article (pour « ce qui marche ») ----------
const TYPES = [
  ['Robes', /\brobes?\b/], ['Ensembles', /\bensembles?\b/], ['Pulls', /\bpulls?\b|\bsweat|\bhoodie|\bcardigan|\bgilet/],
  ['Tops', /\btops?\b|\bt-?shirt|\btee-shirt|\bdebardeur|\bbody\b|\bchemisier|\bblouse|\bchemise|\bcrop/],
  ['Jupes', /\bjupes?\b/], ['Pantalons', /\bpantalon|\bjean|\blegging|\bjogging|\bshort\b|\bcombinaison/],
  ['Vestes et manteaux', /\bveste|\bmanteau|\bdoudoune|\bblouson|\bparka|\btrench|\bblazer/],
  ['Chaussures', /\bchaussons?|\bchaussures|\bbaskets|\bbottes|\bbottines|\bsandales|\bescarpins|\bmocassins|\bsneakers|\bmules|\bboots/],
  ['Sacs et accessoires', /\bsacs?\b|\bbonnet|\becharpe|\bceinture|\bcollier|\bbracelet|\bboucles|\blunettes|\bcasquette|\bfoulard|\bpochette/],
];
export function typeArticle(titre) {
  const t = normaliserTitre(titre);
  for (const [nom, re] of TYPES) if (re.test(t)) return nom;
  return 'Autres';
}

// ---------- Santé des annonces ----------

/** L'annonce Vinted d'un article (par son identifiant), active ou non. */
const indexAnnonces = (annonces) => new Map((annonces || []).map((x) => [String(x.id), x]));

/** Prix d'une offre aux favoris : −10 %, jamais sous ×2 le coût (null si impossible). */
export function prixOffre(a, coefMin = COEF_MIN) {
  const prix = n(a.prixAffiche);
  if (prix <= 1) return null;
  const cout = coutDe(a);
  const plancher = cout ? Math.ceil(cout * coefMin) : 0;
  const offre = Math.max(Math.floor(prix * 0.9), plancher);
  return offre < prix ? offre : null;
}

/**
 * Chaque article en vente avec son annonce Vinted : favoris, vues, âge (depuis
 * la vraie publication, ou la republication), état et remède.
 * - dort : aucun favori après 7 jours → republier ; republiée depuis 7 à
 *   30 jours et toujours rien → −10 % en dernier recours (pas deux baisses
 *   en 14 jours) ; republiée depuis moins de 7 jours : on attend ;
 * - favoris mais pas vendue après 7 jours → offre aux favoris (une par semaine) ;
 * - marche : 3 favoris ou plus, ou au moins un avant 7 jours.
 */
export function santeAnnonces(articles, annonces, ref, { coefMin = COEF_MIN } = {}) {
  const idx = indexAnnonces(annonces);
  const liste = [];
  // Une annonce Vinted, une ligne : deux articles reliés à la même annonce
  // (importée sur deux appareils) ne doublent ni les tâches ni les comptes.
  const dejaVues = new Set();
  for (const a of articles || []) {
    if (a.statut !== 'en_vente' || !a.annonceVinted) continue;
    const x = idx.get(String(a.annonceVinted));
    if (!x || !annonceActive(x) || dejaVues.has(String(x.id))) continue;
    dejaVues.add(String(x.id));
    const debut = (x.publie && jourLocal(x.publie)) || a.dateMiseEnLigne || null;
    const age = debut ? Math.max(0, joursEntre(debut, ref)) : null;
    const favoris = Number.isFinite(x.favoris) ? x.favoris : null;
    const vues = Number.isFinite(x.vues) ? x.vues : null;
    let etat = 'neutre';
    let remede = null;
    let offre = null;
    if (favoris !== null && age !== null) {
      if (favoris === 0 && age >= SEUIL_DORT) {
        etat = 'dort';
        const depuisRepub = a.republieLe ? joursEntre(a.republieLe, ref) : null;
        if (depuisRepub === null || depuisRepub >= DELAI_REPUBLIER) remede = 'republier';
        else if (depuisRepub >= SEUIL_DORT) {
          // Republiée il y a au moins 7 jours, toujours rien : −10 % (pas deux baisses en 14 jours).
          const b = derniereBaisse(a);
          if (!b || joursEntre(b.date, ref) >= DELAI_APRES_BAISSE) remede = 'baisser';
        }
      } else if (favoris >= 3 || (favoris >= 1 && age < SEUIL_DORT)) {
        etat = 'marche';
      }
      if (favoris >= 1 && age >= SEUIL_DORT && (!a.offreLe || joursEntre(a.offreLe, ref) >= DELAI_OFFRE)) {
        offre = prixOffre(a, coefMin);
        if (offre) remede = remede || 'offre';
      }
    }
    liste.push({ article: a, annonce: x, favoris, vues, age, etat, remede, offre });
  }
  const avecVues = liste.filter((s) => s.vues !== null);
  return {
    liste,
    enLigne: liste.length,
    avecFavoris: liste.filter((s) => s.favoris > 0).length,
    dorment: liste.filter((s) => s.etat === 'dort').length,
    vuesMoyennes: avecVues.length ? Math.round(avecVues.reduce((s, x) => s + x.vues, 0) / avecVues.length) : null,
    connue: liste.some((s) => s.favoris !== null),
  };
}

// ---------- Ce qui marche chez toi ----------

/** Les ventes par type d'article depuis `debut` : nombre, marge moyenne, coefficient. */
export function parType(articles, debut, ref, { coefMin = COEF_MIN } = {}) {
  const vendus = (articles || []).filter((a) => a.statut === 'vendu' && a.dateVente && (!debut || a.dateVente >= debut) && a.dateVente <= ref);
  const groupes = new Map();
  for (const a of vendus) {
    const t = typeArticle(a.titre);
    if (!groupes.has(t)) groupes.set(t, []);
    groupes.get(t).push(a);
  }
  const lignes = [...groupes.entries()].map(([type, l]) => {
    const avecCout = l.filter((a) => n(a.prixAchat) > 0 && n(a.prixVente) > 0);
    const coef = avecCout.length ? avecCout.reduce((s, a) => s + a.prixVente, 0) / avecCout.reduce((s, a) => s + a.prixAchat, 0) : null;
    return { type, ventes: l.length, margeMoyenne: arrondi(l.reduce((s, a) => s + margeArticle(a), 0) / l.length), coefficient: coef === null ? null : Math.round(coef * 10) / 10 };
  }).sort((x, y) => y.ventes - x.ventes || y.margeMoyenne - x.margeMoyenne);
  const sousRegle = vendus.filter((a) => n(a.prixAchat) > 0 && n(a.prixVente) > 0 && a.prixVente < a.prixAchat * coefMin);
  return { lignes, sousRegle };
}

// ---------- Vers l'objectif ----------

/**
 * Le mois en cours face à l'objectif, la projection de fin de mois (rythme du
 * mois), les paliers (via progression) et la traduction de l'écart en ventes
 * et en annonces par jour, au taux de vente constaté. Des estimations : l'écran
 * le dit.
 */
export function versObjectif(donnees, plan, ref) {
  const articles = donnees.articles || [];
  const [a, m] = ref.split('-').map(Number);
  const joursMois = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const debutMois = `${ref.slice(0, 7)}-01`;
  const ecoules = joursEntre(debutMois, ref) + 1;
  const mois = bilanPeriode(articles, donnees.depenses || [], debutMois, ref);
  const objectifMois = Math.round(plan.objectifJour * 30); // 50 €/jour = 1 500 €/mois, comme annoncé
  const projection = arrondi((mois.beneficeNet / ecoules) * joursMois);
  const pr = progression(donnees, plan, ref);
  const manque = pr.suivant !== null ? Math.max(0, pr.suivant - pr.trente.parJour) : 0;
  // Taux de vente depuis le début du plan : ventes ÷ annonces publiées.
  const publiees = articles.filter((x) => x.dateMiseEnLigne && x.dateMiseEnLigne >= plan.debut && x.dateMiseEnLigne <= ref).length;
  const ventes = articles.filter((x) => x.statut === 'vendu' && x.dateVente && x.dateVente >= plan.debut && x.dateVente <= ref).length;
  const taux = publiees >= 5 && ventes >= 3 ? ventes / publiees : null;
  const ventesEnPlus = manque > 0 && pr.margeMoyenne > 0 ? manque / pr.margeMoyenne : null;
  const ventesJourActuelles = pr.trente.ventes / Math.max(1, pr.trente.jours);
  const annoncesJour = ventesEnPlus !== null && taux ? Math.ceil((ventesJourActuelles + ventesEnPlus) / taux) : null;
  return {
    mois: { benefice: arrondi(mois.beneficeNet), ventes: mois.nbVentes, objectif: objectifMois, projection, joursRestants: joursMois - ecoules, ratio: objectifMois > 0 ? Math.max(0, mois.beneficeNet) / objectifMois : 0 },
    moyenne: { parJour: arrondi(pr.trente.parJour), jours: pr.trente.jours },
    paliers: pr.paliers, palierAtteint: pr.palierAtteint, suivant: pr.suivant, manque: arrondi(manque),
    margeMoyenne: pr.margeMoyenne === null ? null : arrondi(pr.margeMoyenne),
    ventesEnPlus: ventesEnPlus === null ? null : Math.round(ventesEnPlus * 10) / 10,
    taux, annoncesPourVente: taux ? Math.round(1 / taux) : null, annoncesJour,
  };
}

// ---------- Le programme du jour ----------

/**
 * Annonces publiées un jour donné : le plus grand des deux comptes, articles
 * de Resold mis en ligne ce jour-là, ou annonces relevées par l'extension
 * publiées ce jour-là (comptées avant même que Resold les importe).
 */
export function publieesLe(articles, jour, annonces = null) {
  const parArticles = (articles || []).filter((a) => a.dateMiseEnLigne === jour).length;
  const parVinted = (annonces || []).filter((x) => x.publie && annonceActive(x) && jourLocal(x.publie) === jour).length;
  return Math.max(parArticles, parVinted);
}

/**
 * La niche du moment, d'après le Radar (classement déjà calculé) : la
 * recherche la plus demandée, et le coût Shein + port à ne pas dépasser pour
 * tenir ×2 au prix médian constaté.
 */
export function nicheDuMoment(recherchesClassees, coefMin = COEF_MIN) {
  const r = (recherchesClassees || []).find((x) => x.demande > 0 || x.partis > 0);
  if (!r) return null;
  return { texte: r.texte, demande: r.demande, partis: r.partis, prixMedian: r.prixMedian, coutMax: r.prixMedian ? Math.floor((r.prixMedian / coefMin) * 2) / 2 : null };
}

/**
 * Pour relier une nouvelle annonce à l'article qu'elle remplace quand le titre
 * a changé (repost d'un article qui dormait) : les articles en vente dont
 * l'annonce est masquée ou a disparu, et ceux retirés tout seuls depuis moins
 * de 14 jours. Les plus proches en prix d'abord.
 */
export function republicationsPossibles(art, articles, annonces, ref) {
  const idx = indexAnnonces(annonces);
  const ecart = (a) => (Number.isFinite(art.prixAffiche) && Number.isFinite(a.prixAffiche) ? Math.abs(a.prixAffiche - art.prixAffiche) : 0);
  // Un repost garde à peu près son prix : une chemise à 15 € n'est pas le repost d'une robe à 50 €.
  const prixProche = (a) => !(art.prixAffiche > 0 && a.prixAffiche > 0) || (a.prixAffiche >= art.prixAffiche / 1.5 && a.prixAffiche <= art.prixAffiche * 1.5);
  const vues = new Set();
  return (articles || []).filter((a) => {
    if (a.id === art.id || !a.annonceVinted || String(a.annonceVinted) === String(art.annonceVinted)) return false;
    if (!prixProche(a)) return false;
    if (a.sansRelance && !(a.republieLe && a.republieLe > a.sansRelance)) return false; // « Supprimer » : pas de republication voulue
    // Doublons d'une même annonce, ou même titre au même prix : une seule ligne.
    const cle = `${normaliserTitre(a.titre)}|${a.prixAffiche}`;
    if (vues.has(String(a.annonceVinted)) || vues.has(cle)) return false;
    vues.add(String(a.annonceVinted)); vues.add(cle);
    if (a.statut === 'retire') return !!a.retireAuto && joursEntre(a.retireAuto, ref) <= 14;
    if (a.statut !== 'en_vente') return false;
    const x = idx.get(String(a.annonceVinted));
    return !!(annonces && annonces.length) && (!x || !annonceActive(x));
  }).sort((a, b) => ecart(a) - ecart(b));
}

/**
 * Une annonce Vinted nouvelle est-elle la republication d'un article en
 * vente (ou retiré tout seul récemment, son annonce supprimée) ? Même titre,
 * et l'ancienne annonce a disparu ou dormait (remède « republier »). Une
 * seule candidate, sinon on ne devine pas.
 */
export function republication(nouvelle, articles, annonces, ref) {
  const t = normaliserTitre(nouvelle.titre);
  if (!t) return null;
  const idx = indexAnnonces(annonces);
  const sante = new Map(santeAnnonces(articles, annonces, ref).liste.map((s) => [s.article.id, s]));
  const candidats = (articles || []).filter((a) => {
    // Retiré tout seul (annonce supprimée) il y a moins de 14 jours : c'était peut-être pour la republier.
    const retireRecent = a.statut === 'retire' && a.retireAuto && joursEntre(a.retireAuto, ref) <= 14;
    if ((a.statut !== 'en_vente' && !retireRecent) || !a.annonceVinted || String(a.annonceVinted) === String(nouvelle.id)) return false;
    if (normaliserTitre(a.titre) !== t) return false;
    const ancienne = idx.get(String(a.annonceVinted));
    const s = sante.get(a.id);
    return !ancienne || !annonceActive(ancienne) || (s && s.etat === 'dort');
  });
  return candidats.length === 1 ? candidats[0] : null;
}
