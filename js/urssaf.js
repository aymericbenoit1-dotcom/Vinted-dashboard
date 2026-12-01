// Aide à la déclaration URSSAF d'une micro-entreprise d'achat-revente.
//
// Le chiffre d'affaires à déclarer est celui des articles achetés pour être
// revendus (les affaires personnelles et les articles confiés n'en font pas
// partie), compté à la date de vente. Déclaration mensuelle (avant la fin du
// mois suivant) ou trimestrielle (avant le 30 avril, 31 juillet, 31 octobre,
// 31 janvier). Le taux de cotisation est indicatif et se règle : il faut le
// vérifier sur autoentrepreneur.urssaf.fr. Rien n'est envoyé à l'URSSAF : la
// déclaration se fait sur son site, l'application prépare le chiffre.
//
// Module pur, vérifié par les tests.

const n = (v) => (Number.isFinite(v) ? v : 0);
const pad = (x) => String(x).padStart(2, '0');
const finDuMois = (a, m) => `${a}-${pad(m)}-${pad(new Date(Date.UTC(a, m, 0)).getUTCDate())}`;
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export const TAUX_DEFAUT = 12.3; // % du CA, vente de marchandises (indicatif)

/** Réglages complétés : { actif, debut, periodicite, taux, declares }. */
export function reglagesUrssaf(reglages) {
  const u = (reglages && reglages.urssaf) || {};
  return {
    actif: !!u.debut,
    debut: typeof u.debut === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(u.debut) ? u.debut : null,
    periodicite: u.periodicite === 'trimestrielle' ? 'trimestrielle' : 'mensuelle',
    taux: Number.isFinite(u.taux) && u.taux >= 0 ? u.taux : TAUX_DEFAUT,
    declares: u.declares && typeof u.declares === 'object' ? u.declares : {},
  };
}

/** La période qui contient `iso` : { cle, libelle, debut, fin, echeance }. */
export function periodeDe(iso, periodicite) {
  const [a, m] = iso.split('-').map(Number);
  if (periodicite === 'trimestrielle') {
    const t = Math.floor((m - 1) / 3);
    const m1 = t * 3 + 1;
    const m3 = m1 + 2;
    const [ae, me] = m3 === 12 ? [a + 1, 1] : [a, m3 + 1];
    return { cle: `${a}-T${t + 1}`, libelle: `${t + 1}${t ? 'e' : 'er'} trimestre ${a}`, debut: `${a}-${pad(m1)}-01`, fin: finDuMois(a, m3), echeance: finDuMois(ae, me) };
  }
  const [ae, me] = m === 12 ? [a + 1, 1] : [a, m + 1];
  return { cle: `${a}-${pad(m)}`, libelle: `${MOIS[m - 1]} ${a}`, debut: `${a}-${pad(m)}-01`, fin: finDuMois(a, m), echeance: finDuMois(ae, me) };
}

/** Le jour qui suit la fin d'une période. */
function lendemain(iso) {
  const [a, m, j] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j + 1)).toISOString().slice(0, 10);
}

/** Chiffre d'affaires à déclarer entre deux dates (articles achetés, vendus). */
export function caDeclarable(articles, debut, fin) {
  return articles
    .filter((a) => a.statut === 'vendu' && a.origine !== 'perso' && a.dateVente && a.dateVente >= debut && a.dateVente <= fin)
    .reduce((s, a) => s + n(a.prixVente), 0);
}

/**
 * Les périodes depuis le début de l'activité jusqu'à celle d'aujourd'hui, la
 * plus récente d'abord : CA, cotisations estimées, échéance, déclarée ou non,
 * statut (en_cours, a_declarer, en_retard, declaree).
 */
export function periodes(donnees, reglages, ref) {
  const u = reglagesUrssaf(reglages);
  if (!u.actif) return [];
  const articles = donnees.articles || [];
  const res = [];
  let p = periodeDe(u.debut, u.periodicite);
  for (let i = 0; i < 400 && p.debut <= ref; i++) {
    const debut = p.debut < u.debut ? u.debut : p.debut;
    const ca = caDeclarable(articles, debut, p.fin);
    const declaree = !!u.declares[p.cle];
    const statut = declaree ? 'declaree' : ref <= p.fin ? 'en_cours' : ref <= p.echeance ? 'a_declarer' : 'en_retard';
    res.push({ ...p, debut, ca, cotisations: Math.round(ca * u.taux) / 100, declaree, dateDeclaration: u.declares[p.cle] || null, statut });
    p = periodeDe(lendemain(p.fin), u.periodicite);
  }
  return res.reverse();
}
