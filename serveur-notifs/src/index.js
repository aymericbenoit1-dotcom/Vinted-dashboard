// Serveur de notifications de Resold (Cloudflare Worker, offre gratuite).
//
// Il ne voit aucune donnée de vente : l'application lui envoie un planning de
// messages datés (js/notifications.js), il les pousse à l'heure dite.
// Pas de compte : chaque appareil reçoit un identifiant et un secret.
//
// Stockage : un Durable Object SQLite unique (créé au déploiement, rien à
// configurer). Envoi : un passage par minute (cron), plus l'envoi immédiat
// des messages déjà dus quand le planning arrive.
//
// API (JSON, CORS ouvert ; le secret de l'appareil fait foi) :
//   GET    /cle                         clé publique VAPID
//   POST   /abonnements                 { abonnement, appareil } → { id, secret }
//   PUT    /abonnements/:id/planning    { notifications: [{ cle, quand, titre, corps }] }
//   POST   /abonnements/:id/test        notification d'essai immédiate
//   DELETE /abonnements/:id             désabonnement
//   PUT    /abonnements/:id/veille      { actif, delaiMinutes } → { jeton } : veille du PC
//   POST   /veille/:jeton               { etat: ok|erreur|reconnecter, message } : signe de vie du PC
//
// Veille du PC : l'extension Chrome « Resold · Vinted » envoie un signe de vie à
// chaque synchro, avec un jeton qui ne permet rien d'autre. Sans nouvelles depuis
// le délai (45 min par défaut), ou si le PC signale une erreur, l'iPhone reçoit
// une alerte (une seule par panne), puis « refonctionne » au retour.
//
// Déploiement : Cloudflare (Workers Builds) relié au dépôt, dossier racine
// serveur-notifs, sans commande de construction, déploiement `npx wrangler deploy`.
import { DurableObject } from 'cloudflare:workers';
import { envoyer, nouvellesClesVapid, b64u } from './webpush.js';

const ENTETES = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};
const json = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: ENTETES });
const MAX_PLANNING = 300;
const MAX_TEXTE = 300;

export class Central extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS config (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS abonnements (
        id TEXT PRIMARY KEY, secret TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL, auth TEXT NOT NULL, appareil TEXT, cree INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS planning (
        abonnement TEXT NOT NULL, cle TEXT NOT NULL, quand INTEGER NOT NULL,
        titre TEXT NOT NULL, corps TEXT NOT NULL, PRIMARY KEY (abonnement, cle));
      CREATE INDEX IF NOT EXISTS planning_quand ON planning (quand);
      CREATE TABLE IF NOT EXISTS envoyes (
        abonnement TEXT NOT NULL, cle TEXT NOT NULL, le INTEGER NOT NULL, PRIMARY KEY (abonnement, cle));
      CREATE TABLE IF NOT EXISTS veilles (
        abonnement TEXT PRIMARY KEY, jeton TEXT NOT NULL UNIQUE, dernier INTEGER NOT NULL,
        alerte INTEGER NOT NULL DEFAULT 0, delai INTEGER NOT NULL DEFAULT 2700000);
    `);
  }

  async vapid() {
    const ligne = this.sql.exec('SELECT valeur FROM config WHERE cle = ?', 'vapid').toArray()[0];
    if (ligne) return JSON.parse(ligne.valeur);
    const cles = await nouvellesClesVapid();
    this.sql.exec('INSERT INTO config (cle, valeur) VALUES (?, ?)', 'vapid', JSON.stringify(cles));
    return cles;
  }

  autorise(id, requete) {
    const secret = (requete.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const ligne = this.sql.exec('SELECT secret FROM abonnements WHERE id = ?', id).toArray()[0];
    return !!(ligne && secret && ligne.secret === secret);
  }

  async fetch(requete) {
    const url = new URL(requete.url);
    const morceaux = url.pathname.split('/').filter(Boolean);
    // Le corps est lu d'emblée, même pour répondre « non autorisé ».
    const texte = requete.method === 'POST' || requete.method === 'PUT' ? await requete.text() : '';
    const lire = () => { try { return JSON.parse(texte || '{}'); } catch { return {}; } };
    try {
      if (requete.method === 'GET' && url.pathname === '/cle') return json({ publicKey: (await this.vapid()).publicKey });

      if (requete.method === 'POST' && url.pathname === '/abonnements') {
        const { abonnement, appareil } = lire();
        const local = this.env.ACCEPTER_LOCAL === 'oui' && /^http:\/\/localhost[:/]/.test((abonnement && abonnement.endpoint) || '');
        if (!abonnement || (!/^https:\/\//.test(abonnement.endpoint || '') && !local) || !abonnement.keys || !abonnement.keys.p256dh || !abonnement.keys.auth) return json({ erreur: 'abonnement invalide' }, 400);
        const ancien = this.sql.exec('SELECT id FROM abonnements WHERE endpoint = ?', abonnement.endpoint).toArray()[0];
        const id = ancien ? ancien.id : crypto.randomUUID();
        const secret = b64u(crypto.getRandomValues(new Uint8Array(24)));
        this.sql.exec(
          `INSERT INTO abonnements (id, secret, endpoint, p256dh, auth, appareil, cree) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET secret = excluded.secret, p256dh = excluded.p256dh, auth = excluded.auth, appareil = excluded.appareil`,
          id, secret, abonnement.endpoint, abonnement.keys.p256dh, abonnement.keys.auth, String(appareil || '').slice(0, 40), Date.now(),
        );
        return json({ id, secret });
      }

      if (requete.method === 'POST' && morceaux[0] === 'veille' && morceaux[1]) {
        const v = this.sql.exec('SELECT * FROM veilles WHERE jeton = ?', morceaux[1]).toArray()[0];
        if (!v) return json({ erreur: 'inconnu' }, 404);
        const { etat, message } = lire();
        const maintenant = Date.now();
        if (etat === 'ok') {
          this.sql.exec('UPDATE veilles SET dernier = ?, alerte = 0 WHERE jeton = ?', maintenant, v.jeton);
          if (v.alerte) await this.pousser(v.abonnement, { titre: '✅ : Resold · Vinted refonctionne', corps: 'Le PC synchronise de nouveau : ventes et messages aux favoris reprennent.' });
        } else {
          this.sql.exec('UPDATE veilles SET dernier = ? WHERE jeton = ?', maintenant, v.jeton);
          if (!v.alerte) {
            const corps = etat === 'reconnecter' ? 'Vinted t’a déconnecté : reconnecte-toi sur vinted.fr dans Chrome, sur ton PC.' : `Le PC n’arrive plus à synchroniser : ${String(message || 'erreur inconnue').slice(0, 160)} Il réessaie tout seul.`;
            await this.pousser(v.abonnement, { titre: '⚠️ : Resold · Vinted en panne', corps });
            this.sql.exec('UPDATE veilles SET alerte = 1 WHERE jeton = ?', v.jeton);
          }
        }
        return json({ ok: true });
      }

      if (morceaux[0] === 'abonnements' && morceaux[1]) {
        const id = morceaux[1];
        if (!this.autorise(id, requete)) return json({ erreur: 'non autorisé' }, 401);

        if (requete.method === 'PUT' && morceaux[2] === 'planning') {
          const { notifications } = lire();
          if (!Array.isArray(notifications)) return json({ erreur: 'planning invalide' }, 400);
          const deja = new Set(this.sql.exec('SELECT cle FROM envoyes WHERE abonnement = ?', id).toArray().map((l) => l.cle));
          this.sql.exec('DELETE FROM planning WHERE abonnement = ?', id);
          let n = 0;
          for (const x of notifications.slice(0, MAX_PLANNING)) {
            if (!x || typeof x.cle !== 'string' || !Number.isFinite(x.quand) || deja.has(x.cle)) continue;
            this.sql.exec('INSERT OR REPLACE INTO planning (abonnement, cle, quand, titre, corps) VALUES (?, ?, ?, ?, ?)',
              id, x.cle.slice(0, 200), Math.round(x.quand), String(x.titre || '').slice(0, MAX_TEXTE), String(x.corps || '').slice(0, MAX_TEXTE));
            n += 1;
          }
          const envoyees = await this.envoyerDues(id);
          return json({ planifiees: n, envoyees });
        }

        if (requete.method === 'POST' && morceaux[2] === 'test') {
          const statut = await this.pousser(id, { titre: '✅ : Notifications activées', corps: 'Tu seras prévenu ici des moments importants de ton business.' });
          return json({ statut });
        }

        if (requete.method === 'PUT' && morceaux[2] === 'veille') {
          const { actif, delaiMinutes } = lire();
          if (!actif) { this.sql.exec('DELETE FROM veilles WHERE abonnement = ?', id); return json({ ok: true }); }
          const delai = Math.min(24 * 60, Math.max(15, Number(delaiMinutes) || 45)) * 60000;
          const v = this.sql.exec('SELECT jeton FROM veilles WHERE abonnement = ?', id).toArray()[0];
          const jeton = v ? v.jeton : b64u(crypto.getRandomValues(new Uint8Array(24)));
          this.sql.exec(`INSERT INTO veilles (abonnement, jeton, dernier, alerte, delai) VALUES (?, ?, ?, 0, ?)
            ON CONFLICT(abonnement) DO UPDATE SET delai = excluded.delai`, id, jeton, Date.now(), delai);
          return json({ jeton });
        }

        if (requete.method === 'DELETE' && !morceaux[2]) {
          this.supprimer(id);
          return json({ ok: true });
        }
      }
      return json({ erreur: 'introuvable' }, 404);
    } catch (e) {
      return json({ erreur: 'erreur serveur', detail: String(e && e.message || e).slice(0, 200) }, 500);
    }
  }

  supprimer(id) {
    this.sql.exec('DELETE FROM planning WHERE abonnement = ?', id);
    this.sql.exec('DELETE FROM envoyes WHERE abonnement = ?', id);
    this.sql.exec('DELETE FROM veilles WHERE abonnement = ?', id);
    this.sql.exec('DELETE FROM abonnements WHERE id = ?', id);
  }

  /** PC silencieux depuis trop longtemps : une alerte par panne. */
  async verifierVeilles() {
    const maintenant = Date.now();
    const muets = this.sql.exec('SELECT * FROM veilles WHERE alerte = 0 AND dernier < ? - delai', maintenant).toArray();
    for (const v of muets) {
      const minutes = Math.round((maintenant - v.dernier) / 60000);
      const statut = await this.pousser(v.abonnement, { titre: '⚠️ : Le PC ne synchronise plus', corps: `Pas de nouvelles depuis ${minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`} : PC éteint, en veille ou Chrome fermé. Ventes et messages aux favoris attendent, rien n’est perdu.` });
      if (statut >= 200 && statut < 300) this.sql.exec('UPDATE veilles SET alerte = 1 WHERE abonnement = ?', v.abonnement);
    }
  }

  /** Envoie un message à un appareil. Un abonnement révoqué (404, 410) est supprimé. */
  async pousser(id, message) {
    const a = this.sql.exec('SELECT * FROM abonnements WHERE id = ?', id).toArray()[0];
    if (!a) return 404;
    const cles = await this.vapid();
    let statut;
    try {
      statut = await envoyer({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, JSON.stringify(message), {
        publicKey: cles.publicKey, jwk: cles.jwk, sujet: this.env.SUJET || 'https://github.com',
      });
    } catch {
      return 503; // réseau indisponible : on réessaiera au prochain passage
    }
    if (statut === 404 || statut === 410) this.supprimer(id);
    return statut;
  }

  /** Envoie ce qui est dû (pour un appareil, ou pour tous). */
  async envoyerDues(seulement = null) {
    const maintenant = Date.now();
    const dues = seulement
      ? this.sql.exec('SELECT * FROM planning WHERE quand <= ? AND abonnement = ? ORDER BY quand LIMIT 50', maintenant, seulement).toArray()
      : this.sql.exec('SELECT * FROM planning WHERE quand <= ? ORDER BY quand LIMIT 200', maintenant).toArray();
    let envoyees = 0;
    for (const x of dues) {
      // Trop vieille (plus de 2 jours de retard) : on ne réveille personne pour rien.
      const statut = maintenant - x.quand > 2 * 86400000 ? 0 : await this.pousser(x.abonnement, { titre: x.titre, corps: x.corps });
      if (statut >= 200 && statut < 300) envoyees += 1;
      if (statut >= 500 || statut === 429) continue; // le service est indisponible : on réessaiera
      this.sql.exec('DELETE FROM planning WHERE abonnement = ? AND cle = ?', x.abonnement, x.cle);
      this.sql.exec('INSERT OR REPLACE INTO envoyes (abonnement, cle, le) VALUES (?, ?, ?)', x.abonnement, x.cle, maintenant);
    }
    // On oublie les envois de plus de 400 jours.
    this.sql.exec('DELETE FROM envoyes WHERE le < ?', maintenant - 400 * 86400000);
    return envoyees;
  }
}

const central = (env) => env.CENTRAL.get(env.CENTRAL.idFromName('central'));

export default {
  async fetch(requete, env) {
    if (requete.method === 'OPTIONS') return new Response(null, { status: 204, headers: ENTETES });
    if (new URL(requete.url).pathname === '/') return json({ service: 'Notifications de Resold', ok: true, version: 'veille-pc-1' });
    try {
      return await central(env).fetch(requete);
    } catch (e) {
      // Même en cas de panne, une réponse lisible par l'application (en-têtes CORS compris).
      return json({ erreur: 'serveur indisponible', detail: String(e && e.message || e).slice(0, 200) }, 503);
    }
  },
  async scheduled(_evenement, env, ctx) {
    ctx.waitUntil(central(env).envoyerDues().then(() => central(env).verifierVeilles()));
  },
};
