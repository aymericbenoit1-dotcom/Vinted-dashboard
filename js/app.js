// Interface du tableau de bord.
import * as C from './calculs.js';
import { lireCSV, devinerCorrespondance, lignesEnArticles, ecrireCSV, CHAMPS_IMPORT } from './csv.js';
import { charger, enregistrer, normaliser, donneesVides, demanderPersistance, nouvelId } from './stockage.js';
import { barresGroupees, barresHorizontales, courbes } from './graphiques.js';
import { donneesExemple, TITRES_EXEMPLE, LIBELLES_EXEMPLE } from './exemple.js';
import { icone } from './icones.js';
import { totalAchat, repartir, statsAchat, syntheseAchats, SOURCES, assurerAchats } from './achats.js';
import { instantane, horodater, fusionner, versGist, trouverOuCreerGist, lireGist, ecrireGist, lireFichier, ecrireFichier, FICHIER_PUSH, FICHIER_ETAT_NOTIFS } from './sync.js';
import { TYPES_NOTIFS } from './notifications.js';
import { animerEntree, compterValeurs, feuDArtifice } from './animations.js';
import { ETATS, PHRASE_FIN_DEFAUT, titreAnnonce, descriptionAnnonce } from './annonce.js';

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
  perso: { debut: '', fin: '' },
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
const $ = (sel, racine = document) => racine.querySelector(sel);

// ---------- Persistance ----------
function sauver() {
  horodater(photo, donnees, new Date().toISOString());
  if (!donnees.exemple) ecrireLocal(CLE_MODIF, new Date().toISOString());
  photo = instantane(donnees);
  planifierSync();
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
  ['violet', 'Violet', '#a855f7'],
  ['vert', 'Vert', '#3ccf6e'],
  ['bleu', 'Bleu', '#3b9eff'],
  ['ambre', 'Ambre', '#e8961a'],
  ['clair', 'Clair', '#ebe7f2'],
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
  document.documentElement.dataset.theme = actuel;
  zone.innerHTML = THEMES.map(([cle, nom, couleur]) => `<button type="button" class="pastille-theme" data-theme="${cle}" style="--p:${couleur}" title="${nom}" aria-label="Thème ${nom}" aria-pressed="${cle === actuel}"></button>`).join('')
    + `<button type="button" class="de" id="theme-surprise" title="Thème au hasard" aria-label="Thème au hasard">${icone('de')}</button>`;
  zone.querySelectorAll('.pastille-theme').forEach((b) => b.addEventListener('click', () => appliquerTheme(b.dataset.theme)));
  $('#theme-surprise').addEventListener('click', () => {
    const autres = THEMES.map((t) => t[0]).filter((t) => t !== themeActuel());
    appliquerTheme(autres[Math.floor(Math.random() * autres.length)]);
  });
}

// ---------- Navigation ----------
document.querySelectorAll('.onglets button').forEach((b) => {
  b.addEventListener('click', () => { etat.vue = b.dataset.vue; rendre(); });
});

function rendre() {
  document.querySelectorAll('.onglets button').forEach((b) => b.classList.toggle('actif', b.dataset.vue === etat.vue));
  document.querySelectorAll('.vue').forEach((v) => { v.hidden = v.id !== `vue-${etat.vue}`; });
  rendreBandeau();
  rendreListes();
  rendreEtatSync();
  verifierObjectif();
  ({ tableau: rendreTableau, articles: rendreArticles, achats: rendreAchats, bilan: rendreBilan, donnees: rendreDonnees })[etat.vue]();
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
  ['perso', 'Perso'],
];

const AIDES = {
  ca: 'Somme des prix de vente des articles vendus sur la période.',
  benefice: 'Prix de vente − prix d’achat (port et protection compris) − frais de vente des articles vendus sur la période. La marge est rapportée au chiffre d’affaires ; « ×2,9 » = prix de vente ÷ prix d’achat, en moyenne, sur les ventes dont le prix d’achat est connu.',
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
      <p class="note">Les notifications (objectif atteint, annonces qui dorment, bilans…) passent par le widget Vinted Pro de Scriptable.</p>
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
  const vueChiffres = etat.vueChiffres || 'mois';

  // Bénéfice : la grande carte.
  const lignesBenef = [
    `<div class="kpi-sous">Marge <span class="fort">${pct(k.tauxBeneficeNet)}</span></div>`,
    jauge(k.tauxBeneficeNet),
    k.coefficient !== null ? `<div class="kpi-sous"><span class="fort-neutre">×${fmtCoef.format(k.coefficient)}</span> en moyenne</div>` : '',
    `<div class="kpi-sous discret">Marge sur ventes ${euros(k.margeVentes)}${k.depenses ? ` · frais ${euros(k.depenses)}` : ''}</div>`,
    k.nbVentes ? `<div class="kpi-sous discret">${k.nbAvecCout} / ${k.nbVentes} ventes avec prix d’achat${k.nbSansCout ? ` · <span class="fort">${k.nbSansCout} sans</span> (comptées à 0 €)` : ''}</div>` : '',
    '<div class="kpi-sous discret pied">Après tous les frais · période sélectionnée</div>',
  ].join('');

  // Stock : segments par ancienneté, du plus récent (accent plein) au plus ancien (accent pâle).
  const opacites = [100, 70, 45, 25];
  const couleurSeg = (i) => `color-mix(in srgb, var(--accent) ${opacites[i]}%, var(--surface-2))`;
  const totalSeg = s.tranches.reduce((t, x) => t + x.nb, 0) || 1;

  vue.innerHTML = `
    ${carteObjectif(r)}
    <div class="barre-filtres">
      <div class="pilules" role="group" aria-label="Période">
        ${PERIODES.map(([v, l]) => `<button type="button" class="pilule ${v === etat.periode ? 'active' : ''}" data-periode="${v}">${v === 'perso' ? icone('calendrier') : ''}${l}</button>`).join('')}
      </div>
      <span id="perso" ${etat.periode === 'perso' ? '' : 'hidden'}>
        <input type="date" id="perso-debut" value="${esc(etat.perso.debut)}" aria-label="Début">
        <input type="date" id="perso-fin" value="${esc(etat.perso.fin)}" aria-label="Fin">
      </span>
      <span class="pousse">
        <span class="periode-texte">${periode.debut ? (periode.debut === periode.fin ? dateFr(periode.debut) : `${dateFr(periode.debut)} → ${dateFr(periode.fin)}`) : 'Toutes les données'}</span>
        <button type="button" class="principal" id="ajouter-rapide">${icone('plus')}Nouvel article</button>
      </span>
    </div>

    <div class="kpis">
      ${kpi({
        cle: 'benefice', libelle: 'Bénéfice net', icone: 'euro', classe: 'pleine',
        valeur: euros(k.beneficeNet), anim: { v: k.beneficeNet, f: 'euro' }, negatif: k.beneficeNet < 0, extra: lignesBenef,
        outils: `<button type="button" class="oeil" id="masquer" aria-pressed="${etat.masque}" title="${etat.masque ? 'Afficher' : 'Masquer'} les montants">${icone(etat.masque ? 'oeilBarre' : 'oeil')}</button>`,
      })}
    </div>

    <div class="carte">
      <div class="carte-tete">
        <h2>Tes chiffres</h2>
        <div class="legende"><span><i class="pastille serie-1"></i>Chiffre d’affaires</span><span><i class="pastille serie-2"></i>Bénéfice net</span></div>
      </div>
      <div class="chiffres-temps">
        ${[['jour', 'Aujourd’hui'], ['semaine', 'Cette semaine'], ['mois', 'Ce mois'], ['total', 'Depuis le début']].map(([cle, nom]) => {
          const b = temps[cle];
          return `<div class="case-temps"><span class="libelle">${nom}</span><strong class="${b.beneficeNet < 0 ? 'negatif' : ''}">${euros(b.beneficeNet)}</strong><small>CA ${euros(b.ca)} · ${b.nbVentes} vente${b.nbVentes > 1 ? 's' : ''}</small></div>`;
        }).join('')}
      </div>
      <div class="pilules onglets-graphe" role="group" aria-label="Graphique">
        ${[['jours', 'Par jour'], ['semaines', 'Par semaine'], ['mois', 'Par mois'], ['total', 'Cumul total']].map(([v, l]) => `<button type="button" class="pilule ${v === vueChiffres ? 'active' : ''}" data-chiffres="${v}">${l}</button>`).join('')}
      </div>
      <div id="graphe-mois"></div>
      <details id="tableau-chiffres" ${vueChiffres === 'mois' ? '' : 'hidden'}><summary>Voir le tableau</summary>${tableauMensuel(serie, false)}</details>
    </div>

    <div class="kpis">
      ${kpi({ cle: 'ca', libelle: 'Chiffre d’affaires', icone: 'tendance', valeur: euros(k.ca), anim: { v: k.ca, f: 'euro' }, sous: `sur ${pluriel(k.nbVentes, 'vente')}` })}
      ${kpi({ cle: 'panier', libelle: 'Panier moyen', icone: 'panier', valeur: euros(k.panierMoyen), anim: { v: k.panierMoyen, f: 'euro' }, sous: `marge moyenne <span class="fort">${euros(k.margeMoyenne)}</span>` })}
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
  vue.querySelectorAll('[data-chiffres]').forEach((b) => b.addEventListener('click', () => {
    etat.vueChiffres = b.dataset.chiffres;
    vue.querySelectorAll('[data-chiffres]').forEach((x) => x.classList.toggle('active', x === b));
    $('#tableau-chiffres').hidden = etat.vueChiffres !== 'mois';
    dessinerChiffres(etat.vueChiffres, serie, r);
  }));


  brancherAides(vue);
  brancherObjectif(vue);
  vue.querySelectorAll('[data-periode]').forEach((b) => b.addEventListener('click', () => { etat.periode = b.dataset.periode; rendre(); }));
  $('#perso-debut').addEventListener('change', (e) => { etat.perso.debut = e.target.value; rendre(); });
  $('#perso-fin').addEventListener('change', (e) => { etat.perso.fin = e.target.value; rendre(); });
  $('#ajouter-rapide').addEventListener('click', () => ouvrirArticle());
  $('#masquer').addEventListener('click', () => {
    etat.masque = !etat.masque;
    try { localStorage.setItem('vinted-dashboard:masque', etat.masque ? '1' : ''); } catch { /* sans gravité */ }
    rendre();
  });
}

const JOURS_COURTS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
const formatAxe = (v, court) => (etat.masque ? '•••' : court ? eurosRond(v) : euros(v));
const SERIES_CHIFFRES = [{ nom: 'CA', classe: 'serie-1' }, { nom: 'Bénéfice net', classe: 'serie-2' }];
const detailBilan = (titre, x) => `<strong>${titre}</strong><br><i class="pastille serie-1"></i>CA ${euros(x.ca)}<br><i class="pastille serie-2"></i>Bénéfice net ${euros(x.beneficeNet)}<br>${x.nbVentes} vente${x.nbVentes > 1 ? 's' : ''}`;

/** Le graphique de « Tes chiffres » selon l'onglet choisi : toujours en courbes. */
function dessinerChiffres(vueChiffres, serieMois, r) {
  const zone = $('#graphe-mois');
  if (!zone) return;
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
  const mois = b.serie.filter((m) => `${m.mois}-01` <= r);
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
  const marge = vendu ? C.margeArticle(a) : (Number.isFinite(a.prixAffiche) ? a.prixAffiche - (a.prixAchat || 0) - (a.frais || 0) : null);
  const quand = vendu
    ? `Vendu le ${dateFr(a.dateVente)}${C.delaiVente(a) !== null ? ` · en ${C.delaiVente(a)} j` : ''}`
    : age === null ? 'En vente'
      : C.niveauAnciennete(age) === 'relancer' ? 'À relancer : baisse le prix ou republie'
      : C.niveauAnciennete(age) === 'surveiller' ? `En ligne depuis ${age} jours · à surveiller`
      : `En ligne depuis ${age} jour${age > 1 ? 's' : ''}`;
  return `<article class="carte-article etat-${a.statut}" data-id="${esc(a.id)}">
    <button type="button" class="carte-article-corps" data-action="modifier" aria-label="Modifier ${esc(a.titre)}">
      <span class="carte-article-haut"><span class="carte-article-titre">${esc(a.titre)}${perso ? ' <span class="badge-perso">déjà à moi</span>' : ''}</span>${!vendu && age !== null ? `<span class="age age-${C.niveauAnciennete(age)}" title="En ligne depuis ${age} jour${age > 1 ? 's' : ''}">${icone('horloge')}${age} j</span>` : ''}</span>
      <span class="sous">${esc([a.marque, a.taille, a.categorie].filter(Boolean).join(' · ')) || '&nbsp;'}</span>
      <span class="prix-ligne">
        <span><small>${perso ? 'Coût' : 'Acheté'}</small>${perso ? '—' : euros(a.prixAchat)}</span>
        <span class="fleche">→</span>
        <span><small>Prix de vente</small>${euros(vendu ? a.prixVente : a.prixAffiche)}</span>
        ${marge !== null ? `<span class="marge-ligne ${marge < 0 ? 'negatif' : ''}"><small>${vendu ? 'Marge' : 'Marge prévue'}</small>${marge >= 0 ? '+' : ''}${euros(marge)}</span>` : ''}
      </span>
    </button>
    <div class="carte-article-pied">
      <span class="sous">${quand}</span>
      <span class="actions-carte">
        <button type="button" class="icone-seule" data-action="supprimer" aria-label="Supprimer ${esc(a.titre)}" title="Supprimer">${icone('poubelle')}</button>
        ${!vendu ? `<button type="button" class="principal petit" data-action="vendu">${icone('etiquette')}Vendu</button>` : ''}
      </span>
    </div>
  </article>`;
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
    const liste = enVente.filter(correspond).sort((a, b) => (anciens ? ageDe(b) - ageDe(a) : ageDe(a) - ageDe(b)));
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
    const liste = vendus.filter((a) => a.dateVente && correspond(a)).sort((a, b) => b.dateVente.localeCompare(a.dateVente));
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
    else ouvrirArticle(art);
  }));
}

function supprimerArticle(art) {
  if (!art || !confirm(`Supprimer « ${art.titre} » ? Il disparaîtra aussi des statistiques (achat et vente compris).`)) return false;
  donnees.articles = donnees.articles.filter((a) => a.id !== art.id);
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
  for (const c of ['titre', 'marque', 'taille', 'categorie', 'notes']) f[c].value = art ? art[c] || '' : '';
  const num = (v) => (Number.isFinite(v) ? v : '');
  f.prixPaye.value = num(lot ? art.prixAchat : achat ? achat.montantArticles : art ? art.prixAchat : null);
  f.fraisPort.value = achat && !lot && achat.fraisPort ? achat.fraisPort : '';
  f.fraisProtection.value = achat && !lot && achat.fraisProtection ? achat.fraisProtection : '';
  f.source.value = achat ? achat.source || '' : 'Vinted';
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
  $('#supprimer-article').hidden = !art;
  $('.plus', f).open = !!(art && (art.frais || art.notes));
  // L'annonce : état, couleur, matière, mesures, défauts.
  f.etat.value = (art && art.etat) || '';
  f.couleur.value = (art && art.couleur) || '';
  f.matiere.value = (art && art.matiere) || '';
  const mes = (art && art.mesures) || {};
  f.mLongueur.value = mes.longueur ?? '';
  f.mLargeur.value = mes.largeur ?? '';
  f.mManche.value = mes.manche ?? '';
  f.mEntrejambe.value = mes.entrejambe ?? '';
  f.defauts.value = (art && art.defauts) || '';
  f.phraseFin.value = donnees.reglages.phraseFin ? donnees.reglages.phraseFin.texte : PHRASE_FIN_DEFAUT;
  $('#bloc-annonce').open = false;
  choixCategorie($('.choix-categorie', f), f.categorie);
  majFormulaireArticle();
  if (!dlg.open) dlg.showModal();
  $('.feuille-corps', f).scrollTop = 0;
}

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
  dessinerSources();
  majAnnonce();
  const cout = coutFormulaire();
  $('#total-achat').innerHTML = `Coût total <strong>${fmtEuro.format(cout)}</strong>`;
  const vendu = !$('.champs-vente', f).hidden;
  const prix = vendu ? f.prixVente.value : f.prixAffiche.value;
  apercuMarge($('#apercu-marge'), perso ? 0 : cout, prix === '' ? null : Number(prix), f.frais.value === '' ? 0 : Number(f.frais.value), vendu);
}

function articleDuFormulaire() {
  const f = $('#form-article');
  const num = (c) => (f[c].value === '' ? null : Number(f[c].value));
  return {
    titre: f.titre.value, marque: f.marque.value, taille: f.taille.value,
    etat: f.etat.value, couleur: f.couleur.value.trim(), matiere: f.matiere.value.trim(), defauts: f.defauts.value.trim(),
    mesures: { longueur: num('mLongueur'), largeur: num('mLargeur'), manche: num('mManche'), entrejambe: num('mEntrejambe') },
  };
}

function majAnnonce() {
  const f = $('#form-article');
  const zone = $('#choix-etat');
  zone.innerHTML = Object.entries(ETATS).map(([cle, e]) => `<button type="button" class="puce-choix ${cle === f.etat.value ? 'actif' : ''}" data-etat-article="${cle}">${e.libelle}</button>`).join('');
  zone.querySelectorAll('[data-etat-article]').forEach((b) => b.addEventListener('click', () => {
    f.etat.value = f.etat.value === b.dataset.etatArticle ? '' : b.dataset.etatArticle;
    majAnnonce();
  }));
  const a = articleDuFormulaire();
  $('#annonce-titre').textContent = a.titre.trim() ? titreAnnonce(a) : 'Ajoute un titre à l’article.';
  $('#annonce-description').textContent = a.titre.trim() ? descriptionAnnonce(a, { phraseFin: f.phraseFin.value }) : '';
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
  sauver();
  fermerDialogue($('#dialogue-article'));
  toast('Remis en vente');
});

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
  const art = nouveau ? { id: nouvelId(), statut: 'en_vente', prixVente: null, dateVente: null } : donnees.articles.find((a) => a.id === f.id.value);
  if (!art) return;
  const nombre = (c) => (f[c].value === '' ? null : Number(f[c].value));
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
    mesures: articleDuFormulaire().mesures,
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
    // Article déjà possédé : pas d'achat, pas de coût.
    art.prixAchat = 0;
    art.dateAchat = null;
  } else if (estUnLot(achat)) {
    art.prixAchat = nombre('prixPaye');
  } else {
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
  }
  if (nouveau) donnees.articles.push(art);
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
  $('#vente-rappel').textContent = [Number.isFinite(art.prixAffiche) ? `Prix de vente ${euros(art.prixAffiche)}` : '', art.origine !== 'perso' && Number.isFinite(art.prixAchat) ? `acheté ${euros(art.prixAchat)}` : ''].filter(Boolean).join(' · ');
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
  apercuMarge($('#vente-marge'), art.prixAchat, v, f.frais.value === '' ? 0 : Number(f.frais.value), true);
}
$('#form-vente').addEventListener('input', majVente);

$('#form-vente').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const art = donnees.articles.find((a) => a.id === f.id.value);
  if (!art) return;
  art.statut = 'vendu';
  art.prixVente = Number(f.prixVente.value);
  art.dateVente = f.dateVente.value;
  art.frais = f.frais.value === '' ? null : Number(f.frais.value);
  sauver();
  fermerDialogue($('#dialogue-vente'));
  toast(`Vendu ${fmtEuro.format(art.prixVente)} · marge ${fmtEuro.format(C.margeArticle(art))}`);
  feuDArtifice();
});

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
  vue.querySelectorAll('[data-article]').forEach((b) => b.addEventListener('click', () => ouvrirArticle(donnees.articles.find((a) => a.id === b.dataset.article))));
}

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
    const { donnees: fusion, changeLocal, changeDistant } = fusionner(donnees, distant);
    if (changeLocal) {
      Object.assign(donnees, fusion);
      C.migrerObjectifs(donnees.reglages, ref());
      assurerAchats(donnees, nouvelId);
      photo = instantane(donnees);
      enregistrer(donnees);
      rendre();
      if (!manuel) toast('Données mises à jour depuis ton autre appareil');
    }
    if (changeDistant) await ecrireGist(config.jeton, config.gistId, versGist(fusion));
    config.derniere = new Date().toISOString();
    ecrireConfigSync(config);
    etatSync.statut = 'ok';
    etatSync.message = '';
    rendreBandeau();
    if (manuel) toast('Synchronisé');
  } catch (e) {
    etatSync.statut = e.code === 'reseau' ? 'horsligne' : 'erreur';
    etatSync.message = e.message || 'Erreur de synchronisation';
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

function rendreCarteSync() {
  const zone = $('#carte-sync');
  if (!zone) return;
  const config = configSync();
  if (!config.jeton) {
    zone.innerHTML = `
      <h2>Synchroniser téléphone et ordinateur</h2>
      <p>Tes données passent par un fichier privé (un « Gist ») sur <strong>ton</strong> compte GitHub. Aucun autre service, rien à payer, et ça marche sans Claude.</p>
      <ol class="etapes">
        <li>Ouvre <a href="https://github.com/settings/tokens/new?scopes=gist&amp;description=Vinted%20Pro" target="_blank" rel="noopener">cette page GitHub</a> (connecte-toi si besoin). Le nom « Vinted Pro » et la case <strong>gist</strong> sont déjà remplis.</li>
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
    </div>`;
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
// L'application s'abonne (Web Push) et range l'abonnement dans le Gist ; une
// tâche GitHub (notifications/envoyer.mjs) vérifie les chiffres toutes les
// 15 minutes et envoie au nom de Vinted Pro. Les clés d'envoi (VAPID) sont
// créées ici, une fois, et gardées dans le Gist privé.
const CLE_ENDPOINT = 'vinted-dashboard:push-endpoint';
const b64u = (octets) => btoa(String.fromCharCode(...new Uint8Array(octets))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64u = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));

/** Le dépôt GitHub qui héberge cette copie de l'application (pour le lien vers ses réglages). */
function depotGithub() {
  const [compte] = location.hostname.split('.');
  const depot = location.pathname.split('/').filter(Boolean)[0];
  return location.hostname.endsWith('github.io') && depot ? `https://github.com/${compte}/${depot}` : null;
}

const estInstallee = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushPossible = () => 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';
const etatNotifs = { push: null, etatTache: null, charge: false, occupe: false, message: '' };

async function chargerNotifs() {
  const config = configSync();
  if (!config.jeton || !config.gistId) return;
  try {
    etatNotifs.push = await lireFichier(config.jeton, config.gistId, FICHIER_PUSH);
    etatNotifs.etatTache = await lireFichier(config.jeton, config.gistId, FICHIER_ETAT_NOTIFS);
  } catch (e) {
    etatNotifs.message = e.message;
  }
  etatNotifs.charge = true;
}

async function activerNotifs() {
  etatNotifs.occupe = true;
  etatNotifs.message = '';
  rendreCarteNotifs();
  try {
    // La demande d'autorisation doit partir tout de suite après le toucher.
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error('Notifications refusées. Autorise-les dans Réglages › Notifications › Vinted Pro.');
    const config = configSync();
    const push = (await lireFichier(config.jeton, config.gistId, FICHIER_PUSH)) || { abonnements: [], coupes: {} };
    if (!push.vapid) {
      const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
      push.vapid = {
        publicKey: b64u(await crypto.subtle.exportKey('raw', paire.publicKey)),
        privateKey: (await crypto.subtle.exportKey('jwk', paire.privateKey)).d,
      };
    }
    push.sujet = location.origin + location.pathname;
    const reg = await navigator.serviceWorker.ready;
    let abo = await reg.pushManager.getSubscription();
    if (abo && abo.options && abo.options.applicationServerKey && b64u(abo.options.applicationServerKey) !== push.vapid.publicKey) {
      await abo.unsubscribe();
      abo = null;
    }
    if (!abo) abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64u(push.vapid.publicKey) });
    const json = abo.toJSON();
    const appareil = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'Ordinateur';
    push.abonnements = (push.abonnements || []).filter((a) => a.endpoint !== json.endpoint);
    push.abonnements.push({ endpoint: json.endpoint, keys: json.keys, appareil, depuis: new Date().toISOString() });
    push.coupes = push.coupes || {};
    await ecrireFichier(config.jeton, config.gistId, FICHIER_PUSH, push);
    ecrireLocal(CLE_ENDPOINT, json.endpoint);
    etatNotifs.push = push;
    toast('Notifications activées sur cet appareil');
  } catch (e) {
    etatNotifs.message = e.message || 'Activation impossible';
  }
  etatNotifs.occupe = false;
  rendreCarteNotifs();
}

async function desactiverNotifs() {
  if (!confirm('Ne plus recevoir les notifications sur cet appareil ?')) return;
  etatNotifs.occupe = true;
  rendreCarteNotifs();
  try {
    const reg = await navigator.serviceWorker.ready;
    const abo = await reg.pushManager.getSubscription();
    const endpoint = (abo && abo.endpoint) || lireLocal(CLE_ENDPOINT);
    if (abo) await abo.unsubscribe();
    const config = configSync();
    const push = (await lireFichier(config.jeton, config.gistId, FICHIER_PUSH)) || {};
    push.abonnements = (push.abonnements || []).filter((a) => a.endpoint !== endpoint);
    await ecrireFichier(config.jeton, config.gistId, FICHIER_PUSH, push);
    etatNotifs.push = push;
    ecrireLocal(CLE_ENDPOINT, '');
  } catch (e) {
    etatNotifs.message = e.message;
  }
  etatNotifs.occupe = false;
  rendreCarteNotifs();
}

async function basculerTypeNotif(type) {
  const config = configSync();
  const push = etatNotifs.push || {};
  push.coupes = { ...(push.coupes || {}), [type]: !(push.coupes && push.coupes[type]) };
  etatNotifs.push = push;
  rendreCarteNotifs();
  try { await ecrireFichier(config.jeton, config.gistId, FICHIER_PUSH, push); } catch (e) { toast(e.message); }
}

function rendreCarteNotifs() {
  const zone = $('#carte-notifs');
  if (!zone) return;
  const config = configSync();
  const titre = '<h2>Notifications</h2>';
  if (!config.jeton || !config.gistId) {
    zone.innerHTML = `${titre}<p class="note">Active d’abord la synchronisation ci-dessus : les notifications s’appuient dessus.</p>`;
    return;
  }
  if (!pushPossible()) {
    zone.innerHTML = `${titre}<p class="note">Ce navigateur ne sait pas recevoir de notifications. Sur iPhone, il faut iOS 16.4 ou plus récent.</p>`;
    return;
  }
  if (!estInstallee() && /iPhone|iPad/.test(navigator.userAgent)) {
    zone.innerHTML = `${titre}<p class="note">Sur iPhone, les notifications ne marchent que depuis l’application installée : ouvre Vinted Pro par son icône sur l’écran d’accueil.</p>`;
    return;
  }
  if (!etatNotifs.charge) {
    zone.innerHTML = `${titre}<p class="note">Chargement…</p>`;
    chargerNotifs().then(rendreCarteNotifs);
    return;
  }
  const push = etatNotifs.push || {};
  const monEndpoint = lireLocal(CLE_ENDPOINT);
  const abonne = !!monEndpoint && (push.abonnements || []).some((a) => a.endpoint === monEndpoint);
  const passage = etatNotifs.etatTache && etatNotifs.etatTache.dernierPassage;
  const tacheActive = passage && heuresDepuis(passage) < 2;
  const depot = depotGithub();
  const coupes = push.coupes || {};

  zone.innerHTML = `${titre}
    <p>Des notifications au nom de <strong>Vinted Pro</strong> : objectif atteint, annonces qui dorment, bilans de la semaine et du mois, records…</p>
    ${abonne
      ? `<p class="etat-ligne"><span class="etat-sync ok"><span class="point"></span>Activées sur cet appareil</span></p>`
      : `<button type="button" class="principal" id="activer-notifs" ${etatNotifs.occupe ? 'disabled' : ''}>🔔 Activer sur cet appareil</button>`}
    ${(push.abonnements || []).length ? `<p class="note">Appareils abonnés : ${push.abonnements.map((a) => a.appareil).join(', ')}.</p>` : ''}
    <div class="etape-tache ${tacheActive ? 'faite' : ''}">
      <strong>${tacheActive ? '✅ Envoi automatique en marche' : '⚙️ Dernière étape, une seule fois : l’envoi automatique'}</strong>
      ${tacheActive
        ? `<span class="note">Dernière vérification ${depuis(passage)}. Elle a lieu environ toutes les 15 minutes.</span>`
        : `<ol class="etapes">
            <li>Ouvre ${depot ? `<a href="${depot}/settings/secrets/actions/new" target="_blank" rel="noopener">cette page de ton dépôt GitHub</a>` : 'les réglages de ton dépôt GitHub (Settings › Secrets and variables › Actions)'}.</li>
            <li>Dans <strong>Name</strong>, écris <code>GIST_TOKEN</code>.</li>
            <li>Dans <strong>Secret</strong>, colle ton code <code>ghp_…</code> (le même que pour la synchro), puis <strong>Add secret</strong>.</li>
            <li>Pour vérifier : ${depot ? `<a href="${depot}/actions/workflows/notifications.yml" target="_blank" rel="noopener">onglet Actions › Notifications</a>` : 'onglet Actions › Notifications'} › <strong>Run workflow</strong> : une notification de test arrive.</li>
          </ol>`}
    </div>
    ${abonne ? `<div class="types-notifs">
      <span class="etiquette-champ">Ce que tu reçois (pour tous tes appareils)</span>
      ${Object.entries(TYPES_NOTIFS).map(([t, l]) => `<button type="button" class="ligne-interrupteur" data-type-notif="${t}" aria-pressed="${!coupes[t]}"><span>${l}</span><span class="interrupteur"></span></button>`).join('')}
      <button type="button" class="bouton-texte danger-texte" id="desactiver-notifs">Ne plus recevoir sur cet appareil</button>
    </div>` : ''}
    ${etatNotifs.message ? `<p class="negatif note">${esc(etatNotifs.message)}</p>` : ''}`;
  const activer = $('#activer-notifs');
  if (activer) activer.addEventListener('click', activerNotifs);
  const desactiver = $('#desactiver-notifs');
  if (desactiver) desactiver.addEventListener('click', desactiverNotifs);
  zone.querySelectorAll('[data-type-notif]').forEach((b) => b.addEventListener('click', () => basculerTypeNotif(b.dataset.typeNotif)));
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
synchroniser();
rendre();
let largeur = window.innerWidth;
window.addEventListener('resize', () => {
  if (Math.abs(window.innerWidth - largeur) > 40 && etat.vue === 'tableau') { largeur = window.innerWidth; rendre(); }
});
