// Interface du tableau de bord.
import * as C from './calculs.js';
import { lireCSV, devinerCorrespondance, lignesEnArticles, ecrireCSV, CHAMPS_IMPORT } from './csv.js';
import { charger, enregistrer, normaliser, donneesVides, demanderPersistance, nouvelId } from './stockage.js';
import { barresGroupees, barresHorizontales } from './graphiques.js';
import { donneesExemple } from './exemple.js';

let donnees = charger();
const etat = {
  vue: 'tableau',
  periode: 'annee',
  perso: { debut: '', fin: '' },
  recherche: '',
  filtreStatut: 'actifs',
  anneeBilan: null,
  import: null, // { entetes, lignes, correspondance }
};

// ---------- Mise en forme ----------
const fmtEuro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const fmtEuroRond = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const fmtPct = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });
const fmtNb = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const euros = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : fmtEuro.format(v));
const eurosRond = (v) => (v === null || !Number.isFinite(v) ? '—' : fmtEuroRond.format(v));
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
  ['nuit', 'Nuit néon', '#a78bfa', '#22d3ee'],
  ['soleil', 'Coucher de soleil', '#ff8a5c', '#ff4f8b'],
  ['ocean', 'Océan', '#2dd4bf', '#38bdf8'],
  ['foret', 'Forêt', '#a3e635', '#4ade80'],
  ['bonbon', 'Bonbon (clair)', '#e0457b', '#7c5cff'],
  ['clair', 'Sobre (clair)', '#0b7f6f', '#257de0'],
];
const CLE_THEME = 'vinted-dashboard:theme';

function appliquerTheme(nom) {
  document.documentElement.dataset.theme = nom;
  try { localStorage.setItem(CLE_THEME, nom); } catch { /* préférence non retenue, sans gravité */ }
  document.querySelectorAll('.pastille-theme').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === nom)));
  if (etat.vue === 'tableau') rendre(); // les graphiques relisent les couleurs
}

function rendreThemes() {
  const zone = $('#themes');
  const actuel = document.documentElement.dataset.theme || 'nuit';
  zone.innerHTML = THEMES.map(([cle, nom, a, b]) => `<button type="button" class="pastille-theme" data-theme="${cle}" style="--a:${a};--b:${b}" title="${nom}" aria-label="Thème ${nom}" aria-pressed="${cle === actuel}"></button>`).join('')
    + '<button type="button" class="de" id="theme-surprise" title="Thème au hasard" aria-label="Thème au hasard">🎲</button>';
  zone.querySelectorAll('.pastille-theme').forEach((b) => b.addEventListener('click', () => appliquerTheme(b.dataset.theme)));
  $('#theme-surprise').addEventListener('click', () => {
    const autres = THEMES.map((t) => t[0]).filter((t) => t !== document.documentElement.dataset.theme);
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
  ({ tableau: rendreTableau, articles: rendreArticles, depenses: rendreDepenses, bilan: rendreBilan, donnees: rendreDonnees })[etat.vue]();
}

function rendreBandeau() {
  const b = $('#bandeau');
  const derniere = donnees.reglages.derniereSauvegarde;
  const vieille = !derniere || C.joursEntre(derniere, ref()) > 30;
  if (donnees.articles.length >= 5 && vieille) {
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
  ['mois', 'Ce mois-ci'],
  ['mois_precedent', 'Mois dernier'],
  ['3_mois', '3 derniers mois'],
  ['annee', 'Cette année'],
  ['annee_precedente', 'Année dernière'],
  ['tout', 'Depuis le début'],
  ['perso', 'Personnalisée…'],
];

function tuile(libelle, valeur, aide = '', classe = '') {
  return `<div class="tuile ${classe}"><div class="tuile-libelle">${libelle}</div><div class="tuile-valeur">${valeur}</div>${aide ? `<div class="tuile-aide">${aide}</div>` : ''}</div>`;
}

function rendreTableau() {
  const vue = $('#vue-tableau');
  if (!donnees.articles.length && !donnees.depenses.length) {
    vue.innerHTML = `
      <div class="accueil carte">
        <h2>Bienvenue</h2>
        <p>Commence par ajouter tes articles un par un, ou importe un fichier CSV (un export Vinteo, ton tableur actuel…).</p>
        <div class="actions">
          <button type="button" class="principal" id="acc-ajouter">Ajouter un article</button>
          <button type="button" class="secondaire" id="acc-importer">Importer un CSV</button>
          <button type="button" class="secondaire" id="acc-exemple">Voir avec des données d'exemple</button>
        </div>
      </div>`;
    $('#acc-ajouter').addEventListener('click', () => ouvrirArticle());
    $('#acc-importer').addEventListener('click', () => { etat.vue = 'donnees'; rendre(); });
    $('#acc-exemple').addEventListener('click', () => {
      donnees = { ...donneesVides(), ...donneesExemple(ref(), nouvelId), exemple: true };
      sauver();
    });
    return;
  }

  const r = ref();
  const periode = C.bornesPeriode(etat.periode, r, etat.perso);
  const k = C.indicateurs(donnees.articles, donnees.depenses, periode, r);
  const s = C.stock(donnees.articles, r);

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

  vue.innerHTML = `
    ${donnees.exemple ? `<div class="bandeau info">Ce sont des données d'exemple. <button type="button" class="lien" id="effacer-exemple">Les effacer et commencer</button></div>` : ''}
    <div class="barre-filtres">
      <label>Période
        <select id="periode">${PERIODES.map(([v, l]) => `<option value="${v}" ${v === etat.periode ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </label>
      <span id="perso" ${etat.periode === 'perso' ? '' : 'hidden'}>
        <label>du <input type="date" id="perso-debut" value="${esc(etat.perso.debut)}"></label>
        <label>au <input type="date" id="perso-fin" value="${esc(etat.perso.fin)}"></label>
      </span>
      <span class="periode-texte">${periode.debut ? `${dateFr(periode.debut)} → ${dateFr(periode.fin)}` : 'Toutes les données'}</span>
      <button type="button" class="principal pousse" id="ajouter-rapide">+ Article</button>
    </div>

    <div class="tuiles">
      ${tuile('Chiffre d’affaires', euros(k.ca), `${k.nbVentes} vente${k.nbVentes > 1 ? 's' : ''}`, 'mise-en-avant')}
      ${tuile('Bénéfice net', euros(k.beneficeNet), `${pct(k.tauxBeneficeNet)} du CA, après dépenses`, `mise-en-avant ${k.beneficeNet < 0 ? 'negatif' : ''}`)}
      ${tuile('Marge sur ventes', euros(k.margeVentes), `${pct(k.tauxMarge)} · CA − achats − frais`)}
      ${tuile('Dépenses générales', euros(k.depenses), 'emballages, boosts…')}
      ${tuile('Panier moyen', euros(k.panierMoyen), `marge moyenne ${euros(k.margeMoyenne)}`)}
      ${tuile('Délai de vente', jours(k.delaiMedian), `médiane · moyenne ${jours(k.delaiMoyen)}`)}
      ${tuile('Taux de vente', pct(k.tauxVente), 'vendus ÷ (vendus + encore en vente)')}
      ${tuile('Achats de la période', euros(k.achatsPeriode), 'prix d’achat des articles achetés')}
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
    <div class="tuiles">
      ${tuile('Articles en stock', String(s.nb), `${s.nbEnLigne} en ligne · ${s.nbPasEnLigne} pas encore en ligne`)}
      ${tuile('Capital immobilisé', euros(s.capital), 'prix d’achat du stock', 'mise-en-avant')}
      ${tuile('Valeur affichée', euros(s.valeurAffichee), 'somme des prix demandés')}
      ${tuile('Marge potentielle', euros(s.margePotentielle), 'si tout part au prix affiché')}
      ${tuile('Ancienneté moyenne', jours(s.ageMoyen), 'depuis la mise en ligne')}
    </div>
    <div class="deux-colonnes">
      <div class="carte">
        <h2>Capital immobilisé par ancienneté</h2>
        <div id="graphe-anciennete"></div>
        ${s.sansDate ? `<p class="note">${s.sansDate} article(s) sans date d’achat ni de mise en ligne ne sont pas classés.</p>` : ''}
      </div>
      <div class="carte">
        <h2>Les plus anciens en stock</h2>
        ${s.plusAnciens.length ? `<div class="defile"><table class="tableau compact"><thead><tr><th>Article</th><th class="num">Âge</th><th class="num">Achat</th><th class="num">Affiché</th></tr></thead><tbody>
          ${s.plusAnciens.map((a) => `<tr><td>${esc(a.titre)}<div class="sous">${esc([a.marque, a.categorie].filter(Boolean).join(' · '))}</div></td><td class="num">${a.age} j</td><td class="num">${euros(a.prixAchat)}</td><td class="num">${euros(a.prixAffiche)}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="vide">Aucun article en stock.</p>'}
      </div>
    </div>

    <h2 class="titre-section">Ce qui se vend le mieux <small>(ventes de la période)</small></h2>
    <div class="deux-colonnes">
      <div class="carte"><h2>Par catégorie</h2>${tableauGroupe(C.parGroupe(donnees.articles, 'categorie', periode, r))}</div>
      <div class="carte"><h2>Par marque</h2>${tableauGroupe(C.parGroupe(donnees.articles, 'marque', periode, r))}</div>
    </div>`;

  barresGroupees(
    $('#graphe-mois'),
    serie.map((m) => ({
      etiquette: moisCourt(m.mois),
      valeurs: [m.ca, m.beneficeNet],
      detail: `<strong>${moisLong(m.mois)} ${m.mois.slice(0, 4)}</strong><br><i class="pastille serie-1"></i>CA ${euros(m.ca)}<br><i class="pastille serie-2"></i>Bénéfice net ${euros(m.beneficeNet)}<br>${m.nbVentes} vente(s) · dépenses ${euros(m.depenses)}`,
    })),
    [{ nom: 'CA', classe: 'serie-1' }, { nom: 'Bénéfice net', classe: 'serie-2' }],
    (v, court) => (court ? eurosRond(v) : euros(v)),
  );
  barresHorizontales(
    $('#graphe-anciennete'),
    s.tranches.map((t) => ({ etiquette: t.libelle, valeur: t.capital, texte: `${euros(t.capital)} · ${t.nb} art.` })),
    'serie-1',
  );

  $('#periode').addEventListener('change', (e) => { etat.periode = e.target.value; rendre(); });
  $('#perso-debut').addEventListener('change', (e) => { etat.perso.debut = e.target.value; rendre(); });
  $('#perso-fin').addEventListener('change', (e) => { etat.perso.fin = e.target.value; rendre(); });
  $('#ajouter-rapide').addEventListener('click', () => ouvrirArticle());
  const eff = $('#effacer-exemple');
  if (eff) eff.addEventListener('click', () => { donnees = donneesVides(); sauver(); });
}

function tableauGroupe(lignes) {
  if (!lignes.length) return '<p class="vide">Pas encore de données.</p>';
  const top = lignes.slice(0, 10);
  return `<div class="defile"><table class="tableau compact"><thead><tr><th></th><th class="num">Vendus</th><th class="num">Marge</th><th class="num">Délai moy.</th><th class="num">Taux</th></tr></thead><tbody>
    ${top.map((g) => `<tr><td>${esc(g.cle)}<div class="sous">${g.enVente} en vente · CA ${euros(g.ca)}</div></td><td class="num">${g.nbVendus}</td><td class="num ${g.marge < 0 ? 'negatif' : ''}">${euros(g.marge)}</td><td class="num">${jours(g.delaiMoyen)}</td><td class="num">${pct(g.tauxVente)}</td></tr>`).join('')}
  </tbody></table></div>${lignes.length > 10 ? `<p class="note">${lignes.length - 10} autre(s) non affiché(s).</p>` : ''}`;
}

function tableauMensuel(serie, avecTotal, total) {
  return `<div class="defile"><table class="tableau"><thead><tr><th>Mois</th><th class="num">Ventes</th><th class="num">CA</th><th class="num">Marge sur ventes</th><th class="num">Dépenses</th><th class="num">Bénéfice net</th><th class="num">Achats</th></tr></thead><tbody>
    ${serie.map((m) => `<tr><td>${moisLong(m.mois)} ${m.mois.slice(0, 4)}</td><td class="num">${m.nbVentes}</td><td class="num">${euros(m.ca)}</td><td class="num">${euros(m.marge)}</td><td class="num">${euros(m.depenses)}</td><td class="num ${m.beneficeNet < 0 ? 'negatif' : ''}">${euros(m.beneficeNet)}</td><td class="num">${euros(m.achats)}</td></tr>`).join('')}
    </tbody>${avecTotal ? `<tfoot><tr><th>Total</th><th class="num">${total.nbVentes}</th><th class="num">${euros(total.ca)}</th><th class="num">${euros(total.marge)}</th><th class="num">${euros(total.depenses)}</th><th class="num">${euros(total.beneficeNet)}</th><th class="num">${euros(total.achats)}</th></tr></tfoot>` : ''}</table></div>`;
}

// ---------- Articles ----------
function rendreArticles() {
  const vue = $('#vue-articles');
  const q = etat.recherche.trim().toLowerCase();
  const filtres = {
    actifs: (a) => a.statut === 'en_vente' || a.statut === 'en_stock',
    tous: () => true,
    en_vente: (a) => a.statut === 'en_vente',
    en_stock: (a) => a.statut === 'en_stock',
    vendu: (a) => a.statut === 'vendu',
    retire: (a) => a.statut === 'retire',
  };
  const dateTri = (a) => a.dateVente || a.dateMiseEnLigne || a.dateAchat || '';
  const liste = donnees.articles
    .filter(filtres[etat.filtreStatut])
    .filter((a) => !q || [a.titre, a.marque, a.categorie, a.taille, a.notes].some((v) => (v || '').toLowerCase().includes(q)))
    .sort((a, b) => dateTri(b).localeCompare(dateTri(a)));
  const r = ref();

  vue.innerHTML = `
    <div class="barre-filtres">
      <label class="recherche">Rechercher<input type="search" id="recherche" value="${esc(etat.recherche)}" placeholder="titre, marque, catégorie…"></label>
      <label>Statut
        <select id="filtre-statut">
          ${[['actifs', 'En stock et en vente'], ['tous', 'Tous'], ['en_vente', 'En vente'], ['en_stock', 'Pas encore en ligne'], ['vendu', 'Vendus'], ['retire', 'Retirés']]
            .map(([v, l]) => `<option value="${v}" ${v === etat.filtreStatut ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </label>
      <span class="periode-texte">${liste.length} article(s)</span>
      <button type="button" class="principal pousse" id="ajouter-article">+ Ajouter un article</button>
    </div>
    ${liste.length ? `<div class="defile"><table class="tableau articles"><thead><tr>
      <th>Article</th><th>Statut</th><th class="num">Achat</th><th class="num">Prix</th><th class="num">Marge</th><th>Dates</th><th></th></tr></thead><tbody>
      ${liste.map((a) => {
        const vendu = a.statut === 'vendu';
        const age = !vendu && C.dateDebutVente(a) ? C.joursEntre(C.dateDebutVente(a), r) : null;
        const marge = vendu ? C.margeArticle(a) : null;
        return `<tr data-id="${esc(a.id)}">
          <td>${esc(a.titre)}<div class="sous">${esc([a.marque, a.categorie, a.taille].filter(Boolean).join(' · '))}</div></td>
          <td><span class="statut statut-${a.statut}">${C.STATUTS[a.statut] || a.statut}</span></td>
          <td class="num">${euros(a.prixAchat)}</td>
          <td class="num">${vendu ? euros(a.prixVente) : euros(a.prixAffiche)}</td>
          <td class="num ${marge !== null && marge < 0 ? 'negatif' : ''}">${vendu ? euros(marge) : '—'}</td>
          <td class="sous">${vendu ? `vendu le ${dateFr(a.dateVente)}${C.delaiVente(a) !== null ? ` · ${C.delaiVente(a)} j` : ''}` : C.dateDebutVente(a) ? `${a.dateMiseEnLigne ? 'en ligne' : 'acheté'} le ${dateFr(C.dateDebutVente(a))}${age !== null && age >= 0 ? ` · ${age} j` : ''}` : '—'}</td>
          <td class="actions-ligne">
            ${!vendu ? '<button type="button" class="petit principal" data-action="vendu">Vendu</button>' : ''}
            <button type="button" class="petit secondaire" data-action="modifier">Modifier</button>
            <button type="button" class="petit danger" data-action="supprimer" aria-label="Supprimer">✕</button>
          </td></tr>`;
      }).join('')}
    </tbody></table></div>` : '<p class="vide carte">Aucun article ne correspond.</p>'}`;

  const rech = $('#recherche');
  rech.addEventListener('input', (e) => {
    etat.recherche = e.target.value;
    const pos = e.target.selectionStart;
    rendre();
    const nouveau = $('#recherche');
    nouveau.focus();
    nouveau.setSelectionRange(pos, pos);
  });
  $('#filtre-statut').addEventListener('change', (e) => { etat.filtreStatut = e.target.value; rendre(); });
  $('#ajouter-article').addEventListener('click', () => ouvrirArticle());
  vue.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => {
    const id = b.closest('tr').dataset.id;
    const art = donnees.articles.find((a) => a.id === id);
    if (b.dataset.action === 'modifier') ouvrirArticle(art);
    else if (b.dataset.action === 'vendu') ouvrirVente(art);
    else if (b.dataset.action === 'supprimer' && confirm(`Supprimer « ${art.titre} » ?`)) {
      donnees.articles = donnees.articles.filter((a) => a.id !== id);
      sauver();
    }
  }));
}

const CHAMPS_NOMBRE = ['prixAchat', 'prixAffiche', 'prixVente', 'frais'];
const CHAMPS_TEXTE = ['titre', 'marque', 'categorie', 'taille', 'statut', 'notes', 'dateAchat', 'dateMiseEnLigne', 'dateVente'];

function ouvrirArticle(art = null) {
  const dlg = $('#dialogue-article');
  const f = $('#form-article');
  f.reset();
  $('#titre-dialogue-article').textContent = art ? 'Modifier l’article' : 'Ajouter un article';
  f.id.value = art ? art.id : '';
  for (const c of CHAMPS_TEXTE) f[c].value = art ? art[c] ?? '' : '';
  for (const c of CHAMPS_NOMBRE) f[c].value = art && art[c] !== null && art[c] !== undefined ? art[c] : '';
  if (!art) {
    f.statut.value = 'en_vente';
    f.dateAchat.value = ref();
    f.dateMiseEnLigne.value = ref();
  }
  majChampsVente();
  dlg.showModal();
}

function majChampsVente() {
  const f = $('#form-article');
  const vendu = f.statut.value === 'vendu';
  $('.champs-vente', f).hidden = !vendu;
  f.prixVente.required = vendu;
  f.dateVente.required = vendu;
  if (vendu && !f.dateVente.value) f.dateVente.value = ref();
  if (vendu && !f.prixVente.value && f.prixAffiche.value) f.prixVente.value = f.prixAffiche.value;
}

$('#form-article').statut.addEventListener('change', majChampsVente);

$('#form-article').addEventListener('submit', (e) => {
  if (e.submitter && e.submitter.value !== 'ok') return;
  const f = e.target;
  const art = { id: f.id.value || nouvelId() };
  for (const c of CHAMPS_TEXTE) art[c] = f[c].value.trim();
  for (const c of CHAMPS_NOMBRE) art[c] = f[c].value === '' ? null : Number(f[c].value);
  for (const c of ['dateAchat', 'dateMiseEnLigne', 'dateVente']) art[c] = art[c] || null;
  if (art.statut !== 'vendu') { art.prixVente = null; art.dateVente = null; }
  const i = donnees.articles.findIndex((a) => a.id === art.id);
  if (i >= 0) donnees.articles[i] = { ...donnees.articles[i], ...art };
  else donnees.articles.push(art);
  sauver();
});

function ouvrirVente(art) {
  const f = $('#form-vente');
  f.reset();
  f.id.value = art.id;
  $('#vente-titre').textContent = art.titre;
  f.prixVente.value = art.prixAffiche ?? '';
  f.dateVente.value = ref();
  f.frais.value = art.frais ?? '';
  $('#dialogue-vente').showModal();
}

$('#form-vente').addEventListener('submit', (e) => {
  if (e.submitter && e.submitter.value !== 'ok') return;
  const f = e.target;
  const art = donnees.articles.find((a) => a.id === f.id.value);
  if (!art) return;
  art.statut = 'vendu';
  art.prixVente = Number(f.prixVente.value);
  art.dateVente = f.dateVente.value;
  art.frais = f.frais.value === '' ? null : Number(f.frais.value);
  sauver();
});

document.querySelectorAll('[data-fermer]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

// ---------- Dépenses ----------
function rendreDepenses() {
  const vue = $('#vue-depenses');
  const liste = [...donnees.depenses].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const annee = ref().slice(0, 4);
  const totalAnnee = liste.filter((d) => (d.date || '').startsWith(annee)).reduce((s, d) => s + (d.montant || 0), 0);
  vue.innerHTML = `
    <div class="carte">
      <h2>Ajouter une dépense</h2>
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
      <div class="carte-tete"><h2>Dépenses</h2><span class="periode-texte">Total ${annee} : ${euros(totalAnnee)}</span></div>
      ${liste.length ? `<div class="defile"><table class="tableau"><thead><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th class="num">Montant</th><th></th></tr></thead><tbody>
        ${liste.map((d) => `<tr data-id="${esc(d.id)}"><td>${dateFr(d.date)}</td><td>${esc(d.libelle)}</td><td>${esc(d.categorie)}</td><td class="num">${euros(d.montant)}</td><td class="actions-ligne"><button type="button" class="petit danger" data-supprimer aria-label="Supprimer">✕</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="vide">Aucune dépense enregistrée.</p>'}
    </div>`;

  $('#form-depense').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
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
    if (confirm('Supprimer cette dépense ?')) {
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
      <button type="button" class="secondaire" id="csv-depenses-annee">Dépenses ${etat.anneeBilan} (CSV)</button>
    </div>
    <div class="impression">
      <h2 class="titre-section">Bilan ${b.annee}</h2>
      <div class="tuiles">
        ${tuile('Chiffre d’affaires', euros(t.ca), `${t.nbVentes} vente(s)`, 'mise-en-avant')}
        ${tuile('Marge sur ventes', euros(t.marge), 'CA − achats des articles vendus − frais')}
        ${tuile('Dépenses générales', euros(t.depenses))}
        ${tuile('Bénéfice net', euros(t.beneficeNet), '', `mise-en-avant ${t.beneficeNet < 0 ? 'negatif' : ''}`)}
        ${tuile('Achats de l’année', euros(t.achats), 'stock acheté, vendu ou non')}
      </div>
      <div class="carte"><h2>Détail par mois</h2>${tableauMensuel(b.serie, true, t)}</div>
      <div class="deux-colonnes">
        <div class="carte"><h2>Dépenses par catégorie</h2>
          ${cats.length ? `<table class="tableau compact"><tbody>${cats.map(([c, v]) => `<tr><td>${esc(c)}</td><td class="num">${euros(v)}</td></tr>`).join('')}</tbody></table>` : '<p class="vide">Aucune dépense.</p>'}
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
        <button type="button" class="secondaire" id="export-depenses">Toutes les dépenses (CSV)</button>
      </div>
      <p class="note">Format compatible Excel en français (séparateur « ; », virgule décimale).</p>
    </div>
    <div class="carte">
      <h2>Sauvegarde</h2>
      <p>Tes données sont stockées <strong>uniquement dans ce navigateur, sur cet appareil</strong>. Vider les données du navigateur les efface. Exporte une sauvegarde régulièrement, et restaure-la pour passer sur un autre appareil.</p>
      <p class="note">${donnees.articles.length} article(s), ${donnees.depenses.length} dépense(s). Dernière sauvegarde : ${donnees.reglages.derniereSauvegarde ? dateFr(donnees.reglages.derniereSauvegarde) : 'jamais'}.</p>
      <div class="actions">
        <button type="button" class="principal" id="sauvegarder">Exporter une sauvegarde (JSON)</button>
        <label class="bouton secondaire">Restaurer une sauvegarde<input type="file" id="fichier-json" accept=".json,application/json" hidden></label>
        <button type="button" class="danger" id="tout-effacer">Tout effacer</button>
      </div>
    </div>`;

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
      if (confirm(`Remplacer les données actuelles par cette sauvegarde (${nouvelles.articles.length} articles, ${nouvelles.depenses.length} dépenses) ?`)) {
        donnees = nouvelles;
        sauver();
      }
    } catch (err) {
      alert(`Restauration impossible : ${err.message}`);
    }
  });
  $('#tout-effacer').addEventListener('click', () => {
    if (confirm('Effacer définitivement tous les articles et dépenses de ce navigateur ?') && confirm('Vraiment ? Pense à exporter une sauvegarde avant.')) {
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
    if (donnees.exemple && confirm("Effacer les données d'exemple avant d'importer ?")) donnees = donneesVides();
    donnees.articles.push(...articles);
    etat.import = null;
    etat.vue = 'articles';
    etat.filtreStatut = 'tous';
    sauver();
  });
  $('#annuler-import').addEventListener('click', () => { etat.import = null; rendreApercuImport.vide(); });
}
rendreApercuImport.vide = () => { $('#apercu-import').innerHTML = ''; };

// ---------- Démarrage ----------
demanderPersistance();
rendreThemes();
rendre();
let largeur = window.innerWidth;
window.addEventListener('resize', () => {
  if (Math.abs(window.innerWidth - largeur) > 40 && etat.vue === 'tableau') { largeur = window.innerWidth; rendre(); }
});
