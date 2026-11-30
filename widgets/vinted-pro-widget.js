// Vinted Pro — widget pour l'application Scriptable (iPhone).
// Lit les données synchronisées par Vinted Pro (Gist privé « vinted-pro.json »
// sur ton compte GitHub) et affiche l'essentiel : bénéfice du mois, ventes,
// articles en vente, évolution sur 6 mois, dernières ventes.
//
// Tailles : petit, moyen, grand. Paramètre du widget (facultatif) : couleur
// d'accent — rose (défaut), violet, vert, bleu, ambre.
// Lancé depuis Scriptable (pas en widget) : configuration et aperçus.

const VERSION_WIDGET = 1;
const URL_APP = 'https://aymericbenoit1-dotcom.github.io/Vinted-dashboard/';
const FICHIER = 'vinted-pro.json';
const CLE_JETON = 'vinted-pro-jeton';
const CLE_GIST = 'vinted-pro-gist';

const THEMES = {
  rose: { accent: '#ff2d78', fond: '#0f0a0c', surface: '#1b1316', doux: '#3a1a26' },
  violet: { accent: '#a855f7', fond: '#0c0c0e', surface: '#18171b', doux: '#2b2140' },
  vert: { accent: '#3ccf6e', fond: '#0a0e0b', surface: '#141a16', doux: '#183322' },
  bleu: { accent: '#3b9eff', fond: '#0a0c10', surface: '#141820', doux: '#16283f' },
  ambre: { accent: '#e8961a', fond: '#0e0c09', surface: '#1b1813', doux: '#3a2b12' },
};
const parametre = (typeof args !== 'undefined' && args.widgetParameter ? String(args.widgetParameter) : '').trim().toLowerCase();
const T = THEMES[parametre] || THEMES.rose;
const C_TEXTE = new Color('#f7eef1');
const C_TEXTE2 = new Color('#b3a3a9');
const C_TEXTE3 = new Color('#7f7076');
const C_ACCENT = new Color(T.accent);
const C_NEGATIF = new Color('#ff6b6b');

// ---------- Outils ----------
const pad = (n) => String(n).padStart(2, '0');
const isoJour = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOIS_COURT = ['jan', 'fév', 'mar', 'avr', 'mai', 'juin', 'juil', 'août', 'sep', 'oct', 'nov', 'déc'];
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

function milliers(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
/** 786 € · 1 234 € · 12,50 € (centimes seulement sous 100 €). */
function euros(v, centimes = false) {
  if (!Number.isFinite(v)) return '—';
  const signe = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (centimes || (a < 100 && Math.round(a) !== a)) {
    const [e, c] = a.toFixed(2).split('.');
    return `${signe}${milliers(e)},${c} €`;
  }
  return `${signe}${milliers(Math.round(a))} €`;
}
const n = (v) => (Number.isFinite(v) ? v : 0);
const marge = (a) => n(a.prixVente) - n(a.prixAchat) - n(a.frais);

// ---------- Données ----------
function cheminCache() {
  const fm = FileManager.local();
  return { fm, chemin: fm.joinPath(fm.documentsDirectory(), 'vinted-pro-cache.json') };
}

async function appelGitHub(jeton, url) {
  const req = new Request(url);
  req.headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${jeton}`, 'X-GitHub-Api-Version': '2022-11-28' };
  const json = await req.loadJSON();
  const code = req.response ? req.response.statusCode : 200;
  if (code === 401) throw new Error('Code GitHub refusé ou expiré');
  if (code >= 400) throw new Error(`GitHub a répondu ${code}`);
  return json;
}

async function chargerDonnees() {
  const jeton = Keychain.contains(CLE_JETON) ? Keychain.get(CLE_JETON) : null;
  if (!jeton) return { erreur: 'configurer' };
  const { fm, chemin } = cheminCache();
  try {
    let id = Keychain.contains(CLE_GIST) ? Keychain.get(CLE_GIST) : null;
    if (!id) {
      const liste = await appelGitHub(jeton, 'https://api.github.com/gists?per_page=100');
      const trouve = Array.isArray(liste) ? liste.find((g) => g.files && g.files[FICHIER]) : null;
      if (!trouve) return { erreur: 'Active la synchro dans Vinted Pro (onglet Synchro & données), puis patiente une minute.' };
      id = trouve.id;
      Keychain.set(CLE_GIST, id);
    }
    const gist = await appelGitHub(jeton, `https://api.github.com/gists/${id}`);
    const f = gist.files && gist.files[FICHIER];
    if (!f) { Keychain.remove(CLE_GIST); throw new Error('Données introuvables'); }
    let texte = f.content;
    if (f.truncated) texte = await new Request(f.raw_url).loadString();
    const donnees = JSON.parse(texte);
    fm.writeString(chemin, JSON.stringify({ le: new Date().toISOString(), donnees }));
    return { donnees, le: new Date() };
  } catch (e) {
    if (fm.fileExists(chemin)) {
      const c = JSON.parse(fm.readString(chemin));
      return { donnees: c.donnees, le: new Date(c.le), horsLigne: true };
    }
    return { erreur: e.message || 'Pas de connexion' };
  }
}

function calculer(d) {
  const articles = Array.isArray(d.articles) ? d.articles : [];
  const depenses = Array.isArray(d.depenses) ? d.depenses : [];
  const auj = new Date();
  const cleMois = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`;
  const moisDecale = (k) => new Date(auj.getFullYear(), auj.getMonth() - k, 1);
  const vendus = articles.filter((a) => a.statut === 'vendu' && a.dateVente);
  const bilanMois = (cle) => {
    const v = vendus.filter((a) => a.dateVente.startsWith(cle));
    const dep = depenses.filter((x) => (x.date || '').startsWith(cle)).reduce((s, x) => s + n(x.montant), 0);
    const ca = v.reduce((s, a) => s + n(a.prixVente), 0);
    const m = v.reduce((s, a) => s + marge(a), 0);
    return { cle, nb: v.length, ca, benefice: m - dep };
  };
  const ceMois = bilanMois(cleMois(auj));
  const moisDernier = bilanMois(cleMois(moisDecale(1)));
  const six = [5, 4, 3, 2, 1, 0].map((k) => bilanMois(cleMois(moisDecale(k))));
  const enVente = articles.filter((a) => a.statut === 'en_vente');
  const aujIso = isoJour(auj);
  return {
    ceMois,
    moisDernier,
    six,
    evolution: moisDernier.benefice > 0 ? (ceMois.benefice - moisDernier.benefice) / moisDernier.benefice : null,
    tauxMarge: ceMois.ca > 0 ? ceMois.benefice / ceMois.ca : null,
    ventesAujourdhui: vendus.filter((a) => a.dateVente === aujIso).length,
    enVente: enVente.length,
    valeurEnVente: enVente.reduce((s, a) => s + n(a.prixAffiche), 0),
    investiEnVente: enVente.reduce((s, a) => s + n(a.prixAchat), 0),
    dernieres: [...vendus].sort((a, b) => b.dateVente.localeCompare(a.dateVente)).slice(0, 4),
    nomMois: MOIS_LONG[auj.getMonth()],
    objectif: (() => {
      // L'objectif du mois fixé dans Vinted Pro (bénéfice net ou chiffre d'affaires).
      // L'objectif de ce mois-ci (un par mois) ; l'ancien format unique en secours.
      const objectifs = (d.reglages && d.reglages.objectifs) || {};
      const o = objectifs[`${auj.getFullYear()}-${pad(auj.getMonth() + 1)}`] || (d.reglages && d.reglages.objectif && (d.reglages.objectif.maj || '').slice(0, 7) === `${auj.getFullYear()}-${pad(auj.getMonth() + 1)}` ? d.reglages.objectif : null);
      if (!o || !(o.montant > 0)) return null;
      const valeur = o.type === 'ca' ? ceMois.ca : ceMois.benefice;
      return { type: o.type === 'ca' ? 'ca' : 'benefice', cible: o.montant, valeur, ratio: Math.max(0, valeur / o.montant) };
    })(),
  };
}

// ---------- Dessin ----------
function fond(w) {
  const g = new LinearGradient();
  g.colors = [new Color(T.doux), new Color(T.fond), new Color(T.fond)];
  g.locations = [0, 0.55, 1];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(1, 1);
  w.backgroundGradient = g;
}

function texte(pile, contenu, taille, poids, couleur, opts = {}) {
  const t = pile.addText(contenu);
  const polices = {
    titre: Font.heavyRoundedSystemFont(taille),
    gras: Font.boldRoundedSystemFont(taille),
    moyen: Font.semiboldSystemFont(taille),
    normal: Font.mediumSystemFont(taille),
  };
  t.font = polices[poids] || polices.normal;
  t.textColor = couleur;
  t.lineLimit = opts.lignes || 1;
  t.minimumScaleFactor = opts.min || 0.6;
  return t;
}

function entete(pile, droite) {
  const l = pile.addStack();
  l.centerAlignContent();
  const logo = l.addImage(dessinerLogo());
  logo.imageSize = new Size(16, 16);
  l.addSpacer(6);
  texte(l, 'VINTED PRO', 10, 'gras', C_TEXTE2);
  l.addSpacer();
  if (droite) texte(l, droite, 10, 'moyen', C_TEXTE3);
}

function dessinerLogo() {
  const dc = new DrawContext();
  dc.size = new Size(48, 48);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const barre = (x, h, c) => {
    const p = new Path();
    p.addRoundedRect(new Rect(x, 44 - h, 10, h), 3, 3);
    dc.addPath(p);
    dc.setFillColor(c);
    dc.fillPath();
  };
  barre(6, 16, new Color('#4a3d43'));
  barre(19, 28, new Color(T.accent, 0.55));
  barre(32, 40, C_ACCENT);
  return dc.getImage();
}

/** Jauge horizontale arrondie. */
function dessinerJauge(largeur, ratio) {
  const dc = new DrawContext();
  dc.size = new Size(largeur, 6);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const p1 = new Path();
  p1.addRoundedRect(new Rect(0, 0, largeur, 6), 3, 3);
  dc.addPath(p1);
  dc.setFillColor(new Color('#ffffff', 0.08));
  dc.fillPath();
  const r = Math.max(0, Math.min(1, ratio || 0));
  if (r > 0) {
    const p2 = new Path();
    p2.addRoundedRect(new Rect(0, 0, Math.max(6, largeur * r), 6), 3, 3);
    dc.addPath(p2);
    dc.setFillColor(C_ACCENT);
    dc.fillPath();
  }
  return dc.getImage();
}

/** Barres du bénéfice sur 6 mois, le mois en cours en couleur. */
function dessinerBarres(six, largeur, hauteur) {
  const dc = new DrawContext();
  dc.size = new Size(largeur, hauteur);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const max = Math.max(1, ...six.map((m) => m.benefice));
  const hBarres = hauteur - 14;
  const pas = largeur / six.length;
  const lb = Math.min(16, pas * 0.55);
  dc.setFont(Font.semiboldSystemFont(9));
  dc.setTextAlignedCenter();
  six.forEach((m, i) => {
    const h = Math.max(3, (Math.max(0, m.benefice) / max) * hBarres);
    const x = i * pas + (pas - lb) / 2;
    const p = new Path();
    p.addRoundedRect(new Rect(x, hBarres - h, lb, h), 4, 4);
    dc.addPath(p);
    dc.setFillColor(i === six.length - 1 ? C_ACCENT : new Color('#ffffff', 0.16));
    dc.fillPath();
    dc.setTextColor(i === six.length - 1 ? C_TEXTE : C_TEXTE3);
    dc.drawTextInRect(MOIS_COURT[Number(m.cle.slice(5, 7)) - 1], new Rect(i * pas, hBarres + 2, pas, 12));
  });
  return dc.getImage();
}

function pastille(pile, etiquette, valeur, accent) {
  const s = pile.addStack();
  s.layoutVertically();
  s.setPadding(6, 12, 6, 12);
  s.size = new Size(92, 0); // largeur égale, hauteur libre
  s.cornerRadius = 11;
  // Un contour plutôt qu'un fond : en mode « teinté » d'iOS, un fond plein
  // devient un bloc uni qui cache le texte.
  s.borderWidth = 1;
  s.borderColor = new Color('#ffffff', 0.14);
  texte(s, etiquette, 9, 'moyen', C_TEXTE3);
  s.addSpacer(1);
  texte(s, valeur, 13, 'gras', accent ? C_ACCENT : C_TEXTE);
  return s;
}

function evolutionTexte(k) {
  if (k.evolution === null) return '';
  const p = Math.round(k.evolution * 100);
  return `${p >= 0 ? '▲' : '▼'} ${Math.abs(p)} % vs ${MOIS[(new Date().getMonth() + 11) % 12]}`;
}

// ---------- Widgets ----------
function widgetPetit(k, info) {
  const w = new ListWidget();
  fond(w);
  w.setPadding(14, 14, 14, 14);
  entete(w, info);
  w.addSpacer();
  const o = k.objectif;
  const valeur = o ? o.valeur : k.ceMois.benefice;
  texte(w, o ? (o.ratio >= 1 ? 'OBJECTIF ATTEINT 🎉' : `OBJECTIF · ${k.nomMois.toUpperCase()}`) : `BÉNÉFICE · ${k.nomMois.toUpperCase()}`, 9, 'gras', o && o.ratio >= 1 ? C_ACCENT : C_TEXTE3);
  w.addSpacer(2);
  texte(w, euros(valeur), 28, 'titre', valeur < 0 ? C_NEGATIF : C_TEXTE, { min: 0.45 });
  w.addSpacer(4);
  const j = w.addImage(dessinerJauge(130, o ? o.ratio : k.tauxMarge));
  j.imageSize = new Size(130, 6);
  w.addSpacer(6);
  const l = w.addStack();
  if (o) texte(l, `${Math.round(o.ratio * 100)} % de ${euros(o.cible)}`, 11, 'moyen', o.ratio >= 1 ? C_ACCENT : C_TEXTE2);
  else texte(l, `${k.ceMois.nb} vente${k.ceMois.nb > 1 ? 's' : ''}`, 11, 'moyen', C_TEXTE2);
  l.addSpacer();
  texte(l, `${k.enVente} en vente`, 11, 'moyen', C_ACCENT);
  return w;
}

function widgetMoyen(k, info) {
  const w = new ListWidget();
  fond(w);
  w.setPadding(14, 16, 14, 16);
  entete(w, info);
  w.addSpacer(6);
  const corps = w.addStack();
  corps.bottomAlignContent();
  const g = corps.addStack();
  g.layoutVertically();
  const o = k.objectif;
  const valeur = o ? o.valeur : k.ceMois.benefice;
  const libelleType = o && o.type === 'ca' ? 'CA' : 'BÉNÉFICE';
  texte(g, `${libelleType} · ${k.nomMois.toUpperCase()}`, 9, 'gras', C_TEXTE3);
  g.addSpacer(1);
  texte(g, euros(valeur), o ? 26 : 28, 'titre', valeur < 0 ? C_NEGATIF : C_TEXTE, { min: 0.45 });
  if (o) {
    // La jauge de l'objectif du mois, puis où on en est.
    g.addSpacer(3);
    const jg = g.addImage(dessinerJauge(140, o.ratio));
    jg.imageSize = new Size(140, 6);
    g.addSpacer(3);
  }
  const sous = g.addStack();
  const evo = o ? null : evolutionTexte(k);
  if (o) {
    texte(sous, o.ratio >= 1 ? `Objectif atteint 🎉 ${Math.round(o.ratio * 100)} %` : `${Math.round(o.ratio * 100)} % de ${euros(o.cible)}`, 10, 'moyen', C_ACCENT);
    texte(sous, ' · ', 10, 'moyen', C_TEXTE3);
  } else if (evo) {
    texte(sous, evo, 10, 'moyen', k.evolution >= 0 ? C_ACCENT : C_NEGATIF);
    texte(sous, ' · ', 10, 'moyen', C_TEXTE3);
  }
  texte(sous, `${k.ceMois.nb} vente${k.ceMois.nb > 1 ? 's' : ''}`, 10, 'moyen', C_TEXTE2);
  corps.addSpacer();
  const img = corps.addImage(dessinerBarres(k.six, 128, 58));
  img.imageSize = new Size(128, 58);
  w.addSpacer();
  // Les trois pastilles occupent toute la largeur.
  const bas = w.addStack();
  pastille(bas, 'EN VENTE', String(k.enVente), true);
  bas.addSpacer();
  pastille(bas, 'VALEUR', euros(k.valeurEnVente), false);
  bas.addSpacer();
  pastille(bas, `CA ${MOIS_COURT[new Date().getMonth()].toUpperCase()}`, euros(k.ceMois.ca), false);
  return w;
}

function widgetGrand(k, info) {
  const w = widgetMoyen(k, info);
  w.addSpacer(12);
  texte(w, 'DERNIÈRES VENTES', 9, 'gras', C_TEXTE3);
  w.addSpacer(6);
  if (!k.dernieres.length) texte(w, 'Pas encore de vente.', 12, 'normal', C_TEXTE2);
  for (const a of k.dernieres) {
    const l = w.addStack();
    l.centerAlignContent();
    const t = l.addStack();
    t.layoutVertically();
    texte(t, a.titre || 'Article', 13, 'moyen', C_TEXTE);
    const [, mo, jo] = a.dateVente.split('-');
    texte(t, `${Number(jo)} ${MOIS[Number(mo) - 1]}${a.marque ? ` · ${a.marque}` : ''}`, 10, 'normal', C_TEXTE3);
    l.addSpacer();
    const p = l.addStack();
    p.layoutVertically();
    const prix = texte(p, euros(n(a.prixVente)), 13, 'gras', C_TEXTE);
    prix.rightAlignText();
    const m = marge(a);
    const mt = texte(p, `${m >= 0 ? '+' : ''}${euros(m)}`, 10, 'moyen', m >= 0 ? C_ACCENT : C_NEGATIF);
    mt.rightAlignText();
    w.addSpacer(6);
  }
  w.addSpacer();
  return w;
}

function widgetMessage(titre, detail) {
  const w = new ListWidget();
  fond(w);
  w.setPadding(14, 14, 14, 14);
  entete(w, '');
  w.addSpacer();
  texte(w, titre, 15, 'gras', C_TEXTE, { lignes: 2 });
  w.addSpacer(4);
  texte(w, detail, 11, 'normal', C_TEXTE2, { lignes: 3 });
  w.addSpacer();
  return w;
}

async function construire(taille) {
  const r = await chargerDonnees();
  let w;
  if (r.erreur === 'configurer') w = widgetMessage('À configurer', 'Ouvre ce script dans Scriptable et colle ton code GitHub.');
  else if (r.erreur) w = widgetMessage('Indisponible', r.erreur);
  else {
    const k = calculer(r.donnees);
    const h = `${pad(r.le.getHours())}:${pad(r.le.getMinutes())}`;
    const info = r.horsLigne ? `hors ligne · ${h}` : h;
    try {
      w = taille === 'small' ? widgetPetit(k, info) : taille === 'large' ? widgetGrand(k, info) : widgetMoyen(k, info);
    } catch (e) {
      // On affiche l'erreur exacte plutôt qu'un widget vide, pour pouvoir la corriger.
      w = widgetMessage(`Erreur (${taille})`, `${e.message || e}${e.line ? ` · ligne ${e.line}` : ''}`);
    }
  }
  w.url = URL_APP;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  return w;
}

// ---------- Configuration (script lancé dans l'application) ----------
async function demanderJeton() {
  const a = new Alert();
  a.title = 'Code GitHub de Vinted Pro';
  a.message = 'Colle le même code (ghp_…) que dans l’onglet « Synchro & données » de Vinted Pro. Il reste dans le trousseau de ton iPhone.';
  a.addSecureTextField('ghp_…', '');
  a.addAction('Enregistrer');
  a.addCancelAction('Annuler');
  if ((await a.presentAlert()) === -1) return false;
  const jeton = a.textFieldValue(0).trim();
  if (!jeton) return false;
  Keychain.set(CLE_JETON, jeton);
  if (Keychain.contains(CLE_GIST)) Keychain.remove(CLE_GIST);
  return true;
}

/** Télécharge la dernière version du widget et remplace ce script. */
async function mettreAJour() {
  const a = new Alert();
  try {
    const code = await new Request(`${URL_APP}widgets/vinted-pro-widget.js?v=${Date.now()}`).loadString();
    if (!code.includes('Vinted Pro — widget')) throw new Error('fichier inattendu');
    const fm = module.filename.includes('/Mobile Documents/') ? FileManager.iCloud() : FileManager.local();
    fm.writeString(module.filename, code);
    a.title = 'Widget mis à jour';
    a.message = 'La nouvelle version sera utilisée au prochain rafraîchissement du widget.';
  } catch (e) {
    a.title = 'Mise à jour impossible';
    a.message = `Vérifie ta connexion. (${e.message})`;
  }
  a.addAction('OK');
  await a.present();
}

async function menu() {
  if (!Keychain.contains(CLE_JETON)) {
    if (!(await demanderJeton())) return;
  }
  const a = new Alert();
  a.title = 'Vinted Pro';
  a.message = 'Aperçu du widget, ou réglages.';
  a.addAction('Aperçu petit');
  a.addAction('Aperçu moyen');
  a.addAction('Aperçu grand');
  a.addAction('Changer le code GitHub');
  a.addAction('Mettre à jour le widget');
  a.addCancelAction('Fermer');
  const choix = await a.presentSheet();
  try {
    if (choix === 0) await (await construire('small')).presentSmall();
    if (choix === 1) await (await construire('medium')).presentMedium();
    if (choix === 2) await (await construire('large')).presentLarge();
  } catch (e) {
    const err = new Alert();
    err.title = 'Erreur du widget';
    err.message = `${e.message || e}${e.line ? ` (ligne ${e.line})` : ''}`;
    err.addAction('OK');
    await err.present();
  }
  if (choix === 3) { await demanderJeton(); await menu(); }
  if (choix === 4) await mettreAJour();
}

if (config.runsInWidget) {
  Script.setWidget(await construire(config.widgetFamily));
} else {
  await menu();
}
Script.complete();
