// Synchronisation entre appareils via un Gist privé sur le compte GitHub de
// l'utilisateur. Pas de serveur à nous : chaque appareil lit et écrit le même
// fichier JSON avec un jeton GitHub limité aux Gists.
//
// Fusion : chaque enregistrement (article, achat, frais) porte `maj`, la date de
// sa dernière modification ; le plus récent gagne. Les suppressions laissent une
// trace dans `supprimes` ({ id: date }) pour se propager aux autres appareils.

export const TYPES = ['articles', 'achats', 'depenses'];
export const FICHIER_GIST = 'vinted-pro.json';
// Déposés par l'extension Chrome « Resold · Vinted » (PC) et par Resold.
export const FICHIER_DIRECT = 'vinted-direct.json';
export const FICHIER_COMMANDES = 'resold-commandes.json';
/** Dernier résumé Vinted lu dans le Gist (null s'il n'y en a pas). */
export let derniereLectureDirect = null;
export const FICHIER_RADAR = 'resold-radar.json';
export const FICHIER_RADAR_REGLAGES = 'resold-radar-reglages.json';
/** Le radar déposé par l'extension (dernière lecture du Gist). */
export let derniereLectureRadar = null;
/** Le réglage du radar tel qu'il est dans le Gist (pour savoir s'il faut le redéposer). */
export let radarReglagesDistant = null;
const REGLAGES_DATES = ['objectif', 'phraseFin', 'notifsApp', 'plan', 'urssaf', 'taches', 'radar'];

const empreinte = (rec) => {
  const { maj, ...reste } = rec;
  return JSON.stringify(reste);
};

/** Photo des enregistrements, pour savoir ensuite ce qui a changé. */
export function instantane(donnees) {
  const m = new Map();
  for (const t of TYPES) for (const r of donnees[t] || []) m.set(r.id, empreinte(r));
  return m;
}

/** Date les enregistrements modifiés depuis `avant` et note les suppressions. */
export function horodater(avant, donnees, maintenant) {
  donnees.supprimes = donnees.supprimes || {};
  const presents = new Set();
  for (const t of TYPES) {
    for (const r of donnees[t] || []) {
      presents.add(r.id);
      if (!avant.has(r.id) || avant.get(r.id) !== empreinte(r)) r.maj = maintenant;
      delete donnees.supprimes[r.id];
    }
  }
  for (const id of avant.keys()) if (!presents.has(id)) donnees.supprimes[id] = maintenant;
  return donnees;
}

const plusRecent = (a, b) => ((a || '') >= (b || '') ? a : b);

/**
 * Fusionne les données locales et distantes.
 * Retourne { donnees, changeLocal, changeDistant }.
 */
export function fusionner(local, distant) {
  const supprimes = { ...(distant.supprimes || {}) };
  for (const [id, d] of Object.entries(local.supprimes || {})) supprimes[id] = plusRecent(d, supprimes[id]);

  const res = { ...local, supprimes };
  for (const t of TYPES) {
    const parId = new Map();
    for (const r of distant[t] || []) parId.set(r.id, r);
    for (const r of local[t] || []) {
      const autre = parId.get(r.id);
      if (!autre || (r.maj || '') >= (autre.maj || '')) parId.set(r.id, r); // égalité : on garde le local
    }
    res[t] = [...parId.values()].filter((r) => !(supprimes[r.id] && supprimes[r.id] >= (r.maj || '')));
  }
  // Les suppressions finissent par être vues partout : on oublie celles de plus de 90 jours.
  const limite = new Date(Date.now() - 90 * 86400000).toISOString();
  for (const [id, d] of Object.entries(res.supprimes)) if (d < limite) delete res.supprimes[id];

  const cats = [...new Set([...(local.reglages?.categories || []), ...(distant.reglages?.categories || [])])];
  res.reglages = { ...(local.reglages || {}), categories: cats };
  // Réglages partagés (objectif du mois, phrase de fin des annonces) : le plus
  // récemment modifié gagne.
  // Les objectifs, mois par mois : le plus récemment modifié gagne pour chaque mois.
  const objectifs = { ...(distant.reglages?.objectifs || {}) };
  for (const [mois, o] of Object.entries(local.reglages?.objectifs || {})) {
    if (!objectifs[mois] || (o.maj || '') >= (objectifs[mois].maj || '')) objectifs[mois] = o;
  }
  res.reglages.objectifs = objectifs;
  for (const cle of REGLAGES_DATES) {
    const vL = local.reglages?.[cle] || null;
    const vD = distant.reglages?.[cle] || null;
    const v = !vL ? vD : !vD ? vL : (vD.maj || '') > (vL.maj || '') ? vD : vL;
    if (v) res.reglages[cle] = v;
  }

  const signature = (d) => JSON.stringify([
    ...TYPES.map((t) => (d[t] || []).map((r) => `${r.id}@${r.maj || ''}`).sort()),
    [...(d.reglages?.categories || [])].sort(),
    ...REGLAGES_DATES.map((cle) => (d.reglages?.[cle] ? `${cle}@${d.reglages[cle].maj || ''}` : '')),
    Object.entries(d.reglages?.objectifs || {}).map(([m, o]) => `${m}@${o.maj || ''}`).sort().join(','),
  ]);
  const sRes = signature(res);
  return { donnees: res, changeLocal: sRes !== signature(local), changeDistant: sRes !== signature(distant) };
}

/** Ce qui part dans le Gist (sans le mode exemple ni les préférences d'appareil). */
export function versGist(donnees) {
  return JSON.stringify({
    format: 'vinted-pro', version: 1,
    articles: donnees.articles, achats: donnees.achats, depenses: donnees.depenses,
    reglages: { categories: donnees.reglages?.categories || [], objectifs: donnees.reglages?.objectifs || {}, ...Object.fromEntries(REGLAGES_DATES.filter((c) => donnees.reglages?.[c]).map((c) => [c, donnees.reglages[c]])) },
    supprimes: donnees.supprimes || {},
  });
}

// ---------- Accès à l'API GitHub ----------
export class ErreurSync extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

async function api(jeton, chemin, options = {}) {
  let rep;
  try {
    rep = await fetch(`https://api.github.com${chemin}`, {
      ...options,
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${jeton}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new ErreurSync('Pas de connexion.', 'reseau');
  }
  if (rep.status === 401) throw new ErreurSync('Jeton GitHub refusé ou expiré.', 'jeton');
  if (!rep.ok) {
    let msg = '';
    try { msg = String((await rep.json()).message || ''); } catch { /* corps vide */ }
    throw erreurGitHub(rep.status, msg, (n) => rep.headers.get(n));
  }
  return rep.json();
}

/**
 * Traduit un refus de GitHub. Un 403 n'est pas forcément un problème de droits :
 * GitHub limite aussi le nombre d'écritures par heure (le téléphone et le PC
 * partagent le même jeton). Dans ce cas la synchro reprend seule plus tard.
 */
export function erreurGitHub(statut, message = '', entete = () => null) {
  const restant = entete('x-ratelimit-remaining');
  const limite = statut === 429 || (statut === 403 && (restant === '0' || /rate limit|abuse|secondary/i.test(message) || entete('retry-after')));
  if (limite) {
    const apres = Number(entete('retry-after'));
    const reset = Number(entete('x-ratelimit-reset'));
    const quand = apres > 0 ? new Date(Date.now() + apres * 1000) : reset > 0 ? new Date(reset * 1000) : new Date(Date.now() + 60_000);
    // Le détail dit laquelle : le quota horaire (appels comptés) ou le frein aux écritures rapprochées.
    const quota = restant === '0' ? `quota horaire de ${entete('x-ratelimit-limit') || '?'} appels atteint${entete('x-ratelimit-resource') ? `, ${entete('x-ratelimit-resource')}` : ''}` : `frein aux envois rapprochés${message ? ` : « ${message.slice(0, 80)} »` : ''}`;
    const e = new ErreurSync(`GitHub freine les synchros pour un moment (${quota}). Reprise toute seule vers ${quand.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}, rien n’est perdu.`, 'limite');
    e.reprise = quand.getTime();
    return e;
  }
  if (statut === 404) return new ErreurSync('GitHub ne trouve plus le fichier de synchro (404). Si ça dure, vérifie que le Gist « Resold » existe toujours sur ton compte.', 'introuvable');
  if (statut === 403) return new ErreurSync(`GitHub refuse l’accès (403)${message ? ` : « ${message.slice(0, 120)} »` : ''}. Si ça dure, vérifie que le jeton a bien la case « gist ».`, 'droits');
  if (statut >= 500) return new ErreurSync(`GitHub est en panne passagère (${statut}). Nouvel essai tout seul.`, 'serveur');
  return new ErreurSync(`GitHub a répondu ${statut}${message ? ` : « ${message.slice(0, 120)} »` : ''}.`, 'serveur');
}

/** Retrouve le Gist de l'application sur le compte, ou le crée. */
export async function trouverOuCreerGist(jeton, contenuInitial) {
  // S'il y en a plusieurs (synchro recréée), le plus récemment modifié : le
  // widget fait le même choix, pour lire les mêmes données.
  const siens = [];
  for (let page = 1; page <= 5; page++) {
    const liste = await api(jeton, `/gists?per_page=100&page=${page}`);
    siens.push(...liste.filter((g) => g.files && g.files[FICHIER_GIST]));
    if (liste.length < 100) break;
  }
  siens.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  if (siens.length) return siens[0].id;
  const cree = await api(jeton, '/gists', {
    method: 'POST',
    body: JSON.stringify({
      description: 'Resold — données synchronisées (ne pas modifier à la main)',
      public: false,
      files: { [FICHIER_GIST]: { content: contenuInitial } },
    }),
  });
  return cree.id;
}

export async function lireGist(jeton, id) {
  const g = await api(jeton, `/gists/${id}`);
  const f = g.files && g.files[FICHIER_GIST];
  if (!f) throw new ErreurSync('Fichier de synchronisation introuvable.', 'introuvable');
  const d = g.files[FICHIER_DIRECT];
  derniereLectureDirect = null;
  if (d) {
    try {
      let t = d.content;
      if (d.truncated) t = await (await fetch(d.raw_url, { cache: 'no-store' })).text();
      derniereLectureDirect = JSON.parse(t || 'null');
    } catch { derniereLectureDirect = null; }
  }
  const rd = g.files[FICHIER_RADAR];
  derniereLectureRadar = null;
  if (rd) {
    try {
      let t = rd.content;
      if (rd.truncated) t = await (await fetch(rd.raw_url, { cache: 'no-store' })).text();
      derniereLectureRadar = JSON.parse(t || 'null');
    } catch { derniereLectureRadar = null; }
  }
  const rr = g.files[FICHIER_RADAR_REGLAGES];
  try { radarReglagesDistant = rr ? JSON.parse(rr.content || 'null') : null; } catch { radarReglagesDistant = null; }
  let texte = f.content;
  if (f.truncated) {
    const rep = await fetch(f.raw_url, { cache: 'no-store' });
    texte = await rep.text();
  }
  return JSON.parse(texte || '{}');
}

export async function ecrireGist(jeton, id, contenu) {
  await api(jeton, `/gists/${id}`, { method: 'PATCH', body: JSON.stringify({ files: { [FICHIER_GIST]: { content: contenu } } }) });
}

/** Dépose les commandes de la télécommande (l'extension les exécute sur le PC). */
export async function ecrireCommandes(jeton, id, commandes) {
  await api(jeton, `/gists/${id}`, { method: 'PATCH', body: JSON.stringify({ files: { [FICHIER_COMMANDES]: { content: JSON.stringify(commandes) } } }) });
}

/** Dépose le réglage de veille du PC (lu par l'extension Chrome). */
export async function ecrireVeille(jeton, id, veille) {
  await api(jeton, `/gists/${id}`, { method: 'PATCH', body: JSON.stringify({ files: { 'resold-veille.json': { content: JSON.stringify(veille || {}) } } }) });
}

/** Dépose le réglage du radar (tes recherches), lu par l'extension Chrome. */
export async function ecrireRadarReglages(jeton, id, reglage) {
  await api(jeton, `/gists/${id}`, { method: 'PATCH', body: JSON.stringify({ files: { [FICHIER_RADAR_REGLAGES]: { content: JSON.stringify(reglage || {}) } } }) });
  radarReglagesDistant = reglage;
}
