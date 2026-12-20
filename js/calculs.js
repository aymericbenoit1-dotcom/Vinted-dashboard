// Calculs du tableau de bord : fonctions pures, sans DOM ni stockage.
// Toutes les dates sont des chaînes ISO « AAAA-MM-JJ » ; les montants sont en euros.
//
// Définitions retenues (affichées aussi dans l'interface) :
// - Chiffre d'affaires (CA) : somme des prix de vente des articles vendus dans la période.
// - Marge sur ventes : CA − prix d'achat des articles vendus − frais rattachés à ces articles.
// - Bénéfice net : marge sur ventes − dépenses générales de la période (emballages, boosts…).
// - Délai de vente : jours entre la mise en ligne (à défaut l'achat) et la vente.
// - Taux de vente : vendus dans la période ÷ (vendus dans la période + articles encore
//   en vente à la fin de la période).

export const STATUTS = {
  en_stock: 'En stock (pas en ligne)',
  en_vente: 'En vente',
  vendu: 'Vendu',
  retire: 'Retiré',
};

const MS_JOUR = 86400000;

/** Nombre de jours entre deux dates ISO (b − a). */
export function joursEntre(a, b) {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / MS_JOUR);
}

/** Date ISO du jour (heure locale). */
export function aujourdhui(d = new Date()) {
  return isoLocale(d);
}

function isoLocale(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const j = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${j}`;
}

function dernierJourDuMois(annee, mois) {
  // mois : 1–12
  return new Date(Date.UTC(annee, mois, 0)).getUTCDate();
}

/**
 * Bornes d'une période nommée, relativement à la date `ref` (ISO).
 * Retourne { debut, fin } (inclusives) ; `debut` null = depuis toujours.
 */
export function bornesPeriode(nom, ref, perso = {}) {
  const [a, m] = ref.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  const moisIso = (an, mo, j) => `${an}-${pad(mo)}-${pad(j)}`;
  const recul = (jours) => {
    const d = new Date(Date.UTC(a, m - 1, +ref.slice(8, 10) - jours));
    return d.toISOString().slice(0, 10);
  };
  switch (nom) {
    case 'aujourdhui':
      return { debut: ref, fin: ref };
    case 'hier':
      return { debut: recul(1), fin: recul(1) };
    case '7j':
      return { debut: recul(6), fin: ref };
    case '30j':
      return { debut: recul(29), fin: ref };
    case '90j':
      return { debut: recul(89), fin: ref };
    case '1an':
      return { debut: recul(364), fin: ref };
    case 'mois':
      return { debut: moisIso(a, m, 1), fin: moisIso(a, m, dernierJourDuMois(a, m)) };
    case 'mois_precedent': {
      const an = m === 1 ? a - 1 : a;
      const mo = m === 1 ? 12 : m - 1;
      return { debut: moisIso(an, mo, 1), fin: moisIso(an, mo, dernierJourDuMois(an, mo)) };
    }
    case '3_mois': {
      let an = a;
      let mo = m - 2;
      if (mo < 1) { mo += 12; an -= 1; }
      return { debut: moisIso(an, mo, 1), fin: moisIso(a, m, dernierJourDuMois(a, m)) };
    }
    case 'annee':
      return { debut: `${a}-01-01`, fin: `${a}-12-31` };
    case 'annee_precedente':
      return { debut: `${a - 1}-01-01`, fin: `${a - 1}-12-31` };
    case 'perso': {
      const debut = perso.debut || null;
      const fin = perso.fin || ref;
      // Dates saisies à l'envers : on les remet dans l'ordre.
      return debut && debut > fin ? { debut: fin, fin: debut } : { debut, fin };
    }
    case 'tout':
    default:
      return { debut: null, fin: '9999-12-31' };
  }
}

export function dansPeriode(date, { debut, fin }) {
  if (!date) return false;
  return (!debut || date >= debut) && (!fin || date <= fin);
}

const n = (v) => (Number.isFinite(v) ? v : 0);
const somme = (liste, f) => liste.reduce((s, x) => s + n(f(x)), 0);

/** Date à partir de laquelle l'article est considéré en vente. */
export function dateDebutVente(art) {
  return art.dateMiseEnLigne || art.dateAchat || null;
}

/** Délai de vente en jours, ou null si incalculable. */
export function delaiVente(art) {
  const debut = dateDebutVente(art);
  if (art.statut !== 'vendu' || !art.dateVente || !debut) return null;
  const j = joursEntre(debut, art.dateVente);
  return j >= 0 ? j : null;
}

/** Part de la vente qui revient à l'utilisateur (un article prêté par quelqu'un d'autre : il en reverse une partie). */
export function partGardee(art) {
  return art.origine === 'perso' && Number.isFinite(art.partGardee) ? Math.max(0, Math.min(100, art.partGardee)) / 100 : 1;
}

export function margeArticle(art) {
  return n(art.prixVente) * partGardee(art) - n(art.prixAchat) - n(art.frais);
}

export function mediane(valeurs) {
  if (!valeurs.length) return null;
  const t = [...valeurs].sort((x, y) => x - y);
  const mil = Math.floor(t.length / 2);
  return t.length % 2 ? t[mil] : (t[mil - 1] + t[mil]) / 2;
}

const moyenne = (v) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : null);

/** L'article était-il en vente (non vendu, non retiré) à la date `date` ? */
function enVenteA(art, date) {
  if (art.statut === 'retire') return false;
  const debut = dateDebutVente(art);
  if (!debut || debut > date) return false;
  if (art.statut === 'vendu') return !!art.dateVente && art.dateVente > date;
  return art.statut === 'en_vente' || art.statut === 'en_stock';
}

/** Indicateurs principaux d'une période. */
export function indicateurs(articles, depenses, periode, ref) {
  const vendus = articles.filter((a) => a.statut === 'vendu' && dansPeriode(a.dateVente, periode));
  const ca = somme(vendus, (a) => a.prixVente);
  const coutAchat = somme(vendus, (a) => a.prixAchat);
  const fraisArticles = somme(vendus, (a) => a.frais);
  // Part reversée sur les articles confiés (vêtements prêtés) : ni marge ni bénéfice.
  const partReversee = somme(vendus, (a) => n(a.prixVente) * (1 - partGardee(a)));
  const margeVentes = ca - partReversee - coutAchat - fraisArticles;
  const depensesPeriode = somme(depenses.filter((d) => dansPeriode(d.date, periode)), (d) => d.montant);
  const beneficeNet = margeVentes - depensesPeriode;
  const achatsPeriode = somme(articles.filter((a) => dansPeriode(a.dateAchat, periode)), (a) => a.prixAchat);
  const delais = vendus.map(delaiVente).filter((d) => d !== null);

  const finEffective = periode.fin && periode.fin < ref ? periode.fin : ref;
  const encoreEnVente = articles.filter((a) => enVenteA(a, finEffective)).length;
  const denom = vendus.length + encoreEnVente;

  // Coefficient multiplicateur moyen (prix de vente ÷ prix d'achat), calculé
  // uniquement sur les ventes dont le prix d'achat est connu et non nul.
  // Tes propres affaires n'ont pas de prix d'achat : elles ne comptent ni dans
  // le coefficient ni dans les ventes « sans prix d'achat ».
  const avecCout = vendus.filter((a) => a.origine !== 'perso' && Number.isFinite(a.prixAchat) && a.prixAchat > 0);
  const sansCout = vendus.filter((a) => a.origine !== 'perso').length - avecCout.length;
  const coefficient = avecCout.length ? somme(avecCout, (a) => a.prixVente) / somme(avecCout, (a) => a.prixAchat) : null;

  return {
    nbVentes: vendus.length,
    nbAvecCout: avecCout.length,
    nbSansCout: sansCout,
    coefficient,
    ca,
    coutAchat,
    fraisArticles,
    partReversee,
    margeVentes,
    depenses: depensesPeriode,
    beneficeNet,
    tauxMarge: ca > 0 ? margeVentes / ca : null,
    tauxBeneficeNet: ca > 0 ? beneficeNet / ca : null,
    panierMoyen: vendus.length ? ca / vendus.length : null,
    margeMoyenne: vendus.length ? margeVentes / vendus.length : null,
    achatsPeriode,
    delaiMoyen: moyenne(delais),
    delaiMedian: mediane(delais),
    tauxVente: denom > 0 ? vendus.length / denom : null,
  };
}

export const TRANCHES_ANCIENNETE = [
  { cle: 'moins30', libelle: 'Moins de 30 jours', min: 0, max: 29 },
  { cle: '30a89', libelle: '30 à 89 jours', min: 30, max: 89 },
  { cle: '90a179', libelle: '90 à 179 jours', min: 90, max: 179 },
  { cle: '180plus', libelle: '180 jours et plus', min: 180, max: Infinity },
];

/** État du stock actuel (articles ni vendus ni retirés). */
export function stock(articles, ref) {
  const enStock = articles.filter((a) => a.statut === 'en_vente' || a.statut === 'en_stock');
  const tranches = TRANCHES_ANCIENNETE.map((t) => ({ ...t, nb: 0, capital: 0 }));
  let sansDate = 0;
  for (const a of enStock) {
    const debut = dateDebutVente(a);
    if (!debut) { sansDate += 1; continue; }
    const age = Math.max(0, joursEntre(debut, ref));
    const t = tranches.find((x) => age >= x.min && age <= x.max);
    t.nb += 1;
    t.capital += n(a.prixAchat);
  }
  const capital = somme(enStock, (a) => a.prixAchat);
  const valeurAffichee = somme(enStock, (a) => a.prixAffiche);
  const ages = enStock.map(dateDebutVente).filter(Boolean).map((d) => Math.max(0, joursEntre(d, ref)));
  return {
    nb: enStock.length,
    nbEnLigne: enStock.filter((a) => a.statut === 'en_vente').length,
    nbPasEnLigne: enStock.filter((a) => a.statut === 'en_stock').length,
    capital,
    valeurAffichee,
    margePotentielle: valeurAffichee - capital,
    ageMoyen: moyenne(ages),
    tranches,
    sansDate,
    plusAnciens: enStock
      .filter((a) => dateDebutVente(a))
      .map((a) => ({ ...a, age: Math.max(0, joursEntre(dateDebutVente(a), ref)) }))
      .sort((x, y) => y.age - x.age)
      .slice(0, 10),
  };
}

/**
 * Regroupe par clé (catégorie, marque…) : ventes de la période et stock actuel.
 * Le taux de vente du groupe = vendus dans la période ÷ (vendus + encore en vente).
 */
export function parGroupe(articles, champ, periode, ref) {
  const groupes = new Map();
  const finEffective = periode.fin && periode.fin < ref ? periode.fin : ref;
  const obtenir = (cle) => {
    if (!groupes.has(cle)) groupes.set(cle, { cle, nbVendus: 0, ca: 0, marge: 0, delais: [], enVente: 0 });
    return groupes.get(cle);
  };
  for (const a of articles) {
    const cle = (a[champ] || '').trim() || '(non renseigné)';
    if (a.statut === 'vendu' && dansPeriode(a.dateVente, periode)) {
      const g = obtenir(cle);
      g.nbVendus += 1;
      g.ca += n(a.prixVente);
      g.marge += margeArticle(a);
      const d = delaiVente(a);
      if (d !== null) g.delais.push(d);
    } else if (enVenteA(a, finEffective)) {
      obtenir(cle).enVente += 1;
    }
  }
  return [...groupes.values()]
    .map((g) => ({
      cle: g.cle,
      nbVendus: g.nbVendus,
      ca: g.ca,
      marge: g.marge,
      enVente: g.enVente,
      delaiMoyen: moyenne(g.delais),
      tauxVente: g.nbVendus + g.enVente > 0 ? g.nbVendus / (g.nbVendus + g.enVente) : null,
    }))
    .sort((x, y) => y.marge - x.marge || y.nbVendus - x.nbVendus);
}

/** Liste des mois « AAAA-MM » entre deux dates ISO incluses. */
export function moisEntre(debut, fin) {
  const res = [];
  let [a, m] = debut.split('-').map(Number);
  const [af, mf] = fin.split('-').map(Number);
  while (a < af || (a === af && m <= mf)) {
    res.push(`${a}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; a += 1; }
  }
  return res;
}

/** Série mensuelle : CA, marge sur ventes, dépenses, bénéfice net, nombre de ventes. */
export function serieMensuelle(articles, depenses, mois) {
  return mois.map((mo) => {
    const [a, m] = mo.split('-').map(Number);
    const periode = { debut: `${mo}-01`, fin: `${mo}-${String(dernierJourDuMois(a, m)).padStart(2, '0')}` };
    const vendus = articles.filter((x) => x.statut === 'vendu' && dansPeriode(x.dateVente, periode));
    const ca = somme(vendus, (x) => x.prixVente);
    const marge = somme(vendus, margeArticle);
    const dep = somme(depenses.filter((d) => dansPeriode(d.date, periode)), (d) => d.montant);
    const achats = somme(articles.filter((x) => dansPeriode(x.dateAchat, periode)), (x) => x.prixAchat);
    return { mois: mo, nbVentes: vendus.length, ca, marge, depenses: dep, beneficeNet: marge - dep, achats };
  });
}

/** Mois couverts par une période (bornée aux données si elle est ouverte). */
export function moisDePeriode(articles, depenses, periode, ref) {
  const dates = [
    ...articles.flatMap((a) => [a.dateVente, a.dateAchat]),
    ...depenses.map((d) => d.date),
  ].filter(Boolean).sort();
  const debut = periode.debut || dates[0] || ref;
  let fin = periode.fin && periode.fin !== '9999-12-31' ? periode.fin : ref;
  if (fin > ref && periode.debut && periode.debut <= ref) fin = ref;
  if (fin < debut) return [];
  return moisEntre(debut, fin);
}

/**
 * Bilan d'une année civile : douze mois, totaux et compteurs utiles pour la
 * déclaration des plateformes (directive européenne DAC7, UE 2021/514 : la
 * plateforme transmet à l'administration les données des vendeurs ayant réalisé
 * au moins 30 ventes OU au moins 2 000 € de ventes dans l'année).
 */
export function bilanAnnuel(articles, depenses, annee) {
  const mois = moisEntre(`${annee}-01-01`, `${annee}-12-31`);
  const serie = serieMensuelle(articles, depenses, mois);
  const total = serie.reduce(
    (t, m) => ({
      nbVentes: t.nbVentes + m.nbVentes,
      ca: t.ca + m.ca,
      marge: t.marge + m.marge,
      depenses: t.depenses + m.depenses,
      beneficeNet: t.beneficeNet + m.beneficeNet,
      achats: t.achats + m.achats,
    }),
    { nbVentes: 0, ca: 0, marge: 0, depenses: 0, beneficeNet: 0, achats: 0 },
  );
  const depensesParCategorie = {};
  for (const d of depenses.filter((x) => x.date && x.date.startsWith(`${annee}-`))) {
    const c = (d.categorie || '').trim() || 'Autre';
    depensesParCategorie[c] = (depensesParCategorie[c] || 0) + n(d.montant);
  }
  return {
    annee,
    serie,
    total,
    depensesParCategorie,
    dac7: { seuilVentes: 30, seuilMontant: 2000, atteint: total.nbVentes >= 30 || total.ca >= 2000 },
  };
}

/** Années présentes dans les données (plus récente en premier), avec l'année de `ref`. */
export function anneesDisponibles(articles, depenses, ref) {
  const s = new Set([ref.slice(0, 4)]);
  for (const a of articles) for (const d of [a.dateVente, a.dateAchat]) if (d) s.add(d.slice(0, 4));
  for (const d of depenses) if (d.date) s.add(d.date.slice(0, 4));
  return [...s].sort().reverse();
}

// ---------- Ancienneté des annonces ----------
// Repères pour les annonces qui ne partent pas : à surveiller dès 30 jours en
// ligne, à relancer (baisser le prix, republier : c'est toi qui décides) dès 60.
export const ANCIENNETE = { surveiller: 30, relancer: 60 };

export function niveauAnciennete(jours) {
  if (jours === null || jours === undefined) return null;
  if (jours >= ANCIENNETE.relancer) return 'relancer';
  if (jours >= ANCIENNETE.surveiller) return 'surveiller';
  return 'frais';
}

// ---------- Objectif du mois ----------
export const TYPES_OBJECTIF = { benefice: 'Bénéfice net', ca: 'Chiffre d’affaires' };

/**
 * Où en est l'objectif du mois en cours.
 * objectif : { type: 'benefice' | 'ca', montant } ; renvoie null sans objectif.
 */
export function objectifDuMois(articles, depenses, objectif, ref) {
  if (!objectif || !(objectif.montant > 0)) return null;
  const periode = bornesPeriode('mois', ref);
  const k = indicateurs(articles, depenses, periode, ref);
  const type = objectif.type === 'ca' ? 'ca' : 'benefice';
  const valeur = type === 'ca' ? k.ca : k.beneficeNet;
  const joursRestants = joursEntre(ref, periode.fin);
  return {
    type,
    libelle: TYPES_OBJECTIF[type],
    mois: ref.slice(0, 7),
    cible: objectif.montant,
    valeur,
    ratio: Math.max(0, valeur / objectif.montant),
    reste: Math.max(0, objectif.montant - valeur),
    atteint: valeur >= objectif.montant,
    joursRestants,
    nbVentes: k.nbVentes,
  };
}

// ---------- Chiffres par jour, semaine, mois et au total ----------
export function ajouterJoursIso(iso, n) {
  const [a, m, j] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j + n)).toISOString().slice(0, 10);
}

/** Lundi de la semaine d'une date ISO. */
export function lundiDe(iso) {
  const [a, m, j] = iso.split('-').map(Number);
  const jour = (new Date(Date.UTC(a, m - 1, j)).getUTCDay() + 6) % 7;
  return ajouterJoursIso(iso, -jour);
}

/** Bilan d'une période : ventes, CA, marge, frais, bénéfice net. */
export function bilanPeriode(articles, depenses, debut, fin) {
  const p = { debut, fin };
  const vendus = articles.filter((a) => a.statut === 'vendu' && dansPeriode(a.dateVente, p));
  const ca = somme(vendus, (a) => a.prixVente);
  const marge = somme(vendus, margeArticle);
  const dep = somme(depenses.filter((d) => dansPeriode(d.date, p)), (d) => d.montant);
  return { nbVentes: vendus.length, ca, marge, depenses: dep, beneficeNet: marge - dep };
}

/** Aujourd'hui, cette semaine (depuis lundi), ce mois, et depuis le début. */
export function resumeTemporel(articles, depenses, ref) {
  return {
    jour: bilanPeriode(articles, depenses, ref, ref),
    semaine: bilanPeriode(articles, depenses, lundiDe(ref), ref),
    mois: bilanPeriode(articles, depenses, `${ref.slice(0, 7)}-01`, ref),
    total: bilanPeriode(articles, depenses, null, ref),
  };
}

/** Les `n` derniers jours, jusqu'à `ref` inclus. */
export function serieJours(articles, depenses, ref, n = 14) {
  return Array.from({ length: n }, (_, i) => {
    const jour = ajouterJoursIso(ref, i - n + 1);
    return { cle: jour, ...bilanPeriode(articles, depenses, jour, jour) };
  });
}

/** Les `n` dernières semaines (du lundi au dimanche), la semaine en cours comprise. */
export function serieSemaines(articles, depenses, ref, n = 12) {
  const lundi = lundiDe(ref);
  return Array.from({ length: n }, (_, i) => {
    const debut = ajouterJoursIso(lundi, (i - n + 1) * 7);
    return { cle: debut, ...bilanPeriode(articles, depenses, debut, ajouterJoursIso(debut, 6)) };
  });
}

/** Cumul mois par mois depuis la première vente ou dépense. */
export function serieCumulee(articles, depenses, ref) {
  const dates = [...articles.filter((a) => a.statut === 'vendu').map((a) => a.dateVente), ...depenses.map((d) => d.date)].filter(Boolean).sort();
  if (!dates.length) return [];
  let ca = 0;
  let benefice = 0;
  let nb = 0;
  return serieMensuelle(articles, depenses, moisEntre(dates[0], ref)).map((m) => {
    ca += m.ca;
    benefice += m.beneficeNet;
    nb += m.nbVentes;
    return { cle: m.mois, ca, beneficeNet: benefice, nbVentes: nb };
  });
}

// ---------- Un objectif par mois ----------
// Chaque mois a le sien (`reglages.objectifs['AAAA-MM']`), qui se termine le
// dernier jour, atteint ou non. Un montant à 0 veut dire « pas d'objectif ».

/** Convertit l'ancien objectif unique (`reglages.objectif`) en objectif du mois où il a été fixé. */
export function migrerObjectifs(reglages, ref) {
  if (!reglages) return reglages;
  reglages.objectifs = reglages.objectifs && typeof reglages.objectifs === 'object' ? reglages.objectifs : {};
  const ancien = reglages.objectif;
  if (ancien) {
    const mois = (ancien.maj || ref || '').slice(0, 7);
    const actuel = reglages.objectifs[mois];
    if (mois && (!actuel || (ancien.maj || '') > (actuel.maj || ''))) {
      reglages.objectifs[mois] = { type: ancien.type, montant: ancien.montant, maj: ancien.maj || null };
    }
    delete reglages.objectif;
  }
  return reglages;
}

/** L'objectif d'un mois, ou null s'il n'y en a pas. */
export function objectifDe(reglages, mois) {
  const o = reglages && reglages.objectifs && reglages.objectifs[mois];
  return o && o.montant > 0 ? o : null;
}

/** Le dernier objectif fixé avant ce mois (pour proposer de le reprendre). */
export function objectifPrecedent(reglages, mois) {
  const cles = Object.keys((reglages && reglages.objectifs) || {}).filter((m) => m < mois && reglages.objectifs[m].montant > 0).sort();
  return cles.length ? { mois: cles[cles.length - 1], ...reglages.objectifs[cles[cles.length - 1]] } : null;
}

/** Les objectifs d'une année, mois par mois : fixé, réalisé, atteint ou non. */
/**
 * Le mois où l'activité commence : la première date connue (achat, mise en
 * ligne, vente, frais). Les mois d'avant ne comptent pas, objectif ou non.
 */
export function moisDebutActivite(articles, depenses) {
  const dates = [
    ...(articles || []).flatMap((a) => [a.dateAchat, a.dateMiseEnLigne, a.dateVente]),
    ...(depenses || []).map((d) => d.date),
  ].filter((d) => typeof d === 'string' && /^\d{4}-\d{2}/.test(d)).sort();
  return dates.length ? dates[0].slice(0, 7) : null;
}

export function historiqueObjectifs(articles, depenses, reglages, annee, ref) {
  const debut = moisDebutActivite(articles, depenses);
  return moisEntre(`${annee}-01-01`, `${annee}-12-31`)
    .filter((mois) => objectifDe(reglages, mois) && `${mois}-01` <= ref && (!debut || mois >= debut))
    .map((mois) => {
      const o = objectifDe(reglages, mois);
      const [a, m] = mois.split('-').map(Number);
      const fin = `${mois}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`;
      const b = bilanPeriode(articles, depenses, `${mois}-01`, fin);
      const type = o.type === 'ca' ? 'ca' : 'benefice';
      const valeur = type === 'ca' ? b.ca : b.beneficeNet;
      return {
        mois,
        type,
        cible: o.montant,
        valeur,
        ratio: valeur / o.montant,
        atteint: valeur >= o.montant,
        enCours: ref.slice(0, 7) === mois,
      };
    });
}

// ---------- Baisses de prix ----------
/** Après une baisse, on laisse l'annonce 14 jours avant de proposer d'en refaire une. */
export const DELAI_APRES_BAISSE = 14;

/** Dernière baisse de prix ({ date, avant, apres }) ou null. */
export function derniereBaisse(art) {
  const b = Array.isArray(art.baisses) ? art.baisses : [];
  return b.length ? b[b.length - 1] : null;
}

/** L'annonce dort-elle (30 jours et plus) sans baisse récente ? */
export function aBaisser(art, ref) {
  if (art.statut !== 'en_vente' || !Number.isFinite(art.prixAffiche) || art.prixAffiche <= 1) return false;
  const debut = dateDebutVente(art);
  if (!debut || joursEntre(debut, ref) < ANCIENNETE.surveiller) return false;
  const b = derniereBaisse(art);
  return !(b && joursEntre(b.date, ref) < DELAI_APRES_BAISSE);
}

/** Prix baissé de 10 %, arrondi à l'euro, toujours au moins 1 € de moins. */
export function prixBaisse(prix, taux = 0.1) {
  const p = Math.round(prix * (1 - taux));
  return Math.max(1, p >= prix ? prix - 1 : p);
}

/**
 * Nombre de jours d'une période pour une moyenne par jour : bornée à
 * aujourd'hui ; ouverte (« Tout »), elle part de la première donnée.
 */
export function joursDePeriode(articles, depenses, periode, ref) {
  let debut = periode.debut;
  if (!debut) {
    const dates = [...articles.flatMap((a) => [a.dateVente, a.dateAchat, a.dateMiseEnLigne]), ...depenses.map((d) => d.date)].filter(Boolean).sort();
    debut = dates[0] || ref;
  }
  const fin = periode.fin && periode.fin < ref ? periode.fin : ref;
  return Math.max(1, joursEntre(debut, fin) + 1);
}
