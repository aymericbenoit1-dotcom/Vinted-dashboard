// Données d'exemple fictives, générées de façon reproductible (graine fixe),
// pour découvrir le tableau de bord avant d'y mettre ses propres données.

function generateur(graine) {
  let s = graine >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function decaler(iso, jours) {
  const [a, m, j] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + jours));
  return d.toISOString().slice(0, 10);
}

const MODELES = [
  ['Jean droit', "Levi's", 'Jeans', 6, 22],
  ['Pull en maille', 'Zara', 'Pulls', 3, 14],
  ['Veste en jean', "Levi's", 'Vestes', 10, 35],
  ['Robe d’été', 'Mango', 'Robes', 4, 16],
  ['Baskets', 'Nike', 'Chaussures', 15, 45],
  ['Sweat à capuche', 'Carhartt', 'Sweats', 12, 38],
  ['Chemise oversize', 'H&M', 'Chemises', 2, 9],
  ['Doudoune légère', 'Uniqlo', 'Vestes', 12, 30],
  ['Sac à main', 'Sézane', 'Sacs', 20, 60],
  ['T-shirt vintage', 'Sans marque', 'T-shirts', 1, 8],
];

/** Titres et libellés des exemples, pour reconnaître d'anciennes données d'exemple. */
export const TITRES_EXEMPLE = new Set(MODELES.map((m) => m[0]));
export const LIBELLES_EXEMPLE = new Set(['Enveloppes et papier bulle', 'Mise en avant du dressing']);

export function donneesExemple(ref, creerId) {
  const alea = generateur(20261129);
  const articles = [];
  for (let i = 0; i < 70; i++) {
    const [titre, marque, categorie, achatBase, venteBase] = MODELES[Math.floor(alea() * MODELES.length)];
    const ilYa = Math.floor(alea() * 330) + 1;
    const dateAchat = decaler(ref, -ilYa);
    const dateMiseEnLigne = decaler(dateAchat, Math.floor(alea() * 4));
    const prixAchat = Math.round(achatBase * (0.6 + alea() * 0.8));
    const prixAffiche = Math.round(venteBase * (0.8 + alea() * 0.5));
    const delai = Math.floor(3 + alea() ** 2 * 120);
    const vendu = decaler(dateMiseEnLigne, delai) <= ref && alea() < 0.8;
    const art = {
      id: creerId(), titre, marque, categorie, taille: ['S', 'M', 'L', '38', '40', '42'][Math.floor(alea() * 6)],
      prixAchat, dateAchat, dateMiseEnLigne, prixAffiche, statut: 'en_vente', prixVente: null, dateVente: null,
      frais: alea() < 0.2 ? 1.5 : null, notes: '', exemple: true,
    };
    if (vendu) {
      art.statut = 'vendu';
      art.dateVente = decaler(dateMiseEnLigne, delai);
      art.prixVente = Math.round(prixAffiche * (0.75 + alea() * 0.25));
    } else if (alea() < 0.1) art.statut = 'en_stock';
    articles.push(art);
  }
  const depenses = [];
  for (let m = 0; m < 11; m++) {
    const date = decaler(ref, -m * 30 - 5);
    depenses.push({ id: creerId(), date, libelle: 'Enveloppes et papier bulle', categorie: 'Emballages', montant: 6 + Math.round(alea() * 6), exemple: true });
    if (alea() < 0.5) depenses.push({ id: creerId(), date: decaler(date, 3), libelle: 'Mise en avant du dressing', categorie: 'Boosts / mise en avant', montant: 7, exemple: true });
  }
  return { articles, depenses };
}
