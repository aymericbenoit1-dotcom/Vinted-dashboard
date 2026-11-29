// Lecture et écriture CSV, sans dépendance.
// Lecture : séparateur détecté (; , ou tabulation), guillemets, nombres « 12,50 € »,
// dates « JJ/MM/AAAA » ou « AAAA-MM-JJ ». Écriture : « ; » et virgule décimale,
// avec BOM, pour qu'Excel en français l'ouvre directement.

/** Découpe un texte CSV en lignes de cellules. */
export function lireCSV(texte) {
  const t = texte.replace(/^﻿/, '');
  const premiereLigne = t.split(/\r?\n/, 1)[0] || '';
  const sep = detecterSeparateur(premiereLigne);
  const lignes = [];
  let ligne = [];
  let cellule = '';
  let entreGuillemets = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (entreGuillemets) {
      if (c === '"') {
        if (t[i + 1] === '"') { cellule += '"'; i++; } else entreGuillemets = false;
      } else cellule += c;
    } else if (c === '"') entreGuillemets = true;
    else if (c === sep) { ligne.push(cellule); cellule = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      ligne.push(cellule);
      lignes.push(ligne);
      ligne = [];
      cellule = '';
    } else cellule += c;
  }
  if (cellule !== '' || ligne.length) { ligne.push(cellule); lignes.push(ligne); }
  return lignes.filter((l) => l.some((x) => x.trim() !== ''));
}

function detecterSeparateur(ligne) {
  const compte = (c) => {
    let k = 0;
    let dedans = false;
    for (const x of ligne) {
      if (x === '"') dedans = !dedans;
      else if (x === c && !dedans) k++;
    }
    return k;
  };
  const candidats = [';', ',', '\t'].map((c) => [c, compte(c)]).sort((a, b) => b[1] - a[1]);
  return candidats[0][1] > 0 ? candidats[0][0] : ';';
}

/** « 1 234,50 € » → 1234.5 ; vide ou illisible → null. */
export function lireNombre(v) {
  if (v === null || v === undefined) return null;
  let s = String(v).replace(/[€\s  ]/g, '').trim();
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) {
    // Le dernier séparateur est la virgule décimale.
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else s = s.replace(',', '.');
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
}

/** « 03/11/2026 », « 3-11-26 », « 2026-11-03 » → « 2026-11-03 » ; sinon null. */
export function lireDate(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return valider(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    let a = +m[3];
    if (a < 100) a += 2000;
    return valider(a, +m[2], +m[1]);
  }
  return null;
}

function valider(a, m, j) {
  if (m < 1 || m > 12 || j < 1 || j > 31) return null;
  const d = new Date(Date.UTC(a, m - 1, j));
  if (d.getUTCMonth() !== m - 1) return null;
  return `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
}

const sansAccents = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Champs importables et en-têtes reconnus (comparés sans accents ni espaces).
export const CHAMPS_IMPORT = {
  titre: { libelle: 'Titre', type: 'texte', synonymes: ['titre', 'article', 'nom', 'description', 'produit', 'title', 'item'] },
  marque: { libelle: 'Marque', type: 'texte', synonymes: ['marque', 'brand'] },
  categorie: { libelle: 'Catégorie', type: 'texte', synonymes: ['categorie', 'category', 'type'] },
  taille: { libelle: 'Taille', type: 'texte', synonymes: ['taille', 'size'] },
  prixAchat: { libelle: "Prix d'achat", type: 'nombre', synonymes: ['prixachat', 'achat', 'coutachat', 'cout', 'prixdachat', 'purchaseprice', 'cost'] },
  dateAchat: { libelle: "Date d'achat", type: 'date', synonymes: ['dateachat', 'datedachat', 'achatle', 'purchasedate'] },
  dateMiseEnLigne: { libelle: 'Date de mise en ligne', type: 'date', synonymes: ['datemiseenligne', 'miseenligne', 'enligne', 'datepublication', 'publication', 'publie', 'listedate', 'datedemiseenligne'] },
  prixAffiche: { libelle: 'Prix affiché', type: 'nombre', synonymes: ['prixaffiche', 'prixannonce', 'prixdemande', 'prixenvente', 'listprice', 'prix'] },
  prixVente: { libelle: 'Prix de vente', type: 'nombre', synonymes: ['prixvente', 'prixdevente', 'vente', 'vendua', 'montantvente', 'soldprice', 'saleprice'] },
  dateVente: { libelle: 'Date de vente', type: 'date', synonymes: ['datevente', 'datedevente', 'vendule', 'solddate', 'saledate'] },
  frais: { libelle: 'Frais (boost, port…)', type: 'nombre', synonymes: ['frais', 'fees', 'boost', 'commission', 'fraisvente'] },
  statut: { libelle: 'Statut', type: 'texte', synonymes: ['statut', 'etat', 'status'] },
  notes: { libelle: 'Notes', type: 'texte', synonymes: ['notes', 'note', 'commentaire', 'remarque'] },
};

/** Propose une correspondance colonne → champ à partir des en-têtes. */
export function devinerCorrespondance(entetes) {
  const pris = new Set();
  return entetes.map((e) => {
    const cle = sansAccents(e);
    for (const [champ, def] of Object.entries(CHAMPS_IMPORT)) {
      if (!pris.has(champ) && def.synonymes.includes(cle)) { pris.add(champ); return champ; }
    }
    return '';
  });
}

function lireStatut(v, art) {
  const s = sansAccents(String(v ?? ''));
  if (/vend|sold/.test(s)) return 'vendu';
  if (/retir|supprim|archiv|removed/.test(s)) return 'retire';
  if (/stock|attente|pasenligne|draft|brouillon/.test(s)) return 'en_stock';
  if (/vente|ligne|actif|active|listed/.test(s)) return 'en_vente';
  return art.dateVente || art.prixVente !== null ? 'vendu' : 'en_vente';
}

/**
 * Transforme les lignes (sans l'en-tête) en articles selon la correspondance.
 * Retourne { articles, erreurs } ; une ligne sans titre ni prix est ignorée.
 */
export function lignesEnArticles(lignes, correspondance, creerId) {
  const articles = [];
  const erreurs = [];
  lignes.forEach((ligne, i) => {
    const brut = {};
    correspondance.forEach((champ, col) => { if (champ) brut[champ] = ligne[col]; });
    const art = { id: creerId() };
    for (const [champ, def] of Object.entries(CHAMPS_IMPORT)) {
      if (champ === 'statut') continue;
      const v = brut[champ];
      if (def.type === 'nombre') art[champ] = lireNombre(v);
      else if (def.type === 'date') {
        art[champ] = lireDate(v);
        if (v && String(v).trim() && !art[champ]) erreurs.push(`Ligne ${i + 2} : date illisible « ${v} » (${def.libelle}).`);
      } else art[champ] = (v ?? '').trim();
    }
    art.statut = lireStatut(brut.statut, art);
    if (!art.titre && art.prixAchat === null && art.prixVente === null) return;
    if (!art.titre) art.titre = 'Sans titre';
    if (art.statut === 'vendu' && !art.dateVente) erreurs.push(`Ligne ${i + 2} : « ${art.titre} » est vendu mais sans date de vente (il ne comptera dans aucune période).`);
    articles.push(art);
  });
  return { articles, erreurs };
}

/** Écrit un CSV (« ; », virgule décimale, BOM). `colonnes` : [{ titre, valeur(ligne) }]. */
export function ecrireCSV(lignes, colonnes) {
  const echapper = (v) => {
    if (v === null || v === undefined) return '';
    let s = typeof v === 'number' ? String(Math.round(v * 100) / 100).replace('.', ',') : String(v);
    if (/[;"\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const tete = colonnes.map((c) => echapper(c.titre)).join(';');
  const corps = lignes.map((l) => colonnes.map((c) => echapper(c.valeur(l))).join(';'));
  return '﻿' + [tete, ...corps].join('\r\n') + '\r\n';
}
