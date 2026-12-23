// Mon plan : le cap du business, calculé à partir des données.
//
// Le plan tient en quelques réglages (budget de départ, objectif par jour,
// rythme d'annonces, coefficient visé, réinvestissement, mise de côté) ; tout
// le reste se déduit des articles, achats et frais : ce qu'il reste pour
// acheter, le rythme tenu, le palier atteint, la phase, ce qu'il faut pour
// atteindre l'objectif. Rien n'est stocké en plus.
//
// Les seuils (coefficient ×3, plancher ×2, paliers, phases) sont des règles du
// plan, pas des vérités : ils se règlent, et l'écran le dit.
//
// Module pur (ni DOM, ni réseau), vérifié par les tests.

import { joursEntre, ajouterJoursIso, lundiDe, bilanPeriode, partGardee, margeArticle, delaiVente, parGroupe } from './calculs.js';
import { totalAchat } from './achats.js';

const n = (v) => (Number.isFinite(v) ? v : 0);
const arrondi = (v) => Math.round(v * 100) / 100;
const demi = (v) => Math.ceil(v * 2 - 1e-9) / 2; // arrondi au 0,50 € supérieur

/** Réglages par défaut (ceux d'Aymeric au lancement). */
export function planParDefaut(ref) {
  return {
    debut: ref,
    budget: 50,          // € pour les premiers achats
    objectifJour: 50,    // € de bénéfice net par jour
    annoncesJour: 7,     // annonces à publier par jour (5 jusqu'au 23/12/2026)
    coefficient: 3,      // prix affiché visé = coût × 3
    coefMin: 2,          // règle de prix : jamais sous 2 × le coût
    reinvestDebut: 70,   // % du bénéfice réinvesti les 3 premiers mois
    reinvestEnsuite: 50, // % ensuite
    miseDeCote: 12,      // % du CA des articles achetés, pour les cotisations
    coutAchat: 14,       // € : coût prévu d'un article port compris (Shein 10 à 15 €), tant qu'il y a moins de 5 achats
  };
}

/** Le plan enregistré, complété par les valeurs par défaut. */
export function planDe(reglages, ref) {
  const p = (reglages && reglages.plan) || {};
  const d = planParDefaut(ref);
  const res = { ...d };
  for (const cle of Object.keys(d)) {
    if (cle === 'debut') res.debut = typeof p.debut === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.debut) ? p.debut : d.debut;
    else if (Number.isFinite(p[cle]) && p[cle] >= 0) res[cle] = p[cle];
  }
  res.coefficient = Math.max(1, res.coefficient);
  res.actif = !!(reglages && reglages.plan);
  return res;
}

// ---------- Prix ----------

/**
 * Prix conseillés d'un article d'après son coût : affiché (coût × coefficient,
 * au moins coût + 8 €) et plancher sous lequel on refuse une offre (coût × 2,
 * au moins coût + 5 €). Rien pour un article qui n'a rien coûté.
 */
export function prixConseilles(cout, coefficient = 3) {
  if (!Number.isFinite(cout) || cout <= 0) return null;
  return {
    affiche: Math.ceil(Math.max(cout * coefficient, cout + 8)),
    plancher: demi(Math.max(cout * 2, cout + 5)),
  };
}

/**
 * « Est-ce que j'achète ? » : prix, port, protection et revente estimée.
 * Verdict oui (×3 et 8 € de marge au moins), limite (×2 et 5 €), non.
 */
export function verdictAchat({ prix, port = 0, protection = 0, revente }, coefficient = 3) {
  const cout = arrondi(n(prix) + n(port) + n(protection));
  if (!(cout > 0) || !(revente > 0)) return null;
  const marge = arrondi(revente - cout);
  const coef = revente / cout;
  const conseils = prixConseilles(cout, coefficient);
  let verdict = 'non';
  if (coef >= coefficient && marge >= 8) verdict = 'oui';
  else if (coef >= 2 && marge >= 5) verdict = 'limite';
  const raisons = {
    oui: 'Bonne affaire : la marge laisse de la place pour négocier.',
    limite: 'Ça passe, mais sans marge de négociation. Seulement si ça part vite.',
    non: coef < 2 ? 'Pas assez de marge : la revente ne couvre pas deux fois le coût.' : 'Trop peu de bénéfice à la clé pour le temps passé.',
  };
  return { cout, marge, coefficient: coef, verdict, raison: raisons[verdict], ...conseils };
}

// ---------- Budget ----------

/** Part du bénéfice réinvestie à la date `ref` (plus forte les 3 premiers mois). */
export function tauxReinvest(plan, ref) {
  const [a, m, j] = plan.debut.split('-').map(Number);
  const trois = new Date(Date.UTC(a, m - 1 + 3, j)).toISOString().slice(0, 10);
  return (ref < trois ? plan.reinvestDebut : plan.reinvestEnsuite) / 100;
}

/**
 * La caisse depuis le début du plan.
 * caisse = budget + encaissé (part gardée) − achats − frais ; on en retire la
 * mise de côté pour les cotisations, puis la part du bénéfice que tu peux te
 * verser ; le reste sert à racheter.
 */
export function budgetPlan(donnees, plan, ref) {
  const debut = plan.debut;
  const dans = (d) => !!d && d >= debut && d <= ref;
  const articles = donnees.articles || [];
  const vendus = articles.filter((a) => a.statut === 'vendu' && dans(a.dateVente));
  const encaisse = vendus.reduce((s, a) => s + n(a.prixVente) * partGardee(a), 0);
  const reverse = vendus.reduce((s, a) => s + n(a.prixVente) * (1 - partGardee(a)), 0);
  const achats = (donnees.achats || []).filter((x) => dans(x.date)).reduce((s, x) => s + totalAchat(x), 0);
  const frais = (donnees.depenses || []).filter((x) => dans(x.date)).reduce((s, x) => s + n(x.montant), 0)
    + vendus.reduce((s, a) => s + n(a.frais), 0);
  const caAchetes = vendus.filter((a) => a.origine !== 'perso').reduce((s, a) => s + n(a.prixVente), 0);
  const miseDeCote = caAchetes * plan.miseDeCote / 100;
  const caisse = plan.budget + encaisse - achats - frais;
  const benefice = vendus.reduce((s, a) => s + margeArticle(a), 0) - (donnees.depenses || []).filter((x) => dans(x.date)).reduce((s, x) => s + n(x.montant), 0);
  const reinvest = tauxReinvest(plan, ref);
  const pourToi = Math.max(0, Math.min(caisse - miseDeCote, (benefice - miseDeCote) * (1 - reinvest)));
  const pourAcheter = Math.max(0, caisse - miseDeCote - pourToi);

  // Coût d'un article : la moyenne des 20 derniers achats dès qu'il y en a 5,
  // sinon le coût prévu dans les réglages.
  const couts = articles.filter((a) => a.origine !== 'perso' && a.prixAchat > 0).sort((x, y) => (y.dateAchat || '').localeCompare(x.dateAchat || '')).slice(0, 20).map((a) => a.prixAchat);
  const coutMoyen = couts.length >= 5 ? couts.reduce((s, x) => s + x, 0) / couts.length : Math.max(1, plan.coutAchat);
  return {
    budget: plan.budget,
    encaisse: arrondi(encaisse),
    reverse: arrondi(reverse),
    achats: arrondi(achats),
    frais: arrondi(frais),
    caisse: arrondi(caisse),
    benefice: arrondi(benefice),
    miseDeCote: arrondi(miseDeCote),
    tauxReinvest: reinvest,
    pourToi: arrondi(pourToi),
    pourAcheter: arrondi(pourAcheter),
    coutMoyen: arrondi(coutMoyen),
    coutMoyenEstime: couts.length < 5,
    articlesAchetables: Math.floor(pourAcheter / coutMoyen + 1e-9),
  };
}

// ---------- Rythme d'annonces ----------

/** Annonces publiées aujourd'hui et cette semaine, face au rythme visé. */
export function rythme(donnees, plan, ref) {
  const articles = donnees.articles || [];
  const lundi = lundiDe(ref);
  const debut = lundi > plan.debut ? lundi : plan.debut;
  const publiees = (a) => a.dateMiseEnLigne;
  const jour = articles.filter((a) => publiees(a) === ref).length;
  const semaine = articles.filter((a) => publiees(a) && publiees(a) >= debut && publiees(a) <= ref).length;
  const joursSemaine = Math.max(1, joursEntre(debut, ref) + 1);
  const enLigne = articles.filter((a) => a.statut === 'en_vente' || a.statut === 'en_stock').length;
  return {
    jour,
    cibleJour: plan.annoncesJour,
    semaine,
    cibleSemaine: plan.annoncesJour * joursSemaine,
    joursSemaine,
    enLigne,
    total: articles.filter((a) => publiees(a) && publiees(a) >= plan.debut && publiees(a) <= ref).length,
  };
}

// ---------- Progression vers l'objectif ----------

/** Les paliers vers l'objectif par jour (20, 40, 70 et 100 %). */
export function paliers(objectifJour) {
  return [0.2, 0.4, 0.7, 1].map((k) => Math.round(objectifJour * k));
}

/** Bénéfice net moyen par jour sur les `nb` derniers jours (bornés au début du plan). */
export function moyenneJour(donnees, plan, ref, nb) {
  let debut = ajouterJoursIso(ref, -(nb - 1));
  if (debut < plan.debut) debut = plan.debut;
  const jours = Math.max(1, joursEntre(debut, ref) + 1);
  const b = bilanPeriode(donnees.articles || [], donnees.depenses || [], debut, ref);
  return { jours, benefice: b.beneficeNet, parJour: b.beneficeNet / jours, ventes: b.nbVentes };
}

/**
 * Où on en est et ce qu'il faut pour l'objectif : ventes par jour nécessaires
 * (objectif ÷ marge moyenne par vente) et annonces à garder en ligne (ventes
 * par jour × délai moyen de vente).
 */
export function progression(donnees, plan, ref) {
  const sept = moyenneJour(donnees, plan, ref, 7);
  const trente = moyenneJour(donnees, plan, ref, 30);
  const lst = paliers(plan.objectifJour);
  const atteint = lst.filter((p) => trente.parJour >= p).length;
  const suivant = lst[atteint] ?? null;

  // Marge et délai moyens sur les 30 dernières ventes (toutes dates confondues).
  const vendus = (donnees.articles || []).filter((a) => a.statut === 'vendu' && a.dateVente)
    .sort((x, y) => y.dateVente.localeCompare(x.dateVente)).slice(0, 30);
  const margeMoy = vendus.length ? vendus.reduce((s, a) => s + margeArticle(a), 0) / vendus.length : null;
  const delais = vendus.map(delaiVente).filter((d) => d !== null);
  const delaiMoy = delais.length ? delais.reduce((s, x) => s + x, 0) / delais.length : null;
  const ventesJour = margeMoy > 0 ? plan.objectifJour / margeMoy : null;
  const enLigneNecessaires = ventesJour !== null && delaiMoy !== null ? Math.ceil(ventesJour * Math.max(1, delaiMoy)) : null;
  return {
    sept, trente,
    paliers: lst, palierAtteint: atteint, suivant,
    ratio: plan.objectifJour > 0 ? Math.max(0, trente.parJour) / plan.objectifJour : 0,
    margeMoyenne: margeMoy, delaiMoyen: delaiMoy, nbVentesRef: vendus.length,
    ventesJourNecessaires: ventesJour,
    enLigneNecessaires,
    objectifMois: (jours) => Math.round((suivant ?? plan.objectifJour) * jours),
  };
}

/**
 * Objectif du mois suggéré : le palier suivant tenu sur tout le mois, ou le
 * rythme déjà tenu s'il est plus haut (jamais en dessous de ce qu'on fait déjà).
 */
export function objectifMoisSuggere(donnees, plan, ref) {
  const [a, m] = ref.split('-').map(Number);
  const joursMois = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const p = progression(donnees, plan, ref);
  const parJour = Math.max(p.suivant ?? plan.objectifJour, p.trente.parJour);
  return Math.ceil((parJour * joursMois) / 50) * 50;
}

// ---------- Phases ----------

/**
 * Les quatre phases et leurs étapes, cochées d'après les données.
 * Lancement (moins de 30 ventes), Test et réglages (moins de 100),
 * Spécialisation (jusqu'à l'objectif tenu sur 30 jours), Croissance.
 */
export function phases(donnees, plan, ref) {
  const articles = donnees.articles || [];
  const depuis = (d) => !!d && d >= plan.debut && d <= ref;
  const ventes = articles.filter((a) => a.statut === 'vendu' && depuis(a.dateVente));
  const nbVentes = ventes.length;
  const publiees = articles.filter((a) => depuis(a.dateMiseEnLigne)).length;
  const achetes = articles.filter((a) => a.origine !== 'perso' && depuis(a.dateAchat));
  const vendusAchetes = ventes.filter((a) => a.origine !== 'perso' && a.prixAchat > 0);
  const coef = vendusAchetes.length ? vendusAchetes.reduce((s, a) => s + n(a.prixVente), 0) / vendusAchetes.reduce((s, a) => s + a.prixAchat, 0) : null;
  const delais = ventes.map(delaiVente).filter((d) => d !== null);
  const delai = delais.length ? delais.reduce((s, x) => s + x, 0) / delais.length : null;
  const dormantes = articles.filter((a) => a.statut === 'en_vente' && (a.dateMiseEnLigne || a.dateAchat) && joursEntre(a.dateMiseEnLigne || a.dateAchat, ref) >= 60).length;
  const p = progression(donnees, plan, ref);
  const top = parGroupe(articles, 'categorie', { debut: plan.debut, fin: ref }, ref).filter((g) => g.cle !== '(non renseigné)' && g.nbVendus > 0).slice(0, 2);
  const [p1, p2, p3] = p.paliers;

  const liste = [
    {
      cle: 'lancement', nom: 'Lancement', but: 'Tout mettre en ligne et faire tes 30 premières ventes.',
      etapes: [
        { texte: '20 annonces en ligne', fait: publiees >= 20, detail: `${Math.min(publiees, 20)}/20` },
        { texte: 'Premier achat pour revendre', fait: achetes.length > 0 },
        { texte: 'Première vente', fait: nbVentes > 0 },
        { texte: '30 ventes', fait: nbVentes >= 30, detail: `${Math.min(nbVentes, 30)}/30` },
      ],
    },
    {
      cle: 'test', nom: 'Test et réglages', but: 'Trouver ce qui se vend, à quel prix, et en combien de temps.',
      etapes: [
        { texte: `Coefficient moyen d’au moins ×${String(Math.min(2.5, plan.coefficient)).replace('.', ',')}`, fait: coef !== null && coef >= Math.min(2.5, plan.coefficient), detail: coef !== null ? `×${coef.toFixed(1).replace('.', ',')}` : 'pas encore de vente achetée' },
        { texte: 'Délai de vente moyen sous 30 jours', fait: delai !== null && delai < 30, detail: delai !== null ? `${Math.round(delai)} j` : '' },
        { texte: 'Aucune annonce en ligne depuis 60 jours', fait: nbVentes > 0 && dormantes === 0, detail: dormantes ? `${dormantes} à relancer` : '' },
        { texte: `${p1} €/jour en moyenne sur 30 jours`, fait: p.trente.parJour >= p1 },
        { texte: '100 ventes', fait: nbVentes >= 100, detail: `${Math.min(nbVentes, 100)}/100` },
      ],
    },
    {
      cle: 'specialisation', nom: 'Spécialisation', but: 'Acheter surtout ce qui marche, et monter le panier.',
      etapes: [
        { texte: top.length ? `Miser sur ${top.map((g) => g.cle).join(' et ')}` : 'Repérer tes deux meilleures catégories', fait: top.length >= 2 && nbVentes >= 100, detail: top.length ? 'tes catégories les plus rentables' : 'renseigne la catégorie de chaque article' },
        { texte: `${p2} €/jour en moyenne sur 30 jours`, fait: p.trente.parJour >= p2 },
        { texte: `${p3} €/jour en moyenne sur 30 jours`, fait: p.trente.parJour >= p3 },
      ],
    },
    {
      cle: 'croissance', nom: 'Croissance', but: `Tenir ${plan.objectifJour} €/jour, puis passer au cran au dessus.`,
      etapes: [
        { texte: `${plan.objectifJour} €/jour en moyenne sur 30 jours`, fait: p.trente.parJour >= plan.objectifJour },
        { texte: `${plan.objectifJour * 30} € de bénéfice sur 30 jours`, fait: p.trente.benefice >= plan.objectifJour * 30 && p.trente.jours >= 30 },
      ],
    },
  ];
  let actuelle = 0;
  if (nbVentes >= 30) actuelle = 1;
  if (nbVentes >= 100) actuelle = 2;
  if (nbVentes >= 100 && p.trente.parJour >= plan.objectifJour) actuelle = 3;
  return { liste, actuelle, nbVentes, publiees, coefficient: coef, delaiMoyen: delai, top };
}

/** Les règles du plan (affichées telles quelles, réglages compris). */
export function regles(plan) {
  const c = String(plan.coefficient).replace('.', ',');
  return [
    { titre: 'Acheter', texte: `Seulement si la revente vaut au moins ×${c} le coût, avec 8 € de marge ou plus. Le calculateur le vérifie.` },
    { titre: 'Afficher', texte: `Prix affiché : coût ×${c}. Plancher : ×2 (au moins coût + 5 €). En dessous, on refuse l’offre.` },
    { titre: 'Publier', texte: `${plan.annoncesJour} annonces par jour, ou le maximum que permet la caisse. Les vêtements confiés comptent.` },
    { titre: 'Relancer', texte: '30 jours sans vente : baisser de 10 à 15 %. 60 jours : republier avec de nouvelles photos.' },
    { titre: 'Réinvestir', texte: `${plan.reinvestDebut} % du bénéfice repart en achats les 3 premiers mois, puis ${plan.reinvestEnsuite} %.` },
    { titre: 'Shein neuf', texte: 'Garde les étiquettes et l’emballage : « neuf avec étiquette » se vend mieux et plus cher.' },
    { titre: 'Jamais', texte: 'Pas de dropshipping (interdit par Vinted) : on ne vend que ce qu’on a en main.' },
    { titre: 'Statut', texte: 'Acheter pour revendre est une activité commerciale : micro-entreprise et compte Vinted Pro. Vinted transmet aux impôts les comptes à 30 ventes ou 2 000 € par an.' },
  ];
}
