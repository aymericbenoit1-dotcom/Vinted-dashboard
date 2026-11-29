// Interface du tableau de bord.
import * as C from './calculs.js';
import { lireCSV, devinerCorrespondance, lignesEnArticles, ecrireCSV, CHAMPS_IMPORT } from './csv.js';
import { charger, enregistrer, normaliser, donneesVides, demanderPersistance, nouvelId } from './stockage.js';
import { barresGroupees, barresHorizontales } from './graphiques.js';
import { donneesExemple, TITRES_EXEMPLE, LIBELLES_EXEMPLE } from './exemple.js';
import { icone } from './icones.js';
import { totalAchat, repartir, statsAchat, syntheseAchats, SOURCES, assurerAchats } from './achats.js';
import { instantane, horodater, fusionner, versGist, trouverOuCreerGist, lireGist, ecrireGist } from './sync.js';
import { animerEntree, compterValeurs, feuDArtifice } from './animations.js';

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
  periode: '30j',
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
  ({ tableau: rendreTableau, articles: rendreArticles, achats: rendreAchats, ventes: rendreVentes, depenses: rendreDepenses, bilan: rendreBilan, donnees: rendreDonnees })[etat.vue]();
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

function rendreBandeau() {
  $('#bandeau-exemple').hidden = !donnees.exemple;
  const b = $('#bandeau');
  const derniere = donnees.reglages.derniereSauvegarde;
  const vieille = !derniere || C.joursEntre(derniere, ref()) > 30;
  if (donnees.articles.length >= 5 && vieille && !donnees.exemple && !configSync().jeton) {
    b.hidden = false;
    b.innerHTML = `Tes données ne sont enregistrées que dans ce navigateur. ${derniere ? `Dernière sauvegarde le ${dateFr(derniere)}.` : 'Aucune sauvegarde exportée pour l’instant.'}
      <button type="button" class="lien" id="bandeau-sauver">Exporter une sauvegarde</button>`;
    $('#bandeau-sauver').addEventListener('click', exporterSauvegarde);
  } else b.hidden = true;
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
const PERIODES = [
  ['tout', 'Tout'],
  ['aujourdhui', 'Aujourd’hui'],
  ['hier', 'Hier'],
  ['7j', '7j'],
  ['30j', '30j'],
  ['90j', '90j'],
  ['1an', '1 an'],
  ['mois', 'Ce mois'],
  ['annee', 'Cette année'],
  ['perso', 'Perso'],
];

const AIDES = {
  ca: 'Somme des prix de vente des articles vendus sur la période.',
  benefice: 'Prix de vente − prix d’achat − frais des articles vendus, moins les frais généraux de la période. La marge est rapportée au chiffre d’affaires ; « ×2,9 » = prix de vente ÷ prix d’achat, en moyenne, sur les ventes dont le prix d’achat est connu.',
  panier: 'Chiffre d’affaires ÷ nombre de ventes.',
  delai: 'Jours entre la mise en ligne (à défaut l’achat) et la vente. La médiane est moins sensible aux articles restés très longtemps.',
  taux: 'Ventes de la période ÷ (ventes de la période + articles encore en vente à la fin de la période).',
  depenses: 'Frais généraux saisis dans l’onglet Frais : emballages, mise en avant du dressing, matériel…',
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

const jauge = (ratio) => `<div class="jauge"><span style="width:${Math.max(0, Math.min(1, ratio || 0)) * 100}%"></span></div>`;
const fmtCoef = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function rendreTableau() {
  const vue = $('#vue-tableau');
  if (!donnees.articles.length && !donnees.depenses.length) {
    vue.innerHTML = `
      <div class="accueil carte">
        <h2>Bienvenue</h2>
        <p>Chaque article commence par un achat : enregistre ce que tu as acheté (un article ou un lot), puis mets-le en ligne et marque-le « Vendu » quand il part. Tu peux aussi importer un tableur.</p>
        <div class="actions">
          <button type="button" class="principal" id="acc-ajouter">${icone('plus')}Ajouter un achat</button>
          <button type="button" class="secondaire" id="acc-importer">Importer un CSV</button>
          <button type="button" class="secondaire" id="acc-exemple">Voir avec des données d'exemple</button>
        </div>
      </div>`;
    $('#acc-ajouter').addEventListener('click', () => ouvrirAchat());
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

  // Bénéfice : la grande carte.
  const lignesBenef = [
    `<div class="kpi-sous">Marge <span class="fort">${pct(k.tauxBeneficeNet)}</span></div>`,
    jauge(k.tauxBeneficeNet),
    k.coefficient !== null ? `<div class="kpi-sous"><span class="fort-neutre">×${fmtCoef.format(k.coefficient)}</span> en moyenne</div>` : '',
    `<div class="kpi-sous discret">Marge sur ventes ${euros(k.margeVentes)} · frais ${euros(k.depenses)}</div>`,
    k.nbVentes ? `<div class="kpi-sous discret">${k.nbAvecCout} / ${k.nbVentes} ventes avec prix d’achat${k.nbSansCout ? ` · <span class="fort">${k.nbSansCout} sans</span> (comptées à 0 €)` : ''}</div>` : '',
    '<div class="kpi-sous discret pied">Après tous les frais · période sélectionnée</div>',
  ].join('');

  // Stock : segments par ancienneté, du plus récent (accent plein) au plus ancien (accent pâle).
  const opacites = [100, 70, 45, 25];
  const couleurSeg = (i) => `color-mix(in srgb, var(--accent) ${opacites[i]}%, var(--surface-2))`;
  const totalSeg = s.tranches.reduce((t, x) => t + x.nb, 0) || 1;

  vue.innerHTML = `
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
        <button type="button" class="principal" id="ajouter-rapide">${icone('plus')}Achat</button>
      </span>
    </div>

    <div class="kpis">
      ${kpi({
        cle: 'benefice', libelle: 'Bénéfice net', icone: 'euro', classe: 'grand',
        valeur: euros(k.beneficeNet), anim: { v: k.beneficeNet, f: 'euro' }, negatif: k.beneficeNet < 0, extra: lignesBenef,
        outils: `<button type="button" class="oeil" id="masquer" aria-pressed="${etat.masque}" title="${etat.masque ? 'Afficher' : 'Masquer'} les montants">${icone(etat.masque ? 'oeilBarre' : 'oeil')}</button>`,
      })}
      ${kpi({ cle: 'ca', libelle: 'Chiffre d’affaires', icone: 'tendance', valeur: euros(k.ca), anim: { v: k.ca, f: 'euro' }, sous: `sur ${pluriel(k.nbVentes, 'vente')}` })}
      ${kpi({ cle: 'panier', libelle: 'Panier moyen', icone: 'panier', valeur: euros(k.panierMoyen), anim: { v: k.panierMoyen, f: 'euro' }, sous: `marge moyenne <span class="fort">${euros(k.margeMoyenne)}</span>` })}
      ${kpi({ cle: 'delai', libelle: 'Délai de vente', icone: 'horloge', valeur: jours(k.delaiMedian), sous: `médiane · moyenne <span class="fort">${jours(k.delaiMoyen)}</span>` })}
      ${kpi({ cle: 'taux', libelle: 'Taux de vente', icone: 'pourcent', valeur: pct(k.tauxVente), anim: { v: k.tauxVente, f: 'pct' }, extra: jauge(k.tauxVente) })}
      ${kpi({ cle: 'depenses', libelle: 'Frais généraux', icone: 'recu', valeur: euros(k.depenses), anim: { v: k.depenses, f: 'euro' }, sous: 'emballages, boosts…' })}
      ${kpi({ cle: 'achats', libelle: 'Achats', icone: 'sac', valeur: euros(k.achatsPeriode), anim: { v: k.achatsPeriode, f: 'euro' }, sous: `${pluriel(nbAchetes, 'article')} acheté${nbAchetes > 1 ? 's' : ''}` })}
      ${kpi({ cle: 'enLigne', libelle: 'Mises en ligne', icone: 'mise', valeur: String(nbEnLigne), anim: { v: nbEnLigne, f: 'nb' }, sous: 'nouvelles annonces', classe: 'large' })}
    </div>

    <div class="carte">
      <div class="carte-tete">
        <h2>Chiffre d’affaires et bénéfice net par mois</h2>
        <div class="legende"><span><i class="pastille serie-1"></i>Chiffre d’affaires</span><span><i class="pastille serie-2"></i>Bénéfice net</span></div>
      </div>
      <div id="graphe-mois"></div>
      <details><summary>Voir le tableau</summary>${tableauMensuel(serie, false)}</details>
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

  barresGroupees(
    $('#graphe-mois'),
    serie.map((m) => ({
      etiquette: moisCourt(m.mois),
      valeurs: [m.ca, m.beneficeNet],
      detail: `<strong>${moisLong(m.mois)} ${m.mois.slice(0, 4)}</strong><br><i class="pastille serie-1"></i>CA ${euros(m.ca)}<br><i class="pastille serie-2"></i>Bénéfice net ${euros(m.beneficeNet)}<br>${m.nbVentes} vente(s) · frais ${euros(m.depenses)}`,
    })),
    [{ nom: 'CA', classe: 'serie-1' }, { nom: 'Bénéfice net', classe: 'serie-2' }],
    (v, court) => (etat.masque ? '•••' : court ? eurosRond(v) : euros(v)),
  );

  brancherAides(vue);
  vue.querySelectorAll('[data-periode]').forEach((b) => b.addEventListener('click', () => { etat.periode = b.dataset.periode; rendre(); }));
  $('#perso-debut').addEventListener('change', (e) => { etat.perso.debut = e.target.value; rendre(); });
  $('#perso-fin').addEventListener('change', (e) => { etat.perso.fin = e.target.value; rendre(); });
  $('#ajouter-rapide').addEventListener('click', () => ouvrirAchat());
  $('#masquer').addEventListener('click', () => {
    etat.masque = !etat.masque;
    try { localStorage.setItem('vinted-dashboard:masque', etat.masque ? '1' : ''); } catch { /* sans gravité */ }
    rendre();
  });
}

function tableauGroupe(lignes) {
  if (!lignes.length) return '<p class="vide">Pas encore de données.</p>';
  const top = lignes.slice(0, 10);
  return `<div class="defile"><table class="tableau compact"><thead><tr><th></th><th class="num">Vendus</th><th class="num">Marge</th><th class="num">Délai moy.</th><th class="num">Taux</th></tr></thead><tbody>
    ${top.map((g) => `<tr><td>${esc(g.cle)}<div class="sous">${g.enVente} en vente · CA ${euros(g.ca)}</div></td><td class="num">${g.nbVendus}</td><td class="num ${g.marge < 0 ? 'negatif' : ''}">${euros(g.marge)}</td><td class="num">${jours(g.delaiMoyen)}</td><td class="num">${pct(g.tauxVente)}</td></tr>`).join('')}
  </tbody></table></div>${lignes.length > 10 ? `<p class="note">${lignes.length - 10} autre(s) non affiché(s).</p>` : ''}`;
}

function tableauMensuel(serie, avecTotal, total) {
  return `<div class="defile"><table class="tableau"><thead><tr><th>Mois</th><th class="num">Ventes</th><th class="num">CA</th><th class="num">Marge sur ventes</th><th class="num">Frais</th><th class="num">Bénéfice net</th><th class="num">Achats</th></tr></thead><tbody>
    ${serie.map((m) => `<tr><td>${moisLong(m.mois)} ${m.mois.slice(0, 4)}</td><td class="num">${m.nbVentes}</td><td class="num">${euros(m.ca)}</td><td class="num">${euros(m.marge)}</td><td class="num">${euros(m.depenses)}</td><td class="num ${m.beneficeNet < 0 ? 'negatif' : ''}">${euros(m.beneficeNet)}</td><td class="num">${euros(m.achats)}</td></tr>`).join('')}
    </tbody>${avecTotal ? `<tfoot><tr><th>Total</th><th class="num">${total.nbVentes}</th><th class="num">${euros(total.ca)}</th><th class="num">${euros(total.marge)}</th><th class="num">${euros(total.depenses)}</th><th class="num">${euros(total.beneficeNet)}</th><th class="num">${euros(total.achats)}</th></tr></tfoot>` : ''}</table></div>`;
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

// ---------- Articles ----------
const FILTRES_ARTICLES = [
  ['en_vente', 'En vente'],
  ['en_stock', 'Pas en ligne'],
  ['vendu', 'Vendus'],
  ['retire', 'Retirés'],
  ['tous', 'Tous'],
];

function carteArticle(a, r) {
  const vendu = a.statut === 'vendu';
  const debut = C.dateDebutVente(a);
  const age = debut ? Math.max(0, C.joursEntre(debut, r)) : null;
  const marge = vendu ? C.margeArticle(a) : (Number.isFinite(a.prixAffiche) ? a.prixAffiche - (a.prixAchat || 0) - (a.frais || 0) : null);
  let quand = '';
  if (vendu) quand = `Vendu le ${dateFr(a.dateVente)}${C.delaiVente(a) !== null ? ` · en ${C.delaiVente(a)} j` : ''}`;
  else if (a.statut === 'en_vente' && a.dateMiseEnLigne) quand = `En ligne depuis ${age} j`;
  else if (a.statut === 'en_stock') quand = a.dateAchat ? `Acheté il y a ${C.joursEntre(a.dateAchat, r)} j` : 'Pas encore en ligne';
  const action = a.statut === 'en_vente' ? `<button type="button" class="principal petit" data-action="vendu">${icone('etiquette')}Vendu</button>`
    : a.statut === 'en_stock' ? `<button type="button" class="principal petit" data-action="en-ligne">${icone('mise')}Mettre en ligne</button>` : '';
  return `<article class="carte-article etat-${a.statut}" data-id="${esc(a.id)}">
    <button type="button" class="carte-article-corps" data-action="modifier" aria-label="Modifier ${esc(a.titre)}">
      <span class="carte-article-titre">${esc(a.titre)}</span>
      <span class="sous">${esc([a.marque, a.taille, a.categorie].filter(Boolean).join(' · ')) || '&nbsp;'}</span>
      <span class="prix-ligne">
        <span><small>Coût</small>${euros(a.prixAchat)}</span>
        <span class="fleche">→</span>
        <span><small>${vendu ? 'Vendu' : 'Affiché'}</small>${euros(vendu ? a.prixVente : a.prixAffiche)}</span>
        ${marge !== null ? `<span class="marge-ligne ${marge < 0 ? 'negatif' : ''}"><small>${vendu ? 'Marge' : 'Marge prévue'}</small>${marge >= 0 ? '+' : ''}${euros(marge)}</span>` : ''}
      </span>
    </button>
    <div class="carte-article-pied"><span class="sous">${quand}</span>${action}</div>
  </article>`;
}

function rendreArticles() {
  const vue = $('#vue-articles');
  const q = etat.recherche.trim().toLowerCase();
  const compte = (st) => donnees.articles.filter((a) => st === 'tous' || a.statut === st).length;
  const dateTri = (a) => a.dateVente || a.dateMiseEnLigne || a.dateAchat || '';
  const liste = donnees.articles
    .filter((a) => etat.filtreStatut === 'tous' || a.statut === etat.filtreStatut)
    .filter((a) => !q || [a.titre, a.marque, a.categorie, a.taille, a.notes].some((v) => (v || '').toLowerCase().includes(q)))
    .sort((a, b) => dateTri(b).localeCompare(dateTri(a)));
  const r = ref();

  vue.innerHTML = `
    <div class="barre-filtres">
      <div class="pilules" role="group" aria-label="Statut">
        ${FILTRES_ARTICLES.map(([v, l]) => `<button type="button" class="pilule ${v === etat.filtreStatut ? 'active' : ''}" data-filtre="${v}">${l} <span class="compte">${compte(v)}</span></button>`).join('')}
      </div>
      <span class="pousse"><button type="button" class="principal" id="ajouter-achat-articles">${icone('plus')}Achat</button></span>
    </div>
    <label class="recherche-seule"><input type="search" id="recherche" value="${esc(etat.recherche)}" placeholder="Rechercher un titre, une marque…" aria-label="Rechercher"></label>
    ${liste.length ? `<div class="grille-articles">${liste.map((a) => carteArticle(a, r)).join('')}</div>`
      : `<p class="vide carte">${donnees.articles.length ? 'Aucun article ici.' : 'Aucun article pour l’instant. Ajoute ton premier achat avec le bouton « + Achat ».'}</p>`}`;

  const rech = $('#recherche');
  rech.addEventListener('input', (e) => {
    etat.recherche = e.target.value;
    const pos = e.target.selectionStart;
    rendre();
    const nouveau = $('#recherche');
    nouveau.focus();
    nouveau.setSelectionRange(pos, pos);
  });
  vue.querySelectorAll('[data-filtre]').forEach((b) => b.addEventListener('click', () => { etat.filtreStatut = b.dataset.filtre; rendre(); }));
  $('#ajouter-achat-articles').addEventListener('click', () => ouvrirAchat());
  vue.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => {
    const art = donnees.articles.find((a) => a.id === b.closest('[data-id]').dataset.id);
    if (b.dataset.action === 'vendu') ouvrirVente(art);
    else if (b.dataset.action === 'en-ligne') ouvrirArticle(art, { mettreEnLigne: true });
    else ouvrirArticle(art);
  }));
}

const CHAMPS_NOMBRE = ['prixAchat', 'prixAffiche', 'prixVente', 'frais'];
const CHAMPS_TEXTE = ['titre', 'marque', 'categorie', 'taille', 'statut', 'notes', 'dateAchat', 'dateMiseEnLigne', 'dateVente'];

/** Fiche d'un article existant (les articles se créent depuis un achat). */
function ouvrirArticle(art, { mettreEnLigne = false } = {}) {
  const dlg = $('#dialogue-article');
  const f = $('#form-article');
  f.reset();
  $('#titre-dialogue-article').textContent = mettreEnLigne ? 'Mettre en ligne' : 'Modifier l’article';
  f.id.value = art.id;
  for (const c of CHAMPS_TEXTE) f[c].value = art[c] ?? '';
  for (const c of CHAMPS_NOMBRE) f[c].value = art[c] !== null && art[c] !== undefined ? art[c] : '';
  if (mettreEnLigne) {
    f.statut.value = 'en_vente';
    f.dateMiseEnLigne.value = ref();
  }
  choixCategorie($('.choix-categorie', f), f.categorie);
  const achat = donnees.achats.find((a) => a.id === art.achatId);
  const info = $('#info-achat');
  if (achat) {
    const st = statsAchat(achat, donnees.articles);
    info.innerHTML = `Acheté le ${dateFr(achat.date)}${achat.source ? ` · ${esc(achat.source)}` : ''}${st.nb > 1 ? ` · lot de ${st.nb} articles` : ''} · ${euros(st.cout)} au total
      <button type="button" class="lien" id="voir-achat">Voir l’achat</button>`;
    $('#voir-achat').addEventListener('click', () => { dlg.close(); ouvrirAchat(achat); });
  } else info.innerHTML = '';
  $('.plus', f).open = !!(art.frais || art.notes);
  majFormulaireArticle();
  if (!dlg.open) dlg.showModal();
  $('.feuille-corps', f).scrollTop = 0;
  if (mettreEnLigne) setTimeout(() => f.prixAffiche.focus(), 50);
}

function majFormulaireArticle() {
  const f = $('#form-article');
  const statut = f.statut.value;
  const vendu = statut === 'vendu';
  f.querySelectorAll('[data-statut]').forEach((b) => {
    const actif = b.dataset.statut === statut;
    b.classList.toggle('actif', actif);
    b.setAttribute('aria-checked', String(actif));
  });
  $('.champs-vente', f).hidden = !vendu;
  f.prixVente.required = vendu;
  f.dateVente.required = vendu;
  if (vendu && !f.dateVente.value) f.dateVente.value = ref();
  if (vendu && !f.prixVente.value && f.prixAffiche.value) f.prixVente.value = f.prixAffiche.value;
  $('.champ-mise-en-ligne', f).hidden = statut === 'en_stock';
  if (statut !== 'en_stock' && !f.dateMiseEnLigne.value) f.dateMiseEnLigne.value = ref();

  const achat = f.prixAchat.value === '' ? null : Number(f.prixAchat.value);
  const prix = vendu ? f.prixVente.value : f.prixAffiche.value;
  const vente = prix === '' ? null : Number(prix);
  const frais = f.frais.value === '' ? 0 : Number(f.frais.value);
  apercuMarge($('#apercu-marge'), achat, vente, frais, vendu);
}

function apercuMarge(zone, achat, vente, frais, vendu) {
  if (vente === null || !Number.isFinite(vente)) { zone.hidden = true; return; }
  const marge = vente - (achat || 0) - (frais || 0);
  zone.hidden = false;
  zone.classList.toggle('negatif', marge < 0);
  zone.innerHTML = `${vendu ? 'Marge' : 'Marge prévue'} <strong>${marge >= 0 ? '+' : ''}${fmtEuro.format(marge)}</strong>${achat > 0 ? ` · ×${fmtCoef.format(vente / achat)}` : ''}${frais ? ' · après frais' : ''}`;
}

$('#form-article').querySelectorAll('[data-statut]').forEach((b) => b.addEventListener('click', () => {
  $('#form-article').statut.value = b.dataset.statut;
  majFormulaireArticle();
}));
$('#form-article').addEventListener('input', majFormulaireArticle);

$('#form-article').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const art = donnees.articles.find((a) => a.id === f.id.value);
  if (!art) return;
  for (const c of CHAMPS_TEXTE) art[c] = f[c].value.trim();
  for (const c of CHAMPS_NOMBRE) art[c] = f[c].value === '' ? null : Number(f[c].value);
  for (const c of ['dateAchat', 'dateMiseEnLigne', 'dateVente']) art[c] = art[c] || null;
  if (art.statut !== 'vendu') { art.prixVente = null; art.dateVente = null; }
  if (art.statut === 'en_stock') art.dateMiseEnLigne = null;
  sauver();
  fermerDialogue($('#dialogue-article'));
  toast(art.statut === 'en_vente' && $('#titre-dialogue-article').textContent === 'Mettre en ligne' ? 'En ligne !' : 'Article modifié');
});

$('#supprimer-article').addEventListener('click', () => {
  const id = $('#form-article').id.value;
  const art = donnees.articles.find((a) => a.id === id);
  if (!art || !confirm(`Supprimer « ${art.titre} » ?`)) return;
  donnees.articles = donnees.articles.filter((a) => a.id !== id);
  // Un achat sans article n'a plus de raison d'être.
  donnees.achats = donnees.achats.filter((x) => donnees.articles.some((a) => a.achatId === x.id));
  sauver();
  fermerDialogue($('#dialogue-article'));
  toast('Article supprimé');
});

// ---------- Vente : un toucher sur « Vendu », on saisit le prix négocié ----------
function ouvrirVente(art) {
  const f = $('#form-vente');
  f.reset();
  f.id.value = art.id;
  $('#vente-titre').textContent = art.titre;
  $('#vente-rappel').textContent = [Number.isFinite(art.prixAffiche) ? `Affiché ${euros(art.prixAffiche)}` : '', Number.isFinite(art.prixAchat) ? `coût ${euros(art.prixAchat)}` : ''].filter(Boolean).join(' · ');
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

// ---------- Achats ----------
let lignesAchat = []; // [{ id?, titre, marque, taille, categorie, prixAffiche, cout, coutManuel }]

function ligneVide() {
  return { titre: '', marque: '', taille: '', categorie: '', prixAffiche: null, cout: null, coutManuel: false };
}

function ouvrirAchat(achat = null) {
  const dlg = $('#dialogue-achat');
  const f = $('#form-achat');
  f.reset();
  f.id.value = achat ? achat.id : '';
  $('#titre-dialogue-achat').textContent = achat ? 'Modifier l’achat' : 'Nouvel achat';
  f.date.value = achat ? achat.date || '' : ref();
  f.vendeur.value = achat ? achat.vendeur || '' : '';
  f.source.value = achat ? achat.source || '' : 'Vinted';
  for (const c of ['montantArticles', 'fraisPort', 'fraisProtection']) f[c].value = achat && achat[c] ? achat[c] : '';
  f.notes.value = achat ? achat.notes || '' : '';
  f.etat.value = 'en_stock';
  lignesAchat = achat
    ? donnees.articles.filter((a) => a.achatId === achat.id).map((a) => ({
      id: a.id, titre: a.titre, marque: a.marque, taille: a.taille, categorie: a.categorie,
      prixAffiche: a.prixAffiche, cout: a.prixAchat, coutManuel: true, statut: a.statut,
    }))
    : [ligneVide()];
  $('#bloc-etat-achat').hidden = !!achat;
  $('#supprimer-achat').hidden = !achat;
  dessinerSources();
  dessinerLignes();
  majAchat();
  if (!dlg.open) dlg.showModal();
  $('.feuille-corps', f).scrollTop = 0;
}

function dessinerSources() {
  const f = $('#form-achat');
  const zone = $('#choix-source');
  const liste = [...SOURCES];
  if (f.source.value && !liste.includes(f.source.value)) liste.splice(liste.length - 1, 0, f.source.value);
  zone.innerHTML = liste.map((s) => `<button type="button" class="puce-choix ${s === f.source.value ? 'actif' : ''}" data-source="${esc(s)}">${esc(s)}</button>`).join('');
  zone.querySelectorAll('[data-source]').forEach((b) => b.addEventListener('click', () => { f.source.value = b.dataset.source; dessinerSources(); }));
}

function dessinerLignes() {
  const zone = $('#lignes-achat');
  const plusieurs = lignesAchat.length > 1;
  $('#titre-lignes').textContent = plusieurs ? `Articles du lot (${lignesAchat.length})` : 'Article';
  zone.innerHTML = lignesAchat.map((l, i) => `
    <div class="ligne-achat" data-i="${i}">
      ${plusieurs ? `<div class="ligne-achat-tete"><span>Article ${i + 1}${l.statut ? ` · ${C.STATUTS[l.statut]}` : ''}</span>${!l.id ? '<button type="button" class="bouton-texte petit" data-retirer>Retirer</button>' : ''}</div>` : ''}
      <label>Titre<input data-champ="titre" value="${esc(l.titre)}" required autocomplete="off" placeholder="ex. Pull col roulé" enterkeyhint="next"></label>
      <div class="duo">
        <label>Marque<input data-champ="marque" value="${esc(l.marque)}" list="liste-marques" autocomplete="off" enterkeyhint="next"></label>
        <label>Taille<input data-champ="taille" value="${esc(l.taille)}" autocomplete="off" enterkeyhint="next"></label>
      </div>
      <div><span class="etiquette-champ">Catégorie</span><input type="hidden" data-champ="categorie" value="${esc(l.categorie)}"><div class="puces-choix choix-categorie"></div></div>
      <div class="duo">
        <label>Prix de revente visé<span class="champ-euro"><input data-champ="prixAffiche" type="number" step="0.01" min="0" inputmode="decimal" value="${l.prixAffiche ?? ''}" placeholder="0,00"></span></label>
        <label>Coût de revient<span class="champ-euro"><input data-champ="cout" type="number" step="0.01" min="0" inputmode="decimal" value="${l.cout ?? ''}" placeholder="auto"></span></label>
      </div>
      <div class="apercu-marge petite" data-marge hidden></div>
    </div>`).join('');
  zone.querySelectorAll('.ligne-achat').forEach((bloc) => {
    const i = +bloc.dataset.i;
    const cibleCat = bloc.querySelector('[data-champ="categorie"]');
    choixCategorie(bloc.querySelector('.choix-categorie'), cibleCat, () => { lignesAchat[i].categorie = cibleCat.value; });
    bloc.querySelectorAll('input[data-champ]:not([type=hidden])').forEach((champ) => champ.addEventListener('input', () => {
      const c = champ.dataset.champ;
      if (c === 'prixAffiche' || c === 'cout') lignesAchat[i][c] = champ.value === '' ? null : Number(champ.value);
      else lignesAchat[i][c] = champ.value;
      if (c === 'cout') lignesAchat[i].coutManuel = champ.value !== '';
      majAchat();
    }));
    const ret = bloc.querySelector('[data-retirer]');
    if (ret) ret.addEventListener('click', () => { lignesAchat.splice(i, 1); dessinerLignes(); majAchat(); });
  });
}

/** Total de l'achat, répartition automatique du coût, aperçus de marge. */
function majAchat() {
  const f = $('#form-achat');
  const val = (c) => (f[c].value === '' ? 0 : Number(f[c].value));
  const total = totalAchat({ montantArticles: val('montantArticles'), fraisPort: val('fraisPort'), fraisProtection: val('fraisProtection') });
  $('#total-achat').innerHTML = `Total payé <strong>${fmtEuro.format(total)}</strong>`;
  // Les coûts saisis à la main sont gardés ; le reste du total est partagé à parts égales.
  const manuels = lignesAchat.filter((l) => l.coutManuel);
  const autres = lignesAchat.filter((l) => !l.coutManuel);
  const resteAuto = Math.max(0, total - manuels.reduce((s, l) => s + (l.cout || 0), 0));
  const parts = repartir(resteAuto, autres.length);
  autres.forEach((l, k) => { l.cout = parts[k]; });
  document.querySelectorAll('#lignes-achat .ligne-achat').forEach((bloc) => {
    const l = lignesAchat[+bloc.dataset.i];
    const champ = bloc.querySelector('[data-champ="cout"]');
    if (!l.coutManuel && document.activeElement !== champ) champ.value = l.cout ? l.cout : '';
    apercuMarge(bloc.querySelector('[data-marge]'), l.cout, l.prixAffiche, 0, false);
  });
  const somme = Math.round(lignesAchat.reduce((s, l) => s + (l.cout || 0), 0) * 100) / 100;
  const note = $('#note-repartition');
  if (lignesAchat.length > 1 && Math.abs(somme - total) > 0.009) {
    note.innerHTML = `<span class="negatif">Les coûts des articles font ${fmtEuro.format(somme)} pour un total de ${fmtEuro.format(total)}.</span> Vide un coût pour le recalculer automatiquement.`;
  } else if (lignesAchat.length > 1) {
    note.textContent = manuels.length ? 'Coûts ajustés à la main, le reste est partagé à parts égales.' : 'Le total est partagé à parts égales entre les articles. Tu peux ajuster chaque coût.';
  } else note.textContent = '';
  f.querySelectorAll('[data-etat]').forEach((b) => b.classList.toggle('actif', b.dataset.etat === f.etat.value));
}

$('#form-achat').addEventListener('input', (e) => { if (!e.target.closest('#lignes-achat')) majAchat(); });
$('#ajouter-ligne').addEventListener('click', () => {
  lignesAchat.push(ligneVide());
  dessinerLignes();
  majAchat();
  const blocs = document.querySelectorAll('#lignes-achat .ligne-achat');
  blocs[blocs.length - 1].scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('#form-achat').querySelectorAll('[data-etat]').forEach((b) => b.addEventListener('click', () => { $('#form-achat').etat.value = b.dataset.etat; majAchat(); }));

$('#form-achat').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const vide = lignesAchat.findIndex((l) => !l.titre.trim());
  if (vide >= 0) {
    const champ = document.querySelectorAll('#lignes-achat [data-champ="titre"]')[vide];
    champ.focus();
    champ.reportValidity();
    return;
  }
  const nouveau = !f.id.value;
  if (nouveau) quitterExempleSiBesoin();
  const val = (c) => (f[c].value === '' ? 0 : Number(f[c].value));
  const achat = nouveau ? { id: nouvelId() } : donnees.achats.find((a) => a.id === f.id.value);
  Object.assign(achat, {
    date: f.date.value || null,
    source: f.source.value,
    vendeur: f.vendeur.value.trim(),
    montantArticles: val('montantArticles'),
    fraisPort: val('fraisPort'),
    fraisProtection: val('fraisProtection'),
    notes: f.notes.value.trim(),
  });
  if (nouveau) donnees.achats.push(achat);
  for (const l of lignesAchat) {
    const champs = {
      titre: l.titre.trim(), marque: (l.marque || '').trim(), taille: (l.taille || '').trim(), categorie: l.categorie || '',
      prixAffiche: l.prixAffiche, prixAchat: l.cout, dateAchat: achat.date, achatId: achat.id,
    };
    const existant = l.id && donnees.articles.find((a) => a.id === l.id);
    if (existant) Object.assign(existant, champs);
    else {
      const enLigne = f.etat.value;
      donnees.articles.push({
        id: nouvelId(), ...champs, statut: enLigne, dateMiseEnLigne: enLigne === 'en_vente' ? ref() : null,
        prixVente: null, dateVente: null, frais: null, notes: '',
      });
    }
  }
  sauver();
  fermerDialogue($('#dialogue-achat'));
  toast(nouveau ? `Achat enregistré · ${lignesAchat.length} article${lignesAchat.length > 1 ? 's' : ''}` : 'Achat modifié');
});

$('#supprimer-achat').addEventListener('click', () => {
  const id = $('#form-achat').id.value;
  const nb = donnees.articles.filter((a) => a.achatId === id).length;
  if (!confirm(`Supprimer cet achat et ses ${nb} article(s) ? Les ventes associées disparaîtront aussi des statistiques.`)) return;
  donnees.articles = donnees.articles.filter((a) => a.achatId !== id);
  donnees.achats = donnees.achats.filter((a) => a.id !== id);
  sauver();
  fermerDialogue($('#dialogue-achat'));
  toast('Achat supprimé');
});

function rendreAchats() {
  const vue = $('#vue-achats');
  const synth = syntheseAchats(donnees.achats, donnees.articles);
  const ordre = new Map(donnees.achats.map((a, i) => [a.id, i]));
  const achats = [...donnees.achats].sort((a, b) => (b.date || '').localeCompare(a.date || '') || ordre.get(b.id) - ordre.get(a.id));
  vue.innerHTML = `
    <div class="barre-filtres">
      <span class="periode-texte">${synth.nbAchats} achat${synth.nbAchats > 1 ? 's' : ''}</span>
      <span class="pousse"><button type="button" class="principal" id="nouvel-achat">${icone('plus')}Nouvel achat</button></span>
    </div>
    <div class="kpis">
      ${kpi({ libelle: 'Investi', icone: 'sac', valeur: euros(synth.investi), anim: { v: synth.investi, f: 'euro' }, sous: 'articles + port + protection' })}
      ${kpi({ libelle: 'Récupéré', icone: 'tendance', valeur: euros(synth.recupere), anim: { v: synth.recupere, f: 'euro' }, sous: 'ventes des articles achetés' })}
      ${kpi({ libelle: 'Résultat', icone: 'euro', valeur: `${synth.resultat >= 0 ? '+' : ''}${euros(synth.resultat)}`, negatif: synth.resultat < 0, sous: 'ventes − achats − frais' })}
      ${kpi({ libelle: 'Achats remboursés', icone: 'pourcent', valeur: `${synth.nbRembourses} / ${synth.nbAchats}`, sous: `${synth.nbArticlesEnStock} article(s) encore à vendre` })}
    </div>
    ${achats.length ? `<div class="grille-achats">${achats.map((a) => {
      const st = statsAchat(a, donnees.articles);
      return `<button type="button" class="carte-achat" data-id="${esc(a.id)}">
        <span class="carte-achat-tete"><span>${dateFr(a.date)}${a.source ? ` · ${esc(a.source)}` : ''}${a.vendeur ? ` · ${esc(a.vendeur)}` : ''}</span>${st.rembourse ? '<span class="statut statut-vendu">Remboursé</span>' : ''}</span>
        <span class="carte-achat-titre">${st.nb > 1 ? `Lot de ${st.nb} articles` : esc(st.articles[0] ? st.articles[0].titre : 'Achat')}</span>
        ${st.nb > 1 ? `<span class="sous">${st.articles.map((x) => esc(x.titre)).join(' · ')}</span>` : ''}
        <span class="carte-achat-chiffres"><span><small>Payé</small>${euros(st.cout)}</span><span><small>Récupéré</small>${euros(st.recupere)}</span><span class="${st.resultat < 0 ? 'negatif' : 'fort'}"><small>Résultat</small>${st.resultat >= 0 ? '+' : ''}${euros(st.resultat)}</span></span>
        <span class="jauge"><span style="width:${st.progression * 100}%"></span></span>
        <span class="sous">${st.nbVendus}/${st.nb} vendu${st.nbVendus > 1 ? 's' : ''}${st.nbEnStock ? ` · reste ${st.nbEnStock} à vendre${st.valeurRestante ? ` (${euros(st.valeurRestante)} affichés)` : ''}` : ''}</span>
      </button>`;
    }).join('')}</div>` : '<p class="vide carte">Aucun achat pour l’instant. Chaque article que tu achètes pour le revendre commence ici.</p>'}`;
  $('#nouvel-achat').addEventListener('click', () => ouvrirAchat());
  vue.querySelectorAll('.carte-achat').forEach((b) => b.addEventListener('click', () => ouvrirAchat(donnees.achats.find((a) => a.id === b.dataset.id))));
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

// ---------- Dépenses ----------
function rendreDepenses() {
  const vue = $('#vue-depenses');
  const liste = [...donnees.depenses].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const annee = ref().slice(0, 4);
  const totalAnnee = liste.filter((d) => (d.date || '').startsWith(annee)).reduce((s, d) => s + (d.montant || 0), 0);
  vue.innerHTML = `
    <div class="carte">
      <h2>Ajouter des frais</h2>
      <p class="note">Ce qui ne se rattache pas à un article précis : emballages, boosts de dressing, matériel, déplacements… Les frais d’un article (boost de l’annonce, port à ta charge) se saisissent sur l’article.</p>
      <form id="form-depense" class="formulaire en-ligne">
        <label>Date<input type="date" name="date" required value="${ref()}"></label>
        <label>Libellé<input name="libelle" required placeholder="ex. 50 enveloppes"></label>
        <label>Catégorie<input name="categorie" list="liste-categories-depenses" placeholder="Emballages"></label>
        <label>Montant (€)<input name="montant" type="number" step="0.01" min="0" inputmode="decimal" required></label>
        <button type="submit" class="principal">Ajouter</button>
      </form>
    </div>
    <div class="carte">
      <div class="carte-tete"><h2>Frais généraux</h2><span class="periode-texte">Total ${annee} : ${euros(totalAnnee)}</span></div>
      ${liste.length ? `<div class="defile"><table class="tableau"><thead><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th class="num">Montant</th><th></th></tr></thead><tbody>
        ${liste.map((d) => `<tr data-id="${esc(d.id)}"><td>${dateFr(d.date)}</td><td>${esc(d.libelle)}</td><td>${esc(d.categorie)}</td><td class="num">${euros(d.montant)}</td><td class="actions-ligne"><button type="button" class="petit danger" data-supprimer aria-label="Supprimer">✕</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="vide">Aucun frais enregistré.</p>'}
    </div>`;

  $('#form-depense').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    quitterExempleSiBesoin();
    donnees.depenses.push({
      id: nouvelId(),
      date: f.date.value,
      libelle: f.libelle.value.trim(),
      categorie: f.categorie.value.trim() || 'Autre',
      montant: Number(f.montant.value),
    });
    sauver();
  });
  vue.querySelectorAll('[data-supprimer]').forEach((b) => b.addEventListener('click', () => {
    const id = b.closest('tr').dataset.id;
    if (confirm('Supprimer ces frais ?')) {
      donnees.depenses = donnees.depenses.filter((d) => d.id !== id);
      sauver();
    }
  }));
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
      <button type="button" class="secondaire" id="csv-depenses-annee">Frais ${etat.anneeBilan} (CSV)</button>
    </div>
    <div class="impression">
      <h2 class="titre-section">Bilan ${b.annee}</h2>
      <div class="kpis">
        ${tuile('Chiffre d’affaires', euros(t.ca), `${t.nbVentes} vente(s)`, 'mise-en-avant')}
        ${tuile('Marge sur ventes', euros(t.marge), 'CA − achats des articles vendus − frais')}
        ${tuile('Frais généraux', euros(t.depenses))}
        ${tuile('Bénéfice net', euros(t.beneficeNet), '', `mise-en-avant ${t.beneficeNet < 0 ? 'negatif' : ''}`)}
        ${tuile('Achats de l’année', euros(t.achats), 'stock acheté, vendu ou non')}
      </div>
      <div class="carte"><h2>Détail par mois</h2>${tableauMensuel(b.serie, true, t)}</div>
      <div class="deux-colonnes">
        <div class="carte"><h2>Frais par catégorie</h2>
          ${cats.length ? `<table class="tableau compact"><tbody>${cats.map(([c, v]) => `<tr><td>${esc(c)}</td><td class="num">${euros(v)}</td></tr>`).join('')}</tbody></table>` : '<p class="vide">Aucun frais.</p>'}
        </div>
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
  $('#csv-depenses-annee').addEventListener('click', () => {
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

// ---------- Ventes ----------
function rendreVentes() {
  const vue = $('#vue-ventes');
  const ventes = donnees.articles.filter((a) => a.statut === 'vendu' && a.dateVente)
    .sort((a, b) => b.dateVente.localeCompare(a.dateVente));
  const r = ref();
  const periode30 = C.bornesPeriode('30j', r);
  const k30 = C.indicateurs(donnees.articles, donnees.depenses, periode30, r);
  const kTout = C.indicateurs(donnees.articles, donnees.depenses, C.bornesPeriode('tout', r), r);
  const parMois = new Map();
  for (const v of ventes) {
    const m = v.dateVente.slice(0, 7);
    if (!parMois.has(m)) parMois.set(m, []);
    parMois.get(m).push(v);
  }
  vue.innerHTML = `
    <div class="kpis">
      ${kpi({ libelle: 'Ventes · 30 jours', icone: 'etiquette', valeur: String(k30.nbVentes), anim: { v: k30.nbVentes, f: 'nb' }, sous: `CA <span class="fort">${euros(k30.ca)}</span>` })}
      ${kpi({ libelle: 'Marge · 30 jours', icone: 'tendance', valeur: euros(k30.margeVentes), anim: { v: k30.margeVentes, f: 'euro' }, sous: `panier moyen ${euros(k30.panierMoyen)}` })}
      ${kpi({ libelle: 'Ventes · depuis le début', icone: 'sac', valeur: String(kTout.nbVentes), anim: { v: kTout.nbVentes, f: 'nb' }, sous: `CA ${euros(kTout.ca)}` })}
      ${kpi({ libelle: 'Délai de vente', icone: 'horloge', valeur: jours(kTout.delaiMedian), sous: 'médiane, depuis le début' })}
    </div>
    ${ventes.length ? [...parMois.entries()].map(([m, liste]) => {
      const ca = liste.reduce((s, a) => s + (a.prixVente || 0), 0);
      const marge = liste.reduce((s, a) => s + C.margeArticle(a), 0);
      return `<h2 class="titre-section">${moisLong(m)} ${m.slice(0, 4)} <small>· ${liste.length} vente${liste.length > 1 ? 's' : ''} · ${euros(ca)} · marge ${euros(marge)}</small></h2>
        <div class="grille-articles">${liste.map((a) => carteArticle(a, r)).join('')}</div>`;
    }).join('') : '<p class="vide carte">Pas encore de vente. Quand un article part, touche « Vendu » sur sa carte dans l’onglet Articles.</p>'}`;
  vue.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => {
    ouvrirArticle(donnees.articles.find((a) => a.id === b.closest('[data-id]').dataset.id));
  }));
}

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
