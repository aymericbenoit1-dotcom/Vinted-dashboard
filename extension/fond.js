// Le cœur de l'extension (service worker).
// - Synchro : toutes les 5 minutes (et au réveil du PC), tant qu'un onglet
//   Vinted est ouvert : ventes, dressing, porte-monnaie, notifications ; résumé
//   déposé dans le Gist de Resold (fichier vinted-direct.json).
// - Favoris : chaque nouveau favori entre dans une file gardée sur le PC ; un
//   message part toutes les 2 à 3 minutes, du plus ancien au plus récent ;
//   rien n'est sauté (veille, Chrome fermé : la file reprend où elle en était).
// - Télécommande : lit resold-commandes.json (déposé par Resold) et l'exécute.
// Rien ne part ailleurs que vers Vinted (ta session) et api.github.com.

import * as L from './logique.js';

const FICHIER_RESOLD = 'vinted-pro.json';
const FICHIER_DIRECT = 'vinted-direct.json';
const FICHIER_COMMANDES = 'resold-commandes.json';
const FICHIER_VEILLE = 'resold-veille.json';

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
const FAVORIS_DEFAUT = { actif: false, pause: false, modeles: L.MESSAGES_DEFAUT, min: 120, max: 180, ignorerJours: 7 };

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
chrome.runtime.onInstalled.addListener(programmer);
chrome.runtime.onStartup.addListener(programmer);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'synchro' || a.name === 'reprise') enSerie(synchroniser).catch(() => {});
  if (a.name === 'favoris') enSerie(envoyerUnFavori);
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
      const nouveau = { ...FAVORIS_DEFAUT, ...favoris, ...msg.valeurs };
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
  if (!rep.ok) throw new Error(`GitHub a répondu ${rep.status}.`);
  return rep.json();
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
    const favoris = { ...FAVORIS_DEFAUT, ...f0 };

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

    const { echecs = [], envoyes = 0, prochainEnvoi, favoris: f1 = {} } = await lire(['echecs', 'envoyes', 'prochainEnvoi', 'favoris']);
    const titres = Object.fromEntries(annonces.map((a) => [a.id, a.titre]));
    resumeDepose = L.resume({
      ventes, annonces, portefeuille, version: VERSION,
      favoris: {
        actif: !!f1.actif, pause: !!f1.pause, enAttente: file.length, envoyes, echecs: echecs.length, prochainEnvoi: prochainEnvoi || null,
        dernierEchec: echecs.length ? { erreur: echecs[echecs.length - 1].erreur || null, le: echecs[echecs.length - 1].ajoute || null } : null,
        erreurEnCours: file[0] && file[0].erreur ? file[0].erreur : null,
        ajoutesCetteSynchro: etat.favorisAjoutes || 0,
        notifs: etat.apercuNotifs || [],
        prochains: file.slice(0, 10).map((x) => ({ article: titres[x.article] || 'Article', depuis: x.depuis })),
      },
    });
    await ecrire({ annonces: annonces.map((a) => ({ id: a.id, titre: a.titre })), derniereSynchro: etat.le, etat: { ...etat, ok: true, ventes: ventes.length, annonces: annonces.length } });
    const gist = (await lire('gistId')).gistId || await gistResold();
    await github(`/gists/${gist}`, { method: 'PATCH', body: JSON.stringify({ files: { [FICHIER_DIRECT]: { content: JSON.stringify(resumeDepose) } } }) });
    await ecrire({ dernierResume: resumeDepose });
    await signeDeVie('ok');
    chrome.notifications.clear('resold-alerte', () => {});
    if (f1.actif && !f1.pause && file.length) await planifierFavori(5);
    await ecrire({ echecsSuite: 0 });
  } catch (e) {
    const { echecsSuite = 0, dernierResume } = await lire(['echecsSuite', 'dernierResume']);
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
        const gist = (await lire('gistId')).gistId || await gistResold();
        await github(`/gists/${gist}`, { method: 'PATCH', body: JSON.stringify({ files: { [FICHIER_DIRECT]: { content: JSON.stringify({ ...base, etat: e.code === 'session' ? 'reconnecter' : 'erreur', erreur: e.message, erreurLe: etat.le }) } } }) });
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
  const f = g.files && g.files[FICHIER_COMMANDES];
  if (!f) return;
  let commandes = [];
  try { commandes = JSON.parse(f.content || '[]'); } catch { return; }
  const { commandesFaites = [], favoris: f0 = {} } = await lire(['commandesFaites', 'favoris']);
  const faites = new Set(commandesFaites);
  const favoris = { ...FAVORIS_DEFAUT, ...f0 };
  for (const c of commandes) {
    if (!c || !c.id || faites.has(c.id)) continue;
    if (c.action === 'pause-favoris') favoris.pause = true;
    if (c.action === 'reprendre-favoris') favoris.pause = false;
    if (c.action === 'activer-favoris') { favoris.actif = true; favoris.pause = false; }
    if (c.action === 'couper-favoris') favoris.actif = false;
    faites.add(c.id);
  }
  await ecrire({ favoris, commandesFaites: [...faites].slice(-500) });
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
  const favoris = { ...FAVORIS_DEFAUT, ...f0 };
  if (!favoris.actif || favoris.pause || !file.length) return;
  const { prochainEnvoi } = await lire('prochainEnvoi');
  if (prochainEnvoi && Date.parse(prochainEnvoi) > Date.now() + 1000) { chrome.alarms.create('favoris', { when: Date.parse(prochainEnvoi) }); return; }

  const e = file[0];
  const annonce = annonces.find((a) => a.id === String(e.article));
  const suivant = async () => {
    const d = L.delaiSuivant(favoris.min, favoris.max);
    const quand = new Date(Date.now() + d * 1000).toISOString();
    await ecrire({ prochainEnvoi: quand });
    if (file.length) chrome.alarms.create('favoris', { when: Date.parse(quand) });
  };
  try {
    const conv = await vinted('https://api.vinted.fr/messaging/main/inquiries', 'POST', { item_ids: [String(e.article)], receiver_id: String(e.membre) });
    const id = conv && conv.conversation_id;
    if (!id) throw Object.assign(new Error('Conversation non créée.'), { code: 'vinted' });
    await vinted(`https://api.vinted.fr/messaging/main/conversations/${id}/replies`, 'POST', {
      content: L.composerMessage(favoris.modeles, annonce ? annonce.titre : ''),
      is_personal_data_sharing_check_skipped: false,
      photo_temp_uuids: null,
    });
    file.shift();
    traites[e.cle] = { le: new Date().toISOString(), resultat: 'envoye' };
    await ecrire({ file, traites, envoyes: envoyes + 1 });
    await suivant();
  } catch (err) {
    if (err.code === 'onglet' || err.code === 'session') {
      // Pas d'onglet ou session expirée : rien n'est perdu, on réessaie dans 5 minutes.
      chrome.alarms.create('favoris', { when: Date.now() + 5 * 60000 });
      return;
    }
    e.essais = (e.essais || 0) + 1;
    e.erreur = err.message;
    if (e.essais >= 3) { file.shift(); echecs.push(e); }
    await ecrire({ file, echecs });
    await suivant();
  }
}
