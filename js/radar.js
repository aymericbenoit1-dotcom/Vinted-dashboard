// Radar : ce qui part vite sur Vinted, pour tes recherches. Le PC (extension)
// relève les annonces de moins de 3 jours ; ici, le classement. Module pur.

const H = 3600e3;
export const RECHERCHES_DEPART = ['robes de fête femme', 'robe longue', 'robe satin', 'robe hiver femme', 'robe noel'];

/** Recherches de base du réservoir, en plus de ce que tu vends : la mode femme qui part sur Vinted. */
export const RESERVOIR_BASE = ['blazer femme', 'tailleur femme', 'chemise femme', 'pull femme', 'manteau long femme', 'jupe longue',
  'ensemble femme', 'robe pull', 'cardigan femme', 'top dentelle', 'robe soirée', 'robe moulante', 'jupe plissée',
  'pantalon large femme', 'robe bohème', 'veste en jean femme', 'robe mi-longue', 'corset top'];

const sansAccent = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Le type d'un article, d'après son titre : ses deux premiers mots utiles (« robe soirée », « blazer noir »). */
export const motsCles = (titre) => motsShein(titre).toLowerCase().split(/\s+/).filter((m) => m.length > 2).slice(0, 2).join(' ');

/**
 * Le réservoir de recherches en rotation : d'abord les types que tu vends le
 * plus (tes ventes), puis la base. Sans tes recherches à toi ni celles que tu
 * as écartées. Chaque passage du PC en prend quelques-unes, à tour de rôle.
 */
export function reservoir(articles, miennes = [], exclus = [], n = 24) {
  const compte = new Map();
  for (const a of articles || []) {
    if (a.statut !== 'vendu') continue;
    const k = motsCles(a.titre);
    if (k.split(' ').length === 2) compte.set(k, (compte.get(k) || 0) + 1);
  }
  const depuisVentes = [...compte.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 12).map(([k]) => k);
  const pris = new Set([...(miennes || []).map((x) => sansAccent(x.texte || x)), ...(exclus || []).map(sansAccent)]);
  const res = [];
  for (const t of [...depuisVentes, ...RESERVOIR_BASE]) {
    const k = sansAccent(t);
    if (pris.has(k)) continue;
    pris.add(k);
    res.push({ id: `auto-${k.replace(/[^a-z0-9]+/g, '-')}`, texte: t, auto: true });
    if (res.length >= n) break;
  }
  return res;
}

const age = (s, fin) => Math.max(0, (Date.parse(fin) - Date.parse(s.publie || s.vu1)) / H);
const dernier = (s) => s.rel[s.rel.length - 1];

/**
 * Favoris par jour. Date de mise en ligne connue : depuis la mise en ligne
 * (3 h au moins, pour ne pas s'emballer). Inconnue : seulement ceux gagnés
 * depuis que le PC la suit (1 h de suivi au moins), sinon null : une annonce
 * vue une seule fois a peut-être des semaines, ses favoris ne disent rien.
 */
export function favorisParJour(s, maintenant) {
  if (s.publie) {
    const h = Math.max(3, age(s, s.fin ? s.fin.le : maintenant));
    return Math.round((dernier(s)[1] / (h / 24)) * 10) / 10;
  }
  const g = gagnes(s);
  return g && g.heures >= 1 ? Math.round((g.favoris / Math.max(3, g.heures)) * 24 * 10) / 10 : null;
}

/** Favoris gagnés depuis le premier relevé. */
export function gagnes(s) {
  if (!s.rel || s.rel.length < 2) return null;
  const [t1, f1] = s.rel[0];
  const [t2, f2] = dernier(s);
  return { favoris: Math.max(0, f2 - f1), heures: Math.round((Date.parse(t2) - Date.parse(t1)) / H) };
}

/** Favoris gagnés entre les deux derniers relevés, ramenés à l'heure. */
export function montee(s) {
  if (s.rel.length < 2) return null;
  const [t1, f1] = s.rel[s.rel.length - 2];
  const [t2, f2] = dernier(s);
  const h = (Date.parse(t2) - Date.parse(t1)) / H;
  if (h < 0.5) return null;
  return { favoris: f2 - f1, parHeure: Math.round(((f2 - f1) / h) * 10) / 10, heures: Math.round(h) };
}

const mediane = (l) => {
  const v = l.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round(((v[m - 1] + v[m]) / 2) * 100) / 100;
};

/**
 * Le classement :
 * - chauds : en ligne depuis moins de 3 jours, les plus de favoris par jour ;
 * - partis : vendus ou disparus en moins de 3 jours avec au moins 3 favoris ;
 * - recherches : la demande par recherche (pour savoir quelle niche creuser).
 */
export function analyser(donnees, maintenant = new Date().toISOString(), { caches = [] } = {}) {
  const cachees = new Set((caches || []).map(String));
  const suivis = ((donnees && donnees.suivis) || []).filter((s) => !cachees.has(String(s.id)));
  const enrichis = suivis.map((s) => ({
    ...s,
    favoris: dernier(s)[1],
    ageH: s.publie ? Math.round(age(s, s.fin ? s.fin.le : maintenant)) : null,
    parJour: favorisParJour(s, maintenant),
    montee: montee(s),
    gagnes: s.publie ? null : gagnes(s),
  }));
  // Récente : mise en ligne il y a moins de 3 jours, ou date inconnue (suivie depuis peu).
  const recente = (s) => (s.ageH === null ? true : s.ageH <= 72);
  const chauds = enrichis.filter((s) => !s.fin && recente(s) && s.parJour !== null && s.parJour > 0)
    .sort((a, b) => b.parJour - a.parJour || b.favoris - a.favoris).slice(0, 40);
  const partis = enrichis.filter((s) => s.fin && recente(s) && s.parJour !== null && s.favoris >= 3)
    .sort((a, b) => b.parJour - a.parJour).slice(0, 20);
  const recherches = ((donnees && donnees.recherches) || []).map((r) => {
    const siens = enrichis.filter((s) => s.r === r.id);
    const top = siens.filter((s) => s.parJour !== null).sort((a, b) => b.parJour - a.parJour).slice(0, 10);
    const passe = (donnees.passes || {})[r.id] || null;
    return {
      ...r,
      suivies: siens.length,
      partis: siens.filter((s) => s.fin && recente(s) && s.favoris >= 3).length,
      sansDate: siens.filter((s) => !s.publie).length,
      demande: top.length ? Math.round((top.reduce((x, s) => x + s.parJour, 0) / top.length) * 10) / 10 : 0,
      prixMedian: mediane(siens.map((s) => s.prix)),
      passe,
    };
  }).sort((a, b) => b.demande + b.partis * 3 - (a.demande + a.partis * 3));
  return { chauds, partis, recherches };
}

/** Mots utiles d'un titre pour chercher le même sur Shein (sans taille ni état). */
export function motsShein(titre) {
  const vides = /^(neuf|neuve|tbe|be|taille|t\d+|xs|s|m|l|xl|xxl|\d+|eu|fr|avec|sans|pour|de|du|la|le|les|et|en|à|a|une?|très|tres|bon|état|etat|jamais|porté|portée|portee|etiquette|étiquette|shein|zara|h&m)$/i;
  return String(titre || '').replace(/[^\p{L}\p{N}&' -]/gu, ' ').split(/\s+/).filter((m) => m && !vides.test(m)).slice(0, 6).join(' ');
}

/** Adresse complète d'une annonce Vinted : la recherche du site donne parfois un chemin seul (/items/…). */
export function lienVinted(s) {
  const u = String((s && s.url) || '').trim();
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('//')) return `https:${u}`;
  if (u.startsWith('/')) return `https://www.vinted.fr${u}`;
  if (u && /^www\.vinted\./i.test(u)) return `https://${u}`;
  return s && s.id ? `https://www.vinted.fr/items/${encodeURIComponent(s.id)}` : 'https://www.vinted.fr/';
}

export const lienShein = (titre) => `https://fr.shein.com/pdsearch/${encodeURIComponent(motsShein(titre) || titre || '')}/`;

// ---------- Radar Shein : les robes à acheter ----------
/** Tes règles d'achat par défaut : robes de 10 à 16 €, port point relais 2,50 €, ×2,5 visé. */
export const REGLES_SHEIN = { prixMin: 10, prixMax: 16, port: 2.5, ratio: 2.5, noteMin: 4.5 };
export const reglesShein = (s = {}) => ({ ...REGLES_SHEIN, ...Object.fromEntries(Object.entries(s).filter(([k, v]) => k in REGLES_SHEIN && Number.isFinite(v))) });

/**
 * Chaque robe Shein suivie, jugée sur tes règles : coût (prix + port), prix de
 * revente sur Vinted (médiane des annonces trouvées par ses mots-clés),
 * coefficient, marge, demande. Verdict : 'bon' (coefficient visé atteint),
 * 'moyen' (×2 au moins), 'faible', 'peu' (trop peu d'annonces pour juger),
 * 'a-verifier' (pas encore cherchée sur Vinted).
 */
export function analyserShein(shein, regles = {}, caches = []) {
  const r = reglesShein(regles);
  const sans = new Set((caches || []).map(String));
  const liste = [];
  for (const p of (shein && shein.produits) || []) {
    if (!p || !Number.isFinite(p.prix) || sans.has(String(p.id))) continue;
    if (p.prix < r.prixMin || p.prix > r.prixMax) continue;
    if (Number.isFinite(p.note) && p.note < r.noteMin) continue;
    const cout = Math.round((p.prix + r.port) * 100) / 100;
    const v = p.vinted || null;
    const revente = v && Number.isFinite(v.mediane) ? v.mediane : null;
    const ratio = revente !== null ? Math.round((revente / p.prix) * 10) / 10 : null;
    const marge = revente !== null ? Math.round((revente - cout) * 100) / 100 : null;
    const verdict = !v ? 'a-verifier' : v.n < 3 || revente === null ? 'peu' : ratio >= r.ratio ? 'bon' : ratio >= 2 ? 'moyen' : 'faible';
    const score = ratio !== null ? ratio * (1 + Math.log1p(v.favTop || 0)) : 0;
    liste.push({ ...p, cout, revente, ratio, marge, verdict, score });
  }
  const ordre = { bon: 0, moyen: 1, 'a-verifier': 2, peu: 3, faible: 4 };
  liste.sort((a, b) => ordre[a.verdict] - ordre[b.verdict] || b.score - a.score || (b.vu || '').localeCompare(a.vu || '') || (a.rang ?? 99) - (b.rang ?? 99));
  return {
    liste,
    bons: liste.filter((x) => x.verdict === 'bon'),
    moyens: liste.filter((x) => x.verdict === 'moyen'),
    aVerifier: liste.filter((x) => x.verdict === 'a-verifier'),
    regles: r,
  };
}
export const SHEIN_RECHERCHES_DEFAUT = ['robe longue', 'robe mini', 'robe bustier', 'robe dentelle', 'robe fendue', 'robe moulante', 'robe de soirée', 'robe satin'];
