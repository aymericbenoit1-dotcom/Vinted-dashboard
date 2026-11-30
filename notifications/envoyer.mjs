// Envoi des notifications de Vinted Pro, lancé par GitHub Actions toutes les
// 15 minutes (.github/workflows/notifications.yml).
//
// Il lit le Gist privé de la personne (avec le secret GIST_TOKEN) :
//   vinted-pro.json             les données synchronisées par l'application ;
//   vinted-pro-push.json        les appareils abonnés et les clés d'envoi (créé par l'application) ;
//   vinted-pro-notifs-etat.json ce qui a déjà été envoyé (écrit ici).
// Les journaux de la tâche sont publics (dépôt public) : on n'y écrit que des
// nombres, jamais un titre d'article ni un montant.
import { aEnvoyer } from '../js/notifications.js';

const DONNEES = 'vinted-pro.json';
const PUSH = 'vinted-pro-push.json';
const ETAT = 'vinted-pro-notifs-etat.json';

async function api(jeton, chemin, options = {}, f = fetch) {
  const rep = await f(`https://api.github.com${chemin}`, {
    ...options,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${jeton}`, 'X-GitHub-Api-Version': '2022-11-28', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (!rep.ok) throw new Error(`GitHub a répondu ${rep.status}`);
  return rep.json();
}

async function contenu(fichier, f) {
  if (!fichier) return null;
  if (!fichier.truncated) return JSON.parse(fichier.content || 'null');
  const rep = await f(fichier.raw_url);
  return JSON.parse(await rep.text());
}

/** Une exécution. Dépendances injectables pour les tests. */
export async function executer({ jeton, webpush, f = fetch, maintenant = new Date(), log = console.log, test = false }) {
  if (!jeton) { log('Secret GIST_TOKEN absent : rien à faire.'); return { envoyees: 0 }; }
  const liste = await api(jeton, '/gists?per_page=100', {}, f);
  const resume = Array.isArray(liste) ? liste.find((g) => g.files && g.files[DONNEES]) : null;
  if (!resume) { log('Pas de données synchronisées : rien à faire.'); return { envoyees: 0 }; }
  const gist = await api(jeton, `/gists/${resume.id}`, {}, f);
  const push = await contenu(gist.files[PUSH], f);
  if (!push || !push.vapid || !Array.isArray(push.abonnements) || !push.abonnements.length) {
    log('Aucun appareil abonné : rien à faire.');
    return { envoyees: 0 };
  }
  const donnees = (await contenu(gist.files[DONNEES], f)) || {};
  const etat = (await contenu(gist.files[ETAT], f)) || null;

  const { notifications, memoire } = test
    ? { notifications: [{ titre: '✅ : Notifications activées', corps: 'Tu seras prévenu ici des moments importants de ton business.' }], memoire: etat }
    : aEnvoyer(donnees, etat, push.coupes || {}, maintenant);

  const options = { vapidDetails: { subject: push.sujet || 'https://github.com', publicKey: push.vapid.publicKey, privateKey: push.vapid.privateKey }, TTL: 24 * 3600, urgency: 'high' };
  const expires = new Set();
  let envoyees = 0;
  for (const n of notifications) {
    for (const abo of push.abonnements) {
      try {
        await webpush.sendNotification({ endpoint: abo.endpoint, keys: abo.keys }, JSON.stringify({ titre: n.titre, corps: n.corps }), options);
        envoyees += 1;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) expires.add(abo.endpoint);
        else log(`Envoi refusé (code ${e.statusCode || '?'}).`);
      }
    }
  }

  const fichiers = {};
  if (!test) fichiers[ETAT] = { content: JSON.stringify({ ...memoire, dernierPassage: maintenant.toISOString() }) };
  if (expires.size) {
    fichiers[PUSH] = { content: JSON.stringify({ ...push, abonnements: push.abonnements.filter((a) => !expires.has(a.endpoint)) }) };
  }
  if (Object.keys(fichiers).length) await api(jeton, `/gists/${resume.id}`, { method: 'PATCH', body: JSON.stringify({ files: fichiers }) }, f);
  log(`${notifications.length} notification(s), ${envoyees} envoi(s), ${push.abonnements.length} appareil(s), ${expires.size} abonnement(s) expiré(s).`);
  return { envoyees, notifications };
}

// Lancement par GitHub Actions.
if (process.argv[1] && process.argv[1].endsWith('envoyer.mjs')) {
  const { default: webpush } = await import('web-push');
  executer({ jeton: process.env.GIST_TOKEN, webpush, test: process.argv.includes('--test') }).catch((e) => {
    console.log(`Échec : ${e.message}`);
    process.exit(1);
  });
}
