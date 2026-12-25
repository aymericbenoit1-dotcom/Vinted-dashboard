// Interface du tableau de bord.
import * as C from './calculs.js';
import { lireCSV, devinerCorrespondance, lignesEnArticles, ecrireCSV, CHAMPS_IMPORT } from './csv.js';
import { charger, enregistrer, normaliser, donneesVides, demanderPersistance, nouvelId } from './stockage.js';
import { barresGroupees, barresHorizontales, courbes } from './graphiques.js';
import { donneesExemple, TITRES_EXEMPLE, LIBELLES_EXEMPLE } from './exemple.js';
import { icone } from './icones.js';
import { totalAchat, repartir, statsAchat, syntheseAchats, SOURCES, assurerAchats, grouperAchats } from './achats.js';
import { instantane, horodater, fusionner, versGist, trouverOuCreerGist, lireGist, ecrireGist, ecrireCommandes, ecrireVeille } from './sync.js';
import * as SYNC from './sync.js';
import * as V from './vinted.js';
import { TYPES_NOTIFS, planning } from './notifications.js';
import { SERVEUR_NOTIFS } from './config.js';
import { animerEntree, compterValeurs, feuDArtifice } from './animations.js';
import { ETATS, PHRASE_FIN_DEFAUT, titreAnnonce, descriptionAnnonce, annoncePossible } from './annonce.js';
import * as P from './plan.js';
import * as T from './taches.js';
import * as RAD from './radar.js';
import * as NOTIF from './notifs.js';
import * as SF from './stats-favoris.js';
import * as VB from './vente-boom.js';
import * as PG from './programme.js';
import * as U from './urssaf.js';
import { toutesLesPhotos, enregistrerPhoto, supprimerPhoto, reduirePhoto } from './photos.js';

let donnees = charger();
// D'anciennes versions perdaient l'indicateur « exemple » à la fermeture :
// on reconnaît ces données d'exemple à leurs titres et libellés.
if (!donnees.exemple && donnees.articles.length >= 20
  && donnees.articles.every((a) => TITRES_EXEMPLE.has(a.titre))
  && donnees.depenses.every((d) => LIBELLES_EXEMPLE.has(d.libelle))) {
  donnees.exemple = true;
}
let photo = instantane(donnees); // état au dernier enregistrement, pour dater les changements
const etat = {
  vue: 'tableau',
  periode: 'aujourdhui',
  masque: (() => { try { return localStorage.getItem('vinted-dashboard:masque') === '1'; } catch { return false; } })(),
  perso: (() => { try { return JSON.parse(localStorage.getItem('vinted-dashboard:perso')) || { debut: '', fin: '' }; } catch { return { debut: '', fin: '' }; } })(),
  recherche: '',
  filtreStatut: 'en_vente',
  anneeBilan: null,
  import: null, // { entetes, lignes, correspondance }
};

// ---------- Mise en forme ----------
const fmtEuro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const fmtEuroRond = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const fmtPct = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });
const fmtNb = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const euros = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : etat.masque ? '•••• €' : fmtEuro.format(v));
const eurosRond = (v) => (v === null || !Number.isFinite(v) ? '—' : etat.masque ? '•••' : fmtEuroRond.format(v));
const pct = (v) => (v === null || !Number.isFinite(v) ? '—' : fmtPct.format(v));
const jours = (v) => (v === null || !Number.isFinite(v) ? '—' : `${fmtNb.format(v)} j`);
const dateFr = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');
const NOMS_MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const moisCourt = (mo) => `${NOMS_MOIS[+mo.slice(5, 7) - 1]} ${mo.slice(2, 4)}`;
const moisLong = (mo) => new Date(Date.UTC(+mo.slice(0, 4), +mo.slice(5, 7) - 1, 1)).toLocaleDateString('fr-FR', { month: 'long', timeZone: 'UTC' });

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const ref = () => C.aujourdhui();

// Photos des articles (sur l'appareil) : chargées une fois, puis tenues à jour.
let photos = new Map();
toutesLesPhotos().then((m) => { photos = m; if (m.size) rendre(); });
/** La photo d'un article : la tienne (prise dans Resold), sinon celle de son annonce Vinted. */
const sourcePhoto = (a) => (a && photos.get(a.id)) || (a && /^https:\/\/[a-z0-9.-]*vinted\.(net|com|fr)\//.test(a.photoVinted || '') ? a.photoVinted : null);
const vignette = (a, classe = 'vignette') => { const src = sourcePhoto(a); return src ? `<img class="${classe}" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''; };
const $ = (sel, racine = document) => racine.querySelector(sel);

// ---------- Persistance ----------
function sauver() {
  horodater(photo, donnees, new Date().toISOString());
  if (!donnees.exemple) ecrireLocal(CLE_MODIF, new Date().toISOString());
  photo = instantane(donnees);
  planifierSync();
  planifierNotifs();
  if (!enregistrer(donnees)) {
    alert("Impossible d'enregistrer dans ce navigateur (stockage plein ou bloqué). Exporte une sauvegarde JSON tout de suite.");
  }
  rendre();
}

function telecharger(nom, contenu, type) {
  const blob = new Blob([contenu], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Thèmes ----------
const THEMES = [
  ['rose', 'Rose', '#ff2d78'],
  ['rouge', 'Rouge', '#ff3b3b'],
  ['violet', 'Violet', '#a855f7'],
  ['vert', 'Vert', '#3ccf6e'],
  ['bleu', 'Bleu', '#3b9eff'],
  ['ambre', 'Ambre', '#e8961a'],
];
const CLE_THEME = 'vinted-dashboard:theme';

function themeActuel() {
  const t = document.documentElement.dataset.theme;
  return THEMES.some((x) => x[0] === t) ? t : 'rose';
}

function appliquerTheme(nom) {
  document.documentElement.dataset.theme = nom;
  try { localStorage.setItem(CLE_THEME, nom); } catch { /* préférence non retenue, sans gravité */ }
  document.querySelectorAll('.pastille-theme').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === nom)));
  majCouleurBarre();
}

function rendreThemes() {
  const zone = $('#themes');
  const actuel = themeActuel();
  // Un thème retiré (le thème clair) laisse place au rose, aussi au prochain lancement.
  if (document.documentElement.dataset.theme !== actuel) { try { localStorage.setItem(CLE_THEME, actuel); } catch { /* sans gravité */ } }
  document.documentElement.dataset.theme = actuel;
  zone.innerHTML = THEMES.map(([cle, nom, couleur]) => `<button type="button" class="pastille-theme" data-theme="${cle}" style="--p:${couleur}" title="${nom}" aria-label="Thème ${nom}" aria-pressed="${cle === actuel}"></button>`).join('');
  zone.querySelectorAll('.pastille-theme').forEach((b) => b.addEventListener('click', () => appliquerTheme(b.dataset.theme)));
}

// ---------- Pas de zoom : l'application ne se pince pas comme un site ----------
// Safari iOS ignore parfois user-scalable=no : on bloque aussi ses gestes.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
let dernierToucher = 0;
document.addEventListener('touchend', (e) => {
  const t = Date.now();
  if (t - dernierToucher < 300 && !e.target.closest('input, textarea, select')) e.preventDefault(); // double appui
  dernierToucher = t;
}, { passive: false });

// ---------- Navigation ----------
document.querySelectorAll('.onglets button').forEach((b) => {
  b.addEventListener('click', () => { etat.vue = b.dataset.vue; rendre(); });
});
// Le plan s'ouvre par le bouton en haut à droite (pas d'onglet), et se referme sur l'onglet d'avant.
$('#ouvrir-plan').addEventListener('click', () => {
  if (etat.vue === 'plan') { etat.vue = etat.avantPlan || 'tableau'; rendre(); return; }
  etat.avantPlan = etat.vue;
  etat.vue = 'plan';
  rendre();
  window.scrollTo(0, 0);
});

function rendre() {
  setTimeout(rendreBulle, 0);
  if (etat.vue !== 'tableau') { etat.chiffresPleinEcran = false; etat.beneficePleinEcran = false; }
  if (etat.vue !== 'radar') etat.radarVisite = false; // la prochaine visite recalcule « Nouveau »
  document.body.classList.toggle('sans-defilement', !!(etat.chiffresPleinEcran || etat.beneficePleinEcran));
  document.querySelectorAll('.onglets button').forEach((b) => b.classList.toggle('actif', b.dataset.vue === etat.vue));
  $('#ouvrir-plan').classList.toggle('actif', etat.vue === 'plan');
  document.querySelectorAll('.vue').forEach((v) => { v.hidden = v.id !== `vue-${etat.vue}`; });
  rendreBandeau();
  rendreListes();
  rendreEtatSync();
  verifierObjectif();
  ({ tableau: rendreTableau, plan: rendrePlan, articles: rendreArticles, achats: rendreAchats, bilan: rendreBilan, donnees: rendreDonnees, radar: rendreRadar })[etat.vue]();
  // Animations d'arrivée seulement quand on change d'onglet ou de période,
  // pas à chaque frappe dans une recherche.
  const vue = $(`#vue-${etat.vue}`);
  const cle = `${etat.vue}|${etat.periode}|${etat.filtreStatut}`;
  if (cle !== rendre.derniere) {
    animerEntree(vue);
    compterValeurs(vue);
    rendre.derniere = cle;
  }
}

const CLE_RAPPEL = 'vinted-dashboard:rappel';
const CLE_MODIF = 'vinted-dashboard:derniere-modif';
const lireLocal = (cle) => { try { return localStorage.getItem(cle); } catch { return null; } };
const ecrireLocal = (cle, v) => { try { localStorage.setItem(cle, v); } catch { /* sans gravité */ } };

// ---------- Vinted en direct (extension Chrome sur le PC, via le Gist) ----------
const CLE_DIRECT = 'vinted-dashboard:direct';
const CLE_COMMANDES = 'vinted-dashboard:commandes';
const CLE_IGNOREES = 'vinted-dashboard:ventes-ignorees';
const CLE_ANNONCES_IGNOREES = 'vinted-dashboard:annonces-ignorees';
const CLE_JOURNAL = 'vinted-dashboard:journal-vinted';
/** Note un changement fait tout seul par la synchro Vinted (visible dans Bénéfice › Détail). */
function journaliser(texte, type, extra = {}) {
  const j = lireListe(CLE_JOURNAL);
  j.unshift({ le: new Date().toISOString(), texte, ...(type ? { type } : {}), ...extra });
  ecrireLocal(CLE_JOURNAL, JSON.stringify(j.slice(0, 300)));
  setTimeout(majBadgeNotifs, 0);
}
let direct = (() => { try { return JSON.parse(lireLocal(CLE_DIRECT)) || null; } catch { return null; } })();
const lireListe = (cle) => { try { return JSON.parse(lireLocal(cle)) || []; } catch { return []; } };

/** Les ventes Vinted reliées sans doute possible passent en « Vendu » toutes seules. */
/** Retire les doublons d'une même annonce Vinted, en gardant celui que tu as complété. */
function retirerDoublons() {
  const paires = V.doublonsAnnonces(donnees.articles);
  if (!paires.length) return 0;
  const CHAMPS_VENTE = ['statut', 'prixVente', 'dateVente', 'venteVinted', 'venduA', 'frais'];
  for (const { garde, doublon } of paires) {
    // Une vente reliée au doublon passe sur l'article gardé.
    if (doublon.statut === 'vendu' && garde.statut !== 'vendu') {
      for (const k of CHAMPS_VENTE) if (doublon[k] !== undefined) garde[k] = doublon[k];
      if (garde.coutAVenir) { garde.aCommander = true; concretiserCout(garde); }
    }
    if (!garde.photoVinted && doublon.photoVinted) garde.photoVinted = doublon.photoVinted;
    // Repost reconnu sur le doublon : l'article gardé reprend le lien et le coût prévu s'il n'en a pas.
    if (doublon.repostDe && !garde.repostDe) {
      garde.repostDe = doublon.repostDe;
      if (garde.origineAConfirmer) { garde.origine = 'achat'; garde.prixAchat = null; garde.coutAVenir = true; delete garde.origineAConfirmer; }
      if (!garde.coutPrevu && doublon.coutPrevu) garde.coutPrevu = doublon.coutPrevu;
    }
    journaliser(`Doublon retiré : « ${doublon.titre} » (annonce déjà complétée)`);
  }
  const retires = new Set(paires.map((x) => x.doublon.id));
  donnees.articles = donnees.articles.filter((a) => !retires.has(a.id));
  sauver();
  toast(retires.size > 1 ? `${retires.size} doublons retirés` : 'Un doublon retiré');
  return retires.size;
}

function appliquerVentesVinted() {
  if (!direct || !Array.isArray(direct.ventes) || donnees.exemple) return 0;
  retirerDoublons();
  // Ventes annulées sur Vinted après coup : l'article repart en vente (ou disparaît s'il avait été créé d'office).
  const annulees = new Set(direct.ventes.filter(V.venteAnnulee).map((v) => v.id));
  let defaites = 0;
  for (const a of [...donnees.articles]) {
    if (!a.venteVinted || !annulees.has(a.venteVinted)) continue;
    defaites += 1;
    journaliser(`Vente annulée sur Vinted : « ${a.titre} »${a.venteAuto ? ' (retirée)' : ' (remise en vente)'}`);
    if (a.venteAuto) donnees.articles = donnees.articles.filter((x) => x !== a);
    else {
      const v = direct.ventes.find((x) => x.id === a.venteVinted) || {};
      // Remboursée après envoi (litige, retour) : l'article revient peut-être chez toi, ou part chez Shein.
      if (v.envoi || /rembours|refund|return|retour|litige|disput/i.test(`${v.statut || ''} ${v.etape || ''} ${v.etatTransaction || ''}`)) a.retourPossible = true;
      a.statut = 'en_vente'; a.prixVente = null; a.dateVente = null; delete a.venteVinted; delete a.venduA; a.annuleeLe = ref(); defaireCoutShein(a);
    }
  }
  if (defaites) { sauver(); toast(defaites > 1 ? `${defaites} ventes annulées sur Vinted` : 'Une vente a été annulée sur Vinted'); }
  importerAnnonces();
  // Annonce supprimée sur Vinted (sans vente) : l'article passe en « Retiré », il ne compte plus en vente.
  // Attendu à deux synchros de suite, pour ne rien retirer sur une lecture incomplète.
  // Quand le PC signale une erreur, il redépose sa dernière lecture réussie, qui peut dater :
  // on n'en tire alors ni retrait ni retour en vente (sinon une annonce supprimée revenait puis repartait).
  const lectureFraiche = !['reconnecter', 'erreur'].includes(direct.etat);
  const disparues = lectureFraiche ? V.annoncesSupprimees(donnees.articles, direct.annonces, direct.ventes) : [];
  const vuesAvant = new Set(lireListe('vinted-dashboard:disparues'));
  if (lectureFraiche) ecrireLocal('vinted-dashboard:disparues', JSON.stringify(disparues.map((a) => a.id)));
  let retires = 0;
  for (const a of disparues) {
    if (!vuesAvant.has(a.id)) continue;
    a.statut = 'retire';
    a.retireAuto = ref(); // republiée plus tard (même titre) : l'article revient en vente
    journaliser(`Annonce supprimée ou masquée sur Vinted : « ${a.titre} » passe en retiré`);
    retires += 1;
  }
  // Favoris et vues de chaque annonce, relevés tant qu'elle est en ligne :
  // une fois vendue, l'annonce quitte la liste et l'article garde le dernier relevé.
  const actives0 = new Map(direct.annonces.filter(V.annonceActive).map((x) => [String(x.id), x]));
  let relevesMaj = 0;
  for (const a of donnees.articles) {
    if (a.statut === 'vendu') continue;
    const x = V.annonceDe(a, direct.annonces);
    if (!x || !Number.isFinite(x.favoris)) continue;
    const s = a.statsVinted;
    if (s && s.favoris === x.favoris && s.vues === x.vues) continue;
    a.statsVinted = { favoris: x.favoris, vues: Number.isFinite(x.vues) ? x.vues : null, le: ref() };
    relevesMaj += 1;
  }
  if (relevesMaj) sauver();
  // Titre modifié sur Vinted (annonce corrigée après un masquage, par exemple) : Resold suit.
  let titresMaj = 0;
  for (const a of donnees.articles) {
    if (a.statut === 'vendu' || !a.annonceVinted) continue;
    const x = actives0.get(String(a.annonceVinted));
    if (!x || !x.titre || x.titre === a.titre) continue;
    journaliser(`Titre modifié sur Vinted : « ${a.titre} » → « ${x.titre} »`);
    a.titre = x.titre;
    titresMaj += 1;
  }
  if (titresMaj) sauver();
  // Annonce masquée puis réaffichée : l'article revient en vente.
  const actives = new Map(direct.annonces.filter(V.annonceActive).map((x) => [String(x.id), x]));
  for (const a of donnees.articles) {
    if (!lectureFraiche || a.statut !== 'retire' || !a.retireAuto || !a.annonceVinted || !actives.has(String(a.annonceVinted))) continue;
    a.statut = 'en_vente';
    delete a.retireAuto;
    journaliser(`Annonce de nouveau visible sur Vinted : « ${a.titre} » revient en vente`);
    retires += 1;
  }
  if (retires) { sauver(); toast(retires > 1 ? `${retires} annonces mises à jour d’après Vinted` : 'Une annonce mise à jour d’après Vinted'); }
  let corriges = 0;
  for (const v of direct.ventes) {
    // Une vente par lot a son prix partagé entre ses articles : pas de correction article par article.
    const a = Number.isFinite(v.prix) && !((v.articles || []).length > 1) && donnees.articles.find((x) => x.venteVinted === v.id && x.statut === 'vendu');
    if (a && a.prixVente !== v.prix) { journaliser(`Prix de vente corrigé d’après Vinted : « ${a.titre} » ${euros(a.prixVente)} → ${euros(v.prix)}`); a.prixVente = v.prix; corriges += 1; }
  }
  if (corriges) sauver();
  const deja = new Set(donnees.articles.map((a) => a.venteVinted).filter(Boolean));
  const { reliees, dejaVendues, aRelier } = V.relierVentes(donnees.articles, direct.ventes, { dejaReliees: deja, ignorees: new Set(lireListe(CLE_IGNOREES)), depuis: V.debutResold(donnees.articles) });
  // Chaque vente a sa phrase, gardée pour l'annonce et le centre des notifications.
  const rDuJour = ref();
  const rangAvant = donnees.articles.filter((a) => a.statut === 'vendu' && a.dateVente === rDuJour).length;
  const phrase = VB.phraseVente(reliees.length + aRelier.length, Math.random, etat.dernierePhraseVente, rangAvant + 1);
  etat.dernierePhraseVente = phrase;
  const annonces = [];
  for (const { vente, article } of reliees) {
    relierVente(article, vente, false);
    const v = { titre: article.titre, prix: vente.prix, photo: article.photoVinted || vente.photo || null, benefice: V.aCompleter(article) || article.coutAVenir ? null : C.margeArticle(article) };
    annonces.push(v);
    if (vente.lot) article.venteLot = { n: vente.lot.n, total: vente.lot.total };
    journaliser(`${phrase} « ${article.titre} » vendue ${euros(vente.prix)}${vente.lot ? ` (lot de ${vente.lot.n} à ${euros(vente.lot.total)}, part au prorata du prix)` : ''}`, 'vente', { vente: { ...v, phrase } });
  }
  // Ventes déjà notées à la main : on retient seulement le lien, sans rien changer.
  for (const { vente, article } of dejaVendues) article.venteVinted = vente.id;
  // Toute autre vente : ajoutée d'office comme article vendu, à compléter (coût d'achat).
  for (const vente of aRelier) {
    ajouterVenteVinted(vente);
    const v = { titre: vente.titre || 'Article Vinted', prix: vente.prix, photo: vente.photo || null, benefice: null };
    annonces.push(v);
    journaliser(`${phrase} « ${v.titre} » vendue ${euros(vente.prix)} (coût à compléter)`, 'vente', { vente: { ...v, phrase } });
  }
  const nb = reliees.length + aRelier.length;
  if (nb || dejaVendues.length) sauver();
  if (nb) {
    annoncerVentes(annonces, phrase);
  }
  return nb;
}

/** Ce que la vente change à ta journée et à ton mois, sous l'annonce. */
function contexteVente() {
  const r = ref();
  const jour = C.indicateurs(donnees.articles, donnees.depenses, C.bornesPeriode('aujourdhui', r), r);
  const mois = C.indicateurs(donnees.articles, donnees.depenses, C.bornesPeriode('mois', r), r);
  const o = C.objectifDuMois(donnees.articles, donnees.depenses, C.objectifDe(donnees.reglages, r.slice(0, 7)), r);
  const nomMois = MOIS_NOMS[Number(r.slice(5, 7)) - 1];
  return `
    <div><span>Aujourd’hui</span><strong>${euros(jour.ca)}</strong><small>${jour.nbVentes} vente${jour.nbVentes > 1 ? 's' : ''}</small></div>
    <div><span>${esc(nomMois.charAt(0).toUpperCase() + nomMois.slice(1))}</span><strong>${euros(mois.ca)}</strong><small>${euros(mois.beneficeNet)} de bénéfice</small></div>
    ${o ? `<div class="vb-objectif"><span>Objectif ${esc(o.libelle.toLowerCase())}</span><strong>${Math.min(999, Math.round(o.ratio * 100))} %</strong><i style="--p:${Math.min(1, o.ratio).toFixed(3)}"></i></div>` : ''}`;
}
function annoncerVentes(ventes, phrase, le = new Date().toISOString()) {
  const r = ref();
  // Rejouée depuis le centre des notifications un autre jour : sans les chiffres du jour.
  const duJourMeme = PG.jourLocal(le) === r;
  const duJour = donnees.articles.filter((a) => a.statut === 'vendu' && a.dateVente === r).length;
  const rang = duJourMeme && duJour ? (duJour === 1 ? '1re vente de la journée' : `${duJour}e vente aujourd’hui`) : '';
  const d = new Date(le);
  const quand = `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  VB.afficherVentes(ventes, { euros, phrase, rang, quand, contexte: duJourMeme ? contexteVente() : '' });
}

function ajouterVenteVinted(vente) {
  const jour = (vente.date || new Date().toISOString()).slice(0, 10);
  donnees.articles.push({
    id: nouvelId(), titre: vente.titre || 'Article Vinted', origine: 'perso', prixAchat: 0, prixAffiche: vente.prix,
    dateMiseEnLigne: jour, statut: 'vendu', prixVente: vente.prix, dateVente: jour,
    venteVinted: vente.id, annonceVinted: (vente.articles || [])[0] || undefined, venteAuto: true, origineAConfirmer: true, photoVinted: vente.photo || undefined,
    venduA: new Date().toISOString(), creeA: new Date().toISOString(),
  });
}

/** Tes annonces Vinted entrent dans Resold dès leur mise en ligne (origine à confirmer). */
function importerAnnonces() {
  if (!direct || !Array.isArray(direct.annonces) || !direct.annonces.length) return 0;
  const { liees, nouvelles, prix } = V.comparerAnnonces(donnees.articles, direct.annonces, { ignorees: new Set(lireListe(CLE_ANNONCES_IGNOREES)) });
  for (const { annonce, article } of liees) article.annonceVinted = annonce.id;
  for (const { article, prix: p } of prix) { journaliser(`Prix d’annonce suivi depuis Vinted : « ${article.titre} » ${euros(article.prixAffiche)} → ${euros(p)}`); article.prixAffiche = p; }
  // La photo de l'annonce Vinted, pour chaque article relié (mise à jour si elle change).
  const parId = new Map(direct.annonces.map((x) => [String(x.id), x]));
  let photosMaj = 0;
  for (const a of donnees.articles) {
    const x = a.annonceVinted && parId.get(String(a.annonceVinted));
    // Même image, adresse signée différente : on n'y touche pas (sinon l'article
    // passerait pour modifié à chaque synchro et écraserait ce que l'autre appareil a complété).
    const sansSignature = (u) => String(u || '').split('?')[0];
    if (x && x.photo && sansSignature(a.photoVinted) !== sansSignature(x.photo)) { a.photoVinted = x.photo; photosMaj += 1; }
  }
  // La vraie date de mise en ligne (extension 0.12+), sauf après une republication.
  let datesMaj = 0;
  for (const a of donnees.articles) {
    const x = a.statut === 'en_vente' && a.annonceVinted && parId.get(String(a.annonceVinted));
    const jour = x && x.publie && PG.jourLocal(x.publie);
    // Seulement vers le passé : quand Vinted ne donne pas la date de création, la date lue
    // est celle de la première photo, qui change si tu remplaces les photos (annonce
    // modifiée ou démasquée) ; elle ne doit pas compter l'annonce comme publiée ce jour-là.
    if (jour && !a.republieLe && !(a.annoncesPrecedentes || []).length && (!a.dateMiseEnLigne || jour < a.dateMiseEnLigne)) { a.dateMiseEnLigne = jour; datesMaj += 1; }
  }
  // Une annonce importée depuis Vinted était déjà en ligne à son import : sa date ne peut
  // pas être plus récente (répare les dates avancées par une modification de photos).
  for (const a of donnees.articles) {
    if (!a.annonceAuto || !a.creeA || a.republieLe || (a.annoncesPrecedentes || []).length) continue;
    const importe = PG.jourLocal(a.creeA);
    if (importe && a.dateMiseEnLigne && a.dateMiseEnLigne > importe) { a.dateMiseEnLigne = importe; datesMaj += 1; }
  }
  const creees = [];
  for (const x of nouvelles) {
    // Une annonce remise en ligne : on garde l'article, on change son annonce.
    const ancien = PG.republication(x, donnees.articles, direct.annonces, ref());
    if (ancien) {
      ancien.annoncesPrecedentes = [...(ancien.annoncesPrecedentes || []), String(ancien.annonceVinted)];
      ancien.annonceVinted = x.id;
      ancien.republieLe = ref();
      ancien.statut = 'en_vente';
      delete ancien.retireAuto;
      if (x.photo) ancien.photoVinted = x.photo;
      if (Number.isFinite(x.prix)) ancien.prixAffiche = x.prix;
      journaliser(`Annonce republiée : « ${ancien.titre} »`);
      datesMaj += 1;
      continue;
    }
    // Le repost d'un article Shein déjà vendu : même origine, même coût prévu, rien à trier.
    const tNouv = V.titreRacine(x.titre);
    const modele = tNouv ? donnees.articles.filter((a) => a.statut === 'vendu' && a.origine === 'achat' && V.titreRacine(a.titre) === tNouv)
      .sort((a, b) => (b.dateVente || '').localeCompare(a.dateVente || ''))[0] : null;
    if (!modele) creees.push(x);
    journaliser(modele ? `Repost reconnu : « ${x.titre} » (${euros(x.prix)})` : `Annonce Vinted ajoutée : « ${x.titre} » (${euros(x.prix)})`);
    const nouvel = {
      id: nouvelId(), titre: x.titre || 'Annonce Vinted', marque: x.marque || '', taille: x.taille || '', categorie: '',
      origine: 'perso', prixAchat: 0, prixAffiche: x.prix, dateMiseEnLigne: (x.publie && PG.jourLocal(x.publie)) || ref(), statut: 'en_vente', prixVente: null, dateVente: null,
      annonceVinted: x.id, annonceAuto: true, origineAConfirmer: true, photoVinted: x.photo || undefined, creeA: new Date().toISOString(),
    };
    if (modele) relierRepost(nouvel, modele);
    donnees.articles.push(nouvel);
  }
  // Une annonce encore à trier dont le titre est celui d'une vente Shein (au pluriel près) : c'est son repost.
  const dejaReliees = new Set(donnees.articles.filter((a) => a.repostDe).map((a) => a.repostDe));
  for (const a of donnees.articles) {
    if (a.statut !== 'en_vente' || !a.origineAConfirmer || a.repostDe || a.pasRepost) continue;
    const t = V.titreRacine(a.titre);
    const modele = t && donnees.articles.filter((m) => m.statut === 'vendu' && m.origine === 'achat' && !dejaReliees.has(m.id) && V.titreRacine(m.titre) === t)
      .sort((x, y) => (y.dateVente || '').localeCompare(x.dateVente || ''))[0];
    if (!modele) continue;
    relierRepost(a, modele);
    dejaReliees.add(modele.id);
    journaliser(`Repost reconnu : « ${a.titre} »`);
    datesMaj += 1;
  }
  if (liees.length || prix.length || nouvelles.length || photosMaj || datesMaj) sauver();
  if (creees.length) toast(creees.length > 1 ? `${creees.length} annonces Vinted ajoutées : dis d’où elles viennent` : `Nouvelle annonce : « ${creees[0].titre} »`);
  return creees.length;
}

function relierVente(article, vente, enregistrer = true) {
  article.statut = 'vendu';
  if (Number.isFinite(vente.prix)) article.prixVente = vente.prix;
  article.dateVente = (vente.date || new Date().toISOString()).slice(0, 10);
  article.venteVinted = vente.id;
  article.venduA = new Date().toISOString();
  if (!article.photoVinted && vente.photo) article.photoVinted = vente.photo;
  if (article.coutAVenir) article.aCommander = true; // Shein : à commander maintenant
  concretiserCout(article);
  if (enregistrer) sauver();
}

/**
 * Vente annulée d'un article Shein pas encore commandé : l'achat créé à la
 * vente disparaît et le coût redevient « prévu » (sinon le bénéfice compterait
 * une dépense jamais faite). Déjà commandé : l'achat reste, la robe arrivera
 * et l'article est de nouveau en vente, avec son vrai coût.
 */
function defaireCoutShein(article) {
  if (!article.aCommander) return false;
  delete article.aCommander;
  const achat = donnees.achats.find((x) => x.id === article.achatId);
  if (!achat || achat.notes !== 'Coût prévu à la mise en vente' || donnees.articles.some((x) => x !== article && x.achatId === achat.id)) return false;
  donnees.achats = donnees.achats.filter((x) => x !== achat);
  article.coutAnnule = { achat, total: totalAchat(achat) }; // remis si elle était déjà commandée
  delete article.achatId;
  article.prixAchat = null;
  article.dateAchat = null;
  article.coutAVenir = true;
  journaliser(`Vente annulée : « ${article.titre} » n’était pas marquée commandée sur Shein, son coût redevient prévu (dis-le dans les tâches si elle l’était)`);
  return true;
}

/** Article Shein vendu : son coût prévu (prix + port) devient un vrai achat, daté du jour de la vente. */
function concretiserCout(article) {
  const c = article.coutPrevu;
  if (!article.coutAVenir || !c || !(c.prix > 0)) return false;
  const achat = { id: nouvelId(), date: article.dateVente || ref(), source: 'Shein', vendeur: '', notes: 'Coût prévu à la mise en vente', montantArticles: c.prix, fraisPort: c.port || 0, fraisProtection: c.protection || 0 };
  donnees.achats.push(achat);
  article.origine = 'achat';
  article.achatId = achat.id;
  article.prixAchat = totalAchat(achat);
  article.dateAchat = achat.date;
  delete article.coutAVenir;
  return true;
}

async function envoyerCommande(action, libelle, extra = {}) {
  const config = configSync();
  if (!config.jeton || !config.gistId) { toast('Active d’abord la synchro'); return false; }
  const commandes = [...lireListe(CLE_COMMANDES), { ...extra, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, action, le: new Date().toISOString() }].slice(-20);
  ecrireLocal(CLE_COMMANDES, JSON.stringify(commandes));
  try {
    await ecrireCommandes(config.jeton, config.gistId, commandes);
    toast(`${libelle} : envoyé au PC (exécuté à sa prochaine synchro)`);
    return true;
  } catch (e) { toast(e.message || 'Envoi impossible'); return false; }
}

function carteVinted(r) {
  if (!direct) return '';
  const ageMin = direct.maj ? Math.round((Date.now() - Date.parse(direct.maj)) / 60000) : null;
  const pm = direct.portefeuille || {};
  const fav = direct.favoris || {};
  const ventes = (direct.ventes || []).filter((v) => !V.venteAnnulee(v));
  // Même règle que la liste « À faire » : seulement les colis pas encore partis.
  const aEnvoyer = T.tachesAuto({ articles: [], direct: { ventes }, reglages: donnees.reglages, ref: ref() }).filter((x) => x.id.startsWith('expedier-'));
  const deja = new Set(donnees.articles.map((a) => a.venteVinted).filter(Boolean));
  const aCompleter = donnees.articles.filter((a) => V.aCompleter(a) && a.statut !== 'retire')
    .sort((x, y) => (x.statut === 'vendu' ? 0 : 1) - (y.statut === 'vendu' ? 0 : 1) || (y.dateVente || y.dateMiseEnLigne || '').localeCompare(x.dateVente || x.dateMiseEnLigne || ''));
  const nbVendusACompleter = aCompleter.filter((a) => a.statut === 'vendu').length;
  const alerte = direct.etat === 'reconnecter' ? 'Reconnecte-toi à Vinted dans Chrome, sur ton PC.'
    : direct.etat === 'erreur' ? `Le PC n’arrive plus à synchroniser${direct.erreurLe ? ` (depuis ${new Date(direct.erreurLe).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })})` : ''} : ${direct.erreur || 'erreur inconnue'} Il réessaie tout seul.`
    : ageMin !== null && ageMin > 45 ? `Pas de nouvelles du PC depuis ${ageMin < 120 ? `${ageMin} min` : `${Math.round(ageMin / 60)} h`} (éteint, en veille ou Chrome fermé).` : '';
  return `<div class="carte carte-vinted">
    <div class="carte-tete"><h2>Vinted en direct</h2><span class="vd-droite">${boutonOffres(direct.favoris || {})}<span class="note">${ageMin === null ? '' : ageMin < 1 ? 'à l’instant' : `il y a ${ageMin < 120 ? `${ageMin} min` : `${Math.round(ageMin / 60)} h`}`}</span></span></div>
    ${alerte ? `<p class="alerte-vinted">${alerte}</p>` : ''}
    <div class="vinted-chiffres">
      <div><span class="libelle">Disponible</span><strong>${euros(pm.disponible)}</strong></div>
      <div><span class="libelle">En attente</span><strong>${euros(pm.enAttente)}</strong></div>
      <div><span class="libelle">À envoyer</span><strong>${aEnvoyer.length}</strong></div>
    </div>
    <div class="vinted-favoris">
      ${(() => {
        // Favoris : un statut, trois chiffres, une ligne de contexte.
        const echecs = fav.echecs - (fav.dernierEchec && /\b(404|410)\b/.test(fav.dernierEchec.erreur || '') && !fav.introuvables ? 1 : 0);
        const statut = !fav.actif ? ['coupe', 'Coupés'] : fav.pause ? ['pause', 'En pause'] : fav.blocage ? ['arrete', 'Arrêtés'] : ['actif', 'Actifs'];
        const offresFile = Object.values(fav.offresEnAttente || {}).reduce((t, n) => t + n, 0);
        const msgAttente = Math.max(0, (fav.enAttente || 0) - offresFile);
        const enRoute = fav.actif && !fav.pause && !fav.blocage && fav.enAttente;
        const prochain = enRoute && fav.prochainEnvoi ? (Date.parse(fav.prochainEnvoi) <= Date.now() ? 'en cours' : new Date(fav.prochainEnvoi).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })) : '—';
        const d = SF.debutMessages(fav.historique, ref());
        const contexte = [d ? `depuis le ${dateFr(d.le).slice(0, 5)} · ${d.jours} jour${d.jours > 1 ? 's' : ''}` : '', d && d.jours > 0 && fav.envoyes ? `≈ ${Math.round(fav.envoyes / d.jours)} par jour` : '', echecs > 0 ? `${echecs} échec${echecs > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
        // Les 7 derniers jours de messages, en mini-barres ; la file qui se vide, en jauge.
        const jours7 = Array.from({ length: 7 }, (_, k) => C.ajouterJoursIso(ref(), k - 6));
        const parJour = jours7.map((j) => ((fav.historique || {})[j] || {}).m || 0);
        const max = Math.max(1, ...parJour);
        const barres = parJour.map((v, k) => `<i style="--h:${Math.max(6, Math.round((v / max) * 100))}%" class="${k === 6 ? 'auj' : ''}" title="${dateFr(jours7[k]).slice(0, 5)} : ${v}"></i>`).join('');
        // Fin de file estimée : un message toutes les 4 min 30 en moyenne, de 9 h à minuit.
        const minutes = msgAttente * 4.5;
        const fin = enRoute ? new Date(Math.max(Date.now(), Date.parse(fav.prochainEnvoi || '') || Date.now()) + minutes * 60000) : null;
        const finTxt = !fin || !msgAttente ? '' : fin.getDate() !== new Date().getDate() || fin.getHours() < 9 ? 'vide demain dans la matinée' : `vide vers ${fin.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
        const jauge = Math.min(100, Math.round((msgAttente / Math.max(msgAttente, 60)) * 100));
        return `<div class="fav-flux fav-${statut[0]}">
        <div class="ff-ligne ff-etat"><span class="ff-point" aria-hidden="true"></span><strong>Messages favoris</strong><span class="ff-val">${statut[1]}${prochain !== '—' ? ` · ${prochain === 'en cours' ? 'envoi en cours' : `prochain ${prochain}`}` : ''}</span></div>
        <div class="ff-ligne"><span class="ff-lib">En attente</span><span class="ff-jauge" aria-hidden="true"><i style="width:${jauge}%"></i></span><span class="ff-val"><b>${msgAttente}</b>${finTxt ? `<small>${finTxt}</small>` : ''}</span></div>
        <div class="ff-ligne"><span class="ff-lib">Envoyés</span><span class="ff-barres" aria-label="Messages des 7 derniers jours">${barres}</span><span class="ff-val"><b>${fmtNb.format(fav.envoyes || 0)}</b><small>${parJour[6]} aujourd’hui</small></span></div>
      </div>
      ${contexte ? `<p class="fav-contexte">${contexte}</p>` : ''}`;
      })()}
      ${(() => {
        const b = NOTIF.blocageFavoris(fav, heureCourte);
        if (!b) return '';
        return `<div class="fav-blocage" role="alert"><strong>⛔ ${esc(b.titre)}</strong><p>${esc(b.pourquoi)}</p><p><b>À faire :</b> ${esc(b.afaire)}</p><p class="note">${esc(b.reprise)}</p>${b.essais.length ? `<details><summary>Ce que le PC a essayé</summary><ul>${b.essais.map((x) => `<li><code>${esc(x)}</code></li>`).join('')}</ul></details>` : ''}</div>`;
      })()}
      ${(() => {
        // 404 / 410 : l'annonce a été retirée ou vendue, ou le compte supprimé. Rien à réparer.
        const introuvable = (t) => /\b(404|410)\b/.test(t || '');
        const err = fav.erreurEnCours || (fav.dernierEchec && fav.dernierEchec.erreur) || '';
        const n = (fav.introuvables || 0) + (fav.dernierEchec && introuvable(fav.dernierEchec.erreur) && !fav.introuvables ? 1 : 0);
        const doux = n ? `<span class="radar-diag">${n} message${n > 1 ? 's' : ''} abandonné${n > 1 ? 's' : ''} : annonce retirée ou vendue, compte supprimé, ou prix changé depuis une offre. Rien à faire.</span>` : '';
        const nc = fav.enContact || 0;
        const contact = nc ? `<span class="radar-diag">${nc} favori${nc > 1 ? 's' : ''} sans message automatique : vous vous parliez déjà.</span>` : '';
        if (!err || introuvable(err) || (fav.blocage && /Boîte de réception/.test(err))) return doux + contact;
        return `<span class="alerte-vinted">Dernière erreur d’envoi : ${esc(err)}</span>${doux}${contact}`;
      })()}
      ${Array.isArray(fav.notifs) ? `<details class="diag-favoris"><summary>Ce que le PC voit des notifications</summary>
        <p class="note">${fav.notifs.filter((x) => x.favori).length} favori(s) reconnu(s) parmi les ${fav.notifs.length} dernières notifications${fav.ajoutesCetteSynchro ? ` · ${fav.ajoutesCetteSynchro} ajouté(s) à la file à la dernière synchro` : ''}.</p>
        <ul>${fav.notifs.map((x) => `<li>${x.favori ? '❤' : '·'} type ${esc(String(x.type))} · <code>${esc(x.lien || '(sans lien)')}</code>${x.le ? ` · ${new Date(x.le).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}</li>`).join('')}</ul></details>` : ''}
      <span class="vinted-actions">
        <button type="button" class="principal petit" data-stats-favoris>📊 Statistiques</button>
        <button type="button" class="secondaire petit" data-plus-vus>👁 Les plus vus</button>
        ${fav.actif ? `<button type="button" class="secondaire petit" data-commande="${fav.pause ? 'reprendre-favoris' : 'pause-favoris'}">${fav.pause ? 'Reprendre' : 'Pause'}</button>` : '<button type="button" class="secondaire petit" data-commande="activer-favoris">Activer</button>'}
      </span>
    </div>
    ${aCompleter.length ? `<div class="vinted-relier"><span class="libelle">À compléter (${aCompleter.length})${nbVendusACompleter ? ` · dont ${nbVendusACompleter} vendu${nbVendusACompleter > 1 ? 's' : ''}` : ''}</span>
      <p class="note">Arrivés tout seuls depuis Vinted : dis d’où vient chaque article (à toi, partagé, ou Shein). Pour un article Shein vendu, indique ce qu’il t’a coûté. Tant que ce n’est pas fait, le bénéfice est provisoire.</p>
      ${aCompleter.slice(0, 8).map((a) => `<button type="button" class="ligne-completer" data-origine-article="${esc(a.id)}">${vignette(a, 'vignette petite')}<span class="ligne-completer-texte"><strong>${esc(a.titre)}</strong><small>${a.statut === 'vendu' ? `Vendu ${euros(a.prixVente)} · ${dateFr(a.dateVente)}` : `En vente ${euros(a.prixAffiche)}`}${a.coutAVenir ? ' · Shein : indique ce qu’il t’a coûté' : ''}</small></span><span class="fort">Compléter ›</span></button>`).join('')}
      ${aCompleter.length > 8 ? `<p class="note">… et ${aCompleter.length - 8} autres (Articles, badge « à compléter »).</p>` : ''}
      ${aCompleter.filter((a) => a.origineAConfirmer).length > 1 ? `<div class="actions-relier"><span class="note">Pour tous ceux à trier (${aCompleter.filter((a) => a.origineAConfirmer).length}) :</span><button type="button" class="secondaire petit" data-tous="shein">Tous Shein</button><button type="button" class="secondaire petit" data-tous="moi">Tous à moi</button></div><p class="note">Tu corriges ensuite ceux qui font exception (Partagé…).</p>` : ''}
    </div>` : ''}
  </div>`;
}

function brancherVinted(vue) {
  vue.querySelectorAll('[data-commande]').forEach((b) => b.addEventListener('click', () => envoyerCommande(b.dataset.commande, b.textContent.trim())));
  vue.querySelectorAll('[data-origine-article]').forEach((b) => b.addEventListener('click', () => ouvrirOrigine(donnees.articles.find((a) => a.id === b.dataset.origineArticle))));
  vue.querySelectorAll('[data-tous]').forEach((b) => b.addEventListener('click', () => {
    const shein = b.dataset.tous === 'shein';
    const liste = donnees.articles.filter((a) => a.origineAConfirmer);
    if (!confirm(`Marquer ${liste.length} articles comme « ${shein ? 'Shein' : 'à moi'} » ? Tu pourras changer chacun ensuite.`)) return;
    for (const a of liste) {
      delete a.partGardee; delete a.origineAConfirmer; delete a.aCompleter;
      if (shein) { a.origine = 'achat'; a.prixAchat = null; a.dateAchat = null; a.coutAVenir = true; delete a.achatId; } else { a.origine = 'perso'; a.prixAchat = 0; }
    }
    assurerAchats(donnees, nouvelId);
    sauver();
    toast(shein ? 'Noté : leur coût Shein sera demandé à la vente' : 'C’est noté');
  }));
}

// ---------- Radar : ce qui part vite sur Vinted ----------
const CLE_RADAR = 'vinted-dashboard:radar';
let radarDonnees = (() => { try { return JSON.parse(lireLocal(CLE_RADAR)) || null; } catch { return null; } })();
etat.ongletRadar = etat.ongletRadar || 'chauds';
function reglageRadar() {
  if (!donnees.reglages.radar) donnees.reglages.radar = { actif: false, recherches: RAD.RECHERCHES_DEPART.map((texte, i) => ({ id: `r${i + 1}`, texte, prixMax: null })), maj: null };
  const r = donnees.reglages.radar;
  r.reservoir = r.reservoir || [];
  r.exclus = r.exclus || [];
  r.caches = r.caches || [];
  r.choix = r.choix || [];
  return r;
}
/** Toutes les recherches que le PC peut faire : les tiennes et celles en rotation. */
const toutesRecherches = (r) => [...r.recherches, ...r.reservoir];
/** Le réservoir suit tes ventes : recalculé à l'ouverture du radar, envoyé au PC s'il a changé. */
function majReservoir() {
  const r = reglageRadar();
  const nouveau = RAD.reservoir(donnees.articles, r.recherches, r.exclus);
  if (JSON.stringify(nouveau) !== JSON.stringify(r.reservoir)) changerRadar((x) => { x.reservoir = nouveau; });
}
const CLE_RADAR_VU = 'vinted-dashboard:radar-vu';
function changerRadar(modif) {
  const r = reglageRadar();
  modif(r);
  r.maj = new Date().toISOString();
  sauver();
  const c = configSync();
  if (c.jeton && c.gistId) SYNC.ecrireRadarReglages(c.jeton, c.gistId, r).catch(() => toast('Réglage envoyé au PC à la prochaine synchro'));
}
const dureeH = (h) => (h < 1 ? 'moins d’1 h' : h < 48 ? `${h} h` : `${Math.round(h / 24)} j`);
function carteRadarAnnonce(s, rechs, parti) {
  const r = rechs.find((x) => x.id === s.r);
  const nouveau = etat.radarVuAvant && s.vu1 && s.vu1 > etat.radarVuAvant;
  const choisi = reglageRadar().choix.some((c) => c.id === s.id);
  return `<article class="radar-annonce${parti ? ' partie' : ''}${nouveau ? ' nouvelle' : ''}">
    ${s.photo ? `<img src="${esc(s.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="radar-sans-photo"></div>'}
    <div class="radar-infos">
      <strong class="radar-titre">${esc(s.titre)}</strong>
      <span class="radar-prix">${s.prix !== null && s.prix !== undefined ? fmtEuro.format(s.prix) : '—'}${s.marque ? ` · ${esc(s.marque)}` : ''}${s.taille ? ` · ${esc(s.taille)}` : ''}</span>
      ${nouveau ? '<span class="radar-nouveau">Nouveau</span>' : ''}
      <span class="radar-chiffres">${s.ageH !== null ? `<b>${s.favoris} ❤</b> en ${s.estime ? '≈ ' : ''}${dureeH(s.ageH)}` : `<b>+${s.gagnes ? s.gagnes.favoris : 0} ❤</b> en ${dureeH(s.gagnes ? s.gagnes.heures : 0)} de suivi`} · <b>${String(s.parJour).replace('.', ',')}</b> ❤/jour</span>
      ${s.ageH === null ? `<span class="radar-date">${s.favoris} ❤ en tout · date de mise en ligne inconnue</span>` : ''}
      ${parti ? `<span class="radar-fin">${s.fin.quoi === 'vendue' ? '✓ Vendue' : 'Disparue (vendue ou retirée)'} ${depuis(s.fin.le)}</span>` : s.montee && s.montee.favoris > 0 ? `<span class="radar-montee">↗ +${s.montee.favoris} ❤ en ${s.montee.heures} h</span>` : ''}
      ${r ? `<span class="radar-tag">${esc(r.texte)}</span>` : ''}
      <span class="radar-actions"><a class="bouton principal petit" href="${esc(RAD.lienVinted(s))}" target="_blank" rel="noopener">Voir sur Vinted</a>
        ${choisi ? '<span class="radar-choisi">✓ À publier</span>' : `<button type="button" class="secondaire petit" data-radar-choix="${esc(s.id)}">Je la publie</button>`}
        <button type="button" class="lien-discret" data-radar-cacher="${esc(s.id)}">Pas pour moi</button></span>
    </div>
  </article>`;
}
/** Une annonce retenue (« Je la publie ») : ta liste de courses Shein. */
function carteRadarChoix(c) {
  if (c.source === 'shein') return `<article class="radar-annonce">
    ${c.photo ? `<img src="${esc(c.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="radar-sans-photo"></div>'}
    <div class="radar-infos">
      <strong class="radar-titre">${esc(c.titre)}</strong>
      <span class="radar-prix">Shein ${Number.isFinite(c.prix) ? fmtEuro.format(c.prix) : '—'}${Number.isFinite(c.revente) ? ` · se vend ≈ ${fmtEuro.format(c.revente)} sur Vinted` : ''} · retenue ${depuis(c.le)}</span>
      <span class="note">À vérifier sur Shein : taille S, prix, entrepôt UE.</span>
      <span class="radar-actions"><a class="bouton secondaire petit" href="${esc(c.url)}" target="_blank" rel="noopener" data-safari>Voir sur Shein</a>
        <button type="button" class="principal petit" data-radar-fait="${esc(c.id)}">Publiée ✓</button></span>
    </div>
  </article>`;
  return `<article class="radar-annonce">
    ${c.photo ? `<img src="${esc(c.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="radar-sans-photo"></div>'}
    <div class="radar-infos">
      <strong class="radar-titre">${esc(c.titre)}</strong>
      <span class="radar-prix">${Number.isFinite(c.prix) ? fmtEuro.format(c.prix) : '—'} sur Vinted · retenue ${depuis(c.le)}</span>
      ${c.favoris ? `<span class="radar-chiffres"><b>${c.favoris} ❤</b>${c.parJour ? ` · <b>${String(c.parJour).replace('.', ',')}</b> ❤/jour` : ''} quand tu l’as retenue</span>` : ''}
      <span class="radar-actions"><a class="bouton secondaire petit" href="${esc(RAD.lienVinted(c))}" target="_blank" rel="noopener">Voir sur Vinted</a>
        <button type="button" class="principal petit" data-radar-fait="${esc(c.id)}">Publiée ✓</button></span>
    </div>
  </article>`;
}
// ---------- Radar Shein : les robes à acheter, vérifiées sur Vinted ----------
etat.filtreShein = etat.filtreShein || 'bons';
const VERDICTS = { bon: ['Bonne affaire', 'bon'], moyen: ['Correct', 'moyen'], faible: ['Marge trop faible', 'faible'], peu: ['Trop peu d’annonces sur Vinted pour juger', 'peu'], 'a-verifier': ['Prix Vinted pas encore vérifié', 'attente'] };
function carteShein(p, regles) {
  const choisi = reglageRadar().choix.some((c) => c.id === `shein-${p.id}`);
  const v = p.vinted;
  const [libelle, classe] = VERDICTS[p.verdict];
  const nouveau = etat.radarVuAvant && p.vu1 && p.vu1 > etat.radarVuAvant;
  return `<article class="radar-annonce shein-carte">
    ${p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="radar-sans-photo"></div>'}
    <div class="radar-infos">
      <strong class="radar-titre">${esc(p.titre || 'Robe Shein')}</strong>
      <span class="shein-verdict ${classe}">${libelle}${p.ratio !== null ? ` · ×${String(p.ratio).replace('.', ',')}` : ''}</span>
      ${nouveau ? '<span class="radar-nouveau">Nouveau</span>' : ''}
      <span class="shein-ligne"><span>Shein</span><b>${fmtEuro.format(p.prix)}</b><small>+ ${fmtEuro.format(regles.port)} port = ${fmtEuro.format(p.cout)}${p.prixBarre ? ` · au lieu de ${fmtEuro.format(p.prixBarre)}` : ''}</small></span>
      ${p.revente !== null ? `<span class="shein-ligne"><span>Vinted</span><b>≈ ${fmtEuro.format(p.revente)}</b><small>prix médian de ${v.n} annonce${v.n > 1 ? 's' : ''}${Number.isFinite(v.bas) && Number.isFinite(v.haut) && v.bas !== v.haut ? ` (la plupart entre ${fmtEuro.format(v.bas)} et ${fmtEuro.format(v.haut)})` : ''}</small></span>
      <span class="shein-ligne"><span>Marge</span><b class="${p.marge >= 0 ? 'positif' : 'negatif'}">≈ ${p.marge >= 0 ? '+' : ''}${fmtEuro.format(p.marge)}</b><small>${v.favTop ? `demande : ${String(v.favTop).replace('.', ',')} ❤ en moyenne sur les 10 plus aimées` : 'peu de favoris sur ces annonces'}</small></span>` : v ? `<span class="note">Recherche Vinted « ${esc(v.requete)} » : ${v.n} annonce${v.n > 1 ? 's' : ''}, pas assez pour juger.</span>` : '<span class="note">Le PC vérifiera son prix sur Vinted à un prochain passage.</span>'}
      <span class="radar-date">${Number.isFinite(p.note) ? `★ ${String(p.note).replace('.', ',')}${p.avis ? ` (${esc(p.avis)} avis)` : ''}` : 'Note non lue'} · ${p.ue ? 'Entrepôt UE' : 'Entrepôt UE à vérifier'}${p.vendus ? ` · ${esc(p.vendus)} vendus` : ''}</span>
      ${v && v.requete ? `<span class="radar-tag">Vinted : « ${esc(v.requete)} »</span>` : ''}
      <span class="radar-actions"><a class="bouton principal petit" href="${esc(p.lien || RAD.lienShein(p.titre))}" target="_blank" rel="noopener" data-safari>Voir sur Shein</a>
        ${choisi ? '<span class="radar-choisi">✓ À publier</span>' : `<button type="button" class="secondaire petit" data-shein-choix="${esc(p.id)}">Je la prends</button>`}
        ${v && v.requete ? `<a class="lien-discret" href="https://www.vinted.fr/catalog?search_text=${encodeURIComponent(v.requete)}" target="_blank" rel="noopener">Voir sur Vinted</a>` : ''}
        <button type="button" class="lien-discret" data-shein-cacher="${esc(p.id)}">Pas pour moi</button></span>
    </div>
  </article>`;
}
function rendreRadarShein() {
  const reglage = reglageRadar();
  const rs = reglageShein();
  if (!etat.radarVisite) {
    etat.radarVisite = true;
    etat.radarVuAvant = lireLocal(CLE_RADAR_VU) || null;
    ecrireLocal(CLE_RADAR_VU, new Date().toISOString());
  }
  const d = radarDonnees;
  const sh = d && d.shein;
  const a = RAD.analyserShein(sh, rs, rs.caches);
  const r = a.regles;
  const ext = direct && direct.extension;
  const extensionOk = ext && ext.split('.').map(Number).reduce((x, y, i) => x + y / 1000 ** i, 0) >= 0.014;
  const recherches = (rs.recherches && rs.recherches.length ? rs.recherches : RAD.SHEIN_RECHERCHES_DEFAUT.map((texte) => ({ texte })))
    .map((x) => (typeof x === 'string' ? { texte: x } : x));
  const pages = sh && sh.pages ? sh.pages : {};
  const etatTexte = !reglage.actif ? 'Arrêté' : sh && sh.pause && Date.parse(sh.pause.jusqua) > Date.now() ? 'En pause par prudence' : !sh ? 'En attente du premier passage du PC' : `Dernier passage ${depuis(sh.le)}`;
  const filtres = [['bons', `✅ Bonnes affaires (${a.bons.length})`], ['moyens', `Correctes (${a.moyens.length})`], ['attente', `⏳ À vérifier (${a.aVerifier.length})`], ['choix', `🛍️ À publier (${reglage.choix.length})`]];
  const liste = etat.filtreShein === 'bons' ? a.bons : etat.filtreShein === 'moyens' ? a.moyens : etat.filtreShein === 'attente' ? a.aVerifier : null;
  const corps = etat.filtreShein === 'choix'
    ? (reglage.choix.length ? `<p class="note">Avant de publier : sur Shein, choisis la taille S et vérifie le prix et l’entrepôt UE.</p><div class="radar-liste">${reglage.choix.map(carteRadarChoix).join('')}</div>` : '<p class="vide">Rien pour l’instant. Appuie sur « Je la prends » sur une robe pour la garder ici.</p>')
    : liste.length ? `<div class="radar-liste">${liste.slice(0, 60).map((p) => carteShein(p, r)).join('')}</div>`
      : `<p class="vide">${!reglage.actif ? 'Active le radar pour que ton PC regarde Shein.' : !sh ? 'Le PC lit Shein au prochain passage (toutes les 4 h environ, de 9 h à minuit).' : etat.filtreShein === 'bons' ? `Aucune robe n’atteint encore ×${String(r.ratio).replace('.', ',')} : le PC en vérifie 8 par passage sur Vinted.` : 'Rien ici pour l’instant.'}</p>`;
  $('#vue-radar').innerHTML = `${bascRadar()}
    <div class="carte radar-tete">
      <div class="carte-tete"><h2>Radar Shein</h2><span class="note">${esc(etatTexte)}</span></div>
      <p class="radar-explique">Toutes les 4 h environ (de 9 h à minuit), ton PC lit 3 de tes recherches Shein, comme quelqu’un qui regarde. Puis il cherche chaque robe sur Vinted pour voir à quel prix elle s’y vend, et la juge sur tes règles.</p>
      ${!extensionOk && reglage.actif ? `<p class="alerte-vinted">Il faut l’extension 0.14 sur le PC (tu as ${esc(ext || 'une version plus ancienne')}).</p>` : ''}
      ${sh && sh.pause && Date.parse(sh.pause.jusqua) > Date.now() ? `<p class="alerte-vinted">⛔ ${esc(sh.pause.raison)} Reprise vers ${new Date(sh.pause.jusqua).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}.</p>` : ''}
      ${sh && sh.erreur ? `<p class="alerte-vinted">Lecture de Shein ratée ${depuis(sh.erreur.le)} : ${esc(sh.erreur.message)} Nouvel essai au prochain passage.</p>` : ''}
      ${(() => { const ps = Object.values(pages); const vides = ps.filter((p) => p.echec || p.lus === 0); return ps.length && vides.length === ps.length ? `<p class="alerte-vinted">Le PC n’arrive pas à lire les produits sur Shein (${esc(vides[0].echec || '0 produit trouvé')}). Envoie-moi une capture de cet écran.</p>` : ''; })()}
      ${d && d.pause && Date.parse(d.pause.jusqua) > Date.now() ? `<p class="alerte-vinted">${esc(d.pause.raison)} Shein continue d’être lu.</p>` : ''}
      ${(() => {
        // Ce que le PC dit de son radar à chaque synchro (extension 0.14.6+).
        const re = direct && direct.radarEtat;
        if (!re || !reglage.actif) return '';
        const h = (iso) => new Date(iso).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
        const morceaux = [re.actif ? (re.prochain ? `prochain passage ${h(re.prochain)}` : 'aucun passage prévu, il se reprogramme') : 'radar pas encore reçu par le PC', re.sheinLe ? `Shein lu ${depuis(re.sheinLe)}` : 'Shein jamais lu', re.aDeposer ? 'résultats en attente d’envoi (GitHub)' : ''].filter(Boolean);
        return `<p class="note radar-diag">PC : ${esc(morceaux.join(' · '))}.</p>${re.erreur ? `<p class="alerte-vinted">Dernier passage raté ${depuis(re.erreur.le)} : ${esc(re.erreur.message)}</p>` : ''}`;
      })()}
      ${d && d.erreur && !(direct && direct.radarEtat) ? `<p class="alerte-vinted">Dernier passage raté ${depuis(d.erreur.le)} : ${esc(d.erreur.message)}</p>` : ''}
      <div class="radar-boutons"><button type="button" class="${reglage.actif ? 'secondaire' : 'principal'}" id="radar-bascule">${reglage.actif ? 'Arrêter le radar' : 'Activer le radar'}</button></div>
      <details class="shein-regles"><summary>Tes règles : ${fmtEuro.format(r.prixMin)} à ${fmtEuro.format(r.prixMax)} · port ${fmtEuro.format(r.port)} · ×${String(r.ratio).replace('.', ',')} · note ${String(r.noteMin).replace('.', ',')}+</summary>
        <form id="form-regles-shein" class="shein-regles-form">
          <label>Prix d’achat min<input name="prixMin" type="number" inputmode="decimal" step="0.5" min="0" value="${r.prixMin}"></label>
          <label>Prix d’achat max<input name="prixMax" type="number" inputmode="decimal" step="0.5" min="0" value="${r.prixMax}"></label>
          <label>Port (point relais)<input name="port" type="number" inputmode="decimal" step="0.1" min="0" value="${r.port}"></label>
          <label>Coefficient visé<input name="ratio" type="number" inputmode="decimal" step="0.1" min="1" value="${r.ratio}"></label>
          <label>Note minimale<input name="noteMin" type="number" inputmode="decimal" step="0.1" min="0" max="5" value="${r.noteMin}"></label>
          <button type="submit" class="principal petit">Enregistrer</button>
        </form>
        <h3 class="radar-sous-titre">Tes recherches Shein (3 par passage, à tour de rôle)</h3>
        <div class="shein-recherches">${recherches.map((x, i) => { const pg = pages[(x.url || x.texte || '').toLowerCase()] || pages[x.url || x.texte]; return `<div class="shein-recherche"><div><strong>${esc(x.texte || x.url)}</strong>${x.ue ? ' <small class="radar-auto">entrepôt UE</small>' : ''}<small>${pg ? (pg.echec ? `Échec ${depuis(pg.le)} : ${esc(pg.echec)}` : `${pg.lus} produits lus ${depuis(pg.le)}`) : 'Pas encore lue'}</small></div><button type="button" class="icone-seule" data-shein-retirer="${i}" aria-label="Retirer">${icone('poubelle')}</button></div>`; }).join('')}</div>
        <form id="form-recherche-shein" class="radar-ajout"><input name="texte" placeholder="Mots (robe satin) ou adresse Shein copiée" required maxlength="400" autocomplete="off"><label class="shein-ue"><input type="checkbox" name="ue"> filtre « Entrepôt UE » coché sur cette page</label><button type="submit" class="principal petit">Ajouter</button></form>
        <p class="note">Le plus sûr pour l’entrepôt UE : sur Shein, fais ta recherche, coche le filtre d’entrepôt UE, copie l’adresse de la page et colle-la ici en cochant la case.</p>
      </details>
      <p class="note">Prudence : un onglet Shein en arrière-plan, 3 pages par passage, 25 s à 1 min entre deux, défilement lent, jamais de clic ni de panier. Au moindre captcha, le radar Shein s’arrête 48 h et te prévient. Les prix Vinted sont estimés par mots-clés : une indication, pas une certitude.</p>
    </div>
    <div class="pilules radar-onglets">${filtres.map(([k, t]) => `<button type="button" class="pilule${etat.filtreShein === k ? ' active' : ''}" data-filtre-shein="${k}">${t}</button>`).join('')}</div>
    ${corps}`;
  const vue = $('#vue-radar');
  brancherBascRadar();
  $('#radar-bascule').addEventListener('click', () => {
    const activer = !reglage.actif;
    changerRadar((x) => { x.actif = activer; });
    toast(activer ? 'Radar activé : le PC fait son premier passage dans quelques minutes' : 'Radar arrêté');
    rendreRadar();
  });
  vue.querySelectorAll('[data-filtre-shein]').forEach((b) => b.addEventListener('click', () => { etat.filtreShein = b.dataset.filtreShein; rendreRadarShein(); }));
  vue.querySelectorAll('[data-shein-cacher]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.sheinCacher;
    changerRadar(() => { const x = reglageShein(); x.caches = [...x.caches.filter((c) => c !== id), id].slice(-500); });
    b.closest('.radar-annonce').remove();
  }));
  vue.querySelectorAll('[data-shein-choix]').forEach((b) => b.addEventListener('click', () => {
    const p = a.liste.find((x) => x.id === b.dataset.sheinChoix);
    if (!p) return;
    const id = `shein-${p.id}`;
    changerRadar((x) => { x.choix = [{ id, source: 'shein', titre: p.titre, prix: p.prix, revente: p.revente, photo: p.photo, url: p.lien || RAD.lienShein(p.titre), le: new Date().toISOString() }, ...x.choix.filter((c) => c.id !== id)].slice(0, 50); });
    toast('Ajoutée à « À publier »');
    rendreRadarShein();
  }));
  vue.querySelectorAll('[data-radar-fait]').forEach((b) => b.addEventListener('click', () => {
    changerRadar((x) => { x.choix = x.choix.filter((c) => c.id !== b.dataset.radarFait); });
    toast('Retirée de ta liste');
    rendreRadarShein();
  }));
  const fr = $('#form-regles-shein');
  fr.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = (n) => { const v = Number(String(fr[n].value).replace(',', '.')); return Number.isFinite(v) ? v : undefined; };
    changerRadar(() => { const x = reglageShein(); for (const k of ['prixMin', 'prixMax', 'port', 'ratio', 'noteMin']) { const v = val(k); if (v !== undefined) x[k] = v; } });
    toast('Règles enregistrées et envoyées au PC');
    rendreRadarShein();
  });
  vue.querySelectorAll('[data-shein-retirer]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.sheinRetirer);
    changerRadar(() => { const x = reglageShein(); x.recherches = recherches.filter((_, k) => k !== i); });
    rendreRadarShein();
    const det = $('#vue-radar .shein-regles'); if (det) det.open = true;
  }));
  const fa = $('#form-recherche-shein');
  fa.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = fa.texte.value.trim();
    if (/^https?:/i.test(t) && !/^https:\/\/([a-z]+\.)?shein\.com\//i.test(t)) { toast('Colle une adresse de shein.com'); return; }
    const entree = /^https?:/i.test(t) ? { url: t, texte: decodeURIComponent((t.match(/pdsearch\/([^/?]+)/) || [])[1] || '') || 'Page Shein', ue: fa.ue.checked } : { texte: t.replace(/\s+/g, ' '), ue: fa.ue.checked };
    changerRadar(() => { const x = reglageShein(); x.recherches = [...recherches, entree].slice(-20); });
    toast('Recherche ajoutée');
    rendreRadarShein();
    const det = $('#vue-radar .shein-regles'); if (det) det.open = true;
  });
}

/** Ce que la dernière recherche a donné (extension 0.12.1 et plus). */
function etatRecherche(p) {
  if (!p) return 'Pas encore cherchée';
  if (p.echec) return `Échec ${depuis(p.le)} : Vinted a répondu ${p.statut || 'sans code'}`;
  if (p.resultats === 0) return `Vinted n’a renvoyé aucune annonce ${depuis(p.le)}`;
  if (p.recentes === undefined) return 'Aucune annonce de moins de 3 jours au dernier passage';
  const couvre = Number.isFinite(p.couvreH) ? ` · la page couvre ${p.couvreH < 1 ? 'moins d’1 h' : p.couvreH < 48 ? `${Math.round(p.couvreH)} h` : `${Math.round(p.couvreH / 24)} j`} d’annonces` : '';
  return `${p.resultats} annonces reçues ${depuis(p.le)}, ${p.recentes} de moins de 3 jours${p.sansDate ? ` · ${p.sansDate} sans date` : ''}${couvre}`;
}
/** Radar : Shein (le gros) ou Vinted (les pépites). */
function bascRadar() {
  const src = etat.radarSource || 'shein';
  return `<div class="radar-source" role="tablist">${[['shein', '🛍️ Robes Shein'], ['vinted', '🔎 Pépites Vinted']].map(([k, t]) => `<button type="button" role="tab" aria-selected="${src === k}" class="${src === k ? 'actif' : ''}" data-radar-source="${k}">${t}</button>`).join('')}</div>`;
}
function brancherBascRadar() {
  $('#vue-radar').querySelectorAll('[data-radar-source]').forEach((b) => b.addEventListener('click', () => { etat.radarSource = b.dataset.radarSource; rendreRadar(); window.scrollTo(0, 0); }));
}
function reglageShein() {
  const r = reglageRadar();
  r.shein = r.shein || {};
  r.shein.caches = r.shein.caches || [];
  return r.shein;
}
function rendreRadar() {
  if ((etat.radarSource || 'shein') === 'shein') { rendreRadarShein(); return; }
  majReservoir();
  const reglage = reglageRadar();
  // « Nouveau » : apparu depuis ta visite précédente du radar.
  if (!etat.radarVisite) {
    etat.radarVisite = true;
    etat.radarVuAvant = lireLocal(CLE_RADAR_VU) || null;
    ecrireLocal(CLE_RADAR_VU, new Date().toISOString());
  }
  const d = radarDonnees;
  const rechs = toutesRecherches(reglage);
  const a = RAD.analyser(d ? { ...d, recherches: rechs } : { recherches: rechs }, new Date().toISOString(), { caches: reglage.caches });
  const nouveaux = a.chauds.filter((s) => etat.radarVuAvant && s.vu1 > etat.radarVuAvant).length;
  const ext = direct && direct.extension;
  const extensionOk = ext && ext.split('.').map(Number).reduce((x, y, i) => x + y / 1000 ** i, 0) >= 0.013;
  const etatTexte = !reglage.actif ? 'Arrêté'
    : d && d.pause && Date.parse(d.pause.jusqua) > Date.now() ? 'En pause par prudence'
      : !d ? 'En attente du premier passage du PC' : `Dernier passage ${depuis(d.le)}`;
  const onglets = [['chauds', `🔥 En demande (${a.chauds.length}${nouveaux ? ` · ${nouveaux} nouv.` : ''})`], ['partis', `⚡ Partis vite (${a.partis.length})`], ['choix', `🛍️ À publier (${reglage.choix.length})`], ['recherches', `🔎 Recherches (${reglage.recherches.length + reglage.reservoir.length})`]];
  let corps = '';
  if (etat.ongletRadar === 'chauds') {
    // Les nouveautés d'abord, puis le reste, chacun par favoris par jour.
    const tries = [...a.chauds].sort((x, y) => (etat.radarVuAvant ? (y.vu1 > etat.radarVuAvant) - (x.vu1 > etat.radarVuAvant) : 0) || y.parJour - x.parJour);
    corps = a.chauds.length ? `<div class="radar-liste">${tries.map((s) => carteRadarAnnonce(s, rechs, false)).join('')}</div>`
      : `<p class="vide">${reglage.actif ? 'Rien encore : le PC remplit la liste à chaque passage (toutes les 4 h environ, de 9 h à minuit).' : 'Active le radar pour que ton PC surveille tes recherches.'}</p>`;
  } else if (etat.ongletRadar === 'partis') {
    corps = a.partis.length ? `<div class="radar-liste">${a.partis.map((s) => carteRadarAnnonce(s, rechs, true)).join('')}</div>`
      : `<p class="vide">Aucune annonce partie vite pour l’instant. ${d && d.fiches === 'indisponibles' ? 'Le PC n’arrive pas à relire les fiches : il ne voit donc pas les annonces partir.' : 'Il faut quelques passages pour en voir partir.'}</p>`;
  } else if (etat.ongletRadar === 'choix') {
    corps = reglage.choix.length ? `<p class="note">Ta liste de courses Shein : trouve la pareille, publie-la, puis appuie sur « Publiée ✓ ».</p><div class="radar-liste">${reglage.choix.map(carteRadarChoix).join('')}</div>`
      : '<p class="vide">Rien pour l’instant. Dans « En demande », appuie sur « Je la publie » pour garder une annonce ici le temps de la trouver sur Shein.</p>';
  } else {
    const cherchees = a.recherches.filter((r) => !r.auto || r.suivies || r.passe);
    const aVenir = reglage.reservoir.filter((r) => !cherchees.some((c) => c.id === r.id));
    corps = `<p class="note">Chaque passage fait tes recherches, puis complète jusqu’à 10 avec celles en rotation (tirées de tes ventes et de la mode femme qui part bien). Classement : la demande des 3 derniers jours.</p>
      <div class="radar-recherches">${cherchees.map((r, i) => `<div class="radar-recherche">
        <span class="radar-rang">${i + 1}</span>
        <div><strong>${esc(r.texte)}</strong>${r.auto ? ' <small class="radar-auto">rotation</small>' : ''}${r.prixMax ? ` <small>· jusqu’à ${fmtEuro.format(r.prixMax)}</small>` : ''}
          <small>${r.suivies ? `${String(r.demande).replace('.', ',')} ❤/jour en moyenne (top 10) · ${r.partis} partie${r.partis > 1 ? 's' : ''} vite · prix médian ${r.prixMedian !== null ? fmtEuro.format(r.prixMedian) : '—'} · ${r.suivies} suivie${r.suivies > 1 ? 's' : ''}${r.sansDate ? ` dont ${r.sansDate} sans date` : ''}` : etatRecherche(r.passe)}</small>
          ${r.suivies && r.passe ? `<small class="radar-diag">Dernière recherche : ${esc(etatRecherche(r.passe))}</small>` : ''}</div>
        ${r.auto ? `<button type="button" class="icone-seule" data-exclure-recherche="${esc(r.texte)}" aria-label="Ne plus chercher" title="Ne plus chercher">${icone('poubelle')}</button>` : `<button type="button" class="icone-seule" data-retirer-recherche="${esc(r.id)}" aria-label="Retirer">${icone('poubelle')}</button>`}
      </div>`).join('')}</div>
      ${aVenir.length ? `<h3 class="radar-sous-titre">En rotation aux prochains passages</h3><div class="radar-rotation">${aVenir.map((r) => `<span class="radar-puce">${esc(r.texte)}<button type="button" data-exclure-recherche="${esc(r.texte)}" aria-label="Ne plus chercher ${esc(r.texte)}">×</button></span>`).join('')}</div>` : ''}
      ${reglage.recherches.length < 10 ? `<form class="radar-ajout" id="form-recherche"><input name="texte" placeholder="Ajouter une recherche (ex. robe pull)" required maxlength="60" autocomplete="off"><input name="prixMax" type="number" inputmode="decimal" min="1" step="1" placeholder="Prix max"><button type="submit" class="principal petit">Ajouter</button></form>` : '<p class="note">10 recherches au plus : c’est ce qui garde le radar discret.</p>'}`;
  }
  $('#vue-radar').innerHTML = `${bascRadar()}
    <div class="carte radar-tete">
      <div class="carte-tete"><h2>Pépites Vinted</h2><span class="note">${esc(etatTexte)}</span></div>
      <p class="radar-explique">Toutes les 4 h environ (de 9 h à minuit), ton PC regarde les annonces les plus récentes de 10 recherches, qui tournent d’un passage à l’autre. Il date chaque annonce par son numéro et garde celles de moins de 3 jours qui prennent des favoris vite. Retiens celles qui te plaisent, trouve la pareille sur Shein.</p>
      ${d && d.datation === 'en cours' ? '<p class="note">Datation des annonces en cours : il faut deux passages pour qu’elle démarre.</p>' : ''}
      ${!extensionOk && reglage.actif ? `<p class="alerte-vinted">Il faut l’extension 0.13 sur le PC (tu as ${esc(ext || 'une version plus ancienne')}).</p>` : ''}
      ${d && d.pause && Date.parse(d.pause.jusqua) > Date.now() ? `<p class="alerte-vinted">${esc(d.pause.raison)} Reprise vers ${new Date(d.pause.jusqua).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}.</p>` : ''}
      ${d && d.erreur ? `<p class="alerte-vinted">Dernier passage raté ${depuis(d.erreur.le)} : ${esc(d.erreur.message)} Le PC réessaie dans 30 min.</p>` : ''}
      ${(() => { const ps = d && d.passes ? Object.values(d.passes) : []; return ps.length && ps.every((p) => p.echec) ? `<p class="alerte-vinted">Les recherches échouent (Vinted répond ${esc(String(ps[0].statut))}). Sur le PC, fais une recherche sur vinted.fr dans Chrome (par exemple « robe ») : l’extension apprendra l’adresse que le site utilise, et le radar la reprendra au passage suivant.</p>` : ''; })()}
      ${d && d.fiches === 'indisponibles' ? '<p class="note">Le PC ne sait pas relire une fiche d’annonce : les favoris sont relevés à chaque recherche, mais « partis vite » reste vide.</p>' : ''}
      <div class="radar-boutons"><button type="button" class="${reglage.actif ? 'secondaire' : 'principal'}" id="radar-bascule">${reglage.actif ? 'Arrêter le radar' : 'Activer le radar'}</button></div>
      <p class="note">Vinted interdit les recherches automatiques : le radar reste discret (10 recherches par passage, 1re page, une toutes les quelques secondes, 15 fiches relues au plus) et s’arrête 24 h au moindre refus.</p>
    </div>
    <div class="pilules radar-onglets">${onglets.map(([k, t]) => `<button type="button" class="pilule${etat.ongletRadar === k ? ' active' : ''}" data-onglet-radar="${k}">${t}</button>`).join('')}</div>
    ${corps}`;
  const vue = $('#vue-radar');
  brancherBascRadar();
  $('#radar-bascule').addEventListener('click', () => {
    const activer = !reglage.actif;
    changerRadar((r) => { r.actif = activer; });
    toast(activer ? 'Radar activé : le PC fait son premier passage dans quelques minutes' : 'Radar arrêté');
  });
  vue.querySelectorAll('[data-onglet-radar]').forEach((b) => b.addEventListener('click', () => { etat.ongletRadar = b.dataset.ongletRadar; rendreRadar(); }));
  vue.querySelectorAll('[data-retirer-recherche]').forEach((b) => b.addEventListener('click', () => {
    changerRadar((r) => { r.recherches = r.recherches.filter((x) => x.id !== b.dataset.retirerRecherche); });
    rendreRadar();
  }));
  vue.querySelectorAll('[data-exclure-recherche]').forEach((b) => b.addEventListener('click', () => {
    const texte = b.dataset.exclureRecherche;
    changerRadar((r) => { r.exclus = [...r.exclus, texte]; r.reservoir = RAD.reservoir(donnees.articles, r.recherches, r.exclus); });
    toast(`« ${texte} » ne sera plus cherchée`);
    rendreRadar();
  }));
  vue.querySelectorAll('[data-radar-cacher]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.radarCacher;
    changerRadar((r) => { r.caches = [...r.caches.filter((x) => x !== id), id].slice(-500); });
    b.closest('.radar-annonce').remove();
  }));
  vue.querySelectorAll('[data-radar-choix]').forEach((b) => b.addEventListener('click', () => {
    const s = a.chauds.concat(a.partis).find((x) => x.id === b.dataset.radarChoix);
    if (!s) return;
    changerRadar((r) => { r.choix = [{ id: s.id, titre: s.titre, prix: s.prix, photo: s.photo, url: s.url, favoris: s.favoris, parJour: s.parJour, le: new Date().toISOString() }, ...r.choix.filter((c) => c.id !== s.id)].slice(0, 50); });
    toast('Ajoutée à « À publier »');
    rendreRadar();
  }));
  vue.querySelectorAll('[data-radar-fait]').forEach((b) => b.addEventListener('click', () => {
    changerRadar((r) => { r.choix = r.choix.filter((c) => c.id !== b.dataset.radarFait); });
    toast('Retirée de ta liste');
    rendreRadar();
  }));
  const f = $('#form-recherche');
  if (f) f.addEventListener('submit', (e) => {
    e.preventDefault();
    const texte = f.texte.value.trim().replace(/\s+/g, ' ');
    if (!texte) return;
    if (reglage.recherches.some((x) => x.texte.toLowerCase() === texte.toLowerCase())) { toast('Déjà dans tes recherches'); return; }
    changerRadar((r) => { r.recherches = [...r.recherches, { id: nouvelId(), texte, prixMax: Number(f.prixMax.value) || null }]; });
  });
}

// ---------- Statistiques des favoris : par jour, par période, par annonce ----------
etat.periodeFav = etat.periodeFav || '7j';
const PERIODES_FAV = [['aujourdhui', 'Aujourd’hui'], ['hier', 'Hier'], ['7j', '7 jours'], ['mois', 'Ce mois-ci'], ['30j', '30 jours'], ['tout', 'Tout'], ['perso', 'Dates']];
function rendreStatsFavoris() {
  const h = direct && direct.favoris && direct.favoris.historique;
  const corps = $('#stats-favoris-corps');
  if (!h) {
    corps.innerHTML = '<p class="vide">Il faut l’extension 0.13.1 sur le PC : c’est elle qui garde l’historique des favoris jour par jour. Une fois à jour, les chiffres arrivent à la synchro suivante, en remontant jusqu’à l’activation des messages.</p>';
    return;
  }
  const r = ref();
  const p = C.bornesPeriode(etat.periodeFav, r, etat.perso);
  const s = SF.agreger(h, p, r);
  const nf = (n) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(n);
  const jourCourt = (j) => new Date(`${j}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  // Plus de deux mois : une barre par mois, sinon une par jour.
  const parMois = s.parJour.length > 62;
  const barres = parMois
    ? Object.values(s.parJour.reduce((o, x) => { const k = x.jour.slice(0, 7); (o[k] = o[k] || { cle: k, favoris: 0, messages: 0 }); o[k].favoris += x.favoris; o[k].messages += x.messages; return o; }, {}))
    : s.parJour.map((x) => ({ cle: x.jour, favoris: x.favoris, messages: x.messages }));
  const max = Math.max(1, ...barres.map((b) => b.favoris));
  const libelle = (b) => (parMois ? new Date(`${b.cle}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'short' }) : jourCourt(b.cle));
  // Les annonces : titre et photo d'après Vinted, sinon d'après tes articles.
  const parId = new Map(((direct && direct.annonces) || []).map((a) => [String(a.id), a]));
  const article = (id) => donnees.articles.find((a) => String(a.annonceVinted) === id || (a.annoncesPrecedentes || []).includes(id));
  const top = s.parAnnonce.slice(0, 10).map((x) => {
    const a = parId.get(x.id);
    const art = article(x.id);
    const titre = (a && a.titre) || (art && art.titre) || 'Annonce retirée';
    const photo = (a && a.photo) || (art && art.photoVinted) || null;
    const etatA = art && art.statut === 'vendu' ? ' · vendue' : a && (a.masquee || a.fermee) ? ' · plus en ligne' : '';
    return `<li class="sf-annonce">${photo ? `<img src="${esc(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="sans-photo"></span>'}<span><strong>${esc(titre)}</strong><small>${(() => {
      // Le compteur de Vinted ne garde que les favoris encore là : beaucoup sont retirés après le message ou la vente.
      const encore = a && Number.isFinite(a.favoris) && !a.masquee && !a.fermee ? a.favoris : null;
      const aLaVente = art && art.statut === 'vendu' && art.statsVinted && Number.isFinite(art.statsVinted.favoris) ? art.statsVinted.favoris : null;
      return encore !== null ? `${encore} encore en favori sur Vinted${etatA}` : aLaVente !== null ? `${aLaVente} en favori au dernier relevé${etatA}` : `${s.favoris ? Math.round((x.favoris / s.favoris) * 100) : 0} % des favoris de la période${etatA}`;
    })()}</small></span><b>${x.favoris} ❤<small class="sf-recus">reçus</small></b></li>`;
  }).join('');
  const texteP = p.debut ? (p.debut === p.fin || s.nbJours === 1 ? jourCourt(s.parJour[0] ? s.parJour[0].jour : p.debut) : `${jourCourt(s.parJour[0].jour)} → ${jourCourt(s.parJour[s.parJour.length - 1].jour)}`) : `depuis le ${s.depuis ? jourCourt(s.depuis) : '—'}`;
  corps.innerHTML = `
    <div class="pilules" role="group" aria-label="Période">${PERIODES_FAV.map(([v, l]) => `<button type="button" class="pilule ${v === etat.periodeFav ? 'active' : ''}" data-periode-fav="${v}">${v === 'perso' ? icone('calendrier') : ''}${l}</button>`).join('')}</div>
    ${etat.periodeFav === 'perso' ? `<div class="choix-dates">${champsDates('sf')}</div>` : ''}
    <p class="periode-texte">${esc(texteP)}</p>
    <div class="sf-tuiles">
      <div class="sf-tuile principale"><span>Favoris reçus</span><strong>${s.favoris}</strong><small>${s.nbJours > 1 ? `${nf(s.parJourMoyen)} par jour en moyenne` : '&nbsp;'}</small></div>
      <div class="sf-tuile"><span>Messages envoyés</span><strong>${s.messages}</strong><small>${s.favoris ? `${Math.round((s.messages / s.favoris) * 100)} % des favoris` : '&nbsp;'}</small></div>
      <div class="sf-tuile"><span>Offres envoyées</span><strong>${s.offres}</strong><small>&nbsp;</small></div>
    </div>
    ${barres.length > 1 ? `<div class="sf-courbe">
      <div class="sf-courbe-tete"><span>Favoris par ${parMois ? 'mois' : 'jour'}</span><span>${s.meilleur && s.meilleur.favoris ? `record ${s.meilleur.favoris} ❤ le ${jourCourt(s.meilleur.jour)}` : ''}</span></div>
      <div class="sf-barres" style="--n:${barres.length}">${barres.map((b) => `<span class="sf-barre" role="button" tabindex="0" style="--h:${((b.favoris / max) * 100).toFixed(1)}%" data-sf-detail="${esc(`${parMois ? libelle(b) : new Date(`${b.cle}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} : ${b.favoris} favori${b.favoris > 1 ? 's' : ''} · ${b.messages} message${b.messages > 1 ? 's' : ''}${b.offres ? ` · ${b.offres} offre${b.offres > 1 ? 's' : ''}` : ''}`)}" title="${esc(libelle(b))} : ${b.favoris} favoris, ${b.messages} messages">${barres.length <= 14 ? `<em>${b.favoris}</em>` : ''}<i></i></span>`).join('')}</div>
      <div class="sf-courbe-pied"><span>${esc(libelle(barres[0]))}</span><span>${esc(libelle(barres[barres.length - 1]))}</span></div>
      <p class="sf-detail" id="sf-detail">Touche une barre pour voir son jour.</p>
    </div>` : ''}
    <h3 class="sf-titre">Les annonces les plus aimées</h3>
    ${top ? `<ol class="sf-annonces">${top}</ol>` : '<p class="note">Aucun favori sur cette période.</p>'}
    <p class="note">« Reçus » : chaque personne qui a mis l’annonce en favori depuis l’activation des messages, comptée une fois, même si elle l’a retiré depuis. Le compteur de Vinted, lui, ne montre que les favoris encore en place : beaucoup les retirent après le message, une offre ou la vente, d’où un chiffre plus bas.</p>`;
  corps.querySelectorAll('[data-periode-fav]').forEach((b) => b.addEventListener('click', () => {
    etat.periodeFav = b.dataset.periodeFav;
    if (etat.periodeFav === 'perso' && !etat.perso.debut) { etat.perso = { debut: `${r.slice(0, 8)}01`, fin: r }; garderDates(); }
    rendreStatsFavoris();
  }));
  const d = corps.querySelector('#sf-debut');
  const f = corps.querySelector('#sf-fin');
  if (d && f) {
    const maj = () => { let a = d.value; let b = f.value || r; if (a && a > b) [a, b] = [b, a]; etat.perso = { debut: a, fin: b }; garderDates(); rendreStatsFavoris(); };
    d.addEventListener('change', maj);
    f.addEventListener('change', maj);
  }
  // Une barre touchée : sa date et ses chiffres sous le graphique.
  corps.querySelectorAll('[data-sf-detail]').forEach((b) => {
    const montrer = () => {
      corps.querySelectorAll('.sf-barre.choisie').forEach((x) => x.classList.remove('choisie'));
      b.classList.add('choisie');
      const t = b.dataset.sfDetail;
      corps.querySelector('#sf-detail').textContent = t.charAt(0).toUpperCase() + t.slice(1);
    };
    b.addEventListener('click', montrer);
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); montrer(); } });
  });
  const active = corps.querySelector('.pilules .active');
  if (active) active.parentElement.scrollLeft = Math.max(0, active.offsetLeft - 40);
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-stats-favoris]')) return;
  rendreStatsFavoris();
  $('#dialogue-stats-favoris').showModal();
});

// ---------- Commande Shein groupée : plusieurs robes dans le même panier, frais payés une fois ----------
function candidatsGroupe() {
  const limite = C.ajouterJoursIso(ref(), -21);
  return donnees.articles.filter((a) => {
    if (a.statut !== 'vendu') return false;
    if (a.aCommander) return true;
    const ach = donnees.achats.find((x) => x.id === a.achatId);
    return ach && ach.source === 'Shein' && (a.dateVente || '') >= limite;
  }).sort((a, b) => (b.dateVente || '').localeCompare(a.dateVente || ''));
}
function fraisActuels(ids) {
  const achats = new Set(donnees.articles.filter((a) => ids.includes(a.id)).map((a) => a.achatId).filter(Boolean));
  return donnees.achats.filter((x) => achats.has(x.id)).reduce((t, x) => t + (x.fraisPort || 0) + (x.fraisProtection || 0), 0);
}
function ouvrirGroupe(preselection = []) {
  const liste = candidatsGroupe();
  const f = $('#form-groupe');
  const pre = new Set(preselection.length ? preselection : []);
  $('#groupe-liste').innerHTML = liste.length ? liste.map((a) => {
    const ach = donnees.achats.find((x) => x.id === a.achatId);
    const groupe = ach && donnees.articles.filter((x) => x.achatId === ach.id).length > 1;
    const prix = ach && !groupe ? ach.montantArticles : a.coutPrevu ? a.coutPrevu.prix : a.prixAchat;
    return `<label class="groupe-ligne">${a.photoVinted ? `<img src="${esc(a.photoVinted)}" alt="" loading="lazy">` : '<span class="offre-sans-photo"></span>'}
      <span class="offre-texte"><strong>${esc(a.titre)}</strong><small>Vendue le ${dateFr(a.dateVente).slice(0, 5)}${Number.isFinite(prix) && prix > 0 ? ` · robe ${euros(prix)}` : ''}${groupe ? ' · déjà groupée' : ach ? ` · frais comptés ${euros((ach.fraisPort || 0) + (ach.fraisProtection || 0))}` : ' · à commander'}</small></span>
      <input type="checkbox" name="art" value="${esc(a.id)}" ${pre.has(a.id) ? 'checked' : ''}></label>`;
  }).join('') : '<p class="vide">Aucune vente Shein des 3 dernières semaines.</p>';
  f.port.value = String(RAD.reglesShein(reglageShein()).port);
  f.protection.value = '0';
  majGroupe();
  $('#dialogue-groupe').showModal();
}
function majGroupe() {
  const f = $('#form-groupe');
  const ids = [...f.querySelectorAll('[name=art]:checked')].map((x) => x.value);
  const avant = fraisActuels(ids);
  const apres = (Number(f.port.value) || 0) + (Number(f.protection.value) || 0);
  $('#groupe-bilan').innerHTML = ids.length < 2 ? 'Coche au moins 2 robes commandées ensemble.'
    : `${ids.length} robes · frais comptés aujourd’hui <b>${euros(avant)}</b> → <b>${euros(apres)}</b>${avant > apres ? ` · <span class="fort">+${euros(avant - apres)} de bénéfice</span>` : ''}`;
  f.querySelector('[type=submit]').disabled = ids.length < 2;
}
$('#form-groupe').addEventListener('input', majGroupe);
$('#form-groupe').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const ids = [...f.querySelectorAll('[name=art]:checked')].map((x) => x.value);
  if (ids.length < 2) return;
  const achat = grouperAchats(donnees, ids, { port: Number(f.port.value) || 0, protection: Number(f.protection.value) || 0, creerId: nouvelId });
  if (!achat) return;
  for (const a of donnees.articles) if (ids.includes(a.id)) delete a.aCommander;
  journaliser(`Commande Shein groupée : ${ids.length} robes, ${euros(achat.fraisPort + achat.fraisProtection)} de frais payés une fois`);
  sauver();
  fermerDialogue($('#dialogue-groupe'));
  toast(`Commande groupée notée : ${euros(totalAchat(achat))} au total`);
  rendre();
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-groupe]');
  if (!b) return;
  const pre = b.dataset.groupe === 'tous' ? [] : donnees.articles.filter((a) => a.aCommander).map((a) => a.id);
  if ($('#dialogue-taches').open) fermerDialogue($('#dialogue-taches'));
  ouvrirGroupe(pre);
});

// ---------- Liens Shein : dans le vrai Safari, où tu restes connecté ----------
// Resold installé sur l'iPhone ouvre les autres sites dans un navigateur intégré,
// sans ta session Shein. Le préfixe x-safari- (iOS 17+) les ouvre dans Safari ;
// un appui long sur le bouton garde le menu de l'iPhone en secours.
const IOS_INSTALLE = /iP(hone|ad|od)/.test(navigator.userAgent) && (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches);
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-safari]');
  if (!a || !IOS_INSTALLE || !/^https:\/\//.test(a.href)) return;
  e.preventDefault();
  location.href = `x-safari-${a.href}`;
});

// ---------- Offres aux favoris (bouton discret de la carte Vinted, statistiques en fenêtre) ----------
function chiffresOffres(fav) {
  const fiches = Object.entries(fav.offres || {}).map(([id, o]) => ({ id, ...o }));
  // Extension d'avant la 0.14.7 : seulement les offres en attente, par annonce.
  for (const [id, n] of Object.entries(fav.offresEnAttente || {})) if (!fav.offres || !fav.offres[id]) fiches.push({ id, enAttente: n, envoyees: 0, introuvables: 0 });
  const r = ref();
  const jours7 = Array.from({ length: 7 }, (_, k) => C.ajouterJoursIso(r, k - 6));
  return {
    fiches,
    enAttente: fiches.reduce((t, x) => t + (x.enAttente || 0), 0),
    envoyees30: fiches.reduce((t, x) => t + (x.envoyees || 0), 0),
    total: fav.offresEnvoyees || 0,
    jours7, parJour: jours7.map((j) => ((fav.historique || {})[j] || {}).o || 0),
  };
}
function boutonOffres(fav) {
  const c = chiffresOffres(fav);
  if (!c.enAttente && !c.total && !c.fiches.length) return '';
  return `<button type="button" class="bouton-offres ${c.enAttente ? 'en-cours' : ''}" data-offres-favoris>${c.enAttente ? '<span class="bo-point" aria-hidden="true"></span>' : ''}💬 ${c.enAttente ? `${c.enAttente} offres` : 'Offres'}</button>`;
}
function rendreOffres() {
  const fav = (direct && direct.favoris) || {};
  const c = chiffresOffres(fav);
  const max = Math.max(1, ...c.parJour);
  const barres = c.parJour.map((v, k) => `<i style="--h:${Math.max(6, Math.round((v / max) * 100))}%" class="${k === 6 ? 'auj' : ''}" title="${dateFr(c.jours7[k]).slice(0, 5)} : ${v}"></i>`).join('');
  const parAnnonce = new Map(donnees.articles.filter((a) => a.annonceVinted).map((a) => [String(a.annonceVinted), a]));
  const live = new Map(((direct && direct.annonces) || []).map((x) => [String(x.id), x]));
  const fiches = c.fiches.map((x) => {
    const art = parAnnonce.get(x.id);
    const an = live.get(x.id);
    return { ...x, art, titre: (art && art.titre) || x.titre || (an && an.titre) || 'Annonce Vinted', photo: (art && art.photoVinted) || (an && an.photo) || null, vendue: art && art.statut === 'vendu' };
  }).sort((a, b) => (b.enAttente || 0) - (a.enAttente || 0) || (b.derniere || '').localeCompare(a.derniere || ''));
  const prixTxt = (v) => (v ? `${String(v).replace('.', ',')} €` : '');
  const vendues = fiches.filter((x) => x.vendue && x.envoyees);
  const enMarche = fav.actif && !fav.pause && !fav.blocage;
  $('#offres-corps').innerHTML = `
    <div class="fav-flux fav-${!fav.actif ? 'coupe' : fav.pause ? 'pause' : fav.blocage ? 'arrete' : 'actif'}">
      <div class="ff-ligne ff-etat"><span class="ff-point" aria-hidden="true"></span><strong>Offres aux favoris</strong><span class="ff-val">${c.enAttente ? (enMarche ? 'en cours' : 'en attente') : 'aucune en cours'}</span></div>
      <div class="ff-ligne"><span class="ff-lib">En attente</span><span class="ff-jauge" aria-hidden="true"><i style="width:${Math.min(100, Math.round((c.enAttente / Math.max(c.enAttente, 60)) * 100))}%"></i></span><span class="ff-val"><b>${c.enAttente}</b><small>après les messages</small></span></div>
      <div class="ff-ligne"><span class="ff-lib">Envoyées</span><span class="ff-barres" aria-label="Offres des 7 derniers jours">${barres}</span><span class="ff-val"><b>${fmtNb.format(c.total)}</b><small>${c.parJour[6]} aujourd’hui</small></span></div>
    </div>
    <p class="fav-contexte">Une offre toutes les 3 à 6 min, de 9 h à minuit, seulement quand aucun message aux nouveaux favoris n’attend. Une offre par personne et par annonce tous les 7 jours au plus.${vendues.length ? ` <b>${pluriel(vendues.length, 'annonce')} vendue${vendues.length > 1 ? 's' : ''} après une offre.</b>` : ''}</p>
    <h3 class="radar-sous-titre">Par annonce${fav.offres ? ' (30 derniers jours)' : ''}</h3>
    ${fiches.length ? `<div class="offres-liste">${fiches.map((x) => `<a class="offre-ligne" ${x.id ? `href="https://www.vinted.fr/items/${encodeURIComponent(x.id)}" target="_blank" rel="noopener"` : ''}>
      ${x.photo ? `<img src="${esc(x.photo)}" alt="" loading="lazy">` : '<span class="offre-sans-photo"></span>'}
      <span class="offre-texte"><strong>${esc(x.titre)}</strong><small>${x.prix ? `${x.ancien ? `<s>${prixTxt(x.ancien)}</s> → ` : ''}<b>${prixTxt(x.prix)}</b> · ` : ''}${x.envoyees ? `${x.envoyees} envoyée${x.envoyees > 1 ? 's' : ''}` : ''}${x.envoyees && x.enAttente ? ' · ' : ''}${x.enAttente ? `${x.enAttente} en attente` : ''}${x.introuvables ? ` · ${x.introuvables} sans objet` : ''}</small></span>
      ${x.vendue ? '<span class="offre-vendue">Vendue</span>' : x.enAttente ? '<span class="offre-encours">En cours</span>' : ''}
    </a>`).join('')}</div>` : '<p class="vide">Aucune offre pour l’instant. Elles se lancent depuis les tâches « Offre aux favoris ».</p>'}
    ${fav.offres ? '' : '<p class="note">Le détail par annonce arrive avec l’extension 0.14.7 (mise à jour automatique dans l’heure).</p>'}`;
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-offres-favoris]')) return;
  rendreOffres();
  $('#dialogue-offres').showModal();
});

// ---------- Classement des articles les plus vus ----------
const FILTRES_VUS = [['tous', 'Tous'], ['en_vente', 'En vente'], ['vendu', 'Vendus']];
/** Vues et favoris de chaque article : en direct s'il est en ligne, sinon le dernier relevé. */
function lignesVues() {
  return donnees.articles.filter((a) => a.statut === 'en_vente' || a.statut === 'vendu').map((a) => {
    const live = a.statut !== 'vendu' && direct ? V.annonceDe(a, direct.annonces) : null;
    const s = live && Number.isFinite(live.vues) ? live : a.statsVinted || {};
    return { id: a.id, titre: a.titre, photo: (live && live.photo) || a.photoVinted || null, statut: a.statut, prix: a.statut === 'vendu' ? a.prixVente : a.prixAffiche, favoris: s.favoris, vues: s.vues };
  });
}
function rendrePlusVus() {
  const filtre = etat.filtreVus || 'tous';
  const liste = SF.classementVues(lignesVues(), filtre);
  const total = liste.reduce((n, x) => n + x.vues, 0);
  const max = liste.length ? liste[0].vues : 1;
  const nf = (n) => new Intl.NumberFormat('fr-FR').format(n);
  const pct = (t) => `${(Math.round(t * 1000) / 10).toString().replace('.', ',')} %`;
  const medaille = (i) => (i < 3 ? ['🥇', '🥈', '🥉'][i] : `${i + 1}`);
  $('#plus-vus-corps').innerHTML = `
    <div class="pilules" role="group" aria-label="Articles">${FILTRES_VUS.map(([v, l]) => `<button type="button" class="pilule ${v === filtre ? 'active' : ''}" data-filtre-vus="${v}">${l}</button>`).join('')}</div>
    ${liste.length ? `<p class="periode-texte">${liste.length} article${liste.length > 1 ? 's' : ''} · ${nf(total)} vues au total</p>
    <ol class="pv-liste">${liste.slice(0, 50).map((x, i) => `<li><button type="button" class="pv-ligne ${i < 3 ? 'podium' : ''}" data-ouvrir-article="${esc(x.id)}" style="--p:${((x.vues / max) * 100).toFixed(1)}%">
      <span class="pv-rang">${medaille(i)}</span>
      ${x.photo ? `<img src="${esc(x.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="sans-photo"></span>'}
      <span class="pv-texte"><strong>${esc(x.titre)}</strong><small>${x.statut === 'vendu' ? `Vendu ${euros(x.prix)}` : `En vente ${euros(x.prix)}`}${Number.isFinite(x.favoris) ? ` · ❤ ${x.favoris}` : ''}</small><i></i></span>
      <span class="pv-chiffres"><b>👁 ${nf(x.vues)}</b>${x.taux !== null ? `<small>${pct(x.taux)} en ❤</small>` : ''}</span></button></li>`).join('')}</ol>` : `<p class="vide">${filtre === 'vendu' ? 'Aucune vue relevée pour tes articles vendus : Resold garde les vues des articles vendus à partir de maintenant.' : 'Aucune vue connue : elles arrivent à la prochaine synchro du PC.'}</p>`}
    <p class="note">Vues comptées par Vinted depuis la mise en ligne de l’annonce. Pour un article vendu, c’est le dernier relevé avant la vente.</p>`;
}
document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-filtre-vus]');
  if (f) { etat.filtreVus = f.dataset.filtreVus; rendrePlusVus(); return; }
  const o = e.target.closest('[data-ouvrir-article]');
  if (o && o.closest('#dialogue-plus-vus')) {
    const art = donnees.articles.find((a) => a.id === o.dataset.ouvrirArticle);
    if (art) { $('#dialogue-plus-vus').close(); ouvrirArticle(art); }
    return;
  }
  if (!e.target.closest('[data-plus-vus]')) return;
  rendrePlusVus();
  $('#dialogue-plus-vus').showModal();
});

// ---------- Centre des notifications (sous le bouton Plan) ----------
const CLE_NOTIFS_VU = 'vinted-dashboard:notifs-vu';
const CLE_NOTIFS_COMPTEURS = 'vinted-dashboard:notifs-compteurs';
let pushsRecus = [];
/** Les notifications reçues sur le téléphone, gardées par le service worker. */
async function lirePushs() {
  try {
    const c = await caches.open('resold-notifs');
    const r = await c.match('liste');
    pushsRecus = r ? await r.json() : [];
  } catch { pushsRecus = []; }
  majBadgeNotifs();
}
const listeNotifs = () => NOTIF.entrees(lireListe(CLE_JOURNAL), pushsRecus);
function majBadgeNotifs() {
  const b = $('#badge-notifs');
  if (!b) return;
  const n = NOTIF.nonLues(listeNotifs(), lireLocal(CLE_NOTIFS_VU));
  b.hidden = !n;
  b.textContent = n > 99 ? '99+' : String(n);
  $('#ouvrir-notifs').setAttribute('aria-label', n ? `Notifications, ${n} non lue${n > 1 ? 's' : ''}` : 'Notifications');
}
/** Messages et offres envoyés par le PC depuis la dernière synchro. */
function noterFavorisNotifs(d) {
  let avant = {};
  try { avant = JSON.parse(lireLocal(CLE_NOTIFS_COMPTEURS)) || {}; } catch { /* vide */ }
  const { textes, compteurs } = NOTIF.resumeFavoris(d && d.favoris, avant);
  ecrireLocal(CLE_NOTIFS_COMPTEURS, JSON.stringify(compteurs));
  for (const t of textes) journaliser(t.texte, t.type);
  // Messages aux favoris arrêtés, puis repartis : une notification chaque fois.
  const b = NOTIF.blocageFavoris(d && d.favoris, heureCourte);
  const cle = b ? `${d.favoris.blocage.raison}|${d.favoris.blocage.depuis}` : '';
  if (cle !== (avant.blocage || '')) {
    if (b) journaliser(`⛔ ${b.titre} : ${b.pourquoi}`, 'favoris');
    else if (avant.blocage) journaliser('Messages aux favoris repartis', 'favoris');
  }
  ecrireLocal(CLE_NOTIFS_COMPTEURS, JSON.stringify({ ...compteurs, blocage: cle }));
}
const heureCourte = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
/** Un nouveau passage du radar : ce qu'il a trouvé, ou sa mise en pause. */
function noterRadarNotifs(avant, apres) {
  if (!avant || !apres) return;
  if (apres.pause && (!avant.pause || avant.pause.jusqua !== apres.pause.jusqua)) journaliser(`Radar en pause : ${apres.pause.raison || 'refus de Vinted'}`, 'radar');
  if (!apres.le || apres.le === avant.le) return;
  const r = reglageRadar();
  const a = RAD.analyser({ ...apres, recherches: toutesRecherches(r) }, new Date().toISOString(), { caches: r.caches });
  const n = a.chauds.filter((s) => s.vu1 && (!avant.le || s.vu1 > avant.le)).length;
  const p = a.partis.filter((s) => s.fin && (!avant.le || s.fin.le > avant.le)).length;
  if (n) journaliser(`Radar : ${n} nouvelle${n > 1 ? 's' : ''} annonce${n > 1 ? 's' : ''} en demande`, 'radar');
  if (p) journaliser(`Radar : ${p} annonce${p > 1 ? 's' : ''} partie${p > 1 ? 's' : ''} vite`, 'radar');
  // Radar Shein : arrêt par prudence, erreur, nouvelles bonnes affaires.
  const sa = avant.shein || {};
  const sp = apres.shein;
  if (sp) {
    if (sp.pause && (!sa.pause || sa.pause.jusqua !== sp.pause.jusqua)) journaliser(`⛔ ${sp.pause.raison}`, 'radar');
    if (sp.erreur && (!sa.erreur || sa.erreur.le !== sp.erreur.le)) journaliser(`Radar Shein : lecture ratée (${sp.erreur.message})`, 'radar');
    const vides = Object.values(sp.pages || {}).filter((p) => p.le && (!sa.le || p.le > sa.le)); // les pages lues à ce passage
    if (vides.length && vides.every((p) => p.echec || p.lus === 0)) journaliser('Radar Shein : aucun produit lu sur les pages de ce passage. Regarde l’onglet Radar.', 'radar');
    const rs = reglageShein();
    const bonsAvant = new Set(RAD.analyserShein(sa, rs, rs.caches).bons.map((x) => x.id));
    const nouveaux = RAD.analyserShein(sp, rs, rs.caches).bons.filter((x) => !bonsAvant.has(x.id));
    if (nouveaux.length) journaliser(`🛍️ ${nouveaux.length} robe${nouveaux.length > 1 ? 's' : ''} Shein à ×${String(RAD.reglesShein(rs).ratio).replace('.', ',')} ou plus : ${nouveaux.slice(0, 2).map((x) => `« ${x.titre.slice(0, 40)} »`).join(', ')}${nouveaux.length > 2 ? '…' : ''}`, 'radar');
  }
}
function ouvrirNotifs() {
  const vu = lireLocal(CLE_NOTIFS_VU);
  const liste = listeNotifs();
  let jour = '';
  const lignes = liste.map((x) => {
    const j = NOTIF.jourLibelle(x.le);
    const titre = j !== jour ? `<li class="notif-jour">${esc(j)}</li>` : '';
    jour = j;
    const heure = new Date(x.le).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const contenu = `<span class="notif-icone" aria-hidden="true">${x.icone}</span><span class="notif-texte">${esc(x.texte)}<small>${heure}</small></span>`;
    const classes = `notif notif-${x.cle}${!x.mineur && (!vu || x.le > vu) ? ' non-lue' : ''}${x.mineur ? ' mineure' : ''}`;
    // Une vente : sa carte, photo, phrase, prix et bénéfice ; un toucher rejoue l'annonce.
    if (x.cle === 'vente' && x.vente) {
      const v = x.vente;
      return `${titre}<li class="${classes} riche"><button type="button" data-rejouer-vente="${esc(x.le)}">
        <span class="nv-photo">${v.photo ? `<img src="${esc(v.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9"/></svg></i></span>
        <span class="nv-corps"><span class="nv-sur">Vente · ${heure}</span><strong class="nv-phrase">${esc(v.phrase || 'Nouvelle vente.')}</strong><span class="nv-titre">${esc(v.titre)}</span></span>
        <span class="nv-chiffres"><b>+${euros(v.prix)}</b>${Number.isFinite(v.benefice) ? `<small>${euros(v.benefice)} de bénéfice</small>` : '<small>coût à compléter</small>'}</span>
      </button></li>`;
    }
    return `${titre}<li class="${classes}">${x.vue ? `<button type="button" data-notif-vue="${x.vue}">${contenu}</button>` : `<div>${contenu}</div>`}</li>`;
  }).join('');
  $('#notifs-liste').innerHTML = lignes || '<li class="vide">Rien pour l’instant. Ici arrivent tes ventes, les annonces importées, les reposts, les messages et offres envoyés aux favoris, les trouvailles du radar et les notifications reçues.</li>';
  ecrireLocal(CLE_NOTIFS_VU, new Date().toISOString());
  majBadgeNotifs();
  $('#dialogue-notifs').showModal();
}
$('#ouvrir-notifs').addEventListener('click', () => { lirePushs().finally(ouvrirNotifs); });
$('#notifs-liste').addEventListener('click', (e) => {
  const rv = e.target.closest('[data-rejouer-vente]');
  if (rv) {
    const x = lireListe(CLE_JOURNAL).find((y) => y.le === rv.dataset.rejouerVente && y.vente);
    if (!x) return;
    fermerDialogue($('#dialogue-notifs'));
    setTimeout(() => annoncerVentes([x.vente], x.vente.phrase || 'Nouvelle vente.', x.le), 200);
    return;
  }
  const b = e.target.closest('[data-notif-vue]');
  if (!b) return;
  fermerDialogue($('#dialogue-notifs'));
  etat.vue = b.dataset.notifVue;
  rendre();
  window.scrollTo({ top: 0 });
});
lirePushs();
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'notif') lirePushs(); });

// ---------- À faire : la bulle en bas à droite ----------
const CLE_TACHES_MASQUEES = 'vinted-dashboard:taches-masquees';
const CLE_TACHES_FAITES = 'vinted-dashboard:taches-faites';
const tachesPersoListe = () => ((donnees.reglages.taches && donnees.reglages.taches.liste) || []);
function ecrireTachesPerso(liste) {
  donnees.reglages.taches = { ...(donnees.reglages.taches || {}), liste, maj: new Date().toISOString() };
  sauver();
}
function calculerTaches() {
  const r = ref();
  const masquees = new Set(lireListe(CLE_TACHES_MASQUEES));
  const plan = planActuel();
  const auto = T.tachesAuto({ articles: donnees.articles, direct, plan, reglages: donnees.reglages, ref: r }).filter((x) => !masquees.has(x.id));
  const perso = tachesPersoListe();
  // Ce qui disparaît de la liste est fait : on le garde en bas, en vert, jusqu'à demain.
  let journal = null;
  try { journal = JSON.parse(lireLocal(CLE_TACHES_FAITES)); } catch { /* vide */ }
  const nouveau = T.journalFaites(journal, auto, r);
  ecrireLocal(CLE_TACHES_FAITES, JSON.stringify(nouveau));
  return { auto, perso, r, faitesAuto: nouveau.faites };
}
const mouvementReduit = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const animTaches = { ouverture: false, nouvelle: null };
let badgePrecedent = null;
/** Relance une animation CSS : retire la classe, force le recalcul, la remet. */
function relancer(el, classe) {
  el.classList.remove(classe);
  void el.offsetWidth;
  el.classList.add(classe);
}
/** Coche, barre, puis replie la ligne avant d'agir. */
function sortirTache(ligne, action) {
  if (!ligne || mouvementReduit()) { action(); return apresTache(); }
  ligne.classList.add('part');
  setTimeout(() => {
    ligne.style.height = `${ligne.offsetHeight}px`;
    void ligne.offsetWidth;
    ligne.classList.add('replie');
    setTimeout(() => { action(); apresTache(); }, 300);
  }, 380);
}
function apresTache() {
  const { auto, perso, r } = calculerTaches();
  const restantes = auto.filter((x) => x.groupe !== 'bientot' && x.groupe !== 'semaine').length
    + perso.filter((x) => !x.fait && (!x.echeance || x.echeance <= r)).length;
  if (!restantes) { feuDArtifice(); toast('Plus rien pour aujourd’hui 🎉'); }
}
function rendreBulle() {
  const bulle = $('#bulle-taches');
  if (!bulle) return;
  bulle.hidden = !!donnees.exemple && !donnees.articles.length;
  const { auto, perso, r } = calculerTaches();
  const b = T.badge(auto, perso, r);
  const badge = $('#badge-taches');
  badge.hidden = !b.total;
  badge.textContent = b.urgentes || b.total;
  badge.classList.toggle('urgent', b.urgentes > 0);
  bulle.classList.toggle('urgent', b.urgentes > 0);
  const valeur = `${b.urgentes}/${b.total}`;
  if (badgePrecedent !== null && valeur !== badgePrecedent) {
    if (b.total) relancer(badge, 'pop');
    relancer(bulle, 'secoue');
  }
  badgePrecedent = valeur;
  if ($('#dialogue-taches').open) dessinerTaches();
}
function ouvrirTaches() {
  animTaches.ouverture = true;
  dessinerTaches();
  animTaches.ouverture = false;
  $('#dialogue-taches').showModal();
}
function dessinerTaches() {
  const { auto, perso, r, faitesAuto } = calculerTaches();
  const { aFaire, faites } = T.tachesPerso(perso, r);
  // Tes tâches répétées cochées aujourd'hui comptent aussi.
  const repetees = perso.filter((x) => x.repetition && x.derniereFois && x.derniereFois.slice(0, 10) === r);
  const heure = (iso) => (iso ? new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '');
  const ligneFaite = (x) => `<div class="tache fait${entree()}"><span class="coche-tache coche"></span>${x.photo ? `<img class="tache-photo" src="${esc(x.photo)}" alt="" loading="lazy">` : ''}<span class="tache-texte"><strong>${esc(x.titre)}</strong><small>${x.source ? `${esc(x.source)} · ` : ''}fait${x.le ? ` à ${heure(x.le)}` : ''}</small></span></div>`;
  const planJour = planActuel();
  const publieesJour = PG.publieesLe(donnees.articles, r, direct && direct.annonces);
  const objectifPublie = planJour.annoncesJour > 0 && publieesJour >= planJour.annoncesJour
    ? [{ titre: `✍️ ${publieesJour} annonces publiées aujourd’hui (objectif ${planJour.annoncesJour})`, le: (faitesAuto.find((x) => x.id.startsWith('publier-')) || {}).le }] : [];
  const toutesFaites = [
    ...objectifPublie,
    ...faitesAuto.filter((x) => !x.id.startsWith('publier-')).map((x) => ({ titre: x.titre, photo: x.photo, le: x.le })),
    ...faites.map((x) => ({ titre: x.texte, le: x.fait })),
    ...repetees.map((x) => ({ titre: x.texte, le: x.derniereFois })),
  ].sort((a, b) => String(b.le || '').localeCompare(String(a.le || '')));
  const ech = (d) => {
    if (!d) return '';
    const j = C.joursEntre(r, d);
    const cls = j < 0 || (j === 0) ? 'r' : j <= 3 ? 'a' : 'n';
    return `<span class="ech ${cls}">${j < 0 ? `en retard (${dateFr(d).slice(0, 5)})` : j === 0 ? 'aujourd’hui' : j === 1 ? 'demain' : `avant le ${dateFr(d).slice(0, 5)}`}</span>`;
  };
  let rang = 0;
  const entree = (id) => {
    const anime = animTaches.ouverture || (id && id === animTaches.nouvelle);
    return anime ? ` entre" style="--i:${Math.min(rang++, 12)}` : '';
  };
  const boutons = { retour: 'Je la revends', 'deja-commandee': 'Oui, commandée', commande: 'Commandé', origine: 'Indiquer', trier: 'Trier', baisser: '−10 %', urssaf: 'Ouvrir', republier: 'Fait', offre: 'Fait', 'offre-auto': 'Envoyer l’offre', repost: 'Fait' };
  const ligneAuto = (x) => `<div class="tache ${x.groupe === 'urgent' ? 'rouge' : ''}${entree(x.id)}" data-auto="${esc(x.id)}">
      <button type="button" class="coche-tache" data-masquer="${esc(x.id)}" aria-label="Marquer fait"></button>
      ${x.photo ? (x.lienArticle ? `<a class="tache-photo-lien" href="${esc(x.lienArticle)}" target="_blank" rel="noopener" aria-label="Voir l’annonce sur Vinted"><img class="tache-photo" src="${esc(x.photo)}" alt="" loading="lazy"></a>` : `<img class="tache-photo" src="${esc(x.photo)}" alt="" loading="lazy">`) : ''}
      <span class="tache-texte"><span class="tache-tete"><span class="tache-source">⚡ ${esc(x.source)}</span>${ech(x.echeance)}</span><strong>${esc(x.titre)}</strong>${x.detail ? `<small>${esc(x.detail)}</small>` : ''}${x.lienArticle ? `<a class="tache-voir" href="${esc(x.lienArticle)}" target="_blank" rel="noopener">Voir l’annonce ↗</a>` : ''}
        ${x.jumeaux ? `<small class="tache-jumeaux">${x.jumeaux} ventes de cet article : la photo, le prix et la conversation font la différence</small>` : ''}
        ${x.action === 'delai' ? `<span class="tache-actions">${x.lien ? `<a class="bouton principal petit" href="${esc(x.lien)}" target="_blank" rel="noopener">Ouvrir la conversation</a>` : ''}<label class="bouton secondaire petit choix-date">${x.limiteSource === 'notee' ? 'Changer le délai' : 'Délai prolongé ?'}<input type="date" data-delai="${esc(x.cible)}" value="${esc(x.echeance || '')}" aria-label="Nouvelle date limite d’envoi"></label></span>` : ''}
        ${x.action && x.action !== 'delai' ? `<span class="tache-actions"><button type="button" class="${x.action === 'commande' || x.action === 'offre-auto' ? 'principal' : 'secondaire'} petit" data-faire="${x.action}" data-cible="${esc(x.cible || '')}" data-id="${esc(x.id)}"${x.action === 'offre-auto' ? ` data-prix="${x.prix}" data-ancien="${x.ancien}" data-vinted="${esc(x.vinted)}"` : ''}>${x.action === 'offre-auto' ? `Envoyer aux ${x.connus > 1 ? `${x.connus} favoris` : 'favori'}` : boutons[x.action]}</button>${x.action === 'commande' ? '<a class="bouton secondaire petit" href="https://www.shein.com/" target="_blank" rel="noopener" data-safari>Ouvrir Shein</a>' : ''}${x.action === 'commande' && donnees.articles.filter((a) => a.aCommander).length > 1 ? `<button type="button" class="secondaire petit" data-groupe="${esc(x.cible)}">Même panier…</button>` : ''}${x.sansRepost ? `<button type="button" class="secondaire petit" data-sans-repost="${esc(x.cible)}">Pas de repost</button>` : ''}${x.relance ? `<button type="button" class="secondaire petit" data-sans-relance="${esc(x.cible)}">Supprimer</button>` : ''}</span>` : ''}</span></div>`;
  const lignePerso = (x) => `<div class="tache ${x.echeance && x.echeance < r ? 'rouge' : ''}${entree(x.id)}">
      <button type="button" class="coche-tache" data-cocher="${esc(x.id)}" aria-label="Marquer fait"></button>
      <span class="tache-texte"><strong>${esc(x.texte)}</strong>${x.repetition ? `<small>${{ jour: 'Chaque jour', semaine: 'Chaque semaine', mois: 'Chaque mois' }[x.repetition]}</small>` : ''}</span>
      ${ech(x.echeance)}<button type="button" class="icone-seule" data-supprimer-tache="${esc(x.id)}" aria-label="Supprimer">${icone('poubelle')}</button></div>`;
  const groupe = (nom, cls, lignes) => (lignes.length ? `<div class="groupe-taches ${cls}${animTaches.ouverture ? ` entre" style="--i:${Math.min(rang, 12)}` : ''}">${nom}</div>${lignes.join('')}` : '');
  const urgentes = auto.filter((x) => x.groupe === 'urgent');
  const jour = auto.filter((x) => x.groupe === 'jour');
  const semaine = auto.filter((x) => x.groupe === 'semaine');
  const bientot = auto.filter((x) => x.groupe === 'bientot');
  const total = auto.length + aFaire.length;
  $('#taches-corps').innerHTML = `
    ${total ? '' : '<p class="vide">Rien à faire pour l’instant. 🎉</p>'}
    ${groupe('🔥 Urgent', 'urgent', urgentes.map(ligneAuto))}
    ${groupe('📅 Aujourd’hui', '', jour.map(ligneAuto))}
    ${groupe('📦 À faire dans la semaine', '', semaine.map(ligneAuto))}
    ${groupe('🗓️ Bientôt', '', bientot.map(ligneAuto))}
    ${groupe('✏️ Mes tâches', '', aFaire.map(lignePerso))}
    <form class="ajout-tache" id="form-tache">
      <input name="texte" placeholder="+ Ajouter une tâche…" autocomplete="off" required>
      <div class="duo"><label>Pour le<input name="echeance" type="date"></label>
        <label>Répéter<select name="repetition"><option value="">Non</option><option value="jour">Chaque jour</option><option value="semaine">Chaque semaine</option><option value="mois">Chaque mois</option></select></label></div>
      <button type="submit" class="principal petit">Ajouter</button>
    </form>
    ${groupe(`✓ Fait aujourd’hui (${toutesFaites.length})`, 'fait', toutesFaites.map(ligneFaite))}
    <p class="note">Les tâches ⚡ se créent toutes seules. Quand c’est fait (ou que tu les coches), elles descendent ici, en vert, jusqu’à demain.</p>`;
  animTaches.nouvelle = null;
  const corps = $('#taches-corps');
  corps.querySelectorAll('[data-masquer]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.masquer;
    const ligne = b.closest('.tache');
    if (id.startsWith('commander-')) return sortirTache(ligne, () => faireTache('commande', id.slice(10)));
    sortirTache(ligne, () => {
      ecrireLocal(CLE_TACHES_MASQUEES, JSON.stringify([...lireListe(CLE_TACHES_MASQUEES), id].slice(-300)));
      rendreBulle();
    });
  }));
  corps.querySelectorAll('[data-faire]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.faire === 'offre-auto') {
      // Le PC envoie l'offre à chaque favori connu, à son rythme (3 à 6 min d'écart, rien la nuit).
      b.disabled = true;
      envoyerCommande('offre-favoris', 'Offre aux favoris', { article: b.dataset.vinted, prix: Number(b.dataset.prix), ancien: Number(b.dataset.ancien) }).then((ok) => {
        if (!ok) { b.disabled = false; return; }
        const art = donnees.articles.find((a) => a.id === b.dataset.cible);
        sortirTache(b.closest('.tache'), () => { if (art) { art.offreLe = ref(); sauver(); } });
      });
      return;
    }
    if (['commande', 'republier', 'offre', 'repost', 'deja-commandee', 'retour'].includes(b.dataset.faire)) return sortirTache(b.closest('.tache'), () => faireTache(b.dataset.faire, b.dataset.cible));
    faireTache(b.dataset.faire, b.dataset.cible);
  }));
  // Achat unique : ni repost proposé, ni compté dans les annonces du jour (tous les articles de ce titre).
  corps.querySelectorAll('[data-sans-relance]').forEach((b) => b.addEventListener('click', () => sortirTache(b.closest('.tache'), () => {
    const art = donnees.articles.find((a) => a.id === b.dataset.sansRelance);
    if (!art) return;
    art.sansRelance = ref();
    // Supprimée, pas faite : elle ne s'inscrit pas dans « fait aujourd'hui ».
    try {
      const j = JSON.parse(lireLocal(CLE_TACHES_FAITES) || 'null');
      if (j && j.vues) { for (const k of ['republier', 'offre', 'baisser']) delete j.vues[`${k}-${art.id}`]; ecrireLocal(CLE_TACHES_FAITES, JSON.stringify(j)); }
    } catch { /* sans gravité */ }
    sauver();
    toast(`« ${art.titre} » : plus de relance tant qu’elle n’est pas remise en ligne`);
  })));
  corps.querySelectorAll('[data-sans-repost]').forEach((b) => b.addEventListener('click', () => sortirTache(b.closest('.tache'), () => {
    const art = donnees.articles.find((a) => a.id === b.dataset.sansRepost);
    if (!art) return;
    const t = V.normaliserTitre(art.titre);
    for (const a of donnees.articles) if (a.id === art.id || (a.statut === 'vendu' && V.normaliserTitre(a.titre) === t)) a.sansRepost = true;
    sauver();
    toast(`« ${art.titre} » : pas de repost`);
  })));
  corps.querySelectorAll('[data-delai]').forEach((champ) => champ.addEventListener('change', () => {
    const t = donnees.reglages.taches || { liste: [] };
    const delais = { ...(t.delais || {}) };
    if (champ.value) delais[champ.dataset.delai] = champ.value; else delete delais[champ.dataset.delai];
    donnees.reglages.taches = { ...t, liste: t.liste || [], delais, maj: new Date().toISOString() };
    sauver();
    toast(champ.value ? `Délai noté : ${dateFr(champ.value)}` : 'Délai de Vinted repris');
  }));
  corps.querySelectorAll('[data-cocher]').forEach((b) => b.addEventListener('click', () => {
    sortirTache(b.closest('.tache'), () => {
      const tache = tachesPersoListe().find((x) => x.id === b.dataset.cocher);
      ecrireTachesPerso(tachesPersoListe().map((x) => (x.id === b.dataset.cocher ? T.cocher(x, ref()) : x)));
      if (tache && tache.repetition) animTaches.nouvelle = tache.id; // elle revient à sa prochaine date
      toast('Bien joué');
    });
  }));
  corps.querySelectorAll('[data-supprimer-tache]').forEach((b) => b.addEventListener('click', () => {
    const ligne = b.closest('.tache');
    const action = () => ecrireTachesPerso(tachesPersoListe().filter((x) => x.id !== b.dataset.supprimerTache));
    if (mouvementReduit()) return action();
    ligne.style.height = `${ligne.offsetHeight}px`;
    void ligne.offsetWidth;
    ligne.classList.add('replie', 'jetee');
    setTimeout(action, 300);
  }));
  $('#form-tache').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.texte.value.trim()) return;
    const id = nouvelId();
    animTaches.nouvelle = id;
    ecrireTachesPerso([...tachesPersoListe(), { id, texte: f.texte.value.trim(), echeance: f.echeance.value || null, repetition: f.repetition.value || null, fait: null }]);
    const champ = $('#form-tache [name=texte]');
    if (champ) champ.focus();
  });
}
function faireTache(action, cible) {
  const art = donnees.articles.find((a) => a.id === cible);
  if (action === 'deja-commandee' && art && art.coutAnnule) {
    // Déjà commandée : l'achat revient, compté une fois ; à la revente, rien à commander.
    const achat = art.coutAnnule.achat;
    if (!donnees.achats.some((x) => x.id === achat.id)) donnees.achats.push(achat);
    art.achatId = achat.id;
    art.prixAchat = totalAchat(achat);
    art.dateAchat = achat.date;
    art.origine = 'achat';
    delete art.coutAVenir;
    delete art.coutAnnule;
    sauver();
    toast('Noté : son coût est compté, rien à recommander');
    return;
  }
  if (action === 'commande' && art) {
    delete art.aCommander;
    sauver();
    toast('Commande Shein notée');
    if (art.coutAVenir || !(art.prixAchat > 0)) { fermerDialogue($('#dialogue-taches')); ouvrirOrigine(art); }
  } else if (action === 'retour' && art) { delete art.retourPossible; sauver(); toast('Noté : tu la revends'); }
  else if (action === 'origine' && art) { fermerDialogue($('#dialogue-taches')); ouvrirOrigine(art); }
  else if (action === 'trier') {
    const a = donnees.articles.find((x) => x.statut === 'en_vente' && x.origineAConfirmer);
    fermerDialogue($('#dialogue-taches'));
    if (a) ouvrirOrigine(a);
  } else if ((action === 'republier' || action === 'offre') && art) noterAnnonce(art, action);
  else if (action === 'repost' && art) { art.repostLe = ref(); sauver(); toast('Repost noté'); }
  else if (action === 'baisser' && art) baisserPrix(art);
  else if (action === 'urssaf') { fermerDialogue($('#dialogue-taches')); etat.vue = 'bilan'; rendre(); }
}
$('#bulle-taches').addEventListener('click', ouvrirTaches);

/** « Fait » sur une annonce : republiée ou offre envoyée aux favoris, notée à la date du jour. */
function noterAnnonce(art, action) {
  if (action === 'republier') art.republieLe = ref(); else art.offreLe = ref();
  sauver();
  toast(action === 'republier' ? 'Republication notée : Resold reliera la nouvelle annonce toute seule' : 'Offre notée : prochaine possible dans 7 jours');
}

// ---------- Détail du bénéfice : vente par vente, et journal Vinted ----------
function ouvrirDetailBenefice(periode) {
  const ventes = donnees.articles.filter((a) => a.statut === 'vendu' && C.dansPeriode(a.dateVente, periode))
    .sort((x, y) => (y.dateVente || '').localeCompare(x.dateVente || '') || (y.venduA || '').localeCompare(x.venduA || ''));
  const frais = donnees.depenses.filter((d) => C.dansPeriode(d.date, periode));
  const total = ventes.reduce((s, a) => s + C.margeArticle(a), 0) - frais.reduce((s, d) => s + (d.montant || 0), 0);
  const journal = lireListe(CLE_JOURNAL).slice(0, 40);
  $('#detail-benefice-corps').innerHTML = `
    <p class="note">Chaque vente de la période, avec ce qu’elle rapporte. Les ventes arrivées toutes seules de Vinted sont signalées.</p>
    <ul class="liste-frais">${ventes.map((a) => {
      const m = C.margeArticle(a);
      const marques = [a.venteAuto ? 'ajoutée depuis Vinted' : a.venteVinted ? 'reliée à Vinted' : 'saisie à la main', V.aCompleter(a) ? 'coût à compléter' : '', C.partGardee(a) < 1 ? `partagé ${Math.round(C.partGardee(a) * 100)} %` : ''].filter(Boolean).join(' · ');
      return `<li><span><strong>${esc(a.titre)}</strong><small>${dateFr(a.dateVente)} · vendu ${euros(a.prixVente)} · coût ${a.origine === 'perso' ? '0 €' : euros(a.prixAchat)} · ${marques}</small></span><span class="num ${m < 0 ? 'negatif' : ''}">${m >= 0 ? '+' : ''}${euros(m)}</span><span></span></li>`;
    }).join('') || '<li><span>Aucune vente sur la période.</span></li>'}
    ${frais.length ? frais.map((d) => `<li><span><strong>${esc(d.libelle || 'Frais')}</strong><small>${dateFr(d.date)} · frais</small></span><span class="num negatif">−${euros(d.montant)}</span><span></span></li>`).join('') : ''}
    </ul>
    <p class="detail-total">Bénéfice net : <strong>${euros(total)}</strong></p>
    <h3>Changements faits par la synchro Vinted</h3>
    ${journal.length ? `<ul class="journal-vinted">${journal.map((x) => `<li><small>${new Date(x.le).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small> ${esc(x.texte)}</li>`).join('')}</ul>` : '<p class="note">Rien encore : le journal note désormais chaque vente ajoutée, prix corrigé ou annonce importée.</p>'}`;
  $('#dialogue-detail-benefice').showModal();
}

// ---------- « D'où vient cet article ? » (à moi, partagé, acheté) ----------
function ouvrirOrigine(art) {
  if (!art) return;
  const dlg = $('#dialogue-origine');
  const f = $('#form-origine');
  f.reset();
  f.id.value = art.id;
  // Article Shein déjà vendu : on va droit à son coût.
  f.choix.value = art.coutAVenir && art.statut === 'vendu' ? 'achat' : '';
  $('#origine-titre').textContent = art.titre;
  const ph = sourcePhoto(art);
  $('#origine-photo').innerHTML = ph ? `<img src="${esc(ph)}" alt="" referrerpolicy="no-referrer">` : '';
  $('#origine-photo').hidden = !ph;
  $('#origine-sous').textContent = art.statut === 'vendu' ? `Vendu ${euros(art.prixVente)} le ${dateFr(art.dateVente)}` : `En vente à ${euros(art.prixAffiche)}`;
  f.date.value = ref();
  const prevu = art.coutPrevu || {};
  f.prix.value = prevu.prix || (Number.isFinite(art.prixAchat) && art.prixAchat > 0 ? art.prixAchat : '');
  f.port.value = prevu.port || '';
  f.protection.value = prevu.protection || '';
  f.dataset.mode = art.statut === 'vendu' ? 'reel' : 'prevu';
  if (art.coutAVenir && art.statut !== 'vendu') f.choix.value = 'achat';
  // Les autres articles qui pourraient être de la même commande (achats sans coût connu).
  // Les autres articles Shein vendus dont le coût manque : peut-être la même commande.
  const autres = donnees.articles.filter((a) => a.id !== art.id && a.statut === 'vendu' && (a.coutAVenir || a.origineAConfirmer || a.aCompleter)).slice(0, 15);
  $('#origine-commande').innerHTML = autres.length ? autres.map((a) => `<label class="ligne-commande"><input type="checkbox" value="${esc(a.id)}"><span>${esc(a.titre)}</span><span class="champ-euro"><input type="number" step="0.01" min="0" inputmode="decimal" placeholder="prix" data-prix-de="${esc(a.id)}" disabled></span></label>`).join('') : '<p class="note">Aucun autre article en attente.</p>';
  $('#origine-commande').querySelectorAll('input[type=checkbox]').forEach((c) => c.addEventListener('change', () => { const p = $(`[data-prix-de="${c.value}"]`); p.disabled = !c.checked; if (c.checked) p.focus(); }));
  // Une annonce en vente peut être le repost d'une vente Shein récente.
  const candidats = art.statut === 'en_vente' && !art.repostDe ? T.repostsEnAttente(donnees.articles, ref(), art.prixAffiche).slice(0, 6) : [];
  $('#origine-repost').hidden = !candidats.length;
  // Ou elle remplace une annonce qui dormait (masquée ou supprimée), titre changé.
  const remplacees = art.statut === 'en_vente' && art.annonceAuto && !art.repostDe ? PG.republicationsPossibles(art, donnees.articles, direct && direct.annonces, ref()).slice(0, 6) : [];
  $('#origine-remplace').hidden = !remplacees.length;
  $('#origine-remplace-liste').innerHTML = remplacees.map((a) => `<div class="ligne-remplace"><button type="button" class="ligne-repost" data-remplace="${esc(a.id)}">
      ${a.photoVinted ? `<img src="${esc(a.photoVinted)}" alt="" loading="lazy">` : '<span class="sans-photo"></span>'}
      <span><strong>${esc(a.titre)}</strong><small>${a.statut === 'retire' ? 'retirée' : 'masquée'} · ${euros(a.prixAffiche)}${a.coutAVenir ? ' · Shein' : ''}</small></span></button>
      <button type="button" class="icone-seule" data-oublier="${esc(a.id)}" aria-label="Supprimer ${esc(a.titre)} de Resold" title="Supprimer de Resold">${icone('poubelle')}</button></div>`).join('');
  $('#origine-repost-liste').innerHTML = candidats.map((a) => `<button type="button" class="ligne-repost" data-repost-de="${esc(a.id)}">
      ${a.photoVinted ? `<img src="${esc(a.photoVinted)}" alt="" loading="lazy">` : '<span class="sans-photo"></span>'}
      <span><strong>${esc(a.titre)}</strong><small>vendue ${dateFr(a.dateVente).slice(0, 5)} à ${euros(a.prixVente)}${a.prixVente === art.prixAffiche ? ' · même prix' : ''}</small></span></button>`).join('');
  majOrigine();
  dlg.showModal();
}
$('#origine-repost-liste').addEventListener('click', (e) => {
  const b = e.target.closest('[data-repost-de]');
  if (!b) return;
  const art = donnees.articles.find((a) => a.id === $('#form-origine').id.value);
  const modele = donnees.articles.find((a) => a.id === b.dataset.repostDe);
  if (!art || !modele) return;
  relierRepost(art, modele);
  sauver();
  fermerDialogue($('#dialogue-origine'));
  toast(`Repost de « ${modele.titre} » noté`);
});

$('#origine-remplace-liste').addEventListener('click', (e) => {
  const o = e.target.closest('[data-oublier]');
  if (o) {
    // Article masqué pour de bon : on le retire de Resold, avec ses doublons (même annonce, ou même titre au même prix).
    const cible = donnees.articles.find((a) => a.id === o.dataset.oublier);
    if (!cible) return;
    const t = V.normaliserTitre(cible.titre);
    const lot = donnees.articles.filter((a) => a.statut !== 'vendu' && (a.id === cible.id || (cible.annonceVinted && String(a.annonceVinted) === String(cible.annonceVinted)) || (V.normaliserTitre(a.titre) === t && a.prixAffiche === cible.prixAffiche && (a.statut === 'retire' || a.statut === cible.statut))));
    if (!confirm(`Supprimer « ${cible.titre} » de Resold${lot.length > 1 ? ` (et ${lot.length - 1} doublon${lot.length > 2 ? 's' : ''})` : ''} ? L’annonce sur Vinted n’est pas touchée.`)) return;
    const ids = new Set(lot.map((a) => a.id));
    donnees.articles = donnees.articles.filter((a) => !ids.has(a.id));
    for (const a of lot) if (photos.delete(a.id)) supprimerPhoto(a.id).catch(() => {});
    const annonces = lot.map((a) => a.annonceVinted).filter(Boolean).map(String);
    if (annonces.length) ecrireLocal(CLE_ANNONCES_IGNOREES, JSON.stringify([...lireListe(CLE_ANNONCES_IGNOREES), ...annonces].slice(-1000)));
    assurerAchats(donnees, nouvelId);
    sauver();
    o.closest('.ligne-remplace').remove();
    if (!$('#origine-remplace-liste').children.length) $('#origine-remplace').hidden = true;
    toast(lot.length > 1 ? `${lot.length} articles supprimés` : 'Article supprimé');
    return;
  }
  const b = e.target.closest('[data-remplace]');
  if (!b) return;
  const art = donnees.articles.find((a) => a.id === $('#form-origine').id.value);
  const ancien = donnees.articles.find((a) => a.id === b.dataset.remplace);
  if (!art || !ancien) return;
  remplacerAnnonce(ancien, art);
  sauver();
  fermerDialogue($('#dialogue-origine'));
  toast(`« ${ancien.titre} » suit maintenant sa nouvelle annonce`);
});

/**
 * Repost d'un article qui dormait (ancienne annonce masquée ou supprimée) :
 * l'article garde son origine, son coût et son historique, et prend la
 * nouvelle annonce (titre, prix, photo, date). L'article importé disparaît.
 */
function remplacerAnnonce(ancien, nouvel) {
  ancien.annoncesPrecedentes = [...(ancien.annoncesPrecedentes || []), String(ancien.annonceVinted)];
  ancien.annonceVinted = nouvel.annonceVinted;
  ancien.titre = nouvel.titre;
  ancien.prixAffiche = nouvel.prixAffiche;
  if (nouvel.photoVinted) ancien.photoVinted = nouvel.photoVinted;
  ancien.dateMiseEnLigne = nouvel.dateMiseEnLigne || ref();
  ancien.republieLe = ref();
  ancien.statut = 'en_vente';
  delete ancien.retireAuto;
  donnees.articles = donnees.articles.filter((a) => a.id !== nouvel.id);
  if (photos.delete(nouvel.id)) supprimerPhoto(nouvel.id).catch(() => {});
  journaliser(`Repost : « ${ancien.titre} » reprend la nouvelle annonce`);
}

/** Une annonce remise en ligne après une vente Shein : même origine, même coût prévu, repost coché. */
function relierRepost(art, modele) {
  const cout = modele.coutPrevu || (modele.prixAchat > 0 ? { prix: modele.prixAchat, port: 0, protection: 0 } : null);
  art.origine = 'achat';
  art.prixAchat = null;
  art.dateAchat = null;
  art.coutAVenir = true;
  if (cout) art.coutPrevu = cout;
  if (!art.categorie && modele.categorie) art.categorie = modele.categorie;
  art.repostDe = modele.id;
  delete art.origineAConfirmer; delete art.aCompleter; delete art.partGardee; delete art.achatId;
  modele.repostLe = ref();
}

function majOrigine() {
  const f = $('#form-origine');
  f.querySelectorAll('[data-choix]').forEach((b) => b.classList.toggle('actif', b.dataset.choix === f.choix.value));
  $('#origine-achat').hidden = f.choix.value !== 'achat';
  const prevu = f.dataset.mode === 'prevu';
  $('#origine-achat-titre').textContent = prevu ? 'Ce que Shein te coûtera (enregistré, compté seulement à la vente)' : 'Ce que Shein t’a coûté';
  $('#origine-achat').querySelectorAll('.si-reel').forEach((x) => { x.hidden = prevu; });
  $('#origine-achat [type=submit]').textContent = prevu ? 'Enregistrer' : 'Enregistrer le coût';
  f.querySelectorAll('[data-choix="shein"]').forEach((b) => b.classList.toggle('actif', f.choix.value === 'achat' || f.choix.value === 'shein'));
}
$('#form-origine').querySelectorAll('[data-choix]').forEach((b) => b.addEventListener('click', () => {
  const f = $('#form-origine');
  const art = donnees.articles.find((a) => a.id === f.id.value);
  // Shein : vendu, on demande son coût ; encore en vente, rien à compter.
  // Shein : on demande le prix et le port (prévus si en vente, réels si vendu).
  f.choix.value = b.dataset.choix === 'shein' && art ? 'achat' : b.dataset.choix;
  majOrigine();
  if (f.choix.value !== 'achat') f.requestSubmit();
  else setTimeout(() => f.prix.focus(), 50);
}));
$('#form-origine').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const art = donnees.articles.find((a) => a.id === f.id.value);
  if (!art || !f.choix.value) return;
  const nettoyer = (a) => { delete a.origineAConfirmer; delete a.aCompleter; delete a.coutAVenir; };
  if (f.choix.value === 'shein' || f.choix.value === 'apres') {
    // Shein, acheté seulement une fois vendu : aucun achat compté pour l'instant.
    art.origine = 'achat';
    art.prixAchat = null;
    art.dateAchat = null;
    art.coutAVenir = true;
    delete art.achatId; delete art.origineAConfirmer; delete art.aCompleter; delete art.partGardee;
    assurerAchats(donnees, nouvelId);
    sauver();
    fermerDialogue($('#dialogue-origine'));
    toast(art.statut === 'vendu' ? 'Noté : indique son coût dès que tu l’as acheté' : 'Noté : à la vente, Resold te demandera son coût Shein');
    return;
  }
  if (f.choix.value === 'moi' || f.choix.value === 'partage') {
    art.origine = 'perso';
    art.prixAchat = 0;
    if (f.choix.value === 'partage') art.partGardee = 50; else delete art.partGardee;
    nettoyer(art);
  } else if (f.dataset.mode === 'prevu') {
    // En vente : le coût Shein prévu est noté, rien n'est compté avant la vente.
    art.origine = 'achat';
    art.prixAchat = null;
    art.dateAchat = null;
    art.coutAVenir = true;
    const p = Number(f.prix.value);
    if (p > 0) art.coutPrevu = { prix: p, port: Number(f.port.value) || 0, protection: Number(f.protection.value) || 0 };
    else delete art.coutPrevu;
    delete art.achatId; delete art.partGardee; delete art.origineAConfirmer; delete art.aCompleter;
    assurerAchats(donnees, nouvelId);
    sauver();
    fermerDialogue($('#dialogue-origine'));
    toast(p > 0 ? 'Noté : coût Shein compté seulement à la vente' : 'Noté : son coût Shein sera demandé à la vente');
    return;
  } else {
    // Acheté : une commande (cet article, et d'autres cochés), port et protection répartis au prorata.
    const lignes = [{ art, prix: Number(f.prix.value) }];
    $('#origine-commande').querySelectorAll('input[type=checkbox]:checked').forEach((c) => {
      const a = donnees.articles.find((x) => x.id === c.value);
      const p = Number($(`[data-prix-de="${c.value}"]`).value);
      if (a) lignes.push({ art: a, prix: p });
    });
    if (lignes.some((l) => !(l.prix > 0))) { toast('Indique le prix Shein de chaque article de la commande'); return; }
    const port = Number(f.port.value) || 0;
    const protection = Number(f.protection.value) || 0;
    const couts = V.repartirCommande(lignes.map((l) => l.prix), port, protection);
    const achat = { id: nouvelId(), date: f.date.value || ref(), source: f.source.value || 'Shein', vendeur: '', notes: '', montantArticles: Math.round(lignes.reduce((s, l) => s + l.prix, 0) * 100) / 100, fraisPort: port, fraisProtection: protection };
    donnees.achats.push(achat);
    lignes.forEach((l, i) => {
      l.art.origine = 'achat';
      l.art.achatId = achat.id;
      l.art.prixAchat = couts[i];
      l.art.dateAchat = achat.date;
      delete l.art.partGardee;
      delete l.art.coutPrevu;
      nettoyer(l.art);
    });
  }
  sauver();
  fermerDialogue($('#dialogue-origine'));
  toast('C’est noté');
});
const heuresDepuis = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : Infinity);

/** Faut-il rappeler de synchroniser ou de sauvegarder ? Renvoie le rappel ou null. */
function rappelActuel() {
  if (donnees.exemple || !donnees.articles.length) return null;
  const reporte = lireLocal(CLE_RAPPEL);
  if (reporte && reporte > new Date().toISOString()) return null;
  const config = configSync();
  const modif = lireLocal(CLE_MODIF);
  if (config.jeton) {
    if (etatSync.statut === 'erreur') return { texte: `La synchronisation ne marche plus : ${etatSync.message}`, action: 'Voir', cible: 'donnees' };
    const enRetard = modif && (!config.derniere || modif > config.derniere) && heuresDepuis(modif) > 0.25;
    if (enRetard) return { texte: `Des modifications ne sont pas encore sur ton autre appareil (dernière synchro ${depuis(config.derniere)}).`, action: 'Synchroniser', cible: 'sync' };
    return null;
  }
  const sauvegarde = donnees.reglages.derniereSauvegarde;
  const modifieDepuis = !sauvegarde || (modif && modif.slice(0, 10) > sauvegarde);
  // Jamais sauvegardé : on le rappelle dès 3 articles. Sinon : 7 jours après la dernière sauvegarde, s'il y a du nouveau.
  const aRappeler = sauvegarde ? modifieDepuis && heuresDepuis(`${sauvegarde}T00:00:00`) > 24 * 7 : donnees.articles.length >= 3;
  if (aRappeler) {
    return { texte: 'Tes articles ne sont enregistrés que sur cet appareil. Active la synchro ou fais une sauvegarde.', action: 'Activer la synchro', cible: 'donnees', sauvegarde: true };
  }
  return null;
}

function rendreBandeau() {
  $('#bandeau-exemple').hidden = !donnees.exemple;
  const b = $('#bandeau');
  const r = rappelActuel();
  document.querySelector('[data-vue="donnees"]').classList.toggle('alerte', !!r);
  if (!r) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = `<span>${esc(r.texte)}</span>
    <span class="bandeau-actions">
      <button type="button" class="principal petit" id="rappel-action">${r.action}</button>
      ${r.sauvegarde ? '<button type="button" class="secondaire petit" id="rappel-sauver">Sauvegarder</button>' : ''}
      <button type="button" class="bouton-texte petit" id="rappel-plus-tard">Plus tard</button>
    </span>`;
  $('#rappel-action').addEventListener('click', () => {
    if (r.cible === 'sync') synchroniser({ manuel: true });
    else { etat.vue = 'donnees'; rendre(); }
  });
  if (r.sauvegarde) $('#rappel-sauver').addEventListener('click', exporterSauvegarde);
  $('#rappel-plus-tard').addEventListener('click', () => {
    ecrireLocal(CLE_RAPPEL, new Date(Date.now() + 3 * 86400000).toISOString());
    rendreBandeau();
  });
}

function rendreListes() {
  const uniques = (f) => [...new Set(donnees.articles.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  $('#liste-marques').innerHTML = uniques((a) => a.marque).map((v) => `<option value="${esc(v)}">`).join('');
  $('#liste-categories').innerHTML = uniques((a) => a.categorie).map((v) => `<option value="${esc(v)}">`).join('');
  const catDep = new Set(['Emballages', 'Boosts / mise en avant', 'Frais de port', 'Matériel', 'Transport', 'Autre']);
  donnees.depenses.forEach((d) => d.categorie && catDep.add(d.categorie));
  $('#liste-categories-depenses').innerHTML = [...catDep].map((v) => `<option value="${esc(v)}">`).join('');
}

// ---------- Tableau de bord ----------
// Du plus court au plus long ; « Perso » pour des dates précises.
const PERIODES = [
  ['aujourdhui', 'Aujourd’hui'],
  ['hier', 'Hier'],
  ['7j', '7j'],
  ['mois', 'Ce mois-ci'],
  ['90j', '90 jours'],
  ['1an', '1 an'],
  ['tout', 'Tout'],
  ['perso', 'Dates'],
];

const AIDES = {
  ca: 'Somme des prix de vente des articles vendus sur la période. Moyenne par jour : chiffre d’affaires ÷ nombre de jours de la période (jusqu’à aujourd’hui ; pour « Tout », depuis ta première donnée).',
  benefice: 'Prix de vente − prix d’achat (port et protection compris) − frais de vente des articles vendus sur la période. Moyenne par jour : bénéfice ÷ nombre de jours de la période. La marge est rapportée au chiffre d’affaires ; « ×2,9 » = prix de vente ÷ prix d’achat, en moyenne, sur les ventes dont le prix d’achat est connu.',
  panier: 'Chiffre d’affaires ÷ nombre de ventes.',
  delai: 'Jours entre la mise en ligne (à défaut l’achat) et la vente. La médiane est moins sensible aux articles restés très longtemps.',
  taux: 'Ventes de la période ÷ (ventes de la période + articles encore en vente à la fin de la période).',
  stockEnVente: 'Articles actuellement en vente, et la somme de leurs prix affichés.',
  totalAchats: 'Tout ce que tu as payé pour tes achats : prix, frais de port et protection acheteur.',
  achats: 'Somme des prix d’achat des articles achetés sur la période, vendus ou non.',
  enLigne: 'Nombre d’articles mis en ligne sur la période.',
  stock: 'Articles ni vendus ni retirés, classés par ancienneté depuis leur mise en ligne (à défaut leur achat).',
  capital: 'Somme des prix d’achat du stock : l’argent « bloqué » dans les articles pas encore vendus.',
};

/** Carte d'indicateur. o : { cle, libelle, icone, valeur, sous, classe, extra, outils, negatif } */
function kpi(o) {
  return `<div class="kpi ${o.classe || ''}">
    ${o.avant || ''}
    <div class="kpi-tete">
      <span class="libelle">${o.libelle}${o.cle ? `<button type="button" class="aide" data-aide="${o.cle}" aria-expanded="false" aria-label="Explication : ${o.libelle}">?</button>` : ''}</span>
      <span class="kpi-outils">${o.outils || ''}${o.icone ? `<span class="puce">${icone(o.icone)}</span>` : ''}</span>
    </div>
    <div class="kpi-valeur ${o.negatif ? 'negatif' : ''}"${o.anim && Number.isFinite(o.anim.v) ? ` data-anim="${o.anim.v}" data-format="${o.anim.f}"` : ''}>${o.valeur}</div>
    ${o.sous ? `<div class="kpi-sous">${o.sous}</div>` : ''}
    ${o.extra || ''}
  </div>`;
}

// Compatibilité avec le bilan annuel.
function tuile(libelle, valeur, aide = '', classe = '') {
  return kpi({ libelle, valeur, sous: aide, negatif: classe.includes('negatif') });
}

function brancherAides(racine) {
  racine.querySelectorAll('.aide').forEach((b) => b.addEventListener('click', () => {
    const carte = b.closest('.kpi, .carte');
    const ouverte = carte.querySelector('.bulle-aide');
    if (ouverte) { ouverte.remove(); b.setAttribute('aria-expanded', 'false'); return; }
    const bulle = document.createElement('div');
    bulle.className = 'bulle-aide';
    bulle.textContent = AIDES[b.dataset.aide];
    carte.querySelector('.kpi-tete, .carte-tete').after(bulle);
    b.setAttribute('aria-expanded', 'true');
  }));
}

// ---------- Objectif du mois ----------
const MOIS_NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Demi-cercle de jauge en SVG (0 à 100 %, au-delà la jauge reste pleine). */
function demiJauge(ratio) {
  const r = Math.max(0, Math.min(1, ratio || 0));
  const angle = Math.PI * (1 - r);
  const x = 50 + 40 * Math.cos(angle);
  const y = 50 - 40 * Math.sin(angle);
  const arc = r > 0 ? `<path class="jauge-plein" d="M10 50 A40 40 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}" />` : '';
  return `<svg class="demi-jauge" viewBox="0 0 100 56" aria-hidden="true">
    <path class="jauge-fond" d="M10 50 A40 40 0 0 1 90 50" />${arc}
    <text x="50" y="49" text-anchor="middle">${Math.round((ratio || 0) * 100)}%</text>
  </svg>`;
}

function carteObjectif(r) {
  const mois = r.slice(0, 7);
  const objectif = C.objectifDe(donnees.reglages, mois);
  const o = C.objectifDuMois(donnees.articles, donnees.depenses, objectif, r);
  const precedent = C.objectifPrecedent(donnees.reglages, mois);
  const nomMois = MOIS_NOMS[Number(r.slice(5, 7)) - 1];
  if (etat.editionObjectif || !o) {
    if (!o && !etat.editionObjectif) {
      if (precedent) {
        const nomPrec = MOIS_NOMS[Number(precedent.mois.slice(5)) - 1];
        return `<div class="objectif-vide">${demiJauge(0)}<span><strong>Objectif de ${nomMois}</strong><small>Celui ${/^[aeiouy]/.test(nomPrec) ? 'd’' : 'de '}${nomPrec} était de ${euros(precedent.montant)} (${precedent.type === 'ca' ? 'CA' : 'bénéfice'}).</small>
          <span class="objectif-actions"><button type="button" class="principal petit" id="reprendre-objectif">Reprendre ${euros(precedent.montant)}</button><button type="button" class="bouton-texte petit" id="ouvrir-objectif">Autre montant</button></span></span></div>`;
      }
      return `<button type="button" class="objectif-vide" id="ouvrir-objectif">${demiJauge(0)}<span><strong>Fixe-toi un objectif pour ${nomMois}</strong><small>Il vaut pour ce mois-ci : une jauge suit ta progression ici et sur le widget.</small></span></button>`;
    }
    const type = (objectif && objectif.type) || (precedent && precedent.type) || 'benefice';
    return `<form class="objectif carte" id="form-objectif">
      <span class="libelle">Objectif de ${nomMois}</span>
      <div class="choix-statut" role="radiogroup">
        ${Object.entries(C.TYPES_OBJECTIF).map(([v, l]) => `<button type="button" data-type-objectif="${v}" class="${v === type ? 'actif' : ''}">${l}</button>`).join('')}
      </div>
      <input type="hidden" name="type" value="${type}">
      <div class="ligne-sync">
        <span class="champ-euro" style="flex:1"><input name="montant" type="number" min="1" step="1" inputmode="numeric" placeholder="ex. 300" value="${objectif && objectif.montant ? objectif.montant : ''}" aria-label="Montant de l’objectif"></span>
        <button type="submit" class="principal">Enregistrer</button>
      </div>
      <p class="note">Les notifications (objectif atteint, annonces qui dorment, bilans…) passent par le widget Resold de Scriptable.</p>
      <div class="actions">
        <button type="button" class="bouton-texte" id="annuler-objectif">Annuler</button>
        ${o ? '<button type="button" class="bouton-texte danger-texte" id="retirer-objectif">Retirer l’objectif</button>' : ''}
      </div>
    </form>`;
  }
  const detail = o.atteint
    ? `Atteint 🎉${o.valeur > o.cible ? ` · +${euros(o.valeur - o.cible)}` : ''}`
    : `Encore ${euros(o.reste)} · ${o.joursRestants === 0 ? 'dernier jour' : `${o.joursRestants} j restant${o.joursRestants > 1 ? 's' : ''}`}`;
  return `<button type="button" class="objectif-compact ${o.atteint ? 'atteint' : ''}" id="ouvrir-objectif" aria-label="Objectif de ${nomMois} : ${Math.round(o.ratio * 100)} %, modifier">
    ${demiJauge(o.ratio)}
    <span class="objectif-texte">
      <span class="libelle">Objectif ${nomMois} · ${o.type === 'ca' ? 'CA' : 'bénéfice'}</span>
      <span class="objectif-valeurs"><strong>${euros(o.valeur)}</strong> sur ${euros(o.cible)}</span>
      <small>${detail}</small>
    </span>
  </button>`;
}

const CLE_FETE = 'vinted-dashboard:objectif-fete';

function brancherObjectif(vue) {
  const moisCourant = ref().slice(0, 7);
  const fixer = (type, montant) => {
    donnees.reglages.objectifs = donnees.reglages.objectifs || {};
    donnees.reglages.objectifs[moisCourant] = { type, montant, maj: new Date().toISOString() };
    etat.editionObjectif = false;
    sauver();
  };
  const ouvrir = $('#ouvrir-objectif', vue);
  if (ouvrir) ouvrir.addEventListener('click', () => { etat.editionObjectif = true; rendre(); });
  const reprendre = $('#reprendre-objectif', vue);
  if (reprendre) reprendre.addEventListener('click', () => {
    const p = C.objectifPrecedent(donnees.reglages, moisCourant);
    fixer(p.type, p.montant);
    toast('Objectif repris pour ce mois');
  });
  const f = $('#form-objectif', vue);
  if (!f) return;
  f.querySelectorAll('[data-type-objectif]').forEach((b) => b.addEventListener('click', () => {
    f.type.value = b.dataset.typeObjectif;
    f.querySelectorAll('[data-type-objectif]').forEach((x) => x.classList.toggle('actif', x === b));
  }));
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const montant = Number(f.montant.value);
    if (!(montant > 0)) { f.montant.focus(); return; }
    fixer(f.type.value, montant);
    toast('Objectif enregistré pour ce mois');
  });
  $('#annuler-objectif', vue).addEventListener('click', () => { etat.editionObjectif = false; rendre(); });
  const retirer = $('#retirer-objectif', vue);
  if (retirer) retirer.addEventListener('click', () => {
    fixer('benefice', 0);
  });

}

/**
 * Objectif atteint ? Une fête dans l'application, une seule fois par mois
 * (la notification sur le téléphone, elle, vient du widget).
 * Appelée à chaque affichage : couvre aussi l'objectif atteint depuis l'autre
 * appareil (la fête arrive à l'ouverture, après la synchro).
 */
function verifierObjectif() {
  if (donnees.exemple) return;
  const o = C.objectifDuMois(donnees.articles, donnees.depenses, C.objectifDe(donnees.reglages, ref().slice(0, 7)), ref());
  if (!o || !o.atteint || lireLocal(CLE_FETE) === o.mois) return;
  ecrireLocal(CLE_FETE, o.mois);
  const mois = MOIS_NOMS[Number(o.mois.slice(5)) - 1];
  setTimeout(() => {
    feuDArtifice();
    toast(`Objectif de ${mois} atteint ! ${euros(o.valeur)} sur ${euros(o.cible)}`);
  }, 600);

}

const jauge = (ratio) => `<div class="jauge"><span style="width:${Math.max(0, Math.min(1, ratio || 0)) * 100}%"></span></div>`;
const fmtCoef = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function rendreTableau() {
  const vue = $('#vue-tableau');
  if (!donnees.articles.length && !donnees.depenses.length) {
    vue.innerHTML = `
      <div class="accueil carte">
        <h2>Bienvenue</h2>
        <p>Ajoute un article avec « Nouvel article » : ce que tu l’as payé et le prix de ton annonce. Il apparaît dans <strong>Articles → En vente</strong>, et quand il part, un toucher sur « Vendu » suffit.</p>
        <div class="actions">
          <button type="button" class="principal" id="acc-ajouter">${icone('plus')}Nouvel article</button>
          <button type="button" class="secondaire" id="acc-importer">Importer un CSV</button>
          <button type="button" class="secondaire" id="acc-exemple">Voir avec des données d'exemple</button>
        </div>
      </div>`;
    $('#acc-ajouter').addEventListener('click', () => ouvrirArticle());
    $('#acc-importer').addEventListener('click', () => { etat.vue = 'donnees'; rendre(); });
    $('#acc-exemple').addEventListener('click', () => {
      donnees = assurerAchats({ ...donneesVides(), ...donneesExemple(ref(), nouvelId), exemple: true }, nouvelId);
      photo = instantane(donnees); // les exemples ne sont pas des modifications à synchroniser
      sauver();
    });
    return;
  }

  const r = ref();
  const periode = C.bornesPeriode(etat.periode, r, etat.perso);
  const k = C.indicateurs(donnees.articles, donnees.depenses, periode, r);
  const s = C.stock(donnees.articles, r);
  const nbEnLigne = donnees.articles.filter((a) => C.dansPeriode(a.dateMiseEnLigne, periode)).length;
  const nbAchetes = donnees.articles.filter((a) => C.dansPeriode(a.dateAchat, periode)).length;
  const nbJours = C.joursDePeriode(donnees.articles, donnees.depenses, periode, r);
  const nbProvisoires = donnees.articles.filter((a) => a.statut === 'vendu' && V.aCompleter(a) && C.dansPeriode(a.dateVente, periode)).length;

  let mois = C.moisDePeriode(donnees.articles, donnees.depenses, periode, r);
  if (mois.length < 3) {
    // Période courte : on montre les 12 mois qui se terminent avec elle.
    const fin = mois[mois.length - 1] || r.slice(0, 7);
    const [a, m] = fin.split('-').map(Number);
    const debut = m === 12 ? `${a}-01-01` : `${a - 1}-${String(m + 1).padStart(2, '0')}-01`;
    mois = C.moisEntre(debut, `${fin}-01`);
  }
  if (mois.length > 36) mois = mois.slice(-36);
  const serie = C.serieMensuelle(donnees.articles, donnees.depenses, mois);
  const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
  const temps = C.resumeTemporel(donnees.articles, donnees.depenses, r);
  const vueChiffres = etat.vueChiffres || 'jours';

  // Bénéfice : la grande carte.
  // Carte allégée : le détail complet vit dans le plein écran et « Voir le détail ».
  const lignesBenef = [
    nbProvisoires ? `<div class="kpi-sous provisoire">Provisoire · ${pluriel(nbProvisoires, 'vente')} à compléter</div>` : '',
    `<div class="benef-trio">
      <div><span>CA</span><b>${euros(k.ca)}</b></div>
      <div><span>Marge</span><b>${pct(k.tauxBeneficeNet)}</b></div>
      <div><span>${k.coefficient !== null ? 'Coef.' : 'Ventes'}</span><b>${k.coefficient !== null ? `×${fmtCoef.format(k.coefficient)}` : k.nbVentes}</b></div>
    </div>`,
    jauge(k.tauxBeneficeNet),
    k.nbSansCout ? `<div class="kpi-sous"><span class="fort">${pluriel(k.nbSansCout, 'vente')} sans prix d’achat</span> (comptée${k.nbSansCout > 1 ? 's' : ''} à 0 €)</div>` : '',
    `<div class="kpi-sous discret pied">${k.coefficient !== null ? `${pluriel(k.nbVentes, 'vente')} · ` : ''}après tous les frais · <button type="button" class="bouton-texte petit" id="detail-benefice">Voir le détail</button></div>`,
  ].join('');

  const ecranBenef = etat.beneficePleinEcran ? ecranBenefice(r, periode, k) : '';

  // Stock : segments par ancienneté, du plus récent (accent plein) au plus ancien (accent pâle).
  const opacites = [100, 70, 45, 25];
  const couleurSeg = (i) => `color-mix(in srgb, var(--accent) ${opacites[i]}%, var(--surface-2))`;
  const totalSeg = s.tranches.reduce((t, x) => t + x.nb, 0) || 1;

  vue.innerHTML = `
    ${ecranBenef}
    ${carteObjectif(r)}
    ${carteVinted(r)}
    <div class="barre-filtres">
      <div class="pilules" role="group" aria-label="Période">
        ${PERIODES.map(([v, l]) => `<button type="button" class="pilule ${v === etat.periode ? 'active' : ''}" data-periode="${v}">${v === 'perso' ? icone('calendrier') : ''}${l}</button>`).join('')}
      </div>
      <span id="perso" class="choix-dates" ${etat.periode === 'perso' ? '' : 'hidden'}>${champsDates('perso')}</span>
      <span class="pousse">
        <span class="periode-texte">${periode.debut ? (periode.debut === periode.fin ? dateFr(periode.debut) : `${dateFr(periode.debut)} → ${dateFr(periode.fin)}`) : 'Toutes les données'}</span>
        <button type="button" class="principal" id="ajouter-rapide">${icone('plus')}Nouvel article</button>
      </span>
    </div>

    <div class="kpis">
      ${kpi({
        cle: 'benefice', libelle: 'Bénéfice net', icone: 'euro', classe: 'pleine',
        valeur: euros(k.beneficeNet), anim: { v: k.beneficeNet, f: 'euro' }, negatif: k.beneficeNet < 0, extra: lignesBenef,
        outils: `<button type="button" class="oeil" id="masquer" aria-pressed="${etat.masque}" title="${etat.masque ? 'Afficher' : 'Masquer'} les montants">${icone(etat.masque ? 'oeilBarre' : 'oeil')}</button><button type="button" class="icone-seule bouton-plein-ecran" id="plein-ecran-benefice" aria-label="Afficher en plein écran" title="Plein écran">${icone('agrandir')}</button>`,
      })}
    </div>

    <div class="carte carte-chiffres ${etat.chiffresPleinEcran ? 'plein-ecran' : ''}" id="carte-chiffres">
      <div class="carte-tete">
        <h2>Tes chiffres</h2>
        <button type="button" class="icone-seule bouton-plein-ecran" id="plein-ecran-chiffres" aria-label="${etat.chiffresPleinEcran ? 'Quitter le plein écran' : 'Afficher en plein écran'}" title="${etat.chiffresPleinEcran ? 'Quitter le plein écran' : 'Plein écran'}">${icone(etat.chiffresPleinEcran ? 'reduire' : 'agrandir')}</button>
        <div class="legende"><span><i class="pastille serie-1"></i>Chiffre d’affaires</span><span><i class="pastille serie-2"></i>Bénéfice net</span></div>
      </div>
      <div class="chiffres-temps lignes-temps">
        ${[['jour', 'Aujourd’hui'], ['semaine', 'Cette semaine'], ['mois', 'Ce mois'], ['total', 'Depuis le début']].map(([cle, nom]) => {
          const b = temps[cle];
          // Une ligne fine par période : bénéfice en grand à droite, CA et ventes à gauche, part gardée en jauge.
          const part = b.ca > 0 ? Math.max(0, Math.min(100, Math.round((b.beneficeNet / b.ca) * 100))) : 0;
          return `<div class="ligne-temps"><div class="lt-gauche"><span class="libelle">${nom}</span><small>${b.nbVentes} vente${b.nbVentes > 1 ? 's' : ''} · <b>${euros(b.ca)}</b> de CA</small></div><div class="lt-droite"><strong class="${b.beneficeNet < 0 ? 'negatif' : ''}">${euros(b.beneficeNet)}</strong><span class="lt-part" title="Part du CA qui reste en bénéfice"><i style="width:${part}%"></i></span><small>${b.ca > 0 ? `${part} % de marge` : '—'}</small></div></div>`;
        }).join('')}
      </div>
      <div class="pilules onglets-graphe" role="group" aria-label="Graphique">
        ${[['jours', 'Par jour'], ['semaines', 'Par semaine'], ['mois', 'Par mois'], ['total', 'Cumul total']].map(([v, l]) => `<button type="button" class="pilule ${v === vueChiffres ? 'active' : ''}" data-chiffres="${v}">${l}</button>`).join('')}
      </div>
      <div id="graphe-mois"></div>
      <details id="tableau-chiffres" ${vueChiffres === 'mois' ? '' : 'hidden'}><summary>Voir le tableau</summary>${tableauMensuel(serie, false)}</details>
    </div>

    <div class="kpis">
      ${kpi({ cle: 'ca', libelle: 'Chiffre d’affaires', icone: 'tendance', valeur: euros(k.ca), anim: { v: k.ca, f: 'euro' }, sous: `sur ${pluriel(k.nbVentes, 'vente')} · moyenne <span class="fort">${euros(k.ca / nbJours)}</span> par jour${k.partReversee ? ` · dont ${euros(k.partReversee)} pour ta copine` : ''}` })}
      ${kpi({ cle: 'panier', libelle: 'Panier moyen', icone: 'panier', valeur: euros(k.panierMoyen), anim: { v: k.panierMoyen, f: 'euro' }, sous: `sur ${pluriel(k.nbVentes, 'vente')} · marge moyenne <span class="fort">${euros(k.margeMoyenne)}</span>` })}
      ${kpi({ cle: 'delai', libelle: 'Délai de vente', icone: 'horloge', valeur: jours(k.delaiMedian), sous: `médiane · moyenne <span class="fort">${jours(k.delaiMoyen)}</span>` })}
      ${kpi({ cle: 'taux', libelle: 'Taux de vente', icone: 'pourcent', valeur: pct(k.tauxVente), anim: { v: k.tauxVente, f: 'pct' }, extra: jauge(k.tauxVente) })}
      ${kpi({ cle: 'stockEnVente', libelle: 'En vente', icone: 'boite', valeur: String(s.nb), anim: { v: s.nb, f: 'nb' }, sous: `${euros(s.valeurAffichee)} affichés` })}
      ${kpi({ cle: 'achats', libelle: 'Achats', icone: 'sac', valeur: euros(k.achatsPeriode), anim: { v: k.achatsPeriode, f: 'euro' }, sous: `${pluriel(nbAchetes, 'article')} acheté${nbAchetes > 1 ? 's' : ''}` })}
      ${kpi({ cle: 'enLigne', libelle: 'Mises en ligne', icone: 'mise', valeur: String(nbEnLigne), anim: { v: nbEnLigne, f: 'nb' }, sous: 'nouvelles annonces', classe: 'large' })}
    </div>

    <h2 class="titre-section">Stock actuel</h2>
    <div class="carte">
      <div class="carte-tete">
        <h2 class="libelle" style="display:flex;gap:6px;align-items:center">Stock<button type="button" class="aide" data-aide="stock" aria-expanded="false" aria-label="Explication : stock">?</button></h2>
        <span class="puce">${icone('boite')}</span>
      </div>
      <div class="stock">
        <div>
          <div class="stock-nombre"><span class="kpi-valeur">${s.nb}</span><span class="kpi-sous">article${s.nb > 1 ? 's' : ''} · ${s.nbEnLigne} en ligne${s.nbPasEnLigne ? ` · ${s.nbPasEnLigne} pas encore en ligne` : ''}</span></div>
          <div class="segments">${s.tranches.filter((t) => t.nb).map((t) => `<span style="flex:${t.nb / totalSeg};background:${couleurSeg(s.tranches.indexOf(t))}" title="${t.libelle} : ${t.nb}"></span>`).join('') || '<span style="flex:1;background:var(--surface-2)"></span>'}</div>
          <div class="legende-stock">
            ${s.tranches.map((t, i) => `<span class="element"><span class="carre" style="background:${couleurSeg(i)}"></span>${t.libelle.replace(' jours', ' j').replace('Moins de', '&lt;').replace(' et plus', ' et +')} <span class="nb">${t.nb}</span></span>`).join('')}
          </div>
          <div class="kpi-sous discret" style="margin-top:14px">Valeur affichée ${euros(s.valeurAffichee)} · ancienneté moyenne ${jours(s.ageMoyen)}${s.sansDate ? ` · ${s.sansDate} sans date` : ''}</div>
        </div>
        <div class="encart">
          <span class="libelle" style="display:flex;gap:6px;align-items:center">Capital immobilisé<button type="button" class="aide" data-aide="capital" aria-expanded="false" aria-label="Explication : capital immobilisé">?</button></span>
          <span class="kpi-valeur">${euros(s.capital)}</span>
          <span class="kpi-sous">Marge potentielle <span class="fort-neutre">${euros(s.margePotentielle)}</span><br><span class="discret">si tout part au prix affiché</span></span>
        </div>
      </div>
    </div>
    <div class="carte">
      <h2>Les plus anciens en stock</h2>
      ${s.plusAnciens.length ? `<div class="defile"><table class="tableau compact"><thead><tr><th>Article</th><th class="num">Âge</th><th class="num">Achat</th><th class="num">Affiché</th></tr></thead><tbody>
        ${s.plusAnciens.map((a) => `<tr><td>${esc(a.titre)}<div class="sous">${esc([a.marque, a.categorie].filter(Boolean).join(' · '))}</div></td><td class="num">${a.age} j</td><td class="num">${euros(a.prixAchat)}</td><td class="num">${euros(a.prixAffiche)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="vide">Aucun article en stock.</p>'}
    </div>

    <h2 class="titre-section">Ce qui se vend le mieux <small>· ventes de la période</small></h2>
    <div class="deux-colonnes">
      <div class="carte"><h2>Par catégorie</h2>${tableauGroupe(C.parGroupe(donnees.articles, 'categorie', periode, r))}</div>
      <div class="carte"><h2>Par marque</h2>${tableauGroupe(C.parGroupe(donnees.articles, 'marque', periode, r))}</div>
    </div>`;

  dessinerChiffres(vueChiffres, serie, r);
  $('#plein-ecran-benefice').addEventListener('click', () => { etat.beneficePleinEcran = true; etat.ebAnimer = true; rendre(); });
  if (etat.beneficePleinEcran) brancherEcranBenefice(vue);
  $('#plein-ecran-chiffres').addEventListener('click', () => {
    etat.chiffresPleinEcran = !etat.chiffresPleinEcran;
    rendre();
  });
  vue.querySelectorAll('[data-chiffres]').forEach((b) => b.addEventListener('click', () => {
    etat.vueChiffres = b.dataset.chiffres;
    vue.querySelectorAll('[data-chiffres]').forEach((x) => x.classList.toggle('active', x === b));
    $('#tableau-chiffres').hidden = etat.vueChiffres !== 'mois';
    dessinerChiffres(etat.vueChiffres, serie, r);
  }));


  brancherAides(vue);
  brancherObjectif(vue);
  vue.querySelectorAll('[data-periode]').forEach((b) => b.addEventListener('click', () => { choisirPeriode(b.dataset.periode); rendre(); }));
  brancherVinted(vue);
  const det = vue.querySelector('#detail-benefice');
  if (det) det.addEventListener('click', () => ouvrirDetailBenefice(periode));
  brancherDates(vue, 'perso');
  const pActive = vue.querySelector('.barre-filtres .pilule.active');
  if (pActive && etat.periode === 'perso') pActive.parentElement.scrollLeft = pActive.offsetLeft - 16; // « Dates » reste visible
  $('#ajouter-rapide').addEventListener('click', () => ouvrirArticle());
  $('#masquer').addEventListener('click', () => {
    etat.masque = !etat.masque;
    try { localStorage.setItem('vinted-dashboard:masque', etat.masque ? '1' : ''); } catch { /* sans gravité */ }
    rendre();
  });
}

const JOURS_COURTS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];

// ---------- Bénéfice net en plein écran ----------
const MOIS_COURTS_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const dateCourte = (iso) => `${Number(iso.slice(8, 10))} ${MOIS_COURTS_FR[Number(iso.slice(5, 7)) - 1]}`;

/** Le repère de la période : objectif du plan (par jour), ou objectif du mois réglé. */
/** Choisir une période ; « Dates » s'ouvre sur le mois en cours si rien n'est encore choisi. */
function choisirPeriode(nom) {
  etat.periode = nom;
  if (nom === 'perso' && !etat.perso.debut) {
    const r = ref();
    etat.perso = { debut: `${r.slice(0, 8)}01`, fin: r };
    garderDates();
  }
}
function garderDates() {
  try { localStorage.setItem('vinted-dashboard:perso', JSON.stringify(etat.perso)); } catch { /* sans gravité */ }
}
/** Les deux champs « Du … au … » de la période choisie. */
function champsDates(pre) {
  return `<label><span>Du</span><input type="date" id="${pre}-debut" value="${esc(etat.perso.debut)}" max="${esc(etat.perso.fin || ref())}"></label>
    <label><span>au</span><input type="date" id="${pre}-fin" value="${esc(etat.perso.fin)}" min="${esc(etat.perso.debut)}"></label>`;
}
function brancherDates(racine, pre, avant = () => {}) {
  const d = racine.querySelector(`#${pre}-debut`);
  const f = racine.querySelector(`#${pre}-fin`);
  if (!d || !f) return;
  const maj = () => {
    let debut = d.value;
    let fin = f.value || ref();
    if (debut && debut > fin) [debut, fin] = [fin, debut];
    etat.perso = { debut, fin };
    garderDates();
    avant();
    rendre();
  };
  d.addEventListener('change', maj);
  f.addEventListener('change', maj);
}

function repereBenefice(r, periode) {
  const plan = planActuel();
  const parJour = plan && plan.objectifJour > 0 ? plan.objectifJour : null;
  if (etat.periode === 'mois') {
    const o = C.objectifDe(donnees.reglages, r.slice(0, 7));
    if (o && o.montant > 0 && o.type !== 'ca') return { cible: o.montant, libelle: `objectif de ${MOIS_NOMS[Number(r.slice(5, 7)) - 1]}` };
  }
  if (!parJour || !periode.debut) return null;
  const n = C.joursEntre(periode.debut, periode.fin) + 1;
  if (n > 31) return null;
  return { cible: parJour * n, libelle: n === 1 ? 'objectif du jour' : `objectif sur ${n} jours` };
}

/** La même durée juste avant, pour comparer (le mois en cours : même tranche du mois d'avant). */
function periodePrecedente(r, periode) {
  if (!periode.debut) return null;
  const fin = periode.fin > r ? r : periode.fin;
  const n = C.joursEntre(periode.debut, fin) + 1;
  if (etat.periode === 'mois') {
    const [a, m] = r.split('-').map(Number);
    const debut = m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, '0')}-01`;
    const finP = C.ajouterJoursIso(debut, n - 1);
    return { debut, fin: finP, libelle: `1–${Number(finP.slice(8, 10))} ${MOIS_COURTS_FR[Number(debut.slice(5, 7)) - 1]}` };
  }
  const libelles = { aujourdhui: 'hier', hier: 'avant-hier' };
  return { debut: C.ajouterJoursIso(periode.debut, -n), fin: C.ajouterJoursIso(periode.debut, -1), libelle: libelles[etat.periode] || `${n} j d’avant` };
}

function ecranBenefice(r, periode, k) {
  const benef = k.beneficeNet;
  const repere = repereBenefice(r, periode);
  // Pas de comparaison avec une période d'avant le début de l'activité.
  const debutActivite = C.moisDebutActivite(donnees.articles, donnees.depenses);
  const p0 = periodePrecedente(r, periode);
  const prec = p0 && debutActivite && p0.fin.slice(0, 7) >= debutActivite ? p0 : null;
  const avant = prec ? C.bilanPeriode(donnees.articles, donnees.depenses, prec.debut, prec.fin).beneficeNet : null;
  const delta = avant === null ? null : benef - avant;

  // Anneau : part de l'objectif, à défaut la marge.
  const ratio = repere ? benef / repere.cible : k.tauxBeneficeNet;
  const rempli = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const R = 118;
  const tour = 2 * Math.PI * R;
  const legende = repere
    ? (benef >= repere.cible
      ? `<strong>${pct(ratio)}</strong> de l’${repere.libelle} · atteint 🎉`
      : `<strong>${pct(ratio)}</strong> de l’${repere.libelle} · encore ${euros(repere.cible - benef)}`)
    : `marge <strong>${pct(k.tauxBeneficeNet)}</strong> du chiffre d’affaires`;

  // Barres : bénéfice jour par jour, la période (au moins 14 jours, au plus 31).
  const finPeriode = periode.fin > r ? r : periode.fin;
  // Jour choisi en touchant une barre : le graphique garde la même fenêtre.
  const fen = etat.ebFenetre && etat.periode === 'perso' && periode.debut === periode.fin ? etat.ebFenetre : null;
  const finBarres = fen ? fen.fin : finPeriode;
  const nPeriode = periode.debut ? C.joursEntre(periode.debut, finPeriode) + 1 : 31;
  const nBarres = fen ? fen.n : Math.max(14, Math.min(31, nPeriode));
  const jours = C.serieJours(donnees.articles, donnees.depenses, finBarres === '9999-12-31' ? r : finBarres, nBarres);
  const max = Math.max(1, ...jours.map((j) => Math.abs(j.beneficeNet)));
  const barres = jours.map((j, i) => {
    const h = Math.max(j.beneficeNet ? 6 : 2, (Math.abs(j.beneficeNet) / max) * 100);
    const dans = !periode.debut || (j.cle >= periode.debut && j.cle <= periode.fin);
    return `<span class="eb-barre${dans ? ' dans' : ''}${j.beneficeNet < 0 ? ' negatif' : ''}${j.cle === r ? ' auj' : ''}" role="button" tabindex="0" data-eb-jour="${j.cle}" style="--h:${h.toFixed(1)}%;--i:${i}" title="${dateCourte(j.cle)} · ${euros(j.beneficeNet)}" aria-label="Voir le ${dateCourte(j.cle)}"></span>`;
  }).join('');
  const meilleur = jours.reduce((b, j) => (j.beneficeNet > b.beneficeNet ? j : b), jours[0]);

  const texteperiode = periode.debut ? (periode.debut === periode.fin ? dateCourte(periode.debut) : `${dateCourte(periode.debut)} → ${dateCourte(finPeriode)}`) : 'Depuis le début';
  const tuile = (lib, val, sous = '') => `<div class="eb-tuile"><span>${lib}</span><strong>${val}</strong>${sous ? `<small>${sous}</small>` : ''}</div>`;

  return `<div class="ecran-benef${etat.ebAnimer ? ' anime' : ''}" role="dialog" aria-modal="true" aria-label="Bénéfice net en plein écran">
    <div class="eb-fond" aria-hidden="true"><i></i><i></i></div>
    <header class="eb-tete">
      <div class="eb-titre"><span class="eb-sur">Bénéfice net</span><span class="eb-periode">${esc(texteperiode)}</span></div>
      <div class="eb-outils">
        <button type="button" class="eb-rond" id="eb-masquer" aria-pressed="${etat.masque}" title="${etat.masque ? 'Afficher' : 'Masquer'} les montants">${icone(etat.masque ? 'oeilBarre' : 'oeil')}</button>
        <button type="button" class="eb-rond" id="eb-fermer" aria-label="Fermer le plein écran" title="Fermer">${icone('reduire')}</button>
      </div>
    </header>
    <div class="pilules eb-pilules" role="group" aria-label="Période">
      ${PERIODES.map(([v, l]) => `<button type="button" class="pilule ${v === etat.periode ? 'active' : ''}" data-eb-periode="${v}">${v === 'perso' ? icone('calendrier') : ''}${l}</button>`).join('')}
    </div>
    ${etat.periode === 'perso' ? `<div class="choix-dates eb-dates">${champsDates('eb')}</div>` : ''}
    <div class="eb-coeur">
      <svg class="eb-anneau" viewBox="0 0 280 280" aria-hidden="true">
        <defs><linearGradient id="eb-degrade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="color-mix(in srgb, var(--accent) 45%, var(--texte))"/></linearGradient></defs>
        <circle class="eb-piste" cx="140" cy="140" r="${R}"/>
        <circle class="eb-arc" cx="140" cy="140" r="${R}" stroke-dasharray="${tour.toFixed(1)}" style="--plein:${(tour * (1 - rempli)).toFixed(1)};--tour:${tour.toFixed(1)}"/>
      </svg>
      <div class="eb-centre">
        <div class="eb-valeur${benef < 0 ? ' negatif' : ''}" data-anim="${benef}" data-format="euro">${euros(benef)}</div>
        ${delta === null ? '' : `<div class="eb-delta ${delta > 0 ? 'hausse' : delta < 0 ? 'baisse' : ''}">${delta > 0 ? '▲' : delta < 0 ? '▼' : '='} ${delta > 0 ? '+' : ''}${euros(delta)}<span> vs ${prec.libelle}</span></div>`}
      </div>
    </div>
    <p class="eb-legende">${legende}</p>
    <div class="eb-tuiles">
      ${tuile('Chiffre d’affaires', euros(k.ca))}
      ${tuile('Ventes', String(k.nbVentes), k.nbVentes ? `${euros(k.ca / k.nbVentes)} en moyenne` : '')}
      ${tuile('Marge', pct(k.tauxBeneficeNet), k.coefficient !== null ? `×${fmtCoef.format(k.coefficient)} le prix d’achat` : '')}
    </div>
    <div class="eb-courbe">
      <div class="eb-courbe-tete"><span>Bénéfice par jour</span><span>${meilleur && meilleur.beneficeNet > 0 ? `record ${euros(meilleur.beneficeNet)} le ${dateCourte(meilleur.cle)}` : `${nBarres} derniers jours`}</span></div>
      <p class="eb-astuce">Touche une barre pour voir ce jour-là</p>
      <div class="eb-barres" style="--n:${nBarres}">${barres}</div>
      <div class="eb-courbe-pied"><span>${dateCourte(jours[0].cle)}</span><span>${dateCourte(jours[jours.length - 1].cle)}</span></div>
    </div>
  </div>`;
}

function brancherEcranBenefice(vue) {
  const ecran = vue.querySelector('.ecran-benef');
  if (!ecran) return;
  ecran.querySelector('#eb-fermer').addEventListener('click', () => { etat.beneficePleinEcran = false; rendre(); });
  ecran.querySelector('#eb-masquer').addEventListener('click', () => {
    etat.masque = !etat.masque;
    try { localStorage.setItem('vinted-dashboard:masque', etat.masque ? '1' : ''); } catch { /* sans gravité */ }
    rendre();
  });
  ecran.querySelectorAll('[data-eb-periode]').forEach((b) => b.addEventListener('click', () => { etat.ebFenetre = null; choisirPeriode(b.dataset.ebPeriode); etat.ebAnimer = true; rendre(); }));
  // Une barre touchée : tout l'écran passe sur ce jour (aujourd'hui et hier gardent leur bouton).
  const barres = ecran.querySelectorAll('[data-eb-jour]');
  barres.forEach((b) => {
    const choisir = () => {
      const j = b.dataset.ebJour;
      const r = ref();
      if (!etat.ebFenetre) etat.ebFenetre = { fin: barres[barres.length - 1].dataset.ebJour, n: barres.length };
      if (j === r) { etat.periode = 'aujourdhui'; etat.ebFenetre = null; }
      else if (j === C.ajouterJoursIso(r, -1)) { etat.periode = 'hier'; etat.ebFenetre = null; }
      else { etat.periode = 'perso'; etat.perso = { debut: j, fin: j }; garderDates(); }
      etat.ebAnimer = true;
      rendre();
    };
    b.addEventListener('click', choisir);
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choisir(); } });
  });

  brancherDates(ecran, 'eb', () => { etat.ebAnimer = true; });
  const active = ecran.querySelector('.eb-pilules .active');
  if (active) active.scrollIntoView({ inline: 'center', block: 'nearest' });
  // Les animations se jouent à l'ouverture et au changement de période, pas à chaque synchro.
  if (etat.ebAnimer) compterValeurs(ecran);
  etat.ebAnimer = false;
}
const formatAxe = (v, court) => (etat.masque ? '•••' : court ? eurosRond(v) : euros(v));
const SERIES_CHIFFRES = [{ nom: 'CA', classe: 'serie-1' }, { nom: 'Bénéfice net', classe: 'serie-2' }];
const detailBilan = (titre, x) => `<strong>${titre}</strong><br><i class="pastille serie-1"></i>CA ${euros(x.ca)}<br><i class="pastille serie-2"></i>Bénéfice net ${euros(x.beneficeNet)}<br>${x.nbVentes} vente${x.nbVentes > 1 ? 's' : ''}`;

/** Le graphique de « Tes chiffres » selon l'onglet choisi : toujours en courbes. */
function dessinerChiffres(vueChiffres, serieMois, r) {
  const zone = $('#graphe-mois');
  if (!zone) return;
  // En plein écran, le graphique prend la hauteur qui reste.
  if (etat.chiffresPleinEcran) zone.dataset.hauteur = String(Math.max(260, Math.min(520, window.innerHeight - 460)));
  else delete zone.dataset.hauteur;
  if (vueChiffres === 'jours') {
    const jours = C.serieJours(donnees.articles, donnees.depenses, r, 14);
    courbes(zone, jours.map((j) => {
      const d = new Date(`${j.cle}T12:00:00`);
      return { etiquette: `${JOURS_COURTS[d.getDay()]} ${d.getDate()}`, valeurs: [j.ca, j.beneficeNet], detail: detailBilan(`${JOURS_COURTS[d.getDay()]} ${dateFr(j.cle)}`, j) };
    }), SERIES_CHIFFRES, formatAxe);
  } else if (vueChiffres === 'semaines') {
    const sem = C.serieSemaines(donnees.articles, donnees.depenses, r, 12);
    courbes(zone, sem.map((w) => ({
      etiquette: `${Number(w.cle.slice(8))}/${Number(w.cle.slice(5, 7))}`,
      valeurs: [w.ca, w.beneficeNet],
      detail: detailBilan(`Semaine du ${dateFr(w.cle)}`, w),
    })), SERIES_CHIFFRES, formatAxe);
  } else if (vueChiffres === 'total') {
    const cumul = C.serieCumulee(donnees.articles, donnees.depenses, r);
    courbes(zone, cumul.map((m) => ({
      etiquette: moisCourt(m.cle),
      valeurs: [m.ca, m.beneficeNet],
      detail: detailBilan(`Fin ${moisLong(m.cle)} ${m.cle.slice(0, 4)} (cumul)`, m),
    })), SERIES_CHIFFRES, formatAxe);
  } else {
    courbes(zone, serieMois.map((m) => ({
      etiquette: moisCourt(m.mois),
      valeurs: [m.ca, m.beneficeNet],
      detail: `<strong>${moisLong(m.mois)} ${m.mois.slice(0, 4)}</strong><br><i class="pastille serie-1"></i>CA ${euros(m.ca)}<br><i class="pastille serie-2"></i>Bénéfice net ${euros(m.beneficeNet)}<br>${m.nbVentes} vente(s) · frais ${euros(m.depenses)}`,
    })), SERIES_CHIFFRES, formatAxe);
  }
}

const capitaliserMois = (m) => m.charAt(0).toUpperCase() + m.slice(1);

/**
 * Bilan, détail par mois : une ligne par mois (jusqu'au mois en cours), avec
 * son bénéfice, ses ventes, son CA, ce qui a été dépensé en achats, et la
 * jauge de son objectif s'il en avait un.
 */
function detailParMois(b, t) {
  const r = ref();
  const objectifs = new Map(C.historiqueObjectifs(donnees.articles, donnees.depenses, donnees.reglages, b.annee, r).map((x) => [x.mois, x]));
  // Rien avant le premier mois d'activité : un mois où l'on n'avait pas commencé n'est pas « manqué ».
  const debut = C.moisDebutActivite(donnees.articles, donnees.depenses);
  const mois = b.serie.filter((m) => `${m.mois}-01` <= r && (!debut || m.mois >= debut));
  const termines = [...objectifs.values()].filter((x) => !x.enCours);
  const atteints = termines.filter((x) => x.atteint).length;
  const pl = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
  return `<div class="carte">
    <div class="carte-tete"><h2>Détail par mois</h2>${termines.length ? `<span class="periode-texte">Objectifs : ${atteints} atteint${atteints > 1 ? 's' : ''} sur ${termines.length}</span>` : ''}</div>
    <div class="mois-liste">
      ${[...mois].reverse().map((m) => {
        const o = objectifs.get(m.mois);
        return `<div class="mois-ligne">
          <div class="mois-tete">
            <span><strong>${capitaliserMois(MOIS_NOMS[Number(m.mois.slice(5)) - 1])}</strong><span class="sous">${pl(m.nbVentes, 'vente')} · CA ${euros(m.ca)} · achats ${euros(m.achats)}${m.depenses ? ` · frais ${euros(m.depenses)}` : ''}</span></span>
            <span class="mois-benef ${m.beneficeNet < 0 ? 'negatif' : ''}">${euros(m.beneficeNet)}<small>bénéfice</small></span>
          </div>
          ${o ? `<div class="mois-objectif">
            <div class="jauge"><span style="width:${Math.max(0, Math.min(1, o.ratio)) * 100}%"></span></div>
            <div class="mois-objectif-texte"><span class="sous">Objectif ${euros(o.cible)}${o.type === 'ca' ? ' de CA' : ''} · ${Math.round(o.ratio * 100)} %</span>${o.atteint ? '<span class="statut statut-vendu">Atteint</span>' : o.enCours ? '<span class="statut">En cours</span>' : `<span class="statut statut-manque">Manqué de ${euros(o.cible - o.valeur)}</span>`}</div>
          </div>` : ''}
        </div>`;
      }).join('') || '<p class="vide">Rien cette année.</p>'}
      <div class="mois-ligne mois-total">
        <div class="mois-tete">
          <span><strong>Total ${b.annee}</strong><span class="sous">${pl(t.nbVentes, 'vente')} · CA ${euros(t.ca)} · achats ${euros(t.achats)}</span></span>
          <span class="mois-benef ${t.beneficeNet < 0 ? 'negatif' : ''}">${euros(t.beneficeNet)}<small>bénéfice</small></span>
        </div>
      </div>
    </div>
  </div>`;
}

function tableauGroupe(lignes) {
  if (!lignes.length) return '<p class="vide">Pas encore de données.</p>';
  const top = lignes.slice(0, 10);
  return `<div class="defile"><table class="tableau compact"><thead><tr><th></th><th class="num">Vendus</th><th class="num">Marge</th><th class="num">Délai moy.</th><th class="num">Taux</th></tr></thead><tbody>
    ${top.map((g) => `<tr><td>${esc(g.cle)}<div class="sous">${g.enVente} en vente · CA ${euros(g.ca)}</div></td><td class="num">${g.nbVendus}</td><td class="num ${g.marge < 0 ? 'negatif' : ''}">${euros(g.marge)}</td><td class="num">${jours(g.delaiMoyen)}</td><td class="num">${pct(g.tauxVente)}</td></tr>`).join('')}
  </tbody></table></div>${lignes.length > 10 ? `<p class="note">${lignes.length - 10} autre(s) non affiché(s).</p>` : ''}`;
}

function tableauMensuel(serie, avecTotal, total) {
  const avecFrais = serie.some((m) => m.depenses);
  return `<div class="defile"><table class="tableau"><thead><tr><th>Mois</th><th class="num">Ventes</th><th class="num">CA</th>${avecFrais ? '<th class="num">Frais</th>' : ''}<th class="num">Bénéfice</th><th class="num">Achats</th></tr></thead><tbody>
    ${serie.map((m) => `<tr><td>${moisLong(m.mois)} ${m.mois.slice(0, 4)}</td><td class="num">${m.nbVentes}</td><td class="num">${euros(m.ca)}</td>${avecFrais ? `<td class="num">${euros(m.depenses)}</td>` : ''}<td class="num ${m.beneficeNet < 0 ? 'negatif' : ''}">${euros(m.beneficeNet)}</td><td class="num">${euros(m.achats)}</td></tr>`).join('')}
    </tbody>${avecTotal ? `<tfoot><tr><th>Total</th><th class="num">${total.nbVentes}</th><th class="num">${euros(total.ca)}</th>${avecFrais ? `<th class="num">${euros(total.depenses)}</th>` : ''}<th class="num">${euros(total.beneficeNet)}</th><th class="num">${euros(total.achats)}</th></tr></tfoot>` : ''}</table></div>`;
}

// ---------- Catégories ----------
// Une liste de départ, modifiable : le « + » en ajoute, et toute catégorie déjà
// utilisée sur un article y figure aussi.
const CATEGORIES_DEPART = ['Hauts', 'Pulls & sweats', 'Vestes & manteaux', 'Pantalons & jeans', 'Robes & jupes', 'Chaussures', 'Sacs', 'Accessoires'];

function listeCategories() {
  const toutes = [...CATEGORIES_DEPART, ...(donnees.reglages.categories || []), ...donnees.articles.map((a) => a.categorie)];
  const vues = new Set();
  return toutes.filter((c) => {
    const cle = (c || '').trim().toLowerCase();
    if (!cle || vues.has(cle)) return false;
    vues.add(cle);
    return true;
  });
}

/** Pastilles de catégories + « + ». `cible` : le champ caché qui reçoit la valeur. */
function choixCategorie(zone, cible, apresChoix = () => {}) {
  const dessiner = () => {
    const valeur = cible.value;
    const liste = listeCategories();
    if (valeur && !liste.includes(valeur)) liste.push(valeur);
    zone.innerHTML = liste.map((c) => `<button type="button" class="puce-choix ${c === valeur ? 'actif' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')
      + '<button type="button" class="puce-choix plus-categorie" aria-label="Ajouter une catégorie">+</button>';
    zone.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => {
      cible.value = cible.value === b.dataset.c ? '' : b.dataset.c; // re-toucher désélectionne
      dessiner();
      apresChoix();
    }));
    zone.querySelector('.plus-categorie').addEventListener('click', () => {
      const saisie = document.createElement('span');
      saisie.className = 'nouvelle-categorie';
      saisie.innerHTML = '<input type="text" placeholder="Nouvelle catégorie" enterkeyhint="done"><button type="button" class="principal petit">OK</button>';
      zone.querySelector('.plus-categorie').replaceWith(saisie);
      const champ = saisie.querySelector('input');
      const valider = () => {
        const nom = champ.value.trim();
        if (nom) {
          const existante = listeCategories().find((c) => c.toLowerCase() === nom.toLowerCase());
          if (!existante) {
            donnees.reglages.categories = [...(donnees.reglages.categories || []), nom];
            enregistrer(donnees);
          }
          cible.value = existante || nom;
          apresChoix();
        }
        dessiner();
      };
      saisie.querySelector('button').addEventListener('click', valider);
      champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); valider(); } });
      champ.focus();
    });
  };
  dessiner();
}

// ---------- Articles : « En vente » et « Vendus » ----------
function carteArticle(a, r) {
  const vendu = a.statut === 'vendu';
  const perso = a.origine === 'perso';
  const debut = C.dateDebutVente(a);
  const age = debut ? Math.max(0, C.joursEntre(debut, r)) : null;
  // Shein pas encore acheté : la marge prévue tient compte du coût prévu (prix + port).
  const coutPrevu = a.coutAVenir && a.coutPrevu ? a.coutPrevu.prix + (a.coutPrevu.port || 0) + (a.coutPrevu.protection || 0) : null;
  const marge = vendu ? C.margeArticle(a) : (Number.isFinite(a.prixAffiche) && !(a.coutAVenir && coutPrevu === null) ? C.margeArticle({ ...a, prixVente: a.prixAffiche, prixAchat: coutPrevu ?? a.prixAchat }) : null);
  const baisse = C.derniereBaisse(a);
  const nbBaisses = Array.isArray(a.baisses) ? a.baisses.length : 0;
  const quand = vendu
    ? `Vendu le ${dateFr(a.dateVente)}${C.delaiVente(a) !== null ? ` · en ${C.delaiVente(a)} j` : ''}${nbBaisses ? ` · après ${nbBaisses} baisse${nbBaisses > 1 ? 's' : ''}` : ''}`
    : baisse && C.joursEntre(baisse.date, r) < C.DELAI_APRES_BAISSE ? `Baissé à ${euros(baisse.apres)} le ${dateFr(baisse.date)}`
    : age === null ? 'En vente'
      : C.niveauAnciennete(age) === 'relancer' ? 'À relancer : baisse le prix ou republie'
      : C.niveauAnciennete(age) === 'surveiller' ? `En ligne depuis ${age} jours · à surveiller`
      : `En ligne depuis ${age} jour${age > 1 ? 's' : ''}`;
  return `<article class="carte-article etat-${a.statut}" data-id="${esc(a.id)}">
    <button type="button" class="carte-article-corps" data-action="modifier" aria-label="Modifier ${esc(a.titre)}">
      <span class="carte-article-haut">${vignette(a)}<span class="carte-article-titre">${esc(a.titre)}${perso ? ` <span class="badge-perso">${C.partGardee(a) < 1 ? `partagé · ${Math.round(C.partGardee(a) * 100)} %` : 'déjà à moi'}</span>` : ''}${V.aCompleter(a) ? ' <span class="badge-completer">à compléter</span>' : a.coutAVenir ? ` <span class="badge-perso">Shein${a.coutPrevu ? ` · ${eurosNet(a.coutPrevu.prix + (a.coutPrevu.port || 0) + (a.coutPrevu.protection || 0))}` : ''}</span>` : ''}</span>${!vendu && age !== null ? `<span class="age age-${C.niveauAnciennete(age)}" title="En ligne depuis ${age} jour${age > 1 ? 's' : ''}">${icone('horloge')}${age} j</span>` : ''}</span>
      <span class="sous">${esc([a.marque, a.taille, a.categorie].filter(Boolean).join(' · ')) || '&nbsp;'}${(() => { const x = !vendu && direct ? V.annonceDe(a, direct.annonces) : vendu ? a.statsVinted : null; return x && Number.isFinite(x.favoris) ? ` <span class="stats-vinted">❤ ${x.favoris}${Number.isFinite(x.vues) ? ` · 👁 ${x.vues}` : ''}</span>` : ''; })()}</span>
      <span class="prix-ligne">
        <span><small>${perso ? 'Coût' : coutPrevu !== null ? 'Coût Shein prévu' : a.coutAVenir ? 'Coût Shein' : 'Acheté'}</small>${perso ? '—' : coutPrevu !== null ? euros(coutPrevu) : a.coutAVenir ? 'à venir' : euros(a.prixAchat)}</span>
        <span class="fleche">→</span>
        <span><small>Prix de vente</small>${euros(vendu ? a.prixVente : a.prixAffiche)}</span>
        ${marge !== null ? `<span class="marge-ligne ${marge < 0 ? 'negatif' : ''}"><small>${vendu ? 'Marge' : 'Marge prévue'}</small>${marge >= 0 ? '+' : ''}${euros(marge)}</span>` : ''}
      </span>
    </button>
    <div class="carte-article-pied">
      <span class="sous">${quand}</span>
      <span class="actions-carte">
        <button type="button" class="icone-seule" data-action="supprimer" aria-label="Supprimer ${esc(a.titre)}" title="Supprimer">${icone('poubelle')}</button>
        ${a.coutAVenir || V.aCompleter(a) ? `<button type="button" class="secondaire petit" data-action="origine" title="D’où vient-il ?">${a.coutAVenir ? (a.coutPrevu ? 'Coût Shein' : 'Prix Shein ?') : 'Compléter'}</button>` : ''}
        ${C.aBaisser(a, r) ? `<button type="button" class="secondaire petit" data-action="baisser" title="Baisser le prix de 10 %">−10 %</button>` : ''}
        ${!vendu ? `<button type="button" class="principal petit" data-action="vendu">${icone('etiquette')}Vendu</button>` : ''}
      </span>
    </div>
  </article>`;
}

/** Statistiques d'un article, vendu ou non : favoris, vues, durée en ligne. */
function statsArticle(a) {
  const vendu = a.statut === 'vendu';
  const live = !vendu && direct ? V.annonceDe(a, direct.annonces) : null;
  const s = live && Number.isFinite(live.favoris) ? { favoris: live.favoris, vues: live.vues, le: null } : a.statsVinted || null;
  const h = direct && direct.favoris && direct.favoris.historique;
  const recus = h ? SF.favorisArticle(h, [a.annonceVinted, ...(a.annoncesPrecedentes || [])]) : null;
  const debut = C.dateDebutVente(a);
  const fin = vendu ? a.dateVente : ref();
  const jours = debut && fin ? Math.max(0, C.joursEntre(debut, fin)) : null;
  const tuile = (v, l) => `<div><strong>${v}</strong><span>${l}</span></div>`;
  const tuiles = [
    s ? tuile(`❤ ${s.favoris}`, 'favoris') : '',
    s && Number.isFinite(s.vues) ? tuile(`👁 ${s.vues}`, 'vues') : '',
    s && Number.isFinite(s.vues) && s.vues > 0 ? tuile(`${(Math.round((s.favoris / s.vues) * 1000) / 10).toString().replace('.', ',')} %`, 'des vues en favori') : '',
    jours !== null ? tuile(`${jours} j`, vendu ? 'pour se vendre' : 'en ligne') : '',
    recus && recus.favoris ? tuile(`${recus.favoris}`, 'favoris suivis par Resold') : '',
  ].filter(Boolean);
  if (!tuiles.length) return '<p class="note">Pas encore de statistiques Vinted pour cet article.</p>';
  const note = vendu && s && s.le ? `Relevé Vinted du ${dateFr(s.le)}, le dernier avant la vente.` : vendu && !s ? 'Vendu avant que Resold relève ses favoris et ses vues : seuls les chiffres suivis depuis restent.' : live ? 'Chiffres Vinted en direct.' : s && s.le ? `Relevé Vinted du ${dateFr(s.le)}.` : '';
  return `<h3>Statistiques</h3><div class="stats-article-tuiles">${tuiles.join('')}</div>${note ? `<p class="note">${note}</p>` : ''}`;
}

/** Baisse de 10 % : le nouveau prix, gardé dans l'historique de l'article. */
function baisserPrix(art) {
  if (!art || !Number.isFinite(art.prixAffiche)) return;
  const avant = art.prixAffiche;
  const apres = C.prixBaisse(avant);
  const conseil = art.origine === 'perso' ? null : P.prixConseilles(art.prixAchat, planActuel().coefficient);
  const sous = conseil && apres < conseil.plancher;
  if (!confirm(`Baisser « ${art.titre} » de ${eurosNet(avant)} à ${eurosNet(apres)} ?${sous ? `\n\nAttention : c’est sous ton plancher de ${eurosNet(conseil.plancher)}.` : ''}\n\nPense à changer le prix sur Vinted aussi.`)) return;
  art.baisses = [...(Array.isArray(art.baisses) ? art.baisses : []), { date: ref(), avant, apres }];
  art.prixAffiche = apres;
  sauver();
  toast(`Prix baissé : ${eurosNet(avant)} → ${eurosNet(apres)}. À changer sur Vinted.`);
}

/** Rang de saisie d'un article : sa date de création, sinon sa place dans la liste. */
function ordreSaisie(a) {
  if (a.creeA) return Date.parse(a.creeA) || 0;
  return donnees.articles.indexOf(a); // anciens articles : l'ordre d'ajout dans la liste
}

function rendreArticles() {
  const vue = $('#vue-articles');
  if (etat.filtreStatut !== 'vendu') etat.filtreStatut = 'en_vente';
  const q = etat.recherche.trim().toLowerCase();
  const enVente = donnees.articles.filter((a) => a.statut === 'en_vente');
  const vendus = donnees.articles.filter((a) => a.statut === 'vendu');
  const correspond = (a) => !q || [a.titre, a.marque, a.categorie, a.taille, a.notes].some((v) => (v || '').toLowerCase().includes(q));
  const r = ref();
  let contenu = '';
  if (etat.filtreStatut === 'en_vente') {
    const ageDe = (a) => (C.dateDebutVente(a) ? C.joursEntre(C.dateDebutVente(a), r) : -1);
    const anciens = etat.triVente === 'anciens';
    // Ordre chronologique : date de mise en ligne, puis ordre de saisie le même jour.
    const recents = (a, b) => (ageDe(a) - ageDe(b)) || ordreSaisie(b) - ordreSaisie(a);
    const liste = enVente.filter(correspond).sort((a, b) => (anciens ? -recents(a, b) : recents(a, b)));
    const affiche = enVente.reduce((s, a) => s + (a.prixAffiche || 0), 0);
    const investi = enVente.reduce((s, a) => s + (a.prixAchat || 0), 0);
    const aRelancer = enVente.filter((a) => C.niveauAnciennete(ageDe(a)) === 'relancer').length;
    const aSurveiller = enVente.filter((a) => C.niveauAnciennete(ageDe(a)) === 'surveiller').length;
    contenu = `<p class="resume-liste">${enVente.length} article${enVente.length > 1 ? 's' : ''} en vente · ${euros(affiche)} en prix de vente · ${euros(investi)} investis</p>
      <div class="tri-vente">
        <div class="pilules" role="group" aria-label="Trier">
          <button type="button" class="pilule ${anciens ? '' : 'active'}" data-tri="recents">Plus récents</button>
          <button type="button" class="pilule ${anciens ? 'active' : ''}" data-tri="anciens">Plus anciens</button>
        </div>
        ${aRelancer || aSurveiller ? `<span class="resume-age">${aRelancer ? `<span class="age age-relancer">${aRelancer} à relancer</span>` : ''}${aSurveiller ? `<span class="age age-surveiller">${aSurveiller} à surveiller</span>` : ''}</span>` : ''}
      </div>`
      + (liste.length ? `<div class="grille-articles">${liste.map((a) => carteArticle(a, r)).join('')}</div>`
        : `<div class="vide carte">${enVente.length ? 'Aucun article ne correspond.' : 'Rien en vente pour l’instant. Ajoute un article avec le bouton « Nouvel article » du tableau de bord.'}
           ${enVente.length ? '' : '<div class="actions"><button type="button" class="secondaire" id="aller-tableau">Aller au tableau de bord</button></div>'}</div>`);
  } else {
    // La vente la plus récente d'abord ; le même jour, la dernière marquée « Vendu ».
    const liste = vendus.filter((a) => a.dateVente && correspond(a))
      .sort((a, b) => b.dateVente.localeCompare(a.dateVente) || (b.venduA || '').localeCompare(a.venduA || '') || ordreSaisie(b) - ordreSaisie(a));
    const parMois = new Map();
    for (const v of liste) {
      const m = v.dateVente.slice(0, 7);
      if (!parMois.has(m)) parMois.set(m, []);
      parMois.get(m).push(v);
    }
    contenu = liste.length ? [...parMois.entries()].map(([m, l]) => {
      const ca = l.reduce((s, a) => s + (a.prixVente || 0), 0);
      const marge = l.reduce((s, a) => s + C.margeArticle(a), 0);
      return `<h2 class="titre-section">${moisLong(m)} ${m.slice(0, 4)} <small>· ${l.length} vente${l.length > 1 ? 's' : ''} · ${euros(ca)} · marge ${euros(marge)}</small></h2>
        <div class="grille-articles">${l.map((a) => carteArticle(a, r)).join('')}</div>`;
    }).join('') : `<p class="vide carte">${vendus.length ? 'Aucune vente ne correspond.' : 'Pas encore de vente. Quand un article part, touche « Vendu » sur sa carte dans « En vente ».'}</p>`;
  }

  vue.innerHTML = `
    <div class="onglets-articles" role="tablist">
      <button type="button" role="tab" data-filtre="en_vente" class="${etat.filtreStatut === 'en_vente' ? 'actif' : ''}">En vente <span class="compte">${enVente.length}</span></button>
      <button type="button" role="tab" data-filtre="vendu" class="${etat.filtreStatut === 'vendu' ? 'actif' : ''}">Vendus <span class="compte">${vendus.length}</span></button>
    </div>
    <label class="recherche-seule"><input type="search" id="recherche" value="${esc(etat.recherche)}" placeholder="Rechercher un titre, une marque…" aria-label="Rechercher"></label>
    ${contenu}`;

  $('#recherche').addEventListener('input', (e) => {
    etat.recherche = e.target.value;
    const pos = e.target.selectionStart;
    rendre();
    const nouveau = $('#recherche');
    nouveau.focus();
    nouveau.setSelectionRange(pos, pos);
  });
  vue.querySelectorAll('[data-filtre]').forEach((b) => b.addEventListener('click', () => { etat.filtreStatut = b.dataset.filtre; rendre(); }));
  vue.querySelectorAll('[data-tri]').forEach((b) => b.addEventListener('click', () => { etat.triVente = b.dataset.tri; rendre(); }));
  const aller = $('#aller-tableau');
  if (aller) aller.addEventListener('click', () => { etat.vue = 'tableau'; rendre(); });
  vue.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => {
    const art = donnees.articles.find((a) => a.id === b.closest('[data-id]').dataset.id);
    if (b.dataset.action === 'vendu') ouvrirVente(art);
    else if (b.dataset.action === 'supprimer') supprimerArticle(art);
    else if (b.dataset.action === 'baisser') baisserPrix(art);
    else if (b.dataset.action === 'origine') ouvrirOrigine(art);
    else ouvrirArticle(art);
  }));
}

function supprimerArticle(art) {
  if (!art || !confirm(`Supprimer « ${art.titre} » ? Il disparaîtra aussi des statistiques (achat et vente compris).`)) return false;
  donnees.articles = donnees.articles.filter((a) => a.id !== art.id);
  if (photos.delete(art.id)) supprimerPhoto(art.id).catch(() => {});
  if (art.annonceVinted) ecrireLocal(CLE_ANNONCES_IGNOREES, JSON.stringify([...lireListe(CLE_ANNONCES_IGNOREES), String(art.annonceVinted)].slice(-1000)));
  if (art.venteVinted) ecrireLocal(CLE_IGNOREES, JSON.stringify([...lireListe(CLE_IGNOREES), art.venteVinted].slice(-500)));
  assurerAchats(donnees, nouvelId); // retire l'achat devenu vide
  sauver();
  toast('Article supprimé');
  return true;
}

// ---------- Fiche article : création (tableau de bord) et modification ----------
function achatDe(art) {
  return art && art.achatId ? donnees.achats.find((x) => x.id === art.achatId) : null;
}
function estUnLot(achat) {
  return !!achat && donnees.articles.filter((a) => a.achatId === achat.id).length > 1;
}

function ouvrirArticle(art = null) {
  const dlg = $('#dialogue-article');
  const f = $('#form-article');
  f.reset();
  const achat = achatDe(art);
  const lot = estUnLot(achat);
  f.id.value = art ? art.id : '';
  $('#titre-dialogue-article').textContent = art ? 'Modifier l’article' : 'Nouvel article';
  f.origine.value = art && art.origine === 'perso' ? 'perso' : 'achat';
  const partage = !!(art && art.origine === 'perso' && Number.isFinite(art.partGardee) && art.partGardee < 100);
  f.proprietaire.value = partage ? 'partage' : 'moi';
  f.partGardee.value = partage ? art.partGardee : '';
  for (const c of ['titre', 'marque', 'taille', 'categorie', 'notes']) f[c].value = art ? art[c] || '' : '';
  const num = (v) => (Number.isFinite(v) ? v : '');
  f.prixPaye.value = num(lot ? art.prixAchat : achat ? achat.montantArticles : art ? art.prixAchat : null);
  f.fraisPort.value = achat && !lot && achat.fraisPort ? achat.fraisPort : '';
  f.fraisProtection.value = achat && !lot && achat.fraisProtection ? achat.fraisProtection : '';
  f.source.value = achat ? achat.source || '' : 'Shein';
  f.dateAchat.value = (achat && achat.date) || (art && art.dateAchat) || (art ? '' : ref());
  f.prixAffiche.value = num(art ? art.prixAffiche : null);
  f.dateMiseEnLigne.value = art ? art.dateMiseEnLigne || '' : ref();
  f.prixVente.value = num(art ? art.prixVente : null);
  f.dateVente.value = art ? art.dateVente || '' : '';
  f.frais.value = num(art ? art.frais : null);
  $('.champs-vente', f).hidden = !(art && art.statut === 'vendu');
  $('#detail-achat').hidden = lot;
  $('#note-lot').hidden = !lot;
  $('#note-lot').textContent = lot ? 'Cet article fait partie d’un lot : son prix payé est sa part du lot, port et protection compris.' : '';
  $('#libelle-prix-paye').textContent = lot ? 'Sa part du lot' : 'Prix payé';
  const baisses = art && Array.isArray(art.baisses) ? art.baisses : [];
  $('#historique-prix').hidden = !baisses.length;
  $('#historique-prix').textContent = baisses.length ? `Historique du prix : ${[eurosNet(baisses[0].avant), ...baisses.map((b) => `${eurosNet(b.apres)} (${dateFr(b.date)})`)].join(' → ')}${art.statut === 'vendu' ? ` → vendu ${eurosNet(art.prixVente)}` : ''}` : '';
  $('#stats-article').hidden = !art;
  if (art) $('#stats-article').innerHTML = statsArticle(art);
  etat.photoEnAttente = undefined; // undefined : inchangée ; null : retirée ; texte : nouvelle
  majPhotoFormulaire(art ? photos.get(art.id) || null : null);
  $('#supprimer-article').hidden = !art;
  const modeleRepost = art && art.repostDe && donnees.articles.find((a) => a.id === art.repostDe);
  $('#repost-lie').hidden = !(art && art.repostDe);
  if (art && art.repostDe) $('#repost-lie span').textContent = `🔁 Noté comme repost de « ${modeleRepost ? modeleRepost.titre : 'un article vendu'} ».`;
  $('.plus', f).open = !!(art && (art.frais || art.notes));
  // L'annonce : état, couleur, matière, mesures, défauts.
  f.etat.value = (art && art.etat) || '';
  f.couleur.value = (art && art.couleur) || '';
  f.matiere.value = (art && art.matiere) || '';
  f.defauts.value = (art && art.defauts) || '';
  f.phraseFin.value = donnees.reglages.phraseFin ? donnees.reglages.phraseFin.texte : PHRASE_FIN_DEFAUT;
  $('#bloc-annonce').open = false;
  choixCategorie($('.choix-categorie', f), f.categorie, majAnnonce);
  majFormulaireArticle();
  if (!dlg.open) dlg.showModal();
  $('.feuille-corps', f).scrollTop = 0;
}

function majPhotoFormulaire(url) {
  $('#apercu-photo').hidden = !url;
  if (url) $('#apercu-photo').src = url;
  $('#libelle-photo').textContent = url ? 'Changer la photo' : 'Ajouter une photo';
  $('#retirer-photo').hidden = !url;
}
$('#champ-photo').addEventListener('change', async (e) => {
  const fichier = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!fichier) return;
  try {
    etat.photoEnAttente = await reduirePhoto(fichier);
    majPhotoFormulaire(etat.photoEnAttente);
  } catch { toast('Photo illisible'); }
});
$('#retirer-photo').addEventListener('click', () => { etat.photoEnAttente = null; majPhotoFormulaire(null); });

function dessinerSources() {
  const f = $('#form-article');
  const zone = $('#choix-source');
  const liste = [...SOURCES];
  if (f.source.value && !liste.includes(f.source.value)) liste.splice(liste.length - 1, 0, f.source.value);
  zone.innerHTML = liste.map((s) => `<button type="button" class="puce-choix ${s === f.source.value ? 'actif' : ''}" data-source="${esc(s)}">${esc(s)}</button>`).join('');
  zone.querySelectorAll('[data-source]').forEach((b) => b.addEventListener('click', () => {
    f.source.value = f.source.value === b.dataset.source ? '' : b.dataset.source;
    dessinerSources();
  }));
}

/** Coût total de l'article d'après le formulaire. */
function coutFormulaire() {
  const f = $('#form-article');
  if (f.origine.value === 'perso') return 0;
  const val = (c) => (f[c].value === '' ? 0 : Number(f[c].value));
  if (!$('#detail-achat').hidden) return totalAchat({ montantArticles: val('prixPaye'), fraisPort: val('fraisPort'), fraisProtection: val('fraisProtection') });
  return val('prixPaye');
}

function majFormulaireArticle() {
  const f = $('#form-article');
  const perso = f.origine.value === 'perso';
  f.querySelectorAll('[data-origine]').forEach((b) => {
    const actif = b.dataset.origine === f.origine.value;
    b.classList.toggle('actif', actif);
    b.setAttribute('aria-checked', String(actif));
  });
  $('#bloc-achat').hidden = perso;
  $('#bloc-part').hidden = !perso;
  const partage = perso && f.proprietaire.value === 'partage';
  f.querySelectorAll('[data-proprietaire]').forEach((b) => {
    const actif = b.dataset.proprietaire === f.proprietaire.value;
    b.classList.toggle('actif', actif);
    b.setAttribute('aria-checked', String(actif));
  });
  $('#champ-part').hidden = !partage;
  const part = partage ? partFormulaire() : 1;
  dessinerSources();
  majAnnonce();
  const cout = coutFormulaire();
  $('#total-achat').innerHTML = `Coût total <strong>${fmtEuro.format(cout)}</strong>`;
  const vendu = !$('.champs-vente', f).hidden;
  const prix = vendu ? f.prixVente.value : f.prixAffiche.value;
  apercuMarge($('#apercu-marge'), perso ? 0 : cout, prix === '' ? null : Number(prix) * part, f.frais.value === '' ? 0 : Number(f.frais.value), vendu);
  // Prix conseillés par le plan (articles achetés seulement).
  const conseil = P.prixConseilles(perso ? 0 : cout, planActuel().coefficient);
  const zone = $('#conseil-prix');
  zone.hidden = !conseil;
  if (conseil) {
    const affiche = f.prixAffiche.value === '' ? null : Number(f.prixAffiche.value);
    const sous = affiche !== null && affiche < conseil.plancher;
    zone.classList.toggle('alerte', sous);
    zone.innerHTML = `${sous ? 'Sous ton plancher. ' : ''}Plan : afficher <strong>${euros(conseil.affiche)}</strong>, ne pas descendre sous <strong>${euros(conseil.plancher)}</strong>.${affiche === conseil.affiche ? '' : ` <button type="button" class="bouton-texte petit" id="appliquer-prix">Mettre ${euros(conseil.affiche)}</button>`}`;
    const b = $('#appliquer-prix');
    if (b) b.addEventListener('click', () => { f.prixAffiche.value = conseil.affiche; majFormulaireArticle(); });
  }
}


function articleDuFormulaire() {
  const f = $('#form-article');
  const num = (c) => (f[c].value === '' ? null : Number(f[c].value));
  return {
    titre: f.titre.value, marque: f.marque.value, taille: f.taille.value, categorie: f.categorie.value,
    etat: f.etat.value, couleur: f.couleur.value.trim(), matiere: f.matiere.value.trim(), defauts: f.defauts.value.trim(),
  };
}

/** Part gardée saisie (en fraction) : 50 % par défaut, moitié moitié. */
function partFormulaire() {
  const v = $('#form-article').partGardee.value;
  return v === '' ? 0.5 : Math.max(0, Math.min(100, Number(v))) / 100;
}
$('#form-article').querySelectorAll('[data-proprietaire]').forEach((b) => b.addEventListener('click', () => {
  $('#form-article').proprietaire.value = b.dataset.proprietaire;
  majFormulaireArticle();
}));

function majAnnonce() {
  const f = $('#form-article');
  const zone = $('#choix-etat');
  zone.innerHTML = Object.entries(ETATS).map(([cle, e]) => `<button type="button" class="puce-choix ${cle === f.etat.value ? 'actif' : ''}" data-etat-article="${cle}">${e.libelle}</button>`).join('');
  zone.querySelectorAll('[data-etat-article]').forEach((b) => b.addEventListener('click', () => {
    f.etat.value = f.etat.value === b.dataset.etatArticle ? '' : b.dataset.etatArticle;
    majAnnonce();
  }));
  const a = articleDuFormulaire();
  const possible = annoncePossible(a);
  $('#annonce-titre').textContent = possible ? titreAnnonce(a) : 'Choisis une catégorie ou écris un titre en haut de la fiche.';
  $('#annonce-description').textContent = possible ? descriptionAnnonce(a, { phraseFin: f.phraseFin.value }) : '';
  $('#copier-titre').disabled = !possible;
  $('#copier-description').disabled = !possible;
}

async function copier(texte, quoi) {
  try {
    await navigator.clipboard.writeText(texte);
    toast(`${quoi} copié`);
  } catch {
    // Sans presse-papiers : on sélectionne le texte pour un copier manuel.
    const zone = document.createElement('textarea');
    zone.value = texte;
    document.body.appendChild(zone);
    zone.select();
    const ok = document.execCommand && document.execCommand('copy');
    zone.remove();
    toast(ok ? `${quoi} copié` : 'Copie impossible ici : sélectionne le texte à la main');
  }
}
$('#copier-titre').addEventListener('click', () => copier($('#annonce-titre').textContent, 'Titre'));
$('#copier-description').addEventListener('click', () => copier($('#annonce-description').textContent, 'Description'));

function apercuMarge(zone, achat, vente, frais, vendu) {
  if (vente === null || !Number.isFinite(vente)) { zone.hidden = true; return; }
  const marge = vente - (achat || 0) - (frais || 0);
  zone.hidden = false;
  zone.classList.toggle('negatif', marge < 0);
  zone.innerHTML = `${vendu ? 'Marge' : 'Marge prévue'} <strong>${marge >= 0 ? '+' : ''}${fmtEuro.format(marge)}</strong>${achat > 0 ? ` · ×${fmtCoef.format(vente / achat)}` : ''}${frais ? ' · après frais' : ''}`;
}

$('#form-article').querySelectorAll('[data-origine]').forEach((b) => b.addEventListener('click', () => {
  $('#form-article').origine.value = b.dataset.origine;
  majFormulaireArticle();
}));
$('#form-article').addEventListener('input', majFormulaireArticle);

$('#annuler-vente').addEventListener('click', () => {
  const art = donnees.articles.find((a) => a.id === $('#form-article').id.value);
  if (!art || !confirm(`Remettre « ${art.titre} » en vente ? La vente sera retirée des statistiques.`)) return;
  art.statut = 'en_vente';
  art.prixVente = null;
  art.dateVente = null;
  if (art.venteVinted) ecrireLocal(CLE_IGNOREES, JSON.stringify([...lireListe(CLE_IGNOREES), art.venteVinted].slice(-500)));
  delete art.venteVinted; // annulée à la main : la vente Vinted ne revient pas se relier
  delete art.venduA;
  sauver();
  fermerDialogue($('#dialogue-article'));
  toast('Remis en vente');
});

// Retour client renvoyé à Shein : la vente sort des chiffres, l'achat est remboursé,
// l'article sort du stock. Les frais de retour éventuels deviennent une dépense.
function retourShein(art, frais) {
  const venteDu = art.dateVente || null;
  const prix = art.prixVente ?? null;
  if (art.venteVinted) ecrireLocal(CLE_IGNOREES, JSON.stringify([...lireListe(CLE_IGNOREES), art.venteVinted].slice(-500)));
  art.retour = { le: ref(), vers: 'Shein', venteDu, prix };
  art.statut = 'retire';
  art.prixVente = null;
  art.dateVente = null;
  for (const k of ['venteVinted', 'venduA', 'aCommander', 'retourPossible', 'annuleeLe', 'coutAnnule', 'coutAVenir']) delete art[k];
  // L'achat Shein de ce seul article est remboursé : il ne compte plus. Partagé avec d'autres : on le signale.
  const achat = donnees.achats.find((x) => x.id === art.achatId);
  let note = '';
  if (achat && !donnees.articles.some((x) => x !== art && x.achatId === achat.id)) {
    art.retour.achat = achat;
    donnees.achats = donnees.achats.filter((x) => x !== achat);
    delete art.achatId;
    note = ', achat Shein remboursé';
  } else if (achat) note = ' (commande Shein partagée avec d’autres articles : corrige son montant dans Achats une fois remboursé)';
  if (frais > 0) donnees.depenses.push({ id: nouvelId(), date: ref(), libelle: `Retour « ${art.titre} »`, categorie: 'Retours', montant: frais });
  journaliser(`↩️ Retour client renvoyé à Shein : « ${art.titre} » sort de la vente du ${venteDu ? dateFr(venteDu) : '—'}${note}${frais > 0 ? `, ${frais.toFixed(2).replace(".", ",")} € de frais de retour` : ''}`);
  sauver();
}
$('#retour-shein').addEventListener('click', () => {
  const art = donnees.articles.find((a) => a.id === $('#form-article').id.value);
  if (!art) return;
  if (!confirm(`Retour client de « ${art.titre} », renvoyé à Shein pour remboursement ?\n\nLa vente sort de tes chiffres, l’achat Shein ne compte plus, et l’article sort du stock (pas de repost).`)) return;
  const saisie = prompt('Frais de retour payés de ta poche (étiquette, envoi à Shein) ? Laisse vide si aucun.', '');
  if (saisie === null) return;
  const frais = Number(String(saisie).replace(',', '.').replace(/[^\d.]/g, '')) || 0;
  retourShein(art, frais);
  fermerDialogue($('#dialogue-article'));
  toast('Retour noté : vente et achat retirés des chiffres');
});

// Repost relié par erreur : on défait le lien, l'article redevient « à trier ».
$('#delier-repost').addEventListener('click', () => {
  const art = donnees.articles.find((a) => a.id === $('#form-article').id.value);
  if (!art || !art.repostDe) return;
  if (!confirm('Défaire le lien de repost ? L’article redevient « à trier » et tu pourras indiquer son origine et son prix.')) return;
  delierRepost(art);
  sauver();
  fermerDialogue($('#dialogue-article'));
  toast('Lien de repost défait');
  ouvrirOrigine(art);
});

/** L'inverse de relierRepost : l'annonce redevient à trier, le modèle redevient à reposter. */
function delierRepost(art) {
  const modele = donnees.articles.find((a) => a.id === art.repostDe);
  delete art.repostDe; delete art.coutPrevu; delete art.coutAVenir;
  art.origine = 'perso'; art.prixAchat = 0; art.dateAchat = null;
  art.origineAConfirmer = true; art.pasRepost = true; // ne plus le relier tout seul
  if (modele && !donnees.articles.some((a) => a !== art && a.repostDe === modele.id)) delete modele.repostLe;
  journaliser(`Repost défait : « ${art.titre} »`);
}

$('#supprimer-article').addEventListener('click', () => {
  const art = donnees.articles.find((a) => a.id === $('#form-article').id.value);
  if (supprimerArticle(art)) fermerDialogue($('#dialogue-article'));
});

$('#form-article').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.titre.value.trim()) { f.titre.focus(); f.titre.reportValidity(); return; }
  const nouveau = !f.id.value;
  if (nouveau) quitterExempleSiBesoin();
  const art = nouveau ? { id: nouvelId(), statut: 'en_vente', prixVente: null, dateVente: null, creeA: new Date().toISOString() } : donnees.articles.find((a) => a.id === f.id.value);
  if (!art) return;
  const nombre = (c) => (f[c].value === '' ? null : Number(f[c].value));
  delete art.aCompleter;
  delete art.origineAConfirmer;
  Object.assign(art, {
    titre: f.titre.value.trim(),
    marque: f.marque.value.trim(),
    taille: f.taille.value.trim(),
    categorie: f.categorie.value,
    prixAffiche: nombre('prixAffiche'),
    dateMiseEnLigne: f.dateMiseEnLigne.value || ref(),
    frais: nombre('frais'),
    notes: f.notes.value.trim(),
    origine: f.origine.value,
    etat: f.etat.value || null,
    couleur: f.couleur.value.trim(),
    matiere: f.matiere.value.trim(),
    defauts: f.defauts.value.trim(),
  });
  // La phrase de fin vaut pour toutes les annonces (et se synchronise).
  const phrase = f.phraseFin.value.trim();
  const actuelle = donnees.reglages.phraseFin ? donnees.reglages.phraseFin.texte : PHRASE_FIN_DEFAUT;
  if (phrase !== actuelle) donnees.reglages.phraseFin = { texte: phrase, maj: new Date().toISOString() };
  if (art.statut === 'vendu') {
    art.prixVente = nombre('prixVente');
    art.dateVente = f.dateVente.value || art.dateVente;
  }
  const achat = achatDe(art);
  if (f.origine.value === 'perso') {
    // Article déjà possédé : pas d'achat, pas de coût. Partagé : on ne garde que sa part.
    art.prixAchat = 0;
    art.dateAchat = null;
    if (f.proprietaire.value === 'partage') art.partGardee = Math.round(partFormulaire() * 100);
    else delete art.partGardee;
  } else if (estUnLot(achat)) {
    delete art.partGardee;
    art.prixAchat = nombre('prixPaye');
  } else {
    delete art.partGardee;
    const a = achat || { id: nouvelId(), vendeur: '', notes: '' };
    Object.assign(a, {
      date: f.dateAchat.value || null,
      source: f.source.value,
      montantArticles: nombre('prixPaye') || 0,
      fraisPort: nombre('fraisPort') || 0,
      fraisProtection: nombre('fraisProtection') || 0,
    });
    if (!achat) donnees.achats.push(a);
    art.achatId = a.id;
    art.prixAchat = totalAchat(a);
    art.dateAchat = a.date;
    if (art.prixAchat > 0) delete art.coutAVenir;
  }
  if (nouveau) donnees.articles.push(art);
  if (etat.photoEnAttente) { photos.set(art.id, etat.photoEnAttente); enregistrerPhoto(art.id, etat.photoEnAttente).catch(() => toast('Photo non enregistrée (stockage plein ?)')); }
  else if (etat.photoEnAttente === null && photos.delete(art.id)) supprimerPhoto(art.id).catch(() => {});
  etat.photoEnAttente = undefined;
  assurerAchats(donnees, nouvelId);
  sauver();
  fermerDialogue($('#dialogue-article'));
  toast(nouveau ? `« ${art.titre} » est en vente` : 'Article modifié');
});

// ---------- Vente : un toucher sur « Vendu », on saisit le prix négocié ----------
function ouvrirVente(art) {
  const f = $('#form-vente');
  f.reset();
  f.id.value = art.id;
  $('#vente-titre').textContent = art.titre;
  $('#vente-photo').hidden = !sourcePhoto(art);
  if (sourcePhoto(art)) $('#vente-photo').src = sourcePhoto(art);
  $('#vente-rappel').textContent = [Number.isFinite(art.prixAffiche) ? `Prix de vente ${euros(art.prixAffiche)}` : '', art.origine !== 'perso' && Number.isFinite(art.prixAchat) ? `acheté ${euros(art.prixAchat)}` : '', C.partGardee(art) < 1 ? `tu gardes ${Math.round(C.partGardee(art) * 100)} %` : ''].filter(Boolean).join(' · ');
  f.prixVente.value = art.prixAffiche ?? '';
  f.dateVente.value = ref();
  f.frais.value = art.frais ?? '';
  // Suggestions de prix négociés : affiché, −10 %, −20 %, −30 % (arrondis à 0,50 €).
  const sug = $('#vente-suggestions');
  if (Number.isFinite(art.prixAffiche) && art.prixAffiche > 0) {
    const prix = [...new Set([1, 0.9, 0.8, 0.7].map((k) => Math.round(art.prixAffiche * k * 2) / 2))];
    sug.innerHTML = prix.map((p, i) => `<button type="button" class="puce-choix" data-prix="${p}">${fmtEuro.format(p)}${i ? ` <small>−${Math.round((1 - p / art.prixAffiche) * 100)} %</small>` : ''}</button>`).join('');
    sug.querySelectorAll('[data-prix]').forEach((b) => b.addEventListener('click', () => { f.prixVente.value = b.dataset.prix; majVente(); }));
    sug.hidden = false;
  } else sug.hidden = true;
  majVente();
  $('#dialogue-vente').showModal();
  setTimeout(() => { f.prixVente.focus(); f.prixVente.select(); }, 50);
}

function majVente() {
  const f = $('#form-vente');
  const art = donnees.articles.find((a) => a.id === f.id.value);
  if (!art) return;
  const v = f.prixVente.value === '' ? null : Number(f.prixVente.value);
  $('#vente-suggestions').querySelectorAll('[data-prix]').forEach((b) => b.classList.toggle('actif', v !== null && Number(b.dataset.prix) === v));
  apercuMarge($('#vente-marge'), art.prixAchat, v === null ? null : v * C.partGardee(art), f.frais.value === '' ? 0 : Number(f.frais.value), true);
  const conseil = art.origine === 'perso' ? null : P.prixConseilles(art.prixAchat, planActuel().coefficient);
  const alerte = $('#vente-plancher');
  alerte.hidden = !(conseil && v !== null && v < conseil.plancher);
  if (!alerte.hidden) alerte.textContent = `Sous ton plancher de ${euros(conseil.plancher)} (×2 le coût). Contre-propose plutôt, sauf si l’annonce dort depuis longtemps.`;
}
$('#form-vente').addEventListener('input', majVente);

$('#form-vente').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const art = donnees.articles.find((a) => a.id === f.id.value);
  if (!art) return;
  art.statut = 'vendu';
  art.venduA = new Date().toISOString();
  if (art.coutAVenir) { art.aCommander = true; art.dateVente = f.dateVente.value; concretiserCout(art); }
  art.prixVente = Number(f.prixVente.value);
  art.dateVente = f.dateVente.value;
  art.frais = f.frais.value === '' ? null : Number(f.frais.value);
  sauver();
  fermerDialogue($('#dialogue-vente'));
  toast(`Vendu ${fmtEuro.format(art.prixVente)} · marge ${fmtEuro.format(C.margeArticle(art))}`);
  feuDArtifice();
});

// ---------- Mon plan : le cap, calculé à partir des données ----------
// Ouvert par le bouton « Plan » en haut à droite. Pas démarré : aperçu (en mode
// exemple, comme s'il avait commencé il y a 60 jours, pour voir à quoi il ressemble).
const JOURS_APERCU_EXEMPLE = 60;

function planActuel() {
  const plan = P.planDe(donnees.reglages, ref());
  if (!plan.actif && donnees.exemple) plan.debut = C.ajouterJoursIso(ref(), -JOURS_APERCU_EXEMPLE);
  return plan;
}

/** 50 € · 12,50 € : pas de « ,00 » inutile. */
function eurosNet(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return Math.abs(Math.round(v * 100) - Math.round(v) * 100) < 1 ? eurosRond(Math.round(v)) : euros(v);
}

function rendrePlan() {
  const vue = $('#vue-plan');
  const r = ref();
  const plan = planActuel();
  const coefMin = plan.coefMin || PG.COEF_MIN;
  const E = eurosNet;
  const pl = (x, mot) => `${x} ${mot}${x > 1 ? 's' : ''}`;
  const coef = (x) => `×${String(Math.round(x * 10) / 10).replace('.', ',')}`;
  const barre = (x, cible) => `<div class="jauge"><span style="width:${Math.round(Math.min(1, cible > 0 ? Math.max(0, x) / cible : 0) * 100)}%"></span></div>`;
  const nomMois = MOIS_NOMS[Number(r.slice(5, 7)) - 1];
  const jourNom = new Date(`${r}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short' });

  const annonces = direct && Array.isArray(direct.annonces) && direct.annonces.length ? direct.annonces : null;
  const sante = annonces ? PG.santeAnnonces(donnees.articles, annonces, r, { coefMin }) : null;
  const o = PG.versObjectif(donnees, plan, r);
  const types = PG.parType(donnees.articles, plan.debut, r, { coefMin });
  const reglage = reglageRadar();
  const niche = reglage.actif && radarDonnees ? PG.nicheDuMoment(RAD.analyser({ ...radarDonnees, recherches: toutesRecherches(reglage) }, new Date().toISOString(), { caches: reglage.caches }).recherches, coefMin) : null;
  const { auto } = calculerTaches();
  const colis = auto.filter((x) => x.id.startsWith('expedier-'));
  const publiees = PG.publieesLe(donnees.articles, r, annonces);

  // Bandeau d'état : démarré, aperçu en exemple, ou pas encore démarré.
  let tete = '';
  if (!plan.actif && donnees.exemple) {
    tete = `<div class="plan-etat"><strong>Aperçu sur les données d’exemple</strong><span>Comme si le plan avait commencé le ${dateFr(plan.debut)}. Les chiffres sont fictifs.</span></div>`;
  } else if (!plan.actif) {
    tete = `<div class="plan-etat"><strong>Plan pas encore démarré</strong><span>Les compteurs partiront du jour où tu démarres, et le suivi de ta déclaration URSSAF (chaque mois) aussi.</span><button type="button" class="principal petit" id="demarrer-plan">Démarrer aujourd’hui</button></div>`;
  }

  // ---- Aujourd'hui ----
  const action = (ic, titre, sous, extra = '', fait = false) => `<li class="pg-act${fait ? ' fait' : ''}"><span class="pg-ic" aria-hidden="true">${ic}</span><span class="pg-corps"><strong>${titre}</strong>${sous ? `<small>${sous}</small>` : ''}${extra}</span></li>`;
  const actions = [];
  actions.push(action('✍️', publiees >= plan.annoncesJour ? `Les ${plan.annoncesJour} annonces du jour sont en ligne` : `Publier ${pl(plan.annoncesJour, 'annonce')} · ${publiees} / ${plan.annoncesJour}`,
    annonces ? 'Comptées depuis Vinted, à la date de publication' : 'Comptées à la date de mise en ligne de tes articles',
    barre(publiees, plan.annoncesJour), publiees >= plan.annoncesJour));
  if (niche) {
    actions.push(action('🔎', `Niche du moment : « ${esc(niche.texte)} »`,
      `${String(niche.demande).replace('.', ',')} ❤/jour en moyenne sur le Radar${niche.prixMedian ? ` · prix médian ${E(niche.prixMedian)}` : ''}${niche.coutMax ? `<br>Vise un coût Shein + port ≤ ${E(niche.coutMax)} (règle ${coef(coefMin)})` : ''}`,
      '<span class="pg-boutons"><button type="button" class="secondaire petit" data-aller="radar">Voir le Radar</button></span>'));
  } else if (!reglage.actif) {
    actions.push(action('🔎', 'Trouver quoi publier', 'Allume le Radar : il repère les articles qui prennent des favoris vite', '<span class="pg-boutons"><button type="button" class="secondaire petit" data-aller="radar">Ouvrir le Radar</button></span>'));
  }
  const remedes = sante ? sante.liste.filter((s) => s.remede).sort((x, y) => (y.age || 0) - (x.age || 0)) : [];
  for (const s of remedes.filter((x) => x.remede === 'republier').slice(0, 5)) {
    actions.push(action('🔁', `Republier « ${esc(s.article.titre)} »`, `${s.age} jours sans favori${s.vues !== null ? ` · ${s.vues} vues` : ''}`,
      `<span class="pg-boutons"><button type="button" class="secondaire petit" data-comment="republier">Comment faire</button><button type="button" class="principal petit" data-noter="republier" data-cible="${esc(s.article.id)}">Fait</button></span>`));
  }
  for (const s of remedes.filter((x) => x.remede === 'offre').slice(0, 5)) {
    const cout = PG.coutDe(s.article);
    actions.push(action('💬', `Offre aux ${pl(s.favoris, 'favori')} de « ${esc(s.article.titre)} »`,
      `Rien depuis ${s.age} jours · propose ${E(s.offre)} au lieu de ${E(s.article.prixAffiche)}${cout ? ` (encore ${coef(s.offre / cout)} le coût)` : ''}`,
      `<span class="pg-boutons"><button type="button" class="secondaire petit" data-comment="offre">Comment faire</button><button type="button" class="principal petit" data-noter="offre" data-cible="${esc(s.article.id)}">Fait</button></span>`));
  }
  for (const s of remedes.filter((x) => x.remede === 'baisser').slice(0, 5)) {
    actions.push(action('📉', `Baisser « ${esc(s.article.titre)} » de 10 %`, `Dernier recours : republiée${s.article.republieLe ? ` le ${dateFr(s.article.republieLe).slice(0, 5)}` : ''}, toujours sans favori`,
      `<span class="pg-boutons"><button type="button" class="secondaire petit" data-baisser="${esc(s.article.id)}">−10 %</button></span>`));
  }
  if (colis.length) actions.push(action('📦', `${pl(colis.length, 'colis')} à envoyer`.replace('coliss', 'colis'), `Le plus pressé : avant le ${dateFr(colis[0].echeance).slice(0, 5)}`));

  // ---- Vers l'objectif ----
  const pourSuivant = o.suivant !== null
    ? `<div class="pg-ligne"><span>Pour le palier ${o.palierAtteint + 1} (${E(o.suivant)}/jour)</span><b>+${E(o.manque)}/jour</b></div>
       ${o.ventesEnPlus !== null ? `<p class="note">Soit environ <strong>${fmtNb.format(o.ventesEnPlus)} vente${o.ventesEnPlus >= 2 ? 's' : ''} de plus par jour</strong> à ta marge moyenne (${E(o.margeMoyenne)}).${o.annoncesPourVente ? ` À ton taux de vente (≈ 1 vente pour ${o.annoncesPourVente} annonces), il faudrait publier environ <strong>${o.annoncesJour} annonces par jour</strong>.` : ' Le nombre d’annonces nécessaire s’affichera après quelques ventes de plus.'}</p>` : ''}`
    : '<p class="note">Objectif tenu sur 30 jours. Tu peux le relever dans « Régler le plan ».</p>';

  // ---- Santé ----
  const libelles = { republier: ['a', 'Republier'], offre: ['a', 'Offre'], baisser: ['r', '−10 %'] };
  const miniature = (s) => {
    const [cl, txt] = s.remede ? libelles[s.remede] : s.etat === 'marche' ? ['v', 'Ça marche'] : ['', ''];
    const img = s.article.photoVinted ? `<img src="${esc(s.article.photoVinted)}" alt="" loading="lazy">` : '';
    return `<li class="pg-mini"><span class="pg-ph">${img}</span><span class="pg-corps"><strong>${esc(s.article.titre)}</strong><small>${s.favoris} ❤ · ${s.vues ?? '—'} vues · ${pl(s.age ?? 0, 'jour')}${s.article.republieLe ? ` · republiée le ${dateFr(s.article.republieLe).slice(0, 5)}` : ''}</small></span>${txt ? `<span class="pg-etiq ${cl}">${txt}</span>` : ''}</li>`;
  };
  const marchent = sante ? sante.liste.filter((s) => s.etat === 'marche').sort((x, y) => y.favoris - x.favoris).slice(0, 3) : [];
  const aSoigner = remedes.filter((s) => !marchent.includes(s)).slice(0, 6);

  vue.innerHTML = `
    <div class="plan-entete">
      <button type="button" class="bouton-texte" id="fermer-plan">‹ Retour</button>
      <h2>Mon plan</h2>
      <span class="note">${E(plan.objectifJour)}/jour</span>
    </div>
    ${tete}

    <section class="carte pg-jour">
      <div class="carte-tete"><h2>Aujourd’hui</h2><span class="note">${jourNom} ${dateFr(r).slice(0, 5)}</span></div>
      <ul class="pg-actions">${actions.join('')}</ul>
      <p class="note">Republier, offres et colis sont aussi dans la bulle « À faire ».${annonces ? '' : ' Branche l’extension Vinted pour la santé de tes annonces.'}</p>
    </section>

    <section class="carte">
      <div class="carte-tete"><h2>Vers ${E(o.mois.objectif)}</h2><span class="note">${nomMois}</span></div>
      <div class="pg-gros ${o.mois.benefice < 0 ? 'negatif' : ''}">${E(o.mois.benefice)} <small>sur ${E(o.mois.objectif)}</small></div>
      ${barre(o.mois.benefice, o.mois.objectif)}
      <div class="pg-ligne"><span>Au rythme actuel, fin ${nomMois}</span><b>≈ ${E(Math.max(0, o.mois.projection))}</b></div>
      <div class="pg-ligne"><span>Ta moyenne (${pl(o.moyenne.jours, 'jour')})</span><b>${E(o.moyenne.parJour)}/jour</b></div>
      <ol class="paliers" aria-label="Paliers">${o.paliers.map((p, i) => `<li class="${i < o.palierAtteint ? 'fait' : i === o.palierAtteint ? 'en-cours' : ''}"><small>Palier ${i + 1}</small><strong>${p} €</strong></li>`).join('')}</ol>
      ${pourSuivant}
      <p class="note">Projection et ventes nécessaires sont des estimations, à partir de ton rythme et de tes ventes passées.</p>
    </section>

    <section class="carte">
      <div class="carte-tete"><h2>Santé de tes annonces</h2><span class="note">${sante ? `${sante.enLigne} en ligne` : ''}</span></div>
      ${!sante ? '<p class="note">Il faut l’extension Vinted sur le PC : elle relève les favoris et les vues de chaque annonce.</p>'
        : !sante.enLigne ? '<p class="note">Aucune annonce en ligne reliée à un article.</p>' : `
      <div class="pg-kpis">
        <div><b class="v">${sante.avecFavoris}</b><span>avec favoris</span></div>
        <div><b class="${sante.dorment ? 'a' : ''}">${sante.dorment}</b><span>dorment (${PG.SEUIL_DORT} j)</span></div>
        <div><b>${sante.vuesMoyennes ?? '—'}</b><span>vues en moyenne</span></div>
      </div>
      <ul class="pg-minis">${[...marchent, ...aSoigner].map(miniature).join('')}</ul>
      <p class="note">Une annonce dort après ${PG.SEUIL_DORT} jours sans favori. Ordre : republier → offre aux favoris → −10 % en dernier recours. Des règles du plan, pas des garanties.</p>`}
    </section>

    <section class="carte">
      <div class="carte-tete"><h2>Ce qui marche chez toi</h2><span class="note">depuis le ${dateFr(plan.debut).slice(0, 5)}</span></div>
      ${types.lignes.length ? `<ul class="pg-types">${types.lignes.slice(0, 6).map((l) => `<li><strong>${l.type}</strong><span>${pl(l.ventes, 'vente')} · ${E(l.margeMoyenne)} de marge</span><b class="${l.coefficient === null ? '' : l.coefficient >= coefMin ? 'v' : 'r'}">${l.coefficient === null ? '—' : coef(l.coefficient)}</b></li>`).join('')}</ul>
      ${types.sousRegle.length ? `<p class="note pg-alerte">⚠️ ${pl(types.sousRegle.length, 'vente')} sous ${coef(coefMin)} : vérifie ton prix avant de publier (${coef(coefMin)} le coût Shein + port).</p>` : `<p class="note">Toutes tes ventes respectent la règle ${coef(coefMin)}.</p>`}` : '<p class="note">Après tes premières ventes : les types d’articles qui se vendent le mieux, leur marge et leur coefficient.</p>'}
    </section>

    <section class="carte">
      <h2>Notifications</h2>
      <div class="pg-ligne"><span>☀️ Programme du matin</span><b>9 h</b></div>
      <div class="pg-ligne"><span>🌙 Bilan du soir</span><b>21 h</b></div>
      <div class="pg-ligne"><span>📅 Bilan de la semaine</span><b>dim. 20 h</b></div>
      <p class="note">${configNotifs() ? 'Activées sur cet appareil.' : 'Pas encore activées sur cet appareil.'} Calculées à chaque ouverture de Resold.</p>
      <button type="button" class="secondaire petit" data-aller="donnees">Régler les notifications</button>
    </section>

    <details class="carte reglages-plan">
      <summary><h2>Régler le plan</h2></summary>
      <form id="form-plan">
        <div class="duo">
          <label>Début du plan<input name="debut" type="date" value="${plan.debut}"></label>
          <label>Bénéfice visé par jour<span class="champ-euro"><input name="objectifJour" type="number" min="1" step="1" inputmode="numeric" value="${plan.objectifJour}"></span></label>
        </div>
        <div class="duo">
          <label>Annonces par jour<input name="annoncesJour" type="number" min="1" step="1" inputmode="numeric" value="${plan.annoncesJour}"></label>
          <label>Prix minimum (× le coût)<input name="coefMin" type="number" min="1" step="0.1" inputmode="decimal" value="${coefMin}"></label>
        </div>
        <button type="submit" class="principal">${plan.actif ? 'Enregistrer le plan' : 'Enregistrer et démarrer'}</button>
      </form>
    </details>`;

  const enregistrerPlan = (valeurs) => {
    const { actif, ...base } = P.planDe(donnees.reglages, r);
    donnees.reglages.plan = { ...base, ...valeurs, maj: new Date().toISOString() };
    // Le suivi URSSAF démarre avec le plan (déclaration mensuelle), et suit sa
    // date de début tant qu'aucune période n'a été déclarée.
    const u = donnees.reglages.urssaf;
    const declarees = u && u.declares && Object.keys(u.declares).length;
    if (!donnees.exemple && !(u && u.arrete) && (!u || !u.debut || (u.auto && !declarees))) {
      donnees.reglages.urssaf = { periodicite: 'mensuelle', taux: U.TAUX_DEFAUT, declares: {}, ...(u && u.debut ? u : {}), debut: donnees.reglages.plan.debut, auto: true, maj: new Date().toISOString() };
    }
    sauver();
  };
  $('#fermer-plan').addEventListener('click', () => { etat.vue = etat.avantPlan || 'tableau'; rendre(); });
  if ($('#demarrer-plan')) $('#demarrer-plan').addEventListener('click', () => {
    enregistrerPlan({ debut: r });
    toast('Plan démarré : c’est parti');
  });
  vue.querySelectorAll('[data-aller]').forEach((b) => b.addEventListener('click', () => { etat.vue = b.dataset.aller; rendre(); window.scrollTo(0, 0); }));
  vue.querySelectorAll('[data-noter]').forEach((b) => b.addEventListener('click', () => {
    const art = donnees.articles.find((a) => a.id === b.dataset.cible);
    if (art) noterAnnonce(art, b.dataset.noter);
  }));
  vue.querySelectorAll('[data-baisser]').forEach((b) => b.addEventListener('click', () => baisserPrix(donnees.articles.find((a) => a.id === b.dataset.baisser))));
  vue.querySelectorAll('[data-comment]').forEach((b) => b.addEventListener('click', () => {
    alert(b.dataset.comment === 'republier'
      ? 'Republier une annonce qui dort :\n\n1. Sur Vinted, ouvre l’annonce et garde ses photos et sa description.\n2. Supprime-la.\n3. Recrée-la avec le même titre (change la première photo si tu peux).\n\nResold reconnaît le même titre et garde l’article, avec ses chiffres. Appuie sur « Fait » une fois en ligne.'
      : 'Offre aux favoris :\n\nEnvoie ce prix aux personnes qui ont mis l’annonce en favori (par message sur Vinted). Il ne descend jamais sous ta règle de prix minimum. Appuie sur « Fait » une fois envoyé : la prochaine offre sera proposée dans 7 jours au plus tôt.');
  }));
  $('#form-plan').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const v = {};
    for (const c of ['objectifJour', 'annoncesJour', 'coefMin']) {
      if (f[c].value !== '' && Number(f[c].value) > 0) v[c] = Number(f[c].value);
    }
    if (v.coefMin !== undefined) v.coefMin = Math.max(1, v.coefMin);
    v.debut = f.debut.value || r;
    if (donnees.exemple && !confirm('Tu es en mode exemple : le plan sera enregistré, mais les chiffres resteront fictifs tant que tu n’auras pas quitté l’exemple. Continuer ?')) return;
    enregistrerPlan(v);
    toast('Plan enregistré');
  });
}

// ---------- Achats : tout ce que tu as acheté pour revendre ----------
function rendreAchats() {
  const vue = $('#vue-achats');
  const achetes = donnees.articles.filter((a) => a.origine !== 'perso' && a.achatId);
  const achats = donnees.achats.filter((x) => achetes.some((a) => a.achatId === x.id));
  const total = achats.reduce((s, x) => s + totalAchat(x), 0);
  const revendus = achetes.filter((a) => a.statut === 'vendu');
  const recupere = revendus.reduce((s, a) => s + (a.prixVente || 0), 0);
  const moisCourant = ref().slice(0, 7);
  const ceMois = achats.filter((x) => (x.date || '').startsWith(moisCourant)).reduce((s, x) => s + totalAchat(x), 0);
  const ordre = new Map(donnees.achats.map((a, i) => [a.id, i]));
  const tries = [...achats].sort((a, b) => (b.date || '').localeCompare(a.date || '') || ordre.get(b.id) - ordre.get(a.id));
  const parMois = new Map();
  for (const x of tries) {
    const m = (x.date || 'sans date').slice(0, 7);
    if (!parMois.has(m)) parMois.set(m, []);
    parMois.get(m).push(x);
  }
  const taux = achetes.length ? revendus.length / achetes.length : null;

  vue.innerHTML = `
    <div class="barre-groupe"><button type="button" class="secondaire petit" data-groupe="tous">🛒 Robes Shein commandées ensemble</button></div>
    <div class="kpis">
      ${kpi({ cle: 'totalAchats', libelle: 'Dépensé en achats', icone: 'sac', valeur: euros(total), anim: { v: total, f: 'euro' }, sous: `dont <span class="fort">${euros(ceMois)}</span> ce mois-ci` })}
      ${kpi({ libelle: 'Articles achetés', icone: 'boite', valeur: String(achetes.length), anim: { v: achetes.length, f: 'nb' }, sous: achetes.length ? `coût moyen ${euros(total / achetes.length)}` : '' })}
      ${kpi({ libelle: 'Déjà revendus', icone: 'etiquette', valeur: `${revendus.length} / ${achetes.length}`, extra: jauge(taux) })}
      ${kpi({ libelle: 'Récupéré', icone: 'tendance', valeur: euros(recupere), anim: { v: recupere, f: 'euro' }, sous: 'en revendant tes achats' })}
    </div>
    ${tries.length ? [...parMois.entries()].map(([m, liste]) => {
      const t = liste.reduce((s, x) => s + totalAchat(x), 0);
      return `<h2 class="titre-section">${m === 'sans date' ? 'Sans date' : `${moisLong(m)} ${m.slice(0, 4)}`} <small>· ${liste.length} achat${liste.length > 1 ? 's' : ''} · ${euros(t)}</small></h2>
        <div class="grille-achats">${liste.map((x) => {
          const arts = donnees.articles.filter((a) => a.achatId === x.id);
          const detail = [x.fraisPort ? `port ${euros(x.fraisPort)}` : '', x.fraisProtection ? `protection ${euros(x.fraisProtection)}` : ''].filter(Boolean).join(' · ');
          return `<button type="button" class="carte-achat" data-article="${esc(arts[0].id)}">
            <span class="carte-achat-tete"><span>${dateFr(x.date)}${x.source ? ` · ${esc(x.source)}` : ''}</span><span class="carte-achat-prix">${euros(totalAchat(x))}</span></span>
            <span class="carte-achat-titre">${arts.length > 1 ? `Lot de ${arts.length} articles` : esc(arts[0].titre)}</span>
            ${detail ? `<span class="sous">dont ${detail}</span>` : ''}
            ${arts.map((a) => `<span class="etat-achat">${arts.length > 1 ? `${esc(a.titre)} : ` : ''}${a.statut === 'vendu'
              ? `<span class="fort">Revendu ${euros(a.prixVente)}</span> · ${C.margeArticle(a) >= 0 ? '+' : ''}${euros(C.margeArticle(a))}`
              : `En vente${Number.isFinite(a.prixAffiche) ? ` à ${euros(a.prixAffiche)}` : ''}`}</span>`).join('')}
          </button>`;
        }).join('')}</div>`;
    }).join('') : '<p class="vide carte">Aucun achat pour l’instant. Quand tu ajoutes un « Nouvel article » acheté pour revendre, il apparaît ici avec ce qu’il t’a coûté.</p>'}`;
  vue.insertAdjacentHTML('beforeend', sectionFrais());
  vue.querySelectorAll('[data-article]').forEach((b) => b.addEventListener('click', () => ouvrirArticle(donnees.articles.find((a) => a.id === b.dataset.article))));
  $('#ajouter-frais').addEventListener('click', () => ouvrirFrais());
  vue.querySelectorAll('[data-supprimer-frais]').forEach((b) => b.addEventListener('click', () => {
    const f = donnees.depenses.find((x) => x.id === b.dataset.supprimerFrais);
    if (!f || !confirm(`Supprimer « ${f.libelle} » (${euros(f.montant)}) ?`)) return;
    donnees.depenses = donnees.depenses.filter((x) => x !== f);
    sauver();
    toast('Frais supprimé');
  }));
}

// ---------- Frais : emballages, boosts, envois… ----------
const CATEGORIES_FRAIS = ['Emballages', 'Boosts / mise en avant', 'Envois', 'Autre'];

function sectionFrais() {
  const liste = [...donnees.depenses].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const total = liste.reduce((s, x) => s + (x.montant || 0), 0);
  return `<div class="carte-tete titre-frais"><h2 class="titre-section">Frais <small>· ${euros(total)}</small></h2><button type="button" class="secondaire petit" id="ajouter-frais">${icone('plus')}Ajouter un frais</button></div>
    ${liste.length ? `<ul class="liste-frais carte">${liste.slice(0, 30).map((f) => `<li>
      <span><strong>${esc(f.libelle || 'Frais')}</strong><small>${dateFr(f.date)}${f.categorie ? ` · ${esc(f.categorie)}` : ''}</small></span>
      <span class="num">${euros(f.montant)}</span>
      <button type="button" class="icone-seule" data-supprimer-frais="${esc(f.id)}" aria-label="Supprimer ${esc(f.libelle)}">${icone('poubelle')}</button>
    </li>`).join('')}</ul>` : '<p class="vide carte">Pas encore de frais. Pochettes, boosts, envois à ta charge : ajoute-les ici pour un bénéfice juste.</p>'}`;
}

function ouvrirFrais() {
  const f = $('#form-frais');
  f.reset();
  f.date.value = ref();
  f.categorie.value = 'Emballages';
  const zone = $('#choix-categorie-frais');
  const dessiner = () => {
    zone.innerHTML = CATEGORIES_FRAIS.map((c) => `<button type="button" class="puce-choix ${c === f.categorie.value ? 'actif' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
    zone.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { f.categorie.value = b.dataset.cat; dessiner(); }));
  };
  dessiner();
  $('#dialogue-frais').showModal();
  setTimeout(() => f.libelle.focus(), 50);
}

$('#form-frais').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  quitterExempleSiBesoin();
  donnees.depenses.push({ id: nouvelId(), date: f.date.value, libelle: f.libelle.value.trim(), categorie: f.categorie.value, montant: Number(f.montant.value) });
  sauver();
  fermerDialogue($('#dialogue-frais'));
  toast(`Frais ajouté : ${euros(Number(f.montant.value))}`);
});

// ---------- Petits utilitaires d'interface ----------
function toast(texte) {
  const t = $('#toast');
  t.textContent = texte;
  t.hidden = false;
  clearTimeout(toast.minuteur);
  toast.minuteur = setTimeout(() => { t.hidden = true; }, 2600);
}

/** Retire les données d'exemple en gardant ce que l'utilisateur a saisi lui-même. */
function quitterExemple() {
  const estExemple = (a) => a.exemple || (TITRES_EXEMPLE.has(a.titre) && !a.maj);
  donnees.articles = donnees.articles.filter((a) => !estExemple(a));
  donnees.depenses = donnees.depenses.filter((d) => !(d.exemple || (LIBELLES_EXEMPLE.has(d.libelle) && !d.maj)));
  assurerAchats(donnees, nouvelId);
  delete donnees.exemple;
  photo = instantane(donnees); // les exemples ne laissent pas de trace de suppression
  sauver();
}

/** En mode exemple, la première vraie saisie propose d'effacer les exemples. */
function quitterExempleSiBesoin() {
  if (donnees.exemple && confirm('Tu es en mode exemple. Effacer les données d’exemple pour commencer avec tes vraies données ?')) {
    quitterExemple();
  }
}

// ---------- Bilan annuel ----------
// ---------- Déclaration URSSAF (micro-entreprise) ----------
const STATUTS_URSSAF = { en_cours: 'en cours', a_declarer: 'à déclarer', en_retard: 'en retard', declaree: 'déclarée' };

function carteUrssaf() {
  const u = U.reglagesUrssaf(donnees.reglages);
  const r = ref();
  // Déclaration mensuelle, démarrée avec le plan : seul le taux se règle.
  const reglages = `<form id="form-urssaf" class="form-urssaf">
      <label>Taux de cotisation<span class="champ-pct"><input name="taux" type="number" min="0" max="50" step="0.1" inputmode="decimal" value="${u.taux}"></span></label>
      <div class="actions"><button type="submit" class="principal petit">Enregistrer</button><button type="button" class="bouton-texte petit danger-texte" id="couper-urssaf">Arrêter le suivi</button></div>
    </form>`;
  const note = '<p class="note">Déclaration chaque mois, avant la fin du mois suivant. Seules les ventes d’articles achetés pour revendre comptent (pas tes affaires ni les articles confiés), à la date de vente. Taux indicatif de 12,3 % pour la vente de marchandises, plus 1 % si tu as choisi le versement libératoire de l’impôt : vérifie sur autoentrepreneur.urssaf.fr. Resold n’envoie rien : la déclaration se fait sur le site de l’URSSAF.</p>';
  if (!u.actif) {
    return `<div class="carte urssaf sans-impression"><h2>Déclaration URSSAF</h2>
      <p class="plan-explique">Chaque mois : le chiffre d’affaires Vinted à déclarer, la date limite et un rappel. Le suivi démarre avec ton plan.</p>
      ${donnees.reglages.urssaf && donnees.reglages.urssaf.arrete && donnees.reglages.plan
        ? '<button type="button" class="secondaire petit" id="reprendre-urssaf">Reprendre le suivi</button>'
        : '<button type="button" class="secondaire petit" id="urssaf-vers-plan">Ouvrir le plan</button>'}</div>`;
  }
  const ps = U.periodes(donnees, donnees.reglages, r);
  const aFaire = ps.filter((p) => p.statut === 'a_declarer' || p.statut === 'en_retard').reverse()[0];
  const enCours = ps.find((p) => p.statut === 'en_cours');
  const tete = aFaire
    ? `<div class="urssaf-a-faire ${aFaire.statut}">
        <span class="libelle">${aFaire.statut === 'en_retard' ? 'En retard' : 'À déclarer'} · ${aFaire.libelle}</span>
        <strong class="kpi-valeur">${eurosNet(aFaire.ca)}</strong>
        <span class="kpi-sous">avant le ${dateFr(aFaire.echeance)} · environ ${eurosNet(aFaire.cotisations)} de cotisations</span>
        <span class="urssaf-actions"><button type="button" class="secondaire petit" data-copier-ca="${aFaire.ca}">Copier le montant</button><button type="button" class="principal petit" data-declarer="${aFaire.cle}">C’est déclaré</button></span>
      </div>`
    : `<p class="plan-explique">Rien à déclarer pour l’instant.${enCours ? ` Période en cours : ${enCours.libelle}, ${eurosNet(enCours.ca)} à ce jour, à déclarer avant le ${dateFr(enCours.echeance)}.` : ''}</p>`;
  return `<div class="carte urssaf sans-impression"><h2>Déclaration URSSAF</h2>
    ${tete}
    <ul class="urssaf-liste">
      ${ps.slice(0, 12).map((p) => `<li>
        <span class="urssaf-periode"><strong>${p.libelle}</strong><small>${eurosNet(p.ca)} · cotisations ${eurosNet(p.cotisations)}</small></span>
        <span class="urssaf-etat"><span class="statut statut-urssaf-${p.statut}">${p.declaree ? `déclarée le ${dateFr(p.dateDeclaration)}` : STATUTS_URSSAF[p.statut]}</span>${p.declaree ? `<button type="button" class="bouton-texte petit" data-annuler-declaration="${p.cle}">Annuler</button>` : p.statut !== 'en_cours' ? `<button type="button" class="bouton-texte petit" data-declarer="${p.cle}">Marquer déclarée</button>` : ''}</span>
      </li>`).join('')}
    </ul>
    <details class="plus"><summary>Réglages</summary>${reglages}</details>
    ${note}</div>`;
}

function brancherUrssaf() {
  const enregistrerUrssaf = (maj) => {
    const u = U.reglagesUrssaf(donnees.reglages);
    const { actif, ...base } = u;
    donnees.reglages.urssaf = { ...base, ...maj, maj: new Date().toISOString() };
    sauver();
  };
  const f = $('#form-urssaf');
  if (f) {
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      enregistrerUrssaf({ taux: f.taux.value === '' ? U.TAUX_DEFAUT : Number(f.taux.value) });
      toast('Taux enregistré');
    });
  }
  if ($('#reprendre-urssaf')) $('#reprendre-urssaf').addEventListener('click', () => {
    donnees.reglages.urssaf = { periodicite: 'mensuelle', taux: U.TAUX_DEFAUT, declares: {}, debut: donnees.reglages.plan.debut, auto: true, maj: new Date().toISOString() };
    sauver();
    toast('Suivi URSSAF repris');
  });
  if ($('#urssaf-vers-plan')) $('#urssaf-vers-plan').addEventListener('click', () => $('#ouvrir-plan').click());
  if ($('#couper-urssaf')) $('#couper-urssaf').addEventListener('click', () => {
    if (!confirm('Arrêter le suivi URSSAF ? Les mois déclarés sont oubliés.')) return;
    donnees.reglages.urssaf = { arrete: true, maj: new Date().toISOString() };
    sauver();
  });
  document.querySelectorAll('[data-declarer]').forEach((b) => b.addEventListener('click', () => {
    const u = U.reglagesUrssaf(donnees.reglages);
    enregistrerUrssaf({ declares: { ...u.declares, [b.dataset.declarer]: ref() } });
    toast('Période marquée déclarée');
  }));
  document.querySelectorAll('[data-annuler-declaration]').forEach((b) => b.addEventListener('click', () => {
    const u = U.reglagesUrssaf(donnees.reglages);
    const declares = { ...u.declares };
    delete declares[b.dataset.annulerDeclaration];
    enregistrerUrssaf({ declares });
  }));
  document.querySelectorAll('[data-copier-ca]').forEach((b) => b.addEventListener('click', () => copier(String(Math.round(Number(b.dataset.copierCa))), 'Montant')));
}

function rendreBilan() {
  const vue = $('#vue-bilan');
  const annees = C.anneesDisponibles(donnees.articles, donnees.depenses, ref());
  if (!etat.anneeBilan || !annees.includes(etat.anneeBilan)) etat.anneeBilan = annees[0];
  const b = C.bilanAnnuel(donnees.articles, donnees.depenses, etat.anneeBilan);
  const t = b.total;
  const cats = Object.entries(b.depensesParCategorie).sort((x, y) => y[1] - x[1]);

  vue.innerHTML = `
    <div class="barre-filtres sans-impression">
      <label>Année<select id="annee-bilan">${annees.map((a) => `<option ${a === etat.anneeBilan ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
      <button type="button" class="secondaire" id="imprimer">Imprimer / enregistrer en PDF</button>
      <button type="button" class="secondaire" id="csv-ventes-annee">Ventes ${etat.anneeBilan} (CSV)</button>
      ${t.depenses ? `<button type="button" class="secondaire" id="csv-depenses-annee">Frais ${etat.anneeBilan} (CSV)</button>` : ''}
    </div>
    ${carteUrssaf()}
    <div class="impression">
      <h2 class="titre-section">Bilan ${b.annee}</h2>
      <div class="kpis">
        ${tuile('Chiffre d’affaires', euros(t.ca), `${t.nbVentes} vente(s)`, 'mise-en-avant')}
        ${t.depenses ? tuile('Frais généraux', euros(t.depenses)) : ''}
        ${tuile('Bénéfice net', euros(t.beneficeNet), '', `mise-en-avant ${t.beneficeNet < 0 ? 'negatif' : ''}`)}
        ${tuile('Dépensé en achats', euros(t.achats), 'articles achetés cette année, vendus ou non')}
      </div>
      ${detailParMois(b, t)}
      <div class="deux-colonnes">
        ${cats.length ? `<div class="carte"><h2>Frais par catégorie</h2>
          <table class="tableau compact"><tbody>${cats.map(([c, v]) => `<tr><td>${esc(c)}</td><td class="num">${euros(v)}</td></tr>`).join('')}</tbody></table>
        </div>` : ''}
        <div class="carte"><h2>Déclaration par la plateforme (DAC7)</h2>
          <p>Depuis 2023, les plateformes comme Vinted transmettent à l’administration fiscale les informations des vendeurs ayant réalisé, dans l’année, <strong>au moins 30 ventes ou au moins 2 000 €</strong> de ventes (directive européenne 2021/514).</p>
          <p>${b.annee} : <strong>${t.nbVentes} vente(s)</strong> sur 30 · <strong>${euros(t.ca)}</strong> sur 2 000 € — ${b.dac7.atteint ? '<span class="statut statut-attention">seuil atteint</span>' : 'seuil non atteint'}.</p>
          <p class="note">Être déclaré par la plateforme ne veut pas dire être imposable : la vente occasionnelle de tes propres affaires n’a pas le même statut qu’une activité d’achat-revente. Fais vérifier ta situation (impots.gouv.fr, ou un comptable). Ces chiffres ne valent que ce que valent les données saisies.</p>
        </div>
      </div>
    </div>`;

  brancherUrssaf();
  $('#annee-bilan').addEventListener('change', (e) => { etat.anneeBilan = e.target.value; rendre(); });
  $('#imprimer').addEventListener('click', () => window.print());
  $('#csv-ventes-annee').addEventListener('click', () => {
    const ventes = donnees.articles.filter((a) => a.statut === 'vendu' && (a.dateVente || '').startsWith(etat.anneeBilan))
      .sort((x, y) => x.dateVente.localeCompare(y.dateVente));
    telecharger(`ventes-${etat.anneeBilan}.csv`, ecrireCSV(ventes, COLONNES_VENTES), 'text/csv;charset=utf-8');
  });
  if ($('#csv-depenses-annee')) $('#csv-depenses-annee').addEventListener('click', () => {
    const dep = donnees.depenses.filter((d) => (d.date || '').startsWith(etat.anneeBilan)).sort((x, y) => x.date.localeCompare(y.date));
    telecharger(`depenses-${etat.anneeBilan}.csv`, ecrireCSV(dep, COLONNES_DEPENSES), 'text/csv;charset=utf-8');
  });
}

// ---------- Import / export ----------
const COLONNES_ARTICLES = [
  ['Titre', 'titre'], ['Marque', 'marque'], ['Catégorie', 'categorie'], ['Taille', 'taille'], ['Statut', null],
  ["Date d'achat", 'dateAchat'], ['Date de mise en ligne', 'dateMiseEnLigne'], ['Date de vente', 'dateVente'],
  ["Prix d'achat", 'prixAchat'], ['Prix affiché', 'prixAffiche'], ['Prix de vente', 'prixVente'], ['Frais', 'frais'], ['Notes', 'notes'],
].map(([titre, champ]) => ({
  titre,
  valeur: champ ? (a) => (champ.startsWith('date') ? dateFr(a[champ]) : a[champ]) : (a) => C.STATUTS[a.statut],
}));
const COLONNES_VENTES = [
  { titre: 'Date de vente', valeur: (a) => dateFr(a.dateVente) },
  { titre: 'Article', valeur: (a) => a.titre },
  { titre: 'Marque', valeur: (a) => a.marque },
  { titre: 'Catégorie', valeur: (a) => a.categorie },
  { titre: "Prix d'achat", valeur: (a) => a.prixAchat },
  { titre: 'Prix de vente', valeur: (a) => a.prixVente },
  { titre: 'Frais', valeur: (a) => a.frais },
  { titre: 'Marge', valeur: (a) => C.margeArticle(a) },
];
const COLONNES_DEPENSES = [
  { titre: 'Date', valeur: (d) => dateFr(d.date) },
  { titre: 'Libellé', valeur: (d) => d.libelle },
  { titre: 'Catégorie', valeur: (d) => d.categorie },
  { titre: 'Montant', valeur: (d) => d.montant },
];

function exporterSauvegarde() {
  donnees.reglages.derniereSauvegarde = ref();
  const { exemple, ...aSauver } = donnees;
  telecharger(`sauvegarde-vinted-${ref()}.json`, JSON.stringify(aSauver, null, 2), 'application/json');
  sauver();
}

function rendreDonnees() {
  const vue = $('#vue-donnees');
  vue.innerHTML = `
    <div class="carte" id="carte-sync"></div>
    <div class="carte" id="carte-notifs"></div>
    <div class="carte">
      <h2>Importer des articles (CSV)</h2>
      <p>Un export Vinteo, ton tableur Excel ou Google Sheets enregistré en CSV… Les colonnes sont reconnues automatiquement, et tu peux corriger la correspondance avant d’importer. Les articles sont <strong>ajoutés</strong> à ceux déjà présents.</p>
      <div class="actions">
        <label class="bouton principal">Choisir un fichier CSV<input type="file" id="fichier-csv" accept=".csv,text/csv,.txt" hidden></label>
        <button type="button" class="secondaire" id="modele-csv">Télécharger le modèle</button>
      </div>
      <div id="apercu-import"></div>
    </div>
    <div class="carte">
      <h2>Exporter</h2>
      <div class="actions">
        <button type="button" class="secondaire" id="export-articles">Tous les articles (CSV)</button>
        <button type="button" class="secondaire" id="export-depenses">Tous les frais (CSV)</button>
      </div>
      <p class="note">Format compatible Excel en français (séparateur « ; », virgule décimale).</p>
    </div>
    <div class="carte">
      <h2>Sauvegarde</h2>
      <p>Tes données sont stockées <strong>uniquement dans ce navigateur, sur cet appareil</strong>. Vider les données du navigateur les efface. Exporte une sauvegarde régulièrement, et restaure-la pour passer sur un autre appareil.</p>
      <p class="note">${donnees.articles.length} article(s), ${donnees.depenses.length} frais. Dernière sauvegarde : ${donnees.reglages.derniereSauvegarde ? dateFr(donnees.reglages.derniereSauvegarde) : 'jamais'}.</p>
      <div class="actions">
        <button type="button" class="principal" id="sauvegarder">Exporter une sauvegarde (JSON)</button>
        <label class="bouton secondaire">Restaurer une sauvegarde<input type="file" id="fichier-json" accept=".json,application/json" hidden></label>
        <button type="button" class="danger" id="tout-effacer">Tout effacer</button>
      </div>
    </div>`;

  rendreCarteSync();
  rendreCarteNotifs();
  if (etat.import) rendreApercuImport();

  $('#fichier-csv').addEventListener('change', async (e) => {
    const fichier = e.target.files[0];
    if (!fichier) return;
    let texte = await fichier.text();
    if (texte.includes('�')) {
      // Fichier probablement en Windows-1252 (Excel ancien).
      texte = new TextDecoder('windows-1252').decode(await fichier.arrayBuffer());
    }
    const lignes = lireCSV(texte);
    if (lignes.length < 2) { alert('Le fichier ne contient pas de lignes de données.'); return; }
    etat.import = { nom: fichier.name, entetes: lignes[0], lignes: lignes.slice(1), correspondance: devinerCorrespondance(lignes[0]) };
    rendreApercuImport();
  });
  $('#modele-csv').addEventListener('click', () => {
    const modele = '﻿Titre;Marque;Catégorie;Taille;Statut;Date d\'achat;Date de mise en ligne;Date de vente;Prix d\'achat;Prix affiché;Prix de vente;Frais;Notes\r\n'
      + 'Jean droit;Levi\'s;Jeans;W30;En vente;02/11/2026;03/11/2026;;8;25;;;\r\n'
      + 'Pull col roulé;Zara;Pulls;M;Vendu;15/10/2026;16/10/2026;28/10/2026;4;15;13;0,5;\r\n';
    telecharger('modele-import-vinted.csv', modele, 'text/csv;charset=utf-8');
  });
  $('#export-articles').addEventListener('click', () => telecharger(`articles-${ref()}.csv`, ecrireCSV(donnees.articles, COLONNES_ARTICLES), 'text/csv;charset=utf-8'));
  $('#export-depenses').addEventListener('click', () => telecharger(`depenses-${ref()}.csv`, ecrireCSV(donnees.depenses, COLONNES_DEPENSES), 'text/csv;charset=utf-8'));
  $('#sauvegarder').addEventListener('click', exporterSauvegarde);
  $('#fichier-json').addEventListener('change', async (e) => {
    const fichier = e.target.files[0];
    if (!fichier) return;
    try {
      const nouvelles = normaliser(JSON.parse(await fichier.text()));
      if (confirm(`Remplacer les données actuelles par cette sauvegarde (${nouvelles.articles.length} articles, ${nouvelles.depenses.length} frais) ?`)) {
        donnees = nouvelles;
        sauver();
      }
    } catch (err) {
      alert(`Restauration impossible : ${err.message}`);
    }
  });
  $('#tout-effacer').addEventListener('click', () => {
    if (confirm(configSync().jeton ? 'Effacer définitivement toutes les données ? La synchronisation les effacera aussi sur tes autres appareils.' : 'Effacer définitivement toutes les données de cet appareil ?') && confirm('Vraiment ? Pense à exporter une sauvegarde avant.')) {
      donnees = donneesVides();
      etat.import = null;
      sauver();
    }
  });
}

function rendreApercuImport() {
  const zone = $('#apercu-import');
  const imp = etat.import;
  const options = (choisi) => `<option value="">— ignorer —</option>${Object.entries(CHAMPS_IMPORT)
    .map(([c, d]) => `<option value="${c}" ${c === choisi ? 'selected' : ''}>${d.libelle}</option>`).join('')}`;
  const { articles, erreurs } = lignesEnArticles(imp.lignes, imp.correspondance, nouvelId);
  const nbVendus = articles.filter((a) => a.statut === 'vendu').length;
  zone.innerHTML = `
    <h3>${esc(imp.nom)} — ${imp.lignes.length} ligne(s)</h3>
    <p class="note">Pour chaque colonne de ton fichier, choisis le champ correspondant. Aperçu des 5 premières lignes.</p>
    <div class="defile"><table class="tableau compact correspondance"><thead><tr>
      ${imp.entetes.map((e, i) => `<th><div class="sous">${esc(e)}</div><select data-col="${i}">${options(imp.correspondance[i])}</select></th>`).join('')}
    </tr></thead><tbody>
      ${imp.lignes.slice(0, 5).map((l) => `<tr>${imp.entetes.map((_, i) => `<td>${esc(l[i])}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    <p><strong>${articles.length} article(s)</strong> seront ajoutés, dont ${nbVendus} vendu(s).</p>
    ${erreurs.length ? `<details class="avertissements" open><summary>${erreurs.length} avertissement(s)</summary><ul>${erreurs.slice(0, 20).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${erreurs.length > 20 ? '<p>…</p>' : ''}</details>` : ''}
    <div class="actions">
      <button type="button" class="principal" id="valider-import" ${articles.length ? '' : 'disabled'}>Importer ${articles.length} article(s)</button>
      <button type="button" class="secondaire" id="annuler-import">Annuler</button>
    </div>`;
  zone.querySelectorAll('select[data-col]').forEach((s) => s.addEventListener('change', () => {
    imp.correspondance[+s.dataset.col] = s.value;
    rendreApercuImport();
  }));
  $('#valider-import').addEventListener('click', () => {
    if (donnees.exemple && confirm("Effacer les données d'exemple avant d'importer ?")) quitterExemple();
    donnees.articles.push(...articles);
    assurerAchats(donnees, nouvelId);
    etat.import = null;
    etat.vue = 'articles';
    etat.filtreStatut = 'tous';
    sauver();
  });
  $('#annuler-import').addEventListener('click', () => { etat.import = null; rendreApercuImport.vide(); });
}
rendreApercuImport.vide = () => { $('#apercu-import').innerHTML = ''; };

// ---------- Fenêtres : fermeture animée ----------
function fermerDialogue(dlg) {
  if (!dlg.open || dlg.classList.contains('fermeture')) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { dlg.close(); return; }
  dlg.classList.add('fermeture');
  setTimeout(() => { dlg.classList.remove('fermeture'); dlg.close(); }, 180);
}
document.querySelectorAll('[data-fermer]').forEach((b) => b.addEventListener('click', () => fermerDialogue(b.closest('dialog'))));
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('cancel', (e) => { e.preventDefault(); fermerDialogue(d); }));
$('#quitter-exemple').addEventListener('click', () => { quitterExemple(); toast('Données d’exemple effacées'); });

// ---------- Synchronisation téléphone ↔ ordinateur ----------
const CLE_SYNC = 'vinted-dashboard:sync';
const etatSync = { statut: 'inactif', message: '', enCours: false, encore: false };

function configSync() {
  try { return JSON.parse(localStorage.getItem(CLE_SYNC)) || {}; } catch { return {}; }
}
function ecrireConfigSync(c) {
  try { localStorage.setItem(CLE_SYNC, JSON.stringify(c)); } catch { /* sans gravité */ }
}

function planifierSync() {
  clearTimeout(planifierSync.minuteur);
  planifierSync.minuteur = setTimeout(synchroniser, 1500);
}

async function synchroniser({ manuel = false } = {}) {
  const config = configSync();
  if (!config.jeton) return;
  if (donnees.exemple) {
    etatSync.statut = 'pause';
    etatSync.message = 'En pause pendant le mode exemple';
    rendreEtatSync();
    return;
  }
  if (etatSync.enCours) { etatSync.encore = true; return; }
  etatSync.enCours = true;
  etatSync.statut = 'encours';
  rendreEtatSync();
  try {
    if (!config.gistId) {
      config.gistId = await trouverOuCreerGist(config.jeton, versGist(donnees));
      ecrireConfigSync(config);
    }
    const distant = await lireGist(config.jeton, config.gistId);
    if (SYNC.derniereLectureRadar && (!radarDonnees || SYNC.derniereLectureRadar.le !== radarDonnees.le || JSON.stringify(SYNC.derniereLectureRadar.pause) !== JSON.stringify(radarDonnees.pause))) {
      noterRadarNotifs(radarDonnees, SYNC.derniereLectureRadar);
      radarDonnees = SYNC.derniereLectureRadar;
      ecrireLocal(CLE_RADAR, JSON.stringify(radarDonnees));
      if (etat.vue === 'radar') rendre();
    }
    // Le réglage du radar a changé (ici ou sur l'autre appareil) : on le redépose pour le PC.
    const rgl = donnees.reglages.radar;
    if (rgl && rgl.maj && (!SYNC.radarReglagesDistant || SYNC.radarReglagesDistant.maj !== rgl.maj)) {
      try { await SYNC.ecrireRadarReglages(config.jeton, config.gistId, rgl); } catch { /* au prochain passage */ }
    }
    // Les données Vinted ne s'appliquent qu'APRÈS la fusion avec l'autre appareil :
    // avant, un appareil en retard créait en double des annonces déjà complétées ailleurs.
    const nouveauDirect = SYNC.derniereLectureDirect && (!direct || SYNC.derniereLectureDirect.maj !== direct.maj);
    const { donnees: fusion, changeLocal, changeDistant } = fusionner(donnees, distant);
    if (changeLocal) {
      Object.assign(donnees, fusion);
      C.migrerObjectifs(donnees.reglages, ref());
      planifierNotifs();
      assurerAchats(donnees, nouvelId);
      photo = instantane(donnees);
      enregistrer(donnees);
      rendre();
      if (!manuel) toast('Données mises à jour depuis ton autre appareil');
    }
    // GitHub n'accepte que 100 modifications de Gist par heure pour tout le compte
    // (téléphone, PC, widgets) : au plus une écriture toutes les 2 minutes d'ici,
    // les modifications faites entre-temps partent ensemble. Le bouton force l'envoi.
    if (changeDistant) {
      const attente = 120_000 - (Date.now() - (synchroniser.derniereEcriture || 0));
      if (attente > 0 && !manuel) {
        clearTimeout(synchroniser.differe);
        synchroniser.differe = setTimeout(() => synchroniser(), attente + 500);
      } else {
        await ecrireGist(config.jeton, config.gistId, versGist(fusion));
        synchroniser.derniereEcriture = Date.now();
      }
    }
    const doublons = retirerDoublons();
    if (nouveauDirect) {
      direct = SYNC.derniereLectureDirect;
      ecrireLocal(CLE_DIRECT, JSON.stringify(direct));
      noterFavorisNotifs(direct);
      if (!appliquerVentesVinted() && !doublons) rendre();
    }
    config.derniere = new Date().toISOString();
    ecrireConfigSync(config);
    etatSync.statut = 'ok';
    etatSync.message = '';
    rendreBandeau();
    if (manuel) toast('Synchronisé');
  } catch (e) {
    etatSync.statut = e.code === 'reseau' ? 'horsligne' : e.code === 'limite' ? 'pause' : 'erreur';
    etatSync.message = e.message || 'Erreur de synchronisation';
    // Refus passager (limite d'envois, panne de GitHub) : nouvel essai tout seul.
    if (e.code === 'limite' || e.code === 'serveur') {
      clearTimeout(synchroniser.reprise);
      const dans = e.code === 'limite' ? Math.max(30_000, (e.reprise || 0) - Date.now() + 5000) : 2 * 60_000;
      synchroniser.reprise = setTimeout(() => synchroniser(), Math.min(dans, 60 * 60_000));
    }
    if (manuel) toast(etatSync.message);
  } finally {
    etatSync.enCours = false;
    rendreEtatSync();
    if (etat.vue === 'donnees') rendreCarteSync();
    if (etatSync.encore) { etatSync.encore = false; planifierSync(); }
  }
}

function depuis(iso) {
  if (!iso) return 'jamais';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return `le ${dateFr(iso.slice(0, 10))}`;
}

/** Petit indicateur dans l'en-tête. */
function rendreEtatSync() {
  const b = $('#etat-sync');
  const config = configSync();
  if (!config.jeton) { b.hidden = true; return; }
  b.hidden = false;
  const libelles = { encours: 'Synchro…', ok: 'Synchronisé', horsligne: 'Hors ligne', erreur: 'Erreur synchro', pause: 'Synchro en pause', inactif: 'Synchro' };
  b.className = `etat-sync ${etatSync.statut}`;
  b.innerHTML = `<span class="point"></span>${libelles[etatSync.statut] || 'Synchro'}`;
  b.title = etatSync.message || `Dernière synchronisation ${depuis(config.derniere)}`;
  b.onclick = () => { etat.vue = 'donnees'; rendre(); };
}

/** La version de Resold chargée sur cet appareil (celle du cache hors ligne), et celle de l'extension du PC. */
async function afficherVersion() {
  const el = $('#version-app');
  let v = null;
  try { v = (await caches.keys()).map((k) => (k.match(/^vinted-dashboard-(v\d+)$/) || [])[1]).filter(Boolean).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))[0] || null; } catch { /* pas de cache */ }
  const ext = direct && direct.extension ? ` · extension du PC ${direct.extension}` : '';
  const haut = $('#version-entete');
  if (haut && v) haut.textContent = v;
  if (!el) return;
  el.textContent = `Resold ${v || 'version inconnue'} sur cet appareil${ext}.`;
}

function rendreCarteSync() {
  const zone = $('#carte-sync');
  if (!zone) return;
  const config = configSync();
  if (!config.jeton) {
    zone.innerHTML = `
      <h2>Synchroniser téléphone et ordinateur</h2>
      <p>Tes données passent par un fichier privé (un « Gist ») sur <strong>ton</strong> compte GitHub. Aucun autre service, rien à payer, et ça marche sans Claude.</p>
      <ol class="etapes">
        <li>Ouvre <a href="https://github.com/settings/tokens/new?scopes=gist&amp;description=Resold" target="_blank" rel="noopener">cette page GitHub</a> (connecte-toi si besoin). Le nom « Resold » et la case <strong>gist</strong> sont déjà remplis.</li>
        <li>Dans « Expiration », choisis <strong>No expiration</strong>, puis <strong>Generate token</strong> tout en bas.</li>
        <li>Copie le code qui commence par <code>ghp_</code> et colle-le ici.</li>
        <li>Fais la même chose sur ton autre appareil avec <strong>le même code</strong>.</li>
      </ol>
      <form id="form-sync" class="ligne-sync">
        <input name="jeton" type="password" autocomplete="off" placeholder="ghp_…" required aria-label="Jeton GitHub">
        <button type="submit" class="principal">Activer</button>
      </form>
      <p class="note">Le code ne donne accès qu’à tes Gists, et il reste sur cet appareil. Ne le partage avec personne.</p>`;
    $('#form-sync').addEventListener('submit', async (e) => {
      e.preventDefault();
      const jeton = e.target.jeton.value.trim();
      if (!jeton) return;
      ecrireConfigSync({ jeton });
      if (donnees.exemple && confirm('Quitter le mode exemple pour synchroniser tes vraies données ?')) quitterExemple();
      await synchroniser({ manuel: true });
      if (etatSync.statut === 'erreur') {
        const msg = etatSync.message;
        ecrireConfigSync({});
        etatSync.statut = 'inactif';
        rendreEtatSync();
        rendreCarteSync();
        alert(`Synchronisation impossible : ${msg}`);
        return;
      }
      rendreCarteSync();
    });
    return;
  }
  const statuts = { encours: 'Synchronisation en cours…', ok: 'Tout est à jour', horsligne: 'Hors ligne : la synchro reprendra au retour du réseau', erreur: etatSync.message, pause: etatSync.message, inactif: 'Prête' };
  zone.innerHTML = `
    <div class="carte-tete"><h2>Synchronisation</h2><span class="etat-sync ${etatSync.statut}"><span class="point"></span>${esc(statuts[etatSync.statut] || '')}</span></div>
    <p>Activée sur cet appareil. Dernière synchronisation : <strong>${depuis(config.derniere)}</strong>.</p>
    <p class="note">Elle se fait toute seule : à l’ouverture, après chaque modification et régulièrement. Pour ajouter un appareil, colle le même code GitHub dans son onglet « Synchro &amp; données ».</p>
    <div class="actions">
      <button type="button" class="principal" id="sync-maintenant">Synchroniser maintenant</button>
      <button type="button" class="secondaire" id="sync-arreter">Arrêter sur cet appareil</button>
    </div>
    <p class="note" id="version-app"></p>`;
  afficherVersion();
  $('#sync-maintenant').addEventListener('click', () => synchroniser({ manuel: true }));
  $('#sync-arreter').addEventListener('click', () => {
    if (!confirm('Arrêter la synchronisation sur cet appareil ? Tes données restent ici et dans GitHub.')) return;
    ecrireConfigSync({});
    etatSync.statut = 'inactif';
    rendreEtatSync();
    rendreCarteSync();
  });
}

// Synchronise à l'ouverture, au retour sur l'application, au retour du réseau, et toutes les 2 minutes.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') synchroniser(); });
window.addEventListener('online', () => synchroniser());
setInterval(() => { if (document.visibilityState === 'visible') synchroniser(); }, 120000);

// ---------- Notifications sur le téléphone ----------
// L'application s'abonne (Web Push) auprès du serveur de notifications
// (serveur-notifs/, Cloudflare) et lui envoie, à chaque enregistrement, le
// planning des messages à venir (js/notifications.js). Le serveur ne voit
// aucune donnée : seulement ces messages datés, qu'il envoie à l'heure dite.
const CLE_NOTIFS = 'resold:notifs'; // { id, secret, depuis, coupes } sur cet appareil
const etatNotifs = { occupe: false, message: '' };
const deB64u = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
const estInstallee = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushPossible = () => 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';

function configNotifs() {
  try { return JSON.parse(lireLocal(CLE_NOTIFS)) || null; } catch { return null; }
}
const ecrireConfigNotifs = (c) => ecrireLocal(CLE_NOTIFS, c ? JSON.stringify(c) : '');

async function appelNotifs(chemin, options = {}) {
  const c = configNotifs();
  let rep;
  try {
    rep = await fetch(`${SERVEUR_NOTIFS}${chemin}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(c ? { Authorization: `Bearer ${c.secret}` } : {}) },
    });
  } catch {
    throw new Error('Serveur de notifications injoignable (pas de réseau, ou serveur en panne). Réessaie dans une minute.');
  }
  if (rep.status === 401) { ecrireConfigNotifs(null); throw new Error('Abonnement inconnu du serveur : réactive les notifications.'); }
  if (!rep.ok) {
    let detail = '';
    try { const j = await rep.json(); detail = j && (j.detail || j.erreur) ? ` (${j.detail || j.erreur})` : ''; } catch { /* rien */ }
    throw new Error(`Le serveur de notifications a répondu ${rep.status}${detail}.`);
  }
  return rep.json();
}

/** Envoie le planning à jour (quelques secondes après la dernière modification). */
function planifierNotifs() {
  clearTimeout(planifierNotifs.minuteur);
  planifierNotifs.minuteur = setTimeout(async () => {
    const c = configNotifs();
    if (!c || !SERVEUR_NOTIFS || donnees.exemple) return;
    try {
      const notifications = planning(donnees, { maintenant: new Date(), depuis: c.depuis, coupes: c.coupes || {}, vinted: direct });
      await appelNotifs(`/abonnements/${c.id}/planning`, { method: 'PUT', body: JSON.stringify({ notifications }) });
    } catch (e) {
      console.warn('Planning des notifications non envoyé', e);
    }
  }, 2000);
}

/** Dit aux autres appareils (et au widget) que les notifications passent par l'application. */
function marquerNotifsApp(actif) {
  donnees.reglages.notifsApp = { actif, maj: new Date().toISOString() };
  sauver();
}

async function activerNotifs() {
  etatNotifs.occupe = true;
  etatNotifs.message = '';
  rendreCarteNotifs();
  try {
    // La demande d'autorisation doit partir tout de suite après le toucher.
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error('Notifications refusées. Autorise-les dans Réglages › Notifications › Resold.');
    const { publicKey } = await appelNotifs('/cle');
    const reg = await navigator.serviceWorker.ready;
    let abo = await reg.pushManager.getSubscription();
    if (abo) await abo.unsubscribe(); // repartir propre, avec la clé du serveur
    abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64u(publicKey) });
    const appareil = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'Ordinateur';
    const { id, secret } = await appelNotifs('/abonnements', { method: 'POST', body: JSON.stringify({ abonnement: abo.toJSON(), appareil }) });
    ecrireConfigNotifs({ id, secret, depuis: Date.now(), coupes: {} });
    await appelNotifs(`/abonnements/${id}/test`, { method: 'POST' });
    marquerNotifsApp(true);
    planifierNotifs();
    toast('Notifications activées');
  } catch (e) {
    etatNotifs.message = e.message || 'Activation impossible';
  }
  etatNotifs.occupe = false;
  rendreCarteNotifs();
}

async function desactiverNotifs() {
  if (!confirm('Ne plus recevoir les notifications sur cet appareil ?')) return;
  const c = configNotifs();
  try {
    if (c) await appelNotifs(`/abonnements/${c.id}`, { method: 'DELETE' });
    const abo = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (abo) await abo.unsubscribe();
  } catch { /* le serveur oubliera de lui-même un abonnement révoqué */ }
  ecrireConfigNotifs(null);
  marquerNotifsApp(false);
  rendreCarteNotifs();
}

/** Veille du PC : alerte sur ce téléphone si l'extension Chrome ne donne plus de nouvelles. */
async function basculerVeille(activer) {
  const c = configNotifs();
  const sync = configSync();
  if (!c) return;
  if (!sync.jeton || !sync.gistId) { toast('Active d’abord la synchro'); return; }
  try {
    if (activer) {
      const { jeton } = await appelNotifs(`/abonnements/${c.id}/veille`, { method: 'PUT', body: JSON.stringify({ actif: true, delaiMinutes: 45 }) });
      await ecrireVeille(sync.jeton, sync.gistId, { serveur: SERVEUR_NOTIFS, jeton });
      toast('Veille du PC activée : alerte au bout de 45 min sans nouvelles');
    } else {
      await appelNotifs(`/abonnements/${c.id}/veille`, { method: 'PUT', body: JSON.stringify({ actif: false }) });
      await ecrireVeille(sync.jeton, sync.gistId, {});
      toast('Veille du PC coupée');
    }
    ecrireConfigNotifs({ ...configNotifs(), veille: !!activer });
  } catch (e) { toast(e.message || 'Réglage impossible'); }
  rendreCarteNotifs();
}

function basculerTypeNotif(type) {
  const c = configNotifs();
  if (!c) return;
  c.coupes = { ...(c.coupes || {}), [type]: !(c.coupes && c.coupes[type]) };
  ecrireConfigNotifs(c);
  planifierNotifs();
  rendreCarteNotifs();
}

async function testerNotifs() {
  const c = configNotifs();
  if (!c) return;
  try {
    await appelNotifs(`/abonnements/${c.id}/test`, { method: 'POST' });
    toast('Notification de test envoyée');
  } catch (e) { toast(e.message); }
}

function rendreCarteNotifs() {
  const zone = $('#carte-notifs');
  if (!zone) return;
  const titre = '<h2>Notifications</h2><p>Au nom de <strong>Resold</strong> : objectif atteint, annonces qui dorment, bilans de la semaine et du mois, records…</p>';
  if (!SERVEUR_NOTIFS) {
    zone.innerHTML = `${titre}<p class="note">Le serveur de notifications n’est pas encore branché.</p>`;
    return;
  }
  if (!pushPossible()) {
    zone.innerHTML = `${titre}<p class="note">Ce navigateur ne sait pas recevoir de notifications. Sur iPhone, il faut iOS 16.4 ou plus récent.</p>`;
    return;
  }
  if (!estInstallee() && /iPhone|iPad/.test(navigator.userAgent)) {
    zone.innerHTML = `${titre}<p class="note">Sur iPhone, les notifications ne marchent que depuis l’application installée : ouvre Resold par son icône sur l’écran d’accueil.</p>`;
    return;
  }
  const c = configNotifs();
  const coupes = (c && c.coupes) || {};
  zone.innerHTML = `${titre}
    ${c
      ? `<p class="etat-ligne"><span class="etat-sync ok"><span class="point"></span>Activées sur cet appareil</span></p>
        <div class="types-notifs">
          ${Object.entries(TYPES_NOTIFS).map(([t, l]) => `<button type="button" class="ligne-interrupteur" data-type-notif="${t}" aria-pressed="${!coupes[t]}"><span>${l}</span><span class="interrupteur"></span></button>`).join('')}
          <button type="button" class="ligne-interrupteur" id="veille-pc" aria-pressed="${!!c.veille}"><span>PC qui ne synchronise plus (extension Vinted) : alerte après 45 min sans nouvelles ou en cas d’erreur</span><span class="interrupteur"></span></button>
        </div>
        <div class="actions">
          <button type="button" class="secondaire" id="tester-notifs">Envoyer un test</button>
          <button type="button" class="bouton-texte danger-texte" id="desactiver-notifs">Désactiver sur cet appareil</button>
        </div>`
      : `<button type="button" class="principal" id="activer-notifs" ${etatNotifs.occupe ? 'disabled' : ''}>🔔 Activer les notifications</button>`}
    <p class="note">Le serveur ne reçoit que les messages à envoyer et leur date, jamais tes données.</p>
    ${etatNotifs.message ? `<p class="negatif">${esc(etatNotifs.message)}</p>` : ''}`;
  const activer = $('#activer-notifs');
  if (activer) activer.addEventListener('click', activerNotifs);
  const desactiver = $('#desactiver-notifs');
  if (desactiver) desactiver.addEventListener('click', desactiverNotifs);
  const tester = $('#tester-notifs');
  if (tester) tester.addEventListener('click', testerNotifs);
  zone.querySelectorAll('[data-type-notif]').forEach((b) => b.addEventListener('click', () => basculerTypeNotif(b.dataset.typeNotif)));
  const veille = $('#veille-pc');
  if (veille) veille.addEventListener('click', () => basculerVeille(!(configNotifs() || {}).veille));
}

// ---------- Démarrage ----------
demanderPersistance();
// Installation comme application et fonctionnement hors ligne.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker non installé', e));
}
// La barre du téléphone prend la couleur de fond du thème.
function majCouleurBarre() {
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.content = getComputedStyle(document.body).backgroundColor;
}
rendreThemes();
majCouleurBarre();
// Demandé le 23/12/2026 : 7 annonces par jour au lieu de 5. Une seule fois par
// appareil, et seulement si le plan était resté à 5 (un autre choix est gardé).
if (!lireLocal('vinted-dashboard:annonces-7') && !donnees.exemple) {
  const pl = donnees.reglages.plan;
  if (pl && pl.annoncesJour === 5) { pl.annoncesJour = 7; pl.maj = new Date().toISOString(); sauver(); }
  ecrireLocal('vinted-dashboard:annonces-7', '1');
}
afficherVersion();
synchroniser();
if (!donnees.exemple) retirerDoublons();
rendre();
planifierNotifs(); // le planning suit aussi le temps qui passe (annonces qui vieillissent…)
let largeur = window.innerWidth;
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (etat.chiffresPleinEcran || etat.beneficePleinEcran) && !document.querySelector('dialog[open]')) { etat.chiffresPleinEcran = false; etat.beneficePleinEcran = false; rendre(); }
});
window.addEventListener('resize', () => {
  if (Math.abs(window.innerWidth - largeur) > 40 && etat.vue === 'tableau') { largeur = window.innerWidth; rendre(); }
});
