// La liste « À faire » : des tâches automatiques, déduites des données (ventes
// Shein à commander, envois, coûts manquants, plan, annonces qui dorment,
// URSSAF), et tes tâches à toi. Module pur, vérifié par les tests.

import { joursEntre, ajouterJoursIso, aBaisser } from './calculs.js';
import { periodes } from './urssaf.js';
import { santeAnnonces, publieesLe } from './programme.js';
import { annonceActive, normaliserTitre } from './vinted.js';

const pl = (x, mot) => `${x} ${mot}${x > 1 ? 's' : ''}`;
/** Un colis passe en urgent quand il reste 3 jours ou moins pour l'envoyer. */
export const URGENT_COLIS_JOURS = 3;
const JOURS_COURTS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
// Statuts où le colis n'est pas encore parti (testés avant les autres :
// « payment_completed » contient « complet » mais attend l'envoi).
const PAS_PARTI = /payment|paid|pending|to_ship|ready|label|bordereau|à envoyer|a envoyer|needs|awaiting_ship|waiting_for_ship/i;
const DEJA_PARTI = /ship|sent|deliver|transit|complet|cancel|refund|return|disput|receiv|collect|pick|envoy|expédi|livr|termin|annul|rembours|récupér|en route|en chemin/i;

/**
 * Le colis reste-t-il à envoyer ? L'extension (0.10 et plus) le dit en
 * relisant la commande ; sinon on lit l'étape du vendeur (« waiting » :
 * la balle est chez l'acheteur, donc déjà envoyé) puis le texte du statut.
 */
export function venteAExpedier(v) {
  if (typeof v.aExpedier === 'boolean') return v.aExpedier;
  if (v.annulee || v.terminee) return false;
  if (v.envoi) return PAS_PARTI.test(v.envoi) || !DEJA_PARTI.test(v.envoi);
  if (/needs?_action|action_required|to_ship|pending_shipment/i.test(v.etape || '')) return true;
  if (v.etape) return false;
  return PAS_PARTI.test(v.statut || '') || !DEJA_PARTI.test(v.statut || '');
}

/** Ajoute n jours ouvrés (lundi à vendredi) à une date ISO. */
export function ajouterJoursOuvres(iso, n) {
  let d = iso;
  let reste = n;
  while (reste > 0) {
    d = ajouterJoursIso(d, 1);
    const jour = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (jour !== 0 && jour !== 6) reste -= 1;
  }
  return d;
}

/**
 * Date limite d'envoi : celle de Vinted si l'extension l'a trouvée, celle que
 * tu as notée après une prolongation, la plus tardive des deux ; sinon une
 * estimation : 5 jours ouvrés après la vente.
 */
export function limiteEnvoi(v, delais = {}) {
  const jour = (v.date || '').slice(0, 10);
  const vinted = v.limite ? String(v.limite).slice(0, 10) : null;
  const notee = delais[v.id] || null;
  const connue = [vinted, notee].filter(Boolean).sort().pop() || null;
  if (connue) return { date: connue, source: notee && notee === connue && notee !== vinted ? 'notee' : 'vinted' };
  return { date: jour ? ajouterJoursOuvres(jour, 5) : null, source: 'estimee' };
}

/**
 * Les tâches automatiques : [{ id, groupe: urgent|jour|semaine|bientot, source, titre, detail, echeance, action, cible }].
 * Elles disparaissent d'elles-mêmes quand la chose est faite.
 */
/** « Je la masque » : plus de relance (republier, offre, baisse) tant qu'elle n'est pas remise en ligne. */
const sansRelance = (a) => !!a.sansRelance && !(a.republieLe && a.republieLe > a.sansRelance);

export function tachesAuto({ articles = [], direct = null, plan = null, reglages = {}, ref }) {
  const t = [];
  // Article Shein vendu : à commander tout de suite.
  for (const a of articles) {
    if (a.statut !== 'vendu' || !a.aCommander) continue;
    t.push({ id: `commander-${a.id}`, groupe: 'urgent', source: 'Vente', titre: `🛒 Commander « ${a.titre} » sur Shein`, detail: `Vendu le ${a.dateVente ? a.dateVente.split('-').reverse().join('/') : '—'}${a.prixAchat > 0 ? ` · coût ${a.prixAchat.toFixed(2).replace('.', ',')} €` : ''}`, echeance: a.dateVente, action: 'commande', cible: a.id });
  }
  // Vente annulée : republier l'annonce le lendemain, et pour un article Shein
  // pas marqué commandé, demander s'il l'était déjà (son coût en dépend).
  for (const a of articles) {
    if (a.statut !== 'en_vente' || !a.annuleeLe) continue;
    if (a.coutAnnule) t.push({ id: `deja-commandee-${a.id}`, groupe: 'urgent', source: 'Vente annulée', titre: `🛒 « ${a.titre} » : déjà commandée sur Shein ?`, detail: `Si oui, son coût (${a.coutAnnule.total.toFixed(2).replace('.', ',')} €) reste compté une fois, et elle ne sera plus à commander quand elle se revendra. Sinon, coche simplement.`, echeance: a.annuleeLe, action: 'deja-commandee', cible: a.id });
    if (a.retourPossible) {
      t.push({ id: `retour-${a.id}`, groupe: 'urgent', source: 'Vente remboursée', titre: `↩️ « ${a.titre} » remboursée : tu la revends ou tu la renvoies à Shein ?`, detail: 'Vinted a remboursé l’acheteur (litige ou retour). Si tu la renvoies à Shein, ouvre la fiche et touche « Retour client, renvoyé à Shein ». Si tu la revends, coche.', echeance: a.annuleeLe, action: 'retour', cible: a.id });
      continue;
    }
    if (!(a.republieLe && a.republieLe >= a.annuleeLe)) {
      const le = a.repostApresAnnulation || ajouterJoursIso(a.annuleeLe, 1);
      t.push({ id: `republier-annulee-${a.id}`, groupe: le > ref ? 'bientot' : 'jour', source: 'Vente annulée', titre: `🔁 Republier « ${a.titre} »`, detail: le > ref ? 'Vente annulée : à republier demain' : 'Vente annulée : republie-la aujourd’hui', echeance: le, action: 'republier', cible: a.id });
    }
  }
  // Ventes Vinted en cours : à expédier (ou à suivre), sauf si déjà terminées.
  if (direct && Array.isArray(direct.ventes)) {
    const delais = (reglages.taches && reglages.taches.delais) || {};
    const fr = (iso) => iso.split('-').reverse().join('/');
    // « mar. 9 déc. » : plus facile à retrouver qu'une date en chiffres.
    const jourCourt = (iso) => {
      const [a, m, j] = iso.split('-').map(Number);
      return `${JOURS_COURTS[new Date(Date.UTC(a, m - 1, j)).getUTCDay()]} ${j} ${MOIS_COURTS[m - 1]}`;
    };
    const parVente = new Map(articles.filter((a) => a.venteVinted).map((a) => [String(a.venteVinted), a]));
    const envois = [];
    for (const v of direct.ventes) {
      const jour = (v.date || '').slice(0, 10);
      if (!jour || !venteAExpedier(v)) continue;
      // Une vente que l'extension suit reste là tant qu'elle n'est pas partie ;
      // sans ce suivi, on s'arrête à 12 jours pour ne pas traîner de vieilles ventes.
      if (joursEntre(jour, ref) > (v.aExpedier === true ? 30 : 12)) continue;
      const lim = limiteEnvoi(v, delais);
      const quoi = lim.source === 'vinted' ? `à envoyer avant le ${jourCourt(lim.date)}` : lim.source === 'notee' ? `délai prolongé au ${jourCourt(lim.date)}` : `à envoyer avant le ${jourCourt(lim.date)} (estimé)`;
      const art = parVente.get(String(v.id));
      const prix = Number.isFinite(v.prix) ? `${String(v.prix).replace('.', ',')} €` : null;
      envois.push({
        // Dans la semaine ; urgent quand il reste 3 jours ou moins avant la limite.
        id: `expedier-${v.id}`, groupe: joursEntre(ref, lim.date) <= URGENT_COLIS_JOURS ? 'urgent' : 'semaine', source: 'Vinted', titre: `📦 Expédier « ${v.titre} »`,
        detail: `Vendu le ${jourCourt(jour)}${prix ? ` · ${prix}` : ''} · ${quoi}`,
        echeance: lim.date, action: 'delai', cible: v.id, limiteSource: lim.source,
        photo: v.photo || (art && art.photoVinted) || null,
        lien: v.conversation ? `https://www.vinted.fr/inbox/${v.conversation}` : null,
        titreSeul: v.titre,
      });
    }
    // Le même article vendu plusieurs fois (repost) : on le signale.
    for (const e of envois) {
      const memes = envois.filter((x) => x.titreSeul === e.titreSeul).length;
      if (memes > 1) e.jumeaux = memes;
    }
    t.push(...envois.sort((a, b) => a.echeance.localeCompare(b.echeance))); // le plus pressé d'abord
  }
  // Coût à compléter (hors Shein à commander, déjà rappelé au-dessus).
  for (const a of articles) {
    if (a.statut !== 'vendu' || a.aCommander || !(a.origineAConfirmer || a.aCompleter || a.coutAVenir)) continue;
    t.push({ id: `cout-${a.id}`, groupe: 'jour', source: 'Chiffres', titre: `🧾 Indiquer le coût de « ${a.titre} »`, detail: 'Pour un bénéfice juste', echeance: null, action: 'origine', cible: a.id });
  }
  // Annonces arrivées de Vinted à trier.
  const aTrier = articles.filter((a) => a.statut === 'en_vente' && a.origineAConfirmer).length;
  if (aTrier) t.push({ id: 'trier', groupe: 'jour', source: 'Vinted', titre: `🏷️ Trier ${pl(aTrier, 'annonce')} : à toi, partagé ou Shein`, detail: 'Arrivées toutes seules depuis Vinted', echeance: null, action: 'trier', cible: null });
  // Plan : annonces à publier aujourd'hui.
  // Même avant d'avoir démarré le plan : 5 par jour par défaut.
  // Les reposts à faire comptent dans les annonces du jour : 1 repost → 4 nouvelles.
  // Ceux prévus aujourd'hui (3 jours après la vente) et ceux en retard se
  // comptent (un repost pas fait hier est à faire aujourd'hui) ; celui de demain
  // compte demain.
  const reposts = repostsAFaire(articles, direct, ref);
  const repostsDuJour = reposts.filter((a) => joursEntre(a.dateVente, ref) >= DELAI_REPOST + 1).length;
  if (plan && plan.annoncesJour > 0) {
    const publiees = publieesLe(articles, ref, direct && direct.annonces);
    const reste = Math.max(0, (plan.annoncesJour || 0) - publiees - repostsDuJour);
    const dontReposts = repostsDuJour ? ` · + ${repostsDuJour > 1 ? `${repostsDuJour} reposts` : '1 repost'} à faire` : '';
    if (reste) t.push({ id: `publier-${ref}`, groupe: 'jour', source: 'Plan', titre: `✍️ Publier ${repostsDuJour ? `${reste} nouvelle${reste > 1 ? 's' : ''} annonce${reste > 1 ? 's' : ''}` : pl(reste, 'annonce')}`, detail: `${publiees} / ${plan.annoncesJour} publiées aujourd’hui${dontReposts}`, echeance: ref, action: null, cible: null });
  }
  // Repost : un article Shein vendu se remet en ligne 2 à 3 jours après la vente
  // (il se rachète). La tâche part toute seule dès qu'une annonce du même titre
  // est en ligne sur Vinted, ou avec « Fait ».
  for (const a of reposts) {
    const j = joursEntre(a.dateVente, ref);
    // Le jour du repost : 3 jours après la vente. La veille, la tâche attend dans « Bientôt ».
    const demain = j < DELAI_REPOST + 1;
    t.push({
      id: `repost-${a.id}`, groupe: demain ? 'bientot' : 'jour', source: 'Repost', titre: `🔁 Remettre en ligne « ${a.titre} »`,
      detail: `Vendue il y a ${j} jours${Number.isFinite(a.prixVente) ? ` à ${String(a.prixVente).replace('.', ',')} €` : ''} · ${demain ? 'à republier demain : elle comptera dans tes annonces de demain' : 'elle compte dans tes annonces du jour'}. Une fois en ligne, relie-la à cette vente dans « Trier »`,
      echeance: ajouterJoursIso(a.dateVente, DELAI_REPOST + 1), action: 'repost', cible: a.id, photo: a.photoVinted || null, sansRepost: true,
    });
  }
  // Annonces qui dorment ou qui ont des favoris : republier, offre aux
  // favoris, −10 % en dernier recours (5 de chaque au plus). Sans les
  // annonces relevées par l'extension, on garde l'ancienne règle (30 jours).
  const annonces = direct && Array.isArray(direct.annonces) && direct.annonces.length ? direct.annonces : null;
  if (annonces) {
    const sante = santeAnnonces(articles, annonces, ref, { coefMin: (plan && plan.coefMin) || undefined }).liste
      .filter((s) => s.remede && !sansRelance(s.article)).sort((x, y) => (y.age || 0) - (x.age || 0));
    const de = (remede) => sante.filter((s) => s.remede === remede).slice(0, 5);
    for (const s of de('republier')) {
      t.push({ id: `republier-${s.article.id}`, groupe: 'jour', source: 'Annonce qui dort', titre: `🔁 Republier « ${s.article.titre} »`, detail: `${s.age} jours sans favori${s.vues !== null ? ` · ${s.vues} vues` : ''}`, echeance: null, action: 'republier', cible: s.article.id, relance: true });
    }
    // Offre : l'extension (0.12.11+) sait qui a mis l'annonce en favori depuis
    // l'activation des messages, et peut leur envoyer l'offre elle-même.
    const fav = (direct && direct.favoris) || {};
    const prixTxt = (v) => String(v).replace('.', ',');
    for (const s of de('offre')) {
      const vid = s.article.annonceVinted ? String(s.article.annonceVinted) : null;
      const base = { id: `offre-${s.article.id}`, groupe: 'jour', source: 'Favoris', titre: `💬 Offre aux ${pl(s.favoris, 'favori')} de « ${s.article.titre} »`, echeance: null, cible: s.article.id, relance: true };
      const propose = `Propose ${prixTxt(s.offre)} € au lieu de ${prixTxt(s.article.prixAffiche)} €`;
      if (!fav.connus || !vid) { t.push({ ...base, detail: propose, action: 'offre' }); continue; }
      const enAttente = (fav.offresEnAttente || {})[vid] || 0;
      const connus = fav.connus[vid] || 0;
      if (enAttente) {
        t.push({ ...base, detail: `${pl(enAttente, 'offre')} à ${prixTxt(s.offre)} € en cours d’envoi par le PC`, action: null });
      } else if (connus) {
        t.push({ ...base, detail: `${propose} · ${connus === s.favoris ? `les ${pl(connus, 'favori')}` : `${connus} sur ${s.favoris} favoris`} connus du PC : il leur envoie le message`, action: 'offre-auto', prix: s.offre, ancien: s.article.prixAffiche, vinted: vid, connus });
      } else {
        t.push({ ...base, detail: `Ses favoris datent d’avant l’extension : impossible de savoir qui les a mis. Plutôt une baisse de prix (−10 %), ou coche.`, action: 'baisser' });
      }
    }
    for (const s of de('baisser')) {
      t.push({ id: `baisser-${s.article.id}`, groupe: 'jour', source: 'Dernier recours', titre: `📉 Baisser « ${s.article.titre} » de 10 %`, detail: 'Déjà republiée, toujours sans favori', echeance: null, action: 'baisser', cible: s.article.id, relance: true });
    }
  } else {
    for (const a of articles.filter((x) => aBaisser(x, ref) && !sansRelance(x)).slice(0, 5)) {
      t.push({ id: `baisser-${a.id}`, groupe: 'jour', source: 'Annonce qui dort', titre: `📉 Baisser « ${a.titre} » de 10 %`, detail: `En ligne depuis ${joursEntre(a.dateMiseEnLigne || a.dateAchat, ref)} jours`, echeance: null, action: 'baisser', cible: a.id, relance: true });
    }
  }
  // URSSAF : période à déclarer.
  for (const p of periodes({ articles }, reglages, ref)) {
    if (p.statut !== 'a_declarer' && p.statut !== 'en_retard') continue;
    const jours = joursEntre(ref, p.echeance);
    t.push({ id: `urssaf-${p.cle}`, groupe: p.statut === 'en_retard' || jours <= 3 ? 'urgent' : 'bientot', source: 'URSSAF', titre: `🧾 Déclarer ${p.libelle}`, detail: `${p.ca.toFixed(2).replace('.', ',')} € de chiffre d’affaires`, echeance: p.echeance, action: 'urssaf', cible: p.cle });
  }
  // Chaque tâche liée à un article montre sa photo et ouvre son annonce Vinted.
  const parId = new Map(articles.map((a) => [a.id, a]));
  const live = new Map(((direct && direct.annonces) || []).map((x) => [String(x.id), x]));
  for (const x of t) {
    const art = x.cible && parId.get(x.cible);
    if (!art) continue;
    const vid = art.annonceVinted ? String(art.annonceVinted) : null;
    if (!x.photo) x.photo = art.photoVinted || (vid && live.get(vid) && live.get(vid).photo) || null;
    if (vid && !x.lienArticle) x.lienArticle = `https://www.vinted.fr/items/${encodeURIComponent(vid)}`;
  }
  return t;
}

/** Prochaine date d'une tâche répétée. */
export function prochaine(echeance, repetition, ref) {
  const base = echeance && echeance >= ref ? echeance : ref;
  if (repetition === 'jour') return ajouterJoursIso(base, 1);
  if (repetition === 'semaine') return ajouterJoursIso(base, 7);
  if (repetition === 'mois') {
    const [a, m, j] = base.split('-').map(Number);
    const d = new Date(Date.UTC(a, m, Math.min(j, 28)));
    return d.toISOString().slice(0, 10);
  }
  return null;
}

/** Tes tâches : à faire (triées par date) et faites aujourd'hui. */
export function tachesPerso(liste = [], ref) {
  const aFaire = liste.filter((x) => !x.fait).sort((a, b) => String(a.echeance || '9999').localeCompare(String(b.echeance || '9999')));
  const faites = liste.filter((x) => x.fait && x.fait.slice(0, 10) === ref);
  return { aFaire, faites };
}

/** Coche une tâche à toi : une tâche répétée revient à sa prochaine date. */
export function cocher(tache, ref, maintenant = new Date().toISOString()) {
  if (tache.repetition) return { ...tache, echeance: prochaine(tache.echeance, tache.repetition, ref), derniereFois: maintenant, fait: null };
  return { ...tache, fait: maintenant };
}

/** Le chiffre de la bulle : urgent (rouge) d'abord. */
export function badge(auto, perso, ref) {
  const urgentes = auto.filter((x) => x.groupe === 'urgent').length + perso.filter((x) => !x.fait && x.echeance && x.echeance <= ref).length;
  const total = auto.length + perso.filter((x) => !x.fait).length;
  return { urgentes, total };
}

/**
 * Les tâches ⚡ faites aujourd'hui : une tâche vue puis disparue de la liste
 * (colis parti, commande passée, annonces publiées, tâche cochée…) passe dans
 * les faites, avec l'heure. Le journal repart à zéro chaque jour.
 * journal : { jour, vues: { id: {titre, detail, photo} }, faites: [...] }.
 */
export function journalFaites(journal, auto, ref, maintenant = new Date().toISOString()) {
  const j = journal && journal.jour === ref ? journal : { jour: ref, vues: {}, faites: [] };
  const presentes = new Set(auto.map((x) => x.id));
  const faites = [...(j.faites || [])].filter((f) => !presentes.has(f.id)); // revenue : plus faite
  const dejaFaites = new Set(faites.map((f) => f.id));
  for (const [id, v] of Object.entries(j.vues || {})) {
    if (!presentes.has(id) && !dejaFaites.has(id)) faites.push({ id, ...v, le: maintenant });
  }
  const vues = {};
  for (const x of auto) vues[x.id] = { titre: x.titre, detail: x.detail || '', photo: x.photo || null };
  return { jour: ref, vues, faites: faites.slice(-60) };
}

// ---------- Repost des articles Shein vendus ----------
/** Jours après la vente avant de remettre l'article en ligne. */
export const DELAI_REPOST = 2;
/** Au-delà, une vente ne propose plus de repost (rien d'ancien qui ressurgit). */
export const FENETRE_REPOST = 7;

/**
 * Les articles Shein vendus à remettre en ligne : vendus il y a 2 à 7 jours,
 * pas encore notés « reposté », et sans annonce du même titre en ligne sur
 * Vinted. Un seul par titre (la vente la plus récente).
 */
export function repostsAFaire(articles, direct, ref, { delai = DELAI_REPOST, titresEnLigne = true, memeNotes = false, fenetre = FENETRE_REPOST } = {}) {
  // Même titre déjà en ligne : reposté sans le dire (si le titre n'a pas changé).
  const enLigne = new Set();
  if (titresEnLigne) {
    for (const x of ((direct && direct.annonces) || []).filter((y) => annonceActive(y))) enLigne.add(normaliserTitre(x.titre));
    for (const a of articles || []) if (a.statut === 'en_vente') enLigne.add(normaliserTitre(a.titre));
  }
  const groupes = new Map();
  for (const a of articles || []) {
    if (a.statut !== 'vendu' || a.origine !== 'achat' || !a.dateVente) continue;
    const t = normaliserTitre(a.titre);
    if (!t || enLigne.has(t)) continue;
    groupes.set(t, [...(groupes.get(t) || []), a]);
  }
  const res = [];
  for (const g of groupes.values()) {
    const derniere = g.reduce((x, y) => (y.dateVente > x.dateVente ? y : x));
    const j = joursEntre(derniere.dateVente, ref);
    if (j < delai || j > fenetre) continue;
    // « Pas de repost » (achat unique) : jamais proposé, pour aucun article de ce titre.
    if (g.some((a) => a.sansRepost)) continue;
    // Déjà noté « reposté » depuis cette vente, sur cet article ou un autre du même titre.
    if (!memeNotes && g.some((a) => a.repostLe && a.repostLe >= derniere.dateVente)) continue;
    res.push(derniere);
  }
  return res;
}

/**
 * Pour relier une nouvelle annonce à la vente qu'elle reposte (titre, photos
 * et description changent) : les ventes Shein des 7 derniers jours pas
 * encore repostées, dès le jour de la vente, les plus proches en prix d'abord.
 */
export function repostsEnAttente(articles, ref, prix = null) {
  // Pour relier une annonce : on garde aussi les ventes déjà notées « repost fait »
  // (c'est justement ce repost qu'on relie), sauf si une annonce y est déjà reliée.
  // Seul un repost encore en vente « occupe » sa vente : s'il s'est vendu puis a été annulé,
  // ou s'il est retiré, la vente d'origine redevient proposable.
  const reliees = new Set((articles || []).filter((a) => a.repostDe && a.statut === 'en_vente' && !a.annuleeLe).map((a) => a.repostDe));
  const liste = repostsAFaire(articles, null, ref, { delai: 0, titresEnLigne: false, memeNotes: true, fenetre: FENETRE_REPOST * 2 })
    .filter((a) => !reliees.has(a.id));
  const ecart = (a) => (Number.isFinite(prix) && Number.isFinite(a.prixVente) ? Math.abs(a.prixVente - prix) : 0);
  return liste.sort((a, b) => ecart(a) - ecart(b) || (b.dateVente || '').localeCompare(a.dateVente || ''));
}
