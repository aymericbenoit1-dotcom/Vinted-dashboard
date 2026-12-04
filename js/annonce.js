// Générateur d'annonce : un titre et une description à copier dans Vinted.
// Règle d'or : que ça sonne comme écrit par quelqu'un, pas par un robot.
// Pas de tirets ni de symboles dans le titre, pas de formules toutes faites,
// des phrases courtes, et rien qu'on n'a pas saisi (on n'invente aucun détail).

// Les états, avec les mêmes choix que Vinted.
export const ETATS = {
  neuf_etiquette: { libelle: 'Neuf avec étiquette', phrase: 'Neuf avec étiquette, jamais servi.' },
  neuf: { libelle: 'Neuf sans étiquette', phrase: 'Neuf, jamais servi.' },
  tres_bon: { libelle: 'Très bon état', phrase: 'Très bon état.' },
  bon: { libelle: 'Bon état', phrase: 'Bon état, quelques légères traces d’usure.' },
  satisfaisant: { libelle: 'Satisfaisant', phrase: 'État correct, des traces d’usure visibles.' },
};

export const PHRASE_FIN_DEFAUT = 'Envoi rapide et soigné. N’hésitez pas si vous avez une question !';

const propre = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const minuscule = (t) => propre(t).toLowerCase();
const majuscule = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
const contient = (texte, mot) => mot && minuscule(texte).includes(minuscule(mot));
const nombre = (v) => (Number.isFinite(v) && v > 0 ? String(v).replace('.', ',') : null);

// Les tirets et symboles du titre saisi deviennent des espaces.
const sansSymboles = (t) => propre(String(t || '').replace(/[–—\-|/•·:;_+*]+/g, ' '));

// Sans titre saisi, le nom de l'article vient de sa catégorie.
const NOMS_CATEGORIES = {
  'hauts': 'Haut', 'pulls & sweats': 'Pull', 'vestes & manteaux': 'Veste', 'pantalons & jeans': 'Pantalon',
  'robes & jupes': 'Robe', 'chaussures': 'Chaussures', 'sacs': 'Sac', 'accessoires': 'Accessoire',
};
/** Le nom de base : le titre saisi, sinon la catégorie (« Pulls & sweats » → « Pull »). */
export function nomArticle(a) {
  const titre = sansSymboles(a.titre);
  if (titre) return titre;
  const cat = propre(a.categorie);
  return NOMS_CATEGORIES[cat.toLowerCase()] || sansSymboles(cat.replace(/&/g, ' et '));
}

/** Peut-on rédiger une annonce ? Il faut au moins un titre ou une catégorie. */
export const annoncePossible = (a) => !!nomArticle(a);

/** Titre : « Veste en velours Kaporal taille M bleu marine », sans tiret ni répétition. */
export function titreAnnonce(a) {
  const base = nomArticle(a);
  const morceaux = [base];
  if (a.marque && !contient(base, a.marque)) morceaux.push(propre(a.marque));
  if (a.taille && !/taille/i.test(base)) morceaux.push(`taille ${propre(a.taille)}`);
  if (a.couleur && !contient(base, a.couleur)) morceaux.push(minuscule(a.couleur));
  return majuscule(propre(morceaux.join(' ')));
}

/** Description : quelques lignes simples, dans l'ordre où un acheteur les lit. */
export function descriptionAnnonce(a, { phraseFin = PHRASE_FIN_DEFAUT } = {}) {
  const lignes = [];

  // Ce que c'est.
  const nom = nomArticle(a);
  const quoi = [nom];
  if (a.marque && !contient(nom, a.marque)) quoi.push(propre(a.marque));
  let premiere = quoi.join(' ');
  if (a.taille) premiere += `, taille ${propre(a.taille)}`;
  lignes.push(`${majuscule(premiere)}.`);

  // Couleur et matière, en une phrase naturelle.
  const details = [];
  if (a.couleur) details.push(`Couleur ${minuscule(a.couleur)}`);
  if (a.matiere) details.push(`${details.length ? 'en' : 'En'} ${minuscule(a.matiere)}`);
  if (details.length) lignes.push(`${details.join(', ')}.`);

  // L'état, et les défauts dits franchement.
  const etat = ETATS[a.etat];
  const defauts = propre(a.defauts).replace(/\.$/, '');
  if (etat) {
    if (defauts) lignes.push(`${etat.phrase.replace(/\.$/, '')}. Petit défaut à signaler : ${minuscule(defauts)} (visible sur les photos).`);
    else if (a.etat === 'tres_bon') lignes.push('Très bon état, aucun défaut.');
    else lignes.push(etat.phrase);
  } else if (defauts) {
    lignes.push(`Petit défaut à signaler : ${minuscule(defauts)} (visible sur les photos).`);
  }

  // Les mesures, prises à plat.
  const m = a.mesures || {};
  const mesures = [];
  if (nombre(m.longueur)) mesures.push(`longueur ${nombre(m.longueur)} cm`);
  if (nombre(m.largeur)) mesures.push(`largeur ${nombre(m.largeur)} cm`);
  if (nombre(m.manche)) mesures.push(`manche ${nombre(m.manche)} cm`);
  if (nombre(m.entrejambe)) mesures.push(`entrejambe ${nombre(m.entrejambe)} cm`);
  if (mesures.length) lignes.push(`Mesures à plat : ${mesures.join(', ')}.`);

  const fin = propre(phraseFin);
  if (fin) lignes.push('', fin);
  return lignes.join('\n');
}
