// Le cœur de l'extension (service worker).
// - Synchro : toutes les 5 minutes (et au réveil du PC), tant qu'un onglet
//   Vinted est ouvert : ventes, dressing, porte-monnaie, notifications ; résumé
//   déposé dans le Gist de Resold (fichier vinted-direct.json).
// - Favoris : chaque nouveau favori entre dans une file gardée sur le PC ; un
//   message part toutes les 3 à 6 minutes, de 9 h à minuit, du plus ancien au plus récent ;
//   rien n'est sauté (veille, Chrome fermé : la file reprend où elle en était).
// - Télécommande : lit resold-commandes.json (déposé par Resold) et l'exécute.
// Rien ne part ailleurs que vers Vinted (ta session) et api.github.com.

import * as L from './logique.js';

const FICHIER_RESOLD = 'vinted-pro.json';
const FICHIER_DIRECT = 'vinted-direct.json';
const FICHIER_COMMANDES = 'resold-commandes.json';
const FICHIER_VEILLE = 'resold-veille.json';
const FICHIER_RADAR_REGLAGES = 'resold-radar-reglages.json';
const FICHIER_RADAR = 'resold-radar.json';

/** Signe de vie au serveur de notifications (veille du PC, réglée depuis Resold sur l'iPhone). */
async function signeDeVie(etat, message = '') {
  const { veille } = await lire('veille');
  if (!veille || !veille.jeton || !/^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(veille.serveur || '')) return;
  try {
    await fetch(`${veille.serveur}/veille/${encodeURIComponent(veille.jeton)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ etat, message }) });
  } catch { /* serveur injoignable : il verra l'absence de nouvelles */ }
}
const VERSION = chrome.runtime.getManifest().version;
const MAX_NOTES = 300;
const FAVORIS_DEFAUT = { actif: false, pause: false, modeles: L.MESSAGES_DEFAUT, ...L.DELAI_FAVORIS, ignorerJours: 7 };

let fileNotes = Promise.resolve();
let verrou = Promise.resolve();
const enSerie = (f) => { const p = verrou.then(f, f); verrou = p.catch(() => {}); return p; };

const lire = (cles) => chrome.storage.local.get(cles);
const ecrire = (o) => chrome.storage.local.set(o);

// ---------- Démarrage, alarmes, réveil ----------
function programmer() {
  chrome.alarms.create('synchro', { delayInMinutes: 0.2, periodInMinutes: 5 });
}
// Le service worker peut être relancé par Chrome à tout moment : on s'assure que l'alarme existe.
chrome.alarms.get('synchro').then((a) => { if (!a) programmer(); });
// Une mise à jour ou un rechargement de l'extension efface les alarmes : le radar
// ne repartait qu'au prochain changement de réglage. On le reprogramme s'il est activé.
chrome.alarms.get('radar').then(async (a) => {
  fermerOngletsShein().catch(() => {});
  if (a) return;
  const { radarReglage } = await lire('radarReglage');
  if (radarReglage && radarReglage.actif) await replanifierRadarPerdu();
});
chrome.runtime.onInstalled.addListener(programmer);
chrome.runtime.onStartup.addListener(programmer);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'synchro' || a.name === 'reprise') enSerie(synchroniser).then(redeposerRadar).catch(() => {}).then(() => enSerie(rechargerSiNouvelleVersion));
  if (a.name === 'favoris') enSerie(envoyerUnFavori);
  if (a.name === 'radar') enSerie(passageRadar).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, _exp, repondre) => {
  if (msg.type === 'decouverte') { fileNotes = fileNotes.then(() => ajouterNote(msg.note)).catch(() => {}); return; }
  if (msg.type === 'actif') {
    ecrire({ actifLe: new Date().toISOString() });
    // Un onglet Vinted vient de s'ouvrir (ou le PC se réveille) : synchro si la dernière date un peu.
    lire('derniereSynchro').then(({ derniereSynchro }) => {
      if (!derniereSynchro || Date.now() - Date.parse(derniereSynchro) > 4 * 60000) enSerie(synchroniser);
    });
    return;
  }
  if (msg.type === 'annonce-modifiee') { chrome.alarms.create('reprise', { delayInMinutes: 0.25 }); return; } // ~15 s, le temps que Vinted l'enregistre
  if (msg.type === 'moi') { ecrire({ moi: msg.id }); return; }
  if (msg.type === 'param-ventes') { ecrire({ paramVentes: msg.valeurs }); return; }
  if (msg.type === 'tester-gist') { testerGist().then(repondre, (e) => repondre({ ok: false, erreur: e.message })); return true; }
  if (msg.type === 'radar-maintenant') { enSerie(() => passageRadar(true)).then(() => repondre({ ok: true }), (e) => repondre({ ok: false, erreur: e.message })); return true; }
  if (msg.type === 'synchroniser') { enSerie(synchroniser).then(() => repondre({ ok: true }), (e) => repondre({ ok: false, erreur: e.message })); return true; }
  if (msg.type === 'reessayer-echecs') {
    enSerie(async () => {
      const { file = [], echecs = [] } = await lire(['file', 'echecs']);
      for (const e of echecs) file.push({ ...e, essais: 0 });
      file.sort((a, b) => String(a.depuis || a.ajoute).localeCompare(String(b.depuis || b.ajoute)));
      await ecrire({ file, echecs: [] });
      await planifierFavori(5);
    }).then(() => repondre({ ok: true }));
    return true;
  }
  if (msg.type === 'reglages-favoris') {
    enSerie(async () => {
      const { favoris = {} } = await lire('favoris');
      const nouveau = { ...FAVORIS_DEFAUT, ...L.reglagesFavoris(favoris), ...msg.valeurs };
      await ecrire({ favoris: nouveau });
      if (nouveau.actif && !nouveau.pause) await planifierFavori(5);
    }).then(() => repondre({ ok: true }));
    return true;
  }
});

async function ajouterNote(note) {
  const { decouverte = {} } = await lire('decouverte');
  const cle = `${note.methode} ${note.chemin}`;
  const avant = decouverte[cle] || { vu: 0 };
  decouverte[cle] = { ...note, vu: avant.vu + 1, requete: [...new Set([...(avant.requete || []), ...(note.requete || [])])] };
  const cles = Object.keys(decouverte);
  if (cles.length > MAX_NOTES) for (const c of cles.slice(0, cles.length - MAX_NOTES)) delete decouverte[c];
  await ecrire({ decouverte });
}

// ---------- Appels à Vinted, par l'onglet ouvert ----------
async function ongletVinted() {
  const onglets = await chrome.tabs.query({ url: ['https://www.vinted.fr/*', 'https://*.vinted.fr/*'] });
  return onglets.find((t) => /^https:\/\/www\.vinted\.fr/.test(t.url || '')) || onglets[0] || null;
}

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** L'onglet Vinted répond-il ? */
async function repond(id) {
  try { const r = await chrome.tabs.sendMessage(id, { type: 'ping' }); return !!(r && r.ok); } catch { return false; }
}

/**
 * Un onglet Vinted prêt : Chrome ne doit pas le mettre en veille (économiseur
 * de mémoire), et s'il ne répond plus (onglet figé, extension mise à jour, PC
 * qui sort de veille), on le recharge tout seul et on attend qu'il réponde.
 */
async function ongletPret() {
  let onglet = await ongletVinted();
  if (!onglet) {
    const { ouvrirOnglet = true } = await lire('ouvrirOnglet');
    if (!ouvrirOnglet) { const e = new Error('Aucun onglet Vinted ouvert dans Chrome.'); e.code = 'onglet'; throw e; }
    // Aucun onglet : on en ouvre un, en arrière-plan, épinglé (aucune action sur le compte).
    onglet = await chrome.tabs.create({ url: 'https://www.vinted.fr/', active: false, pinned: true });
  }
  try { if (onglet.autoDiscardable !== false) await chrome.tabs.update(onglet.id, { autoDiscardable: false }); } catch { /* rien */ }
  if (!onglet.discarded && onglet.status === 'complete' && await repond(onglet.id)) return onglet;
  await chrome.tabs.reload(onglet.id);
  for (let i = 0; i < 40; i++) {
    await pause(500);
    if (await repond(onglet.id)) { await pause(1500); return onglet; } // le temps que la page charge sa session
  }
  const e = new Error('L’onglet Vinted ne répond pas : recharge-le (F5).'); e.code = 'onglet'; throw e;
}

async function vinted(url, methode = 'GET', corps, deuxiemeEssai = false) {
  const onglet = await ongletPret();
  let r;
  try {
    r = await chrome.tabs.sendMessage(onglet.id, { type: 'appel', url, methode, corps });
  } catch {
    if (!deuxiemeEssai) { await chrome.tabs.reload(onglet.id); await pause(4000); return vinted(url, methode, corps, true); }
    const e = new Error('Recharge ton onglet Vinted (F5).'); e.code = 'onglet'; throw e;
  }
  // Refus (401/403) : souvent des en-têtes périmés ; on recharge la page une fois avant de conclure.
  if (r && (r.statut === 401 || r.statut === 403) && !deuxiemeEssai) {
    await chrome.tabs.reload(onglet.id);
    await pause(5000);
    return vinted(url, methode, corps, true);
  }
  if (!r || !r.ok) {
    const e = new Error(r && r.statut === 401 ? 'Connexion Vinted expirée : reconnecte-toi sur vinted.fr.' : `Vinted a répondu ${r ? r.statut || r.erreur : 'rien'}.`);
    e.code = r && (r.statut === 401 || r.statut === 403) ? 'session' : 'vinted';
    e.statut = r && r.statut;
    throw e;
  }
  return r.data;
}

// ---------- GitHub (le Gist de Resold) ----------
async function github(chemin, options = {}) {
  const { jeton } = await lire('jeton');
  if (!jeton) throw new Error('Colle d’abord ton code GitHub.');
  const rep = await fetch(`https://api.github.com${chemin}`, {
    ...options,
    cache: 'no-store',
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${jeton}`, 'X-GitHub-Api-Version': '2022-11-28', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (rep.status === 401) throw new Error('Code GitHub refusé ou expiré.');
  if ((rep.status === 403 || rep.status === 429) && (rep.headers.get('x-ratelimit-remaining') === '0' || rep.headers.get('retry-after'))) {
    // Limite de GitHub (100 modifications de Gist par heure pour le compte) : on se tait jusqu'à la reprise.
    const apres = Number(rep.headers.get('retry-after'));
    const reset = Number(rep.headers.get('x-ratelimit-reset'));
    const jusqua = apres > 0 ? Date.now() + apres * 1000 : reset > 0 ? reset * 1000 : Date.now() + 15 * 60000;
    await ecrire({ githubPause: new Date(jusqua + 30000).toISOString() });
    const e = new Error('GitHub limite les envois pour le moment : le PC attend la reprise.');
    e.code = 'github-limite';
    throw e;
  }
  if (!rep.ok) throw new Error(`GitHub a répondu ${rep.status}.`);
  return rep.json();
}

/** Écrit un fichier du Gist, sauf pendant une pause imposée par GitHub. */
async function deposer(fichier, contenu) {
  const { githubPause } = await lire('githubPause');
  if (githubPause && Date.parse(githubPause) > Date.now()) return false;
  const gist = (await lire('gistId')).gistId || await gistResold();
  await github(`/gists/${gist}`, { method: 'PATCH', body: JSON.stringify({ files: { [fichier]: { content: JSON.stringify(contenu) } } }) });
  return true;
}

/** Le résumé pour Resold : seulement s'il a changé (voir fautDeposer). */
async function deposerResume(resume) {
  const { dernierDepot } = await lire('dernierDepot');
  const empreinte = L.empreinteResume(resume);
  const urgence = L.urgenceResume(resume);
  if (!L.fautDeposer({ empreinte, urgence, dernier: dernierDepot })) return false;
  if (!(await deposer(FICHIER_DIRECT, resume))) return false;
  await ecrire({ dernierDepot: { le: new Date().toISOString(), empreinte, urgence } });
  return true;
}

async function gistResold() {
  const liste = await github('/gists?per_page=100');
  const siens = liste.filter((g) => g.files && g.files[FICHIER_RESOLD]).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  if (!siens.length) throw new Error('Gist de Resold introuvable : active la synchro dans Resold.');
  await ecrire({ gistId: siens[0].id });
  return siens[0].id;
}

async function testerGist() {
  const id = await gistResold();
  await github(`/gists/${id}`, { method: 'PATCH', body: JSON.stringify({ files: { [FICHIER_DIRECT]: { content: JSON.stringify(L.resume({ etat: 'relié', version: VERSION })) } } }) });
  return { ok: true, id };
}

// ---------- Synchro ----------
async function toutesLesPages(faire, max) {
  const res = [];
  for (let page = 1; page <= max; page++) {
    const { liste, pages } = await faire(page);
    res.push(...liste);
    if (!pages || page >= pages || !liste.length) break;
  }
  return res;
}

async function synchroniser() {
  const etat = { le: new Date().toISOString() };
  let resumeDepose = null;
  try {
    const { moi, paramVentes = {}, notifsVues = [], favoris: f0 = {}, file = [], traites = {}, premierPassageFait } = await lire(['moi', 'paramVentes', 'notifsVues', 'favoris', 'file', 'traites', 'premierPassageFait']);
    const favoris = { ...FAVORIS_DEFAUT, ...L.reglagesFavoris(f0) };

    // Ventes
    const type = paramVentes.type || 'sold';
    const statut = paramVentes.status || 'all';
    const ventes = (await toutesLesPages(async (p) => {
      const d = await vinted(`https://api.vinted.fr/escrow-orders/api/v2/current-user/escrow-orders?page=${p}&per_page=50&type=${encodeURIComponent(type)}&status=${encodeURIComponent(statut)}`);
      return { liste: (d.my_orders || []).map(L.venteDepuis), pages: d.pagination && d.pagination.total_pages };
    }, 6));

    // L'annonce exacte de chaque vente (détail de la commande), lue une seule fois par vente.
    const { ventesArticles = {} } = await lire('ventesArticles');
    let detailsLus = 0;
    // Et le prix réellement payé pour l'article (après négociation), pas le prix affiché.
    // Une vente encore à envoyer est relue à chaque synchro : expédiée,
    // annulée ou délai prolongé, Resold le sait dans les minutes qui suivent.
    const recente = (v) => v.date && Date.now() - new Date(v.date).getTime() < 30 * 86400000;
    for (const v of ventes) {
      const connu = ventesArticles[v.id];
      const complet = connu && !Array.isArray(connu);
      const aSuivre = complet && recente(v) && L.aExpedier({ ...v, ...connu }) !== false;
      if ((complet && !aSuivre) || !v.commande || detailsLus >= 15) continue;
      try {
        const d = await vinted(`https://api.vinted.fr/escrow-orders/api/v2/escrow-orders/${v.commande}`);
        const det = L.detailVente(d);
        detailsLus += 1;
        if (recente(v) && L.aExpedier({ ...v, ...det }) !== false) {
          // Le colis lui-même : son statut et une éventuelle date limite.
          try {
            const c = await vinted(`https://core.vinted.fr/api/v2/escrow_orders/${v.commande}/shipment`);
            const colis = c.shipment || c;
            if (colis && colis.status !== undefined && colis.status !== null) det.colis = String(colis.status);
            const lim = L.chercherLimite(c);
            if (lim && (!det.limite || lim > det.limite)) det.limite = lim;
          } catch (e) { if (e.code === 'session' || e.code === 'onglet') throw e; }
        }
        det.lu = new Date().toISOString();
        ventesArticles[v.id] = det;
      } catch (e) { if (e.code === 'session' || e.code === 'onglet') throw e; }
    }
    for (const v of ventes) {
      const det = ventesArticles[v.id];
      v.articles = Array.isArray(det) ? det : (det && det.articles) || [];
      if (det && !Array.isArray(det)) {
        if (Number.isFinite(det.prix)) v.prix = det.prix;
        for (const k of ['envoi', 'etatTransaction', 'annulee', 'terminee', 'limite', 'colis']) if (det[k]) v[k] = det[k];
      }
      v.aExpedier = L.aExpedier(v);
    }
    await ecrire({ ventesArticles });

    // Dressing (il faut ton identifiant : ouvre ton profil une fois)
    let annonces = [];
    if (moi) {
      annonces = await toutesLesPages(async (p) => {
        const d = await vinted(`https://core.vinted.fr/api/v2/wardrobe/${moi}/items?page=${p}&per_page=96`);
        return { liste: (d.items || []).map(L.annonceDepuis), pages: d.pagination && d.pagination.total_pages };
      }, 10);
    }

    // Porte-monnaie
    const pm = await vinted('https://api.vinted.fr/ledger/wallet/balance');
    const portefeuille = { disponible: pm.main ? Number(pm.main.amount) : null, enAttente: pm.escrow ? Number(pm.escrow.amount) : null };

    // Notifications : on relit jusqu'à la dernière déjà vue (rien de manqué après une veille).
    const vues = new Set(notifsVues);
    const nouvelles = [];
    for (let p = 1; p <= 15; p++) {
      const d = await vinted(`https://api.vinted.fr/inbox-notifications/v1/notifications?page=${p}&per_page=20`);
      const liste = d.notifications || [];
      if (p === 1) etat.apercuNotifs = L.apercuNotifs(liste);
      // Nouvelle, ou déjà vue mais mise à jour depuis (favoris regroupés).
      const neuves = liste.filter((n) => !vues.has(L.cleNotif(n)) && !(vues.has(String(n.id)) && !n.updated_at));
      nouvelles.push(...neuves);
      if (neuves.length < liste.length || !liste.length || (d.pagination && p >= d.pagination.total_pages)) break;
    }
    for (const n of nouvelles) vues.add(L.cleNotif(n));
    // Passage à la 0.10 (notifications notées avec leur date) : toutes paraissent
    // neuves une fois ; on ne rattrape que les favoris des 3 derniers jours.
    const migration = notifsVues.length > 0 && !notifsVues.some((x) => String(x).includes('@'));
    const jours = !premierPassageFait ? (favoris.ignorerJours ?? 7) : migration ? 3 : null;
    const ignorerAvant = jours === null ? null : new Date(Date.now() - jours * 86400000).toISOString();
    const ajoutes = L.ajouterAFile(file, traites, L.favorisDepuis(nouvelles, moi), { ignorerAvant });
    await ecrire({ notifsVues: [...vues].slice(-3000), file, traites, premierPassageFait: true });
    etat.favorisAjoutes = ajoutes.length;

    // Télécommande
    await executerCommandes();

    const { echecs = [], envoyes = 0, prochainEnvoi, favoris: f1 = {}, introuvables = 0, offresEnvoyees = 0, enContact = 0, blocageFavoris = null } = await lire(['echecs', 'envoyes', 'prochainEnvoi', 'favoris', 'introuvables', 'offresEnvoyees', 'enContact', 'blocageFavoris']);
    const fileMaj = (await lire('file')).file || file; // la télécommande a pu y ajouter des offres
    const titres = Object.fromEntries(annonces.map((a) => [a.id, a.titre]));
    resumeDepose = L.resume({
      ventes, annonces, portefeuille, version: VERSION,
      favoris: {
        actif: !!f1.actif, pause: !!f1.pause, enAttente: fileMaj.length, envoyes, prochainEnvoi: prochainEnvoi || null,
        // Les 404 d'avant la 0.12.6 sont restés dans « echecs » : comptés comme introuvables.
        echecs: echecs.filter((x) => !L.echecIntrouvable(x)).length,
        introuvables: introuvables + echecs.filter(L.echecIntrouvable).length,
        blocage: blocageFavoris || null, // messages arrêtés : depuis quand, pourquoi, reprise prévue
        enContact, // favoris qui t'avaient déjà écrit (ou toi à eux) : pas de message automatique
        dernierEchec: (() => { const v = echecs.filter((x) => !L.echecIntrouvable(x)); const d = v[v.length - 1]; return d ? { erreur: d.erreur || null, le: d.ajoute || null } : null; })(),
        erreurEnCours: fileMaj[0] && fileMaj[0].erreur ? fileMaj[0].erreur : null,
        ajoutesCetteSynchro: etat.favorisAjoutes || 0,
        notifs: etat.apercuNotifs || [],
        prochains: fileMaj.slice(0, 10).map((x) => ({ article: titres[x.article] || 'Article', depuis: x.depuis })),
        // Offres aux favoris : qui est connu du PC par annonce en ligne, et les offres en attente.
        connus: L.favorisConnus(traites, fileMaj, annonces.filter((a) => !a.fermee).map((a) => a.id)),
        offresEnAttente: fileMaj.filter((x) => x.type === 'offre').reduce((o, x) => ({ ...o, [x.article]: (o[x.article] || 0) + 1 }), {}),
        offresEnvoyees,
        // Offres par annonce : envoyées, en attente, introuvables, prix proposé (0.14.7+).
        offres: await (async () => { const x = await lire('offresFaites'); return L.statsOffres(x.offresFaites || {}, fileMaj, titres); })(),
        // Jour par jour : favoris reçus, messages et offres envoyés, et sur quelles annonces.
        historique: await (async () => { const x = await lire(['traites', 'offresFaites']); return L.historiqueFavoris(x.traites || traites, fileMaj, x.offresFaites || {}); })(),
      },
    });
    await ecrire({ annonces: annonces.map((a) => ({ id: a.id, titre: a.titre, fermee: a.fermee })), derniereSynchro: etat.le, etat: { ...etat, ok: true, ventes: ventes.length, annonces: annonces.length } });
    // Où en est le radar, pour que Resold le dise même sans passage récent.
    {
      const { radar: rd, radarReglage: rr, radarADeposer } = await lire(['radar', 'radarReglage', 'radarADeposer']);
      const al = await chrome.alarms.get('radar');
      resumeDepose.radarEtat = {
        actif: !!(rr && rr.actif), prochain: al ? new Date(al.scheduledTime).toISOString() : null,
        le: (rd && rd.le) || null, sheinLe: (rd && rd.shein && rd.shein.le) || null,
        erreur: (rd && rd.erreur) || null, pause: (rd && rd.pause) || null, aDeposer: !!radarADeposer,
      };
      // Radar activé sans passage prévu (alarme perdue) : on le reprogramme, sans jamais rapprocher les passages.
      if (rr && rr.actif && !al) await replanifierRadarPerdu();
    }
    await deposerResume(resumeDepose);
    await ecrire({ dernierResume: resumeDepose });
    await signeDeVie('ok');
    chrome.notifications.clear('resold-alerte', () => {});
    if (f1.actif && !f1.pause && fileMaj.length) await planifierFavori(5);
    await ecrire({ echecsSuite: 0 });
  } catch (e) {
    const { echecsSuite = 0, dernierResume } = await lire(['echecsSuite', 'dernierResume']);
    if (e.code === 'github-limite') { await ecrire({ etat: { ...etat, ok: false, erreur: e.message, code: e.code } }); throw e; } // la synchro des 5 min reprendra après la pause
    const n = echecsSuite + 1;
    await ecrire({ etat: { ...etat, ok: false, erreur: e.message, code: e.code || null }, echecsSuite: n });
    // Reprise rapide : on réessaie dans 1 minute (puis 2, puis 5), sans attendre la synchro suivante.
    chrome.alarms.create('reprise', { delayInMinutes: n === 1 ? 1 : n === 2 ? 2 : 5 });
    // Au 3e échec d'affilée, on prévient : sur le PC (notification) et sur le téléphone (Resold).
    if (n === 3 || e.code === 'session') {
      try {
        chrome.notifications.create('resold-alerte', { type: 'basic', iconUrl: 'icone-128.png', title: 'Resold · Vinted ne synchronise plus', message: e.code === 'session' ? 'Reconnecte-toi à Vinted dans Chrome.' : e.message, priority: 2 });
      } catch { /* rien */ }
    }
    if (n >= 3 || e.code === 'session') {
      await signeDeVie(e.code === 'session' ? 'reconnecter' : 'erreur', e.message);
      try {
        // Les dernières données restent affichées ; Resold voit l'alerte et sa cause.
        const base = dernierResume || L.resume({ version: VERSION });
        // Déposé quand l'état change, puis au plus toutes les 30 min : pas à chaque nouvel essai.
        if (e.code !== 'github-limite') await deposerResume({ ...base, etat: e.code === 'session' ? 'reconnecter' : 'erreur', erreur: e.message, erreurLe: etat.le });
      } catch { /* GitHub injoignable : Resold verra l'absence de nouvelles */ }
    }
    throw e;
  }
}

// ---------- Télécommande ----------
async function executerCommandes() {
  const gist = (await lire('gistId')).gistId || await gistResold();
  const g = await github(`/gists/${gist}`);
  // Réglage de la veille du PC, déposé par Resold.
  const fv = g.files && g.files[FICHIER_VEILLE];
  try { await ecrire({ veille: fv ? JSON.parse(fv.content || '{}') : null }); } catch { /* rien */ }
  // Réglage du radar (tes recherches), déposé par Resold.
  const fr = g.files && g.files[FICHIER_RADAR_REGLAGES];
  if (fr) {
    try {
      const reglage = JSON.parse(fr.content || '{}');
      const { radarReglage } = await lire('radarReglage');
      await ecrire({ radarReglage: reglage });
      if (reglage.actif && (!radarReglage || !radarReglage.actif || radarReglage.maj !== reglage.maj)) await planifierRadar(1);
      if (!reglage.actif) chrome.alarms.clear('radar');
    } catch { /* rien */ }
  }
  const f = g.files && g.files[FICHIER_COMMANDES];
  if (!f) return;
  let commandes = [];
  try { commandes = JSON.parse(f.content || '[]'); } catch { return; }
  const { commandesFaites = [], favoris: f0 = {} } = await lire(['commandesFaites', 'favoris']);
  const faites = new Set(commandesFaites);
  const favoris = { ...FAVORIS_DEFAUT, ...L.reglagesFavoris(f0) };
  let offresDemandees = 0;
  for (const c of commandes) {
    if (!c || !c.id || faites.has(c.id)) continue;
    if (c.action === 'pause-favoris') favoris.pause = true;
    if (c.action === 'reprendre-favoris') favoris.pause = false;
    if (c.action === 'activer-favoris') { favoris.actif = true; favoris.pause = false; }
    if (c.action === 'couper-favoris') favoris.actif = false;
    if (c.action === 'offre-favoris' && c.article && c.prix > 0) {
      // Offre aux favoris d'un article : un message par membre connu, dans la file des favoris.
      const { file = [], traites = {}, offresFaites = {} } = await lire(['file', 'traites', 'offresFaites']);
      const membres = L.membresFavoris(traites, file, c.article);
      const nouvelles = L.offresAEnvoyer({ membres, article: c.article, prix: c.prix, ancien: c.ancien, file, offresFaites });
      file.push(...nouvelles);
      await ecrire({ file });
      offresDemandees += nouvelles.length;
    }
    faites.add(c.id);
  }
  await ecrire({ favoris, commandesFaites: [...faites].slice(-500) });
  if (offresDemandees && favoris.actif && !favoris.pause) await planifierFavori(5);
}

// ---------- Messages aux favoris ----------
async function planifierFavori(dansSecondes) {
  const { prochainEnvoi } = await lire('prochainEnvoi');
  const quand = Math.max(Date.now() + dansSecondes * 1000, prochainEnvoi ? Date.parse(prochainEnvoi) : 0);
  const existante = await chrome.alarms.get('favoris');
  if (existante && existante.scheduledTime <= quand + 1000) return;
  chrome.alarms.create('favoris', { when: quand });
}

async function envoyerUnFavori() {
  const { favoris: f0 = {}, file = [], traites = {}, echecs = [], envoyes = 0, annonces = [] } = await lire(['favoris', 'file', 'traites', 'echecs', 'envoyes', 'annonces']);
  const favoris = { ...FAVORIS_DEFAUT, ...L.reglagesFavoris(f0) };
  // 0.13.3 : la boîte illisible comptait comme échec. Ces favoris reviennent dans la file.
  const rendus = echecs.filter((x) => /Boîte de réception/.test(x.erreur || ''));
  if (rendus.length) {
    for (const x of rendus) { delete x.erreur; x.essais = 0; file.unshift(x); }
    echecs.splice(0, echecs.length, ...echecs.filter((x) => !rendus.includes(x)));
    for (const x of file) if (/Boîte de réception/.test(x.erreur || '')) { delete x.erreur; x.essais = 0; }
    await ecrire({ file, echecs });
  }
  if (!file.length) { await noterBlocage(null); return; }
  if (!favoris.actif || favoris.pause) return;
  if (L.estNuit()) {
    // Pas de message entre minuit et 9 h : la file reprend au matin.
    const quand = L.finDeNuit();
    await ecrire({ prochainEnvoi: quand.toISOString() });
    chrome.alarms.create('favoris', { when: quand.getTime() });
    return;
  }
  const { prochainEnvoi } = await lire('prochainEnvoi');
  if (prochainEnvoi && Date.parse(prochainEnvoi) > Date.now() + 1000) { chrome.alarms.create('favoris', { when: Date.parse(prochainEnvoi) }); return; }

  // Les messages aux nouveaux favoris passent d'abord (demandé le 23/12/2026) ;
  // les offres partent quand aucun message n'attend.
  const idx = Math.max(0, file.findIndex((x) => x && x.type !== 'offre'));
  const e = file[idx];
  const estOffre = e.type === 'offre';
  const { offresFaites = {} } = await lire('offresFaites');
  const marquer = (resultat, extra = {}) => {
    // La date du favori et l'annonce, pour les statistiques jour par jour.
    const note = { le: new Date().toISOString(), resultat, article: String(e.article), ...(e.depuis ? { depuis: e.depuis } : {}), ...(estOffre ? { prix: e.prix, ancien: e.ancien } : {}), ...extra };
    if (estOffre) offresFaites[`${e.membre}-${e.article}`] = note; else traites[e.cle] = note;
  };
  const annonce = annonces.find((a) => a.id === String(e.article));
  const sansObjet = L.favoriSansObjet(annonces, e.article);
  if (sansObjet) {
    // Annonce vendue ou retirée depuis le favori : on passe au suivant tout de suite, sans écrire à Vinted.
    file.splice(idx, 1);
    marquer('sans-objet', { raison: sansObjet });
    const { introuvables = 0 } = await lire('introuvables');
    await ecrire({ file, traites, offresFaites, introuvables: introuvables + 1 });
    if (file.length) chrome.alarms.create('favoris', { when: Date.now() + 5000 });
    return;
  }
  const sauterEnContact = async (comment) => {
    // Vous vous parlez déjà : pas de message automatique par-dessus.
    file.splice(idx, 1);
    marquer('deja-en-contact', { comment });
    const { enContact = 0 } = await lire('enContact');
    await ecrire({ file, traites, offresFaites, enContact: enContact + 1 });
    if (file.length) chrome.alarms.create('favoris', { when: Date.now() + 5000 });
  };
  const suivant = async () => {
    const d = L.delaiSuivant(favoris.min, favoris.max);
    const quand = new Date(Date.now() + d * 1000).toISOString();
    await ecrire({ prochainEnvoi: quand });
    if (file.length) chrome.alarms.create('favoris', { when: Date.parse(quand) });
  };
  // Offre : le prix a changé depuis la demande (baissé, négocié) ? Le message serait faux.
  const depassee = estOffre && L.offreDepassee(annonce, e);
  if (depassee) {
    file.splice(idx, 1);
    marquer('sans-objet', { raison: depassee });
    const { introuvables = 0 } = await lire('introuvables');
    await ecrire({ file, traites, offresFaites, introuvables: introuvables + 1 });
    if (file.length) chrome.alarms.create('favoris', { when: Date.now() + 5000 });
    return;
  }
  try {
    // Avant d'écrire : une conversation avec cette personne dans ta boîte de réception ?
    if (await enContactAvec(e, traites, offresFaites)) { await noterBlocage(null); await sauterEnContact('boîte de réception'); return; }
    const conv = await vinted('https://api.vinted.fr/messaging/main/inquiries', 'POST', { item_ids: [String(e.article)], receiver_id: String(e.membre) });
    const id = conv && conv.conversation_id;
    if (!id) throw Object.assign(new Error('Conversation non créée.'), { code: 'vinted' });
    await vinted(`https://api.vinted.fr/messaging/main/conversations/${id}/replies`, 'POST', {
      content: estOffre ? L.composerOffre(annonce ? annonce.titre : '', e.prix, e.ancien) : L.composerMessage(favoris.modeles, annonce ? annonce.titre : ''),
      is_personal_data_sharing_check_skipped: false,
      photo_temp_uuids: null,
    });
    await noterBlocage(null);
    file.splice(idx, 1);
    marquer('envoye');
    const { offresEnvoyees = 0 } = await lire('offresEnvoyees');
    await ecrire({ file, traites, offresFaites, ...(estOffre ? { offresEnvoyees: offresEnvoyees + 1 } : { envoyes: envoyes + 1 }) });
    await suivant();
  } catch (err) {
    if (err.code === 'onglet' || err.code === 'session') {
      // Pas d'onglet ou session expirée : rien n'est perdu, on réessaie dans 5 minutes.
      await noterBlocage({ raison: err.code, message: err.message, reprise: new Date(Date.now() + 5 * 60000).toISOString() });
      chrome.alarms.create('favoris', { when: Date.now() + 5 * 60000 });
      return;
    }
    if (err.statut === 404 || err.statut === 410) {
      // Annonce retirée ou vendue, ou compte supprimé entre-temps : inutile d'insister.
      file.splice(idx, 1);
      marquer('introuvable');
      const { introuvables = 0 } = await lire('introuvables');
      await ecrire({ file, traites, offresFaites, introuvables: introuvables + 1 });
      await suivant();
      return;
    }
    e.essais = (e.essais || 0) + 1;
    e.erreur = err.message;
    if (e.essais >= 3) { file.splice(idx, 1); echecs.push(e); }
    await ecrire({ file, echecs });
    await suivant();
  }
}

/**
 * Déjà en contact avec le membre de cette entrée ? Une seule lecture : la
 * première page de ta boîte de réception (20 conversations), comme quand tu
 * ouvres ta messagerie. Jamais bloquant : boîte illisible ou adresse
 * inconnue, on répond « non » et le message part comme avant. L'adresse par
 * défaut qui a échoué n'est retentée qu'une fois par jour, pour ne pas
 * multiplier les appels refusés.
 */
async function enContactAvec(e, traites, offresFaites) {
  const { decouverte = {}, boiteKO } = await lire(['decouverte', 'boiteKO']);
  const apprise = L.boiteDecouverte(decouverte);
  const adresse = apprise || (boiteKO && Date.now() - Date.parse(boiteKO) < 86400e3 ? null : L.BOITE_DEFAUT);
  if (!adresse) return false;
  let d;
  try { d = await vinted(L.urlBoite(adresse, 1)); } catch (err) {
    if (err.code === 'onglet' || err.code === 'session') throw err;
    if (!apprise) await ecrire({ boiteKO: new Date().toISOString() });
    return false;
  }
  const page = L.conversationsBoite(d);
  if (!page) { if (!apprise) await ecrire({ boiteKO: new Date().toISOString() }); return false; }
  const dernier = L.dernierAutoVers(e.membre, traites, offresFaites);
  if (L.dejaEnContact(page, e.membre, dernier)) return true;
  // Les messages automatiques remplissent vite la première page, et une personne
  // avec qui tu parles depuis hier est déjà plus loin. On lit jusqu'à 5 pages
  // (100 conversations), gardées 30 min pour les envois suivants ; la première
  // page, relue à chaque envoi, attrape les conversations toutes récentes.
  const { boiteProfonde } = await lire('boiteProfonde');
  let conversations = boiteProfonde && Date.now() - Date.parse(boiteProfonde.le) < 30 * 60000 ? boiteProfonde.conversations : null;
  if (!conversations) {
    conversations = [...page];
    for (let n = 2; n <= 5 && page.length; n += 1) {
      await pause(2500 + Math.random() * 2500);
      let p;
      try { p = L.conversationsBoite(await vinted(L.urlBoite(adresse, n))); } catch (err) {
        if (err.code === 'onglet' || err.code === 'session') throw err;
        break;
      }
      if (!p || !p.length) break;
      conversations.push(...p);
    }
    await ecrire({ boiteProfonde: { le: new Date().toISOString(), conversations } });
  }
  return L.dejaEnContact(conversations, e.membre, dernier);
}

/** Les messages aux favoris s'arrêtent (ou reprennent) : noté pour Resold, qui l'affiche. */
async function noterBlocage(blocage) {
  const { blocageFavoris } = await lire('blocageFavoris');
  if (!blocage) { if (blocageFavoris) await ecrire({ blocageFavoris: null }); return; }
  await ecrire({ blocageFavoris: { ...blocage, depuis: (blocageFavoris && blocageFavoris.raison === blocage.raison && blocageFavoris.depuis) || new Date().toISOString(), essaye: new Date().toISOString() } });
}

// ---------- Radar Shein : lire les pages de recherche dans un onglet ----------
// Prudence : un onglet en arrière-plan, comme quelqu'un qui regarde ; 3 pages
// par passage, de 25 s à 1 min d'écart, défilement lent ; au moindre captcha,
// arrêt de 48 h. Aucun clic, aucun panier, aucun achat.
const SHEIN_PAUSE_CAPTCHA_H = 48;

async function attendreChargement(id, maxMs = 45000) {
  const fin = Date.now() + maxMs;
  while (Date.now() < fin) {
    await pause(700);
    const t = await chrome.tabs.get(id).catch(() => null);
    if (!t) throw new Error('L’onglet Shein a été fermé.');
    if (t.status === 'complete') return t;
  }
  throw new Error('Shein met trop de temps à charger.');
}

async function lireOngletShein(id) {
  for (let i = 0; i < 12; i += 1) {
    try { const r = await chrome.tabs.sendMessage(id, { type: 'ping-shein' }); if (r && r.ok) break; } catch { /* le script n'est pas encore là */ }
    await pause(800);
  }
  return chrome.tabs.sendMessage(id, { type: 'lire-shein' });
}

// Jamais plus d'une lecture de Shein toutes les 3 h, quoi qu'il arrive aux alarmes.
const SHEIN_ECART_MIN_H = 3;

/** Ferme les onglets Shein ouverts par le radar et restés ouverts (service worker arrêté en route). */
async function fermerOngletsShein() {
  const { ongletsShein = [] } = await lire('ongletsShein');
  for (const id of ongletsShein) {
    try { const t = await chrome.tabs.get(id); if (/shein\./i.test(t.url || t.pendingUrl || '')) await chrome.tabs.remove(id); } catch { /* déjà fermé */ }
  }
  if (ongletsShein.length) await ecrire({ ongletsShein: [] });
}

async function lirePagesShein(sh, reglage, tour) {
  await fermerOngletsShein();
  const { sheinDernierDebut } = await lire('sheinDernierDebut');
  if (sheinDernierDebut && Date.now() - Date.parse(sheinDernierDebut) < SHEIN_ECART_MIN_H * 3600e3) return; // trop tôt : on ne rouvre rien
  await ecrire({ sheinDernierDebut: new Date().toISOString() });
  const pages = L.choisirPagesShein(reglage, tour);
  let onglet = null;
  // Chrome arrête un service worker inactif au bout de 30 s : pendant les pauses entre
  // deux pages, un appel régulier le garde en vie, pour qu'il referme bien l'onglet.
  const eveil = setInterval(() => { chrome.runtime.getPlatformInfo().catch(() => {}); }, 20000);
  try {
    for (const [i, page] of pages.entries()) {
      if (i) await pause(25000 + Math.random() * 35000);
      if (onglet) onglet = await chrome.tabs.update(onglet.id, { url: page.url });
      else { onglet = await chrome.tabs.create({ url: page.url, active: false }); await ecrire({ ongletsShein: [onglet.id] }); }
      await attendreChargement(onglet.id);
      await pause(2500 + Math.random() * 2500);
      const rep = await lireOngletShein(onglet.id).catch(() => null);
      const le = new Date().toISOString();
      if (rep && rep.captcha) {
        sh.pause = { le, jusqua: new Date(Date.now() + SHEIN_PAUSE_CAPTCHA_H * 3600e3).toISOString(), raison: `Shein a demandé une vérification (captcha) sur « ${page.libelle} » : radar Shein arrêté ${SHEIN_PAUSE_CAPTCHA_H} h par prudence.` };
        break;
      }
      if (!rep || !rep.ok) { sh.pages[page.cle] = { le, libelle: page.libelle, echec: 'page illisible' }; continue; }
      L.noterShein(sh, page, rep.produits, le);
      sh.pages[page.cle].liens = rep.liens || 0;
    }
  } finally {
    clearInterval(eveil);
    if (onglet) { await chrome.tabs.remove(onglet.id).catch(() => {}); await ecrire({ ongletsShein: [] }); }
  }
}

// ---------- Radar : ce qui part vite sur Vinted ----------
// À petite dose, pour ressembler à quelqu'un qui cherche : 10 recherches par
// passage (les tiennes, puis celles du réservoir à tour de rôle), 1re page triée par plus récentes, une toutes les 4 à 9 secondes, un passage
// toutes les 4 h environ, jamais la nuit (minuit-9 h). Au moindre refus de Vinted : arrêt
// 24 h, et Resold le dit.
const RADAR_INTERVALLE_MIN = 240;
const RADAR_REVUES = 5; // fiches relues par passage (le gros du radar est maintenant sur Shein)
const FICHES = [(id) => `https://www.vinted.fr/api/v2/items/${id}/details`, (id) => `https://www.vinted.fr/api/v2/items/${id}`];

/**
 * Mise à jour automatique : le script du PC (mise-a-jour.ps1) remplace les
 * fichiers du dossier ; l'extension voit sur le disque un manifest d'une autre
 * version et se recharge elle-même, entre deux travaux (jamais au milieu d'un envoi).
 */
async function rechargerSiNouvelleVersion() {
  try {
    const m = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
    if (m && m.version && m.version !== VERSION) {
      await ecrire({ majAuto: { de: VERSION, vers: m.version, le: new Date().toISOString() } });
      chrome.runtime.reload();
    }
  } catch { /* fichier en cours de copie : au prochain tour */ }
}

async function redeposerRadar() {
  const { radarADeposer, radar, radarReglage } = await lire(['radarADeposer', 'radar', 'radarReglage']);
  if (radarADeposer && radar && radarReglage) await deposerRadar(radar, radarReglage);
}

async function planifierRadar(dansMinutes) {
  chrome.alarms.create('radar', { delayInMinutes: dansMinutes });
  await ecrire({ radarPrevu: new Date(Date.now() + dansMinutes * 60000).toISOString() });
}

/**
 * Alarme du radar disparue (mise à jour, Chrome relancé) : on la remet à
 * l'heure prévue, ou au plus tôt 4 h après le dernier passage commencé. Un
 * passage en cours (alarme déjà consommée) ne déclenche donc rien de plus.
 */
async function replanifierRadarPerdu() {
  const { radarPrevu, radarDebut } = await lire(['radarPrevu', 'radarDebut']);
  const maintenant = Date.now();
  const auPlusTot = Math.max(
    radarPrevu ? Date.parse(radarPrevu) : 0,
    radarDebut ? Date.parse(radarDebut) + (RADAR_INTERVALLE_MIN - 15) * 60000 : 0,
    maintenant + 3 * 60000,
  );
  chrome.alarms.create('radar', { when: auPlusTot });
  if (!radarPrevu || Date.parse(radarPrevu) < auPlusTot) await ecrire({ radarPrevu: new Date(auPlusTot).toISOString() });
}

/** Un appel du radar : jamais de rechargement d'onglet ni de nouvel essai. */
async function appelRadar(url, entetesDuSite = false) {
  const onglet = await ongletPret();
  const r = await chrome.tabs.sendMessage(onglet.id, { type: 'appel', url, methode: 'GET', entetesDuSite });
  if (r && r.ok) return { ok: true, data: r.data };
  return { ok: false, statut: r ? r.statut : null };
}

async function passageRadar(force = false) {
  await ecrire({ radarDebut: new Date().toISOString() });
  try { await passageRadarSur(force); } catch (e) {
    planifierRadar(30); // onglet absent, PC qui se réveille : on réessaie dans 30 min
    const { radar = {} } = await lire('radar');
    radar.erreur = { le: new Date().toISOString(), message: e.message };
    await ecrire({ radar });
    try { const { radarReglage } = await lire('radarReglage'); if (radarReglage) await deposerRadar(radar, radarReglage); } catch { /* GitHub injoignable */ }
  }
}

async function passageRadarSur(force) {
  const { radarReglage: reglage, radar: r0, moi } = await lire(['radarReglage', 'radar', 'moi']);
  if (!reglage || !reglage.actif) return;
  const radar = r0 || { suivis: {}, passes: {} };
  const maintenant = () => new Date().toISOString();
  const suivant = () => planifierRadar(RADAR_INTERVALLE_MIN - 15 + Math.random() * 30);
  // Vinted en pause (refus) : Shein se lit quand même, sans aucun appel à Vinted.
  const vintedEnPause = !L.estNuit() && !L.radarPermis(radar);
  if (!force && L.estNuit()) {
    // La nuit, on attend 9 h plutôt qu'un passage de plus tard.
    planifierRadar((L.finDeNuit().getTime() - Date.now()) / 60000);
    return;
  }
  if (vintedEnPause && !force) {
    if (!(reglage.shein && reglage.shein.actif === false)) {
      const sh = radar.shein || (radar.shein = { produits: {}, pages: {} });
      delete sh.erreur;
      if (!(sh.pause && Date.parse(sh.pause.jusqua) > Date.now())) {
        delete sh.pause;
        try { await lirePagesShein(sh, reglage, radar.tourShein || 0); } catch (e) { sh.erreur = { le: maintenant(), message: e.message }; }
        radar.tourShein = (radar.tourShein || 0) + 1;
      }
      sh.le = maintenant();
      L.nettoyerShein(sh, maintenant());
      await ecrire({ radar });
      await deposerRadar(radar, reglage);
    }
    await suivant();
    return;
  }
  delete radar.pause;
  delete radar.erreur;
  const refus = async (statut, quoi) => {
    // 401 ou pas de réponse : la session Vinted de l'onglet a expiré, ce n'est pas un refus. Nouvel essai dans 1 h.
    const session = statut === 401 || !statut;
    const heures = session ? L.PAUSE_SESSION_H : 24;
    radar.pause = {
      le: new Date().toISOString(), statut: statut || null,
      jusqua: new Date(Date.now() + heures * 3600e3).toISOString(),
      raison: session
        ? `Session Vinted expirée pendant ${quoi} (${statut || 'pas de réponse'}) : nouvel essai dans 1 h. Garde vinted.fr ouvert et connecté dans Chrome.`
        : `Vinted a refusé ${quoi} (${statut}) : radar arrêté 24 h par prudence.`,
    };
    await ecrire({ radar });
    await deposerRadar(radar, reglage);
    planifierRadar(heures * 60 + 5);
  };
  // Une fois par passage : sur un 401, on recharge l'onglet Vinted (le site renouvelle sa session) et on réessaie.
  let sessionRafraichie = false;
  const appelSur = async (url, entetes) => {
    let rep = await appelRadar(url, entetes);
    if (!rep.ok && (rep.statut === 401 || !rep.statut) && !sessionRafraichie) {
      sessionRafraichie = true;
      try { const o = await ongletPret(); await chrome.tabs.reload(o.id); } catch { /* pas d'onglet : l'essai suivant le dira */ }
      await pause(8000 + Math.random() * 4000);
      rep = await appelRadar(url, entetes);
    }
    return rep;
  };
  // L'adresse de recherche Vinted : celle que le site utilise (apprise quand tu
  // fais une recherche sur Vinted dans Chrome), sinon celle par défaut.
  const { decouverte: dec0 = {} } = await lire('decouverte');
  const adresseVinted = L.rechercheDecouverte(dec0) || L.RECHERCHE_DEFAUT;

  // ---------- 1. Shein (le gros du radar) : lire tes recherches, puis vérifier les robes sur Vinted ----------
  if (reglage.shein && reglage.shein.actif === false) delete radar.shein;
  else {
    const sh = radar.shein || (radar.shein = { produits: {}, pages: {} });
    delete sh.erreur;
    if (!(sh.pause && Date.parse(sh.pause.jusqua) > Date.now())) {
      delete sh.pause;
      try { await lirePagesShein(sh, reglage, radar.tourShein || 0); } catch (e) { sh.erreur = { le: maintenant(), message: e.message }; }
      radar.tourShein = (radar.tourShein || 0) + 1;
    }
    sh.le = maintenant();
    await ecrire({ radar });
    for (const [i, p] of L.candidatsVerif(sh, reglage, maintenant()).entries()) {
      await pause((i ? 4000 : 2000) + Math.random() * 5000);
      const requete = L.motsShein(p.titre);
      const rep = await appelSur(L.urlRecherche(requete, null, adresseVinted));
      if (!rep.ok) {
        if ([401, 403, 429].includes(rep.statut) || !rep.statut) return refus(rep.statut, `la vérification Vinted de « ${requete} »`);
        continue;
      }
      const items = ((rep.data && rep.data.items) || []).map(L.annonceCatalogue).filter(Boolean);
      p.vinted = L.bilanVinted(items, requete, maintenant());
    }
    L.nettoyerShein(sh, maintenant());
    await ecrire({ radar });
  }

  // ---------- 2. Vinted (les pépites, un quart du radar) ----------
  const recherches = L.choisirRecherches(reglage, radar.tour || 0, 3);
  radar.tour = (radar.tour || 0) + 1;
  // Les annonces que tu as écartées dans Resold (« Pas pour moi ») : plus suivies.
  radar.caches = (reglage.caches || []).map(String);
  for (const id of radar.caches) if (radar.suivis && radar.suivis[id]) delete radar.suivis[id];
  // L'adresse de recherche : celle que le site utilise (apprise quand tu
  // fais une recherche sur Vinted dans Chrome), sinon celle par défaut.
  const { decouverte = {} } = await lire('decouverte');
  const adresse = L.rechercheDecouverte(decouverte) || L.RECHERCHE_DEFAUT;
  radar.adresse = adresse;
  radar.passes = radar.passes || {};
  let echecs = 0;
  const recus = []; // [recherche, annonces] : notées après le repère du passage
  for (const [i, rch] of recherches.entries()) {
    if (i) await pause(4000 + Math.random() * 5000);
    const url = L.urlRecherche(rch.texte, rch.prixMax, adresse);
    let rep = await appelSur(url);
    // Autre réponse qu'un refus : un essai avec les seuls en-têtes du site.
    if (!rep.ok && rep.statut && ![401, 403, 429].includes(rep.statut)) { await pause(2000 + Math.random() * 2000); rep = await appelRadar(url, true); }
    if (!rep.ok) {
      if ([401, 403, 429].includes(rep.statut) || !rep.statut) return refus(rep.statut, `la recherche « ${rch.texte} »`);
      radar.passes[rch.id] = L.bilanRecherche(rep.statut, null, maintenant());
      if (++echecs >= 2 && i === 1) break; // la même erreur deux fois de suite : inutile d'insister
      continue;
    }
    const brut = (rep.data && rep.data.items) || [];
    recus.push([rch, brut.map(L.annonceCatalogue).filter(Boolean), Array.isArray(rep.data && rep.data.items) ? null : Object.keys(rep.data || {}).slice(0, 12)]);
  }
  // Le repère du passage (plus grand numéro reçu), puis les dates qu'il permet.
  const t = maintenant();
  L.noterEtalon(radar, recus.flatMap(([, items]) => items), t);
  L.daterSuivis(radar);
  for (const [rch, items, forme] of recus) {
    L.noterRecherche(radar, rch, items, { moi, maintenant: t });
    if (forme) radar.passes[rch.id].forme = forme;
  }
  // Les plus prometteuses : leur fiche, pour suivre la montée des favoris et voir partir les vendues.
  const { radarFiche = null, radarFicheRates = 0 } = await lire(['radarFiche', 'radarFicheRates']);
  let fiche = radarFiche;
  let rates = radarFicheRates;
  if (fiche !== 'aucune') {
    for (const s of L.aRevoir(radar, RADAR_REVUES, maintenant())) {
      await pause(3000 + Math.random() * 4000);
      const essais = fiche === null ? [0, 1] : [fiche];
      let lue = false;
      let absente = false;
      for (const k of essais) {
        const rep = await appelSur(FICHES[k](s.id));
        if (rep.ok && rep.data) {
          const a = L.annonceCatalogue(rep.data.item || rep.data);
          if (a) { L.releve(s, a, maintenant()); fiche = k; rates = 0; lue = true; break; }
        }
        if (!rep.ok && [401, 403, 429].includes(rep.statut)) { await ecrire({ radarFiche: fiche, radarFicheRates: rates }); return refus(rep.statut, 'une fiche'); }
        if (!rep.ok && (rep.statut === 404 || rep.statut === 410)) absente = true;
      }
      if (!lue && absente && fiche !== null) L.disparue(s, maintenant()); // adresse sûre : l'annonce n'existe plus
      if (!lue && fiche === null && ++rates >= 3) { fiche = 'aucune'; break; } // aucune adresse de fiche ne marche
    }
    await ecrire({ radarFiche: fiche, radarFicheRates: rates });
  }
  radar.le = maintenant();
  radar.fiches = fiche === 'aucune' ? 'indisponibles' : fiche === null ? 'à vérifier' : 'ok';
  L.nettoyerRadar(radar, radar.le);
  await ecrire({ radar });
  await deposerRadar(radar, reglage);
  await suivant();
}

async function deposerRadar(radar, reglage) {
  const { radarFiche } = await lire('radarFiche');
  const contenu = { format: 'resold-radar', version: 1, extension: VERSION, le: radar.le || null, etalons: (radar.etalons || []).length, datation: L.dateParNumero('1', radar.etalons) !== null ? 'ok' : 'en cours', pause: radar.pause || null, erreur: radar.erreur || null, adresse: radar.adresse || null, fiches: radarFiche === 'aucune' ? 'indisponibles' : radarFiche === null || radarFiche === undefined ? 'à vérifier' : 'ok', recherches: [...(reglage.recherches || []), ...(reglage.reservoir || [])], passes: radar.passes || {}, suivis: Object.values(radar.suivis || {}),
    shein: radar.shein ? { le: radar.shein.le || null, pause: radar.shein.pause || null, erreur: radar.shein.erreur || null, pages: radar.shein.pages || {}, produits: Object.values(radar.shein.produits || {}) } : null };
  // GitHub en pause : on le redépose à la première synchro après la reprise.
  await ecrire({ radarADeposer: !(await deposer(FICHIER_RADAR, contenu)) });
}

// Au démarrage : si le radar est actif mais sans alarme (Chrome relancé), on la remet.
lire('radarReglage').then(async ({ radarReglage }) => {
  if (!radarReglage || !radarReglage.actif) return;
  // Une pause « session » d'une version d'avant (posée pour 24 h) est déjà finie : on repart sans attendre.
  const { radar } = await lire('radar');
  if (await chrome.alarms.get('radar')) return;
  await replanifierRadarPerdu();
});
