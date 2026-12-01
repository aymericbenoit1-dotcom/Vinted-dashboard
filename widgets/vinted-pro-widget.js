// Resold — widget pour l'application Scriptable (iPhone).
// (Anciennement « Vinted Pro — widget » : ce marqueur reste, il sert aux mises à jour.)
// Lit les données synchronisées par Resold (Gist privé « vinted-pro.json »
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
const part = (a) => (a.origine === 'perso' && Number.isFinite(a.partGardee) ? Math.max(0, Math.min(100, a.partGardee)) / 100 : 1);
const marge = (a) => n(a.prixVente) * part(a) - n(a.prixAchat) - n(a.frais);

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
      if (!trouve) return { erreur: 'Active la synchro dans Resold (onglet Synchro & données), puis patiente une minute.' };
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
    // Si les notifications de l'application sont activées (au nom de Resold),
    // le widget n'envoie plus les siennes : pas de doublon.
    const pushActif = !!(donnees.reglages && donnees.reglages.notifsApp && donnees.reglages.notifsApp.actif);
    return { donnees, le: new Date(), pushActif };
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
      // L'objectif du mois fixé dans Resold (bénéfice net ou chiffre d'affaires).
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
  texte(l, 'RESOLD', 10, 'gras', C_TEXTE2);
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
  const j = w.addImage(dessinerJauge(130, o ? o.ratio : 0));
  j.imageSize = new Size(130, 6);
  w.addSpacer(6);
  const l = w.addStack();
  if (o) texte(l, `${Math.round(o.ratio * 100)} % de ${euros(o.cible)}`, 11, 'moyen', o.ratio >= 1 ? C_ACCENT : C_TEXTE2);
  else texte(l, 'Pas d’objectif', 11, 'moyen', C_TEXTE3);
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
  texte(g, euros(valeur), 26, 'titre', valeur < 0 ? C_NEGATIF : C_TEXTE, { min: 0.45 });
  // La jauge de l'objectif du mois, toujours là (vide sans objectif).
  g.addSpacer(3);
  const jg = g.addImage(dessinerJauge(140, o ? o.ratio : 0));
  jg.imageSize = new Size(140, 6);
  g.addSpacer(3);
  const sous = g.addStack();
  if (o) {
    texte(sous, o.ratio >= 1 ? `Objectif atteint 🎉 ${Math.round(o.ratio * 100)} %` : `${Math.round(o.ratio * 100)} % de ${euros(o.cible)}`, 10, 'moyen', C_ACCENT);
    texte(sous, ' · ', 10, 'moyen', C_TEXTE3);
  } else {
    texte(sous, 'Pas d’objectif ce mois', 10, 'moyen', C_TEXTE3);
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

// ---------- Notifications ----------
// Chaque rafraîchissement du widget (iOS le fait seul, environ toutes les
// 15 à 30 minutes) relit les données et prévient de ce qui vient de se passer.
// Une notification n'est envoyée qu'une fois (mémoire dans un fichier local).
// Format : « smiley : titre », puis le texte en dessous.

const FICHIER_NOTIFS = 'vinted-pro-notifs.json';
const TYPES_NOTIFS = {
  objectif: 'Objectif du mois',
  annonces: 'Annonces qui dorment (30 et 60 jours)',
  bilans: 'Bilans de la semaine et du mois',
  records: 'Records battus',
  activite: 'Rappel après 7 jours sans activité',
};

function memoireNotifs() {
  const fm = FileManager.local();
  const chemin = fm.joinPath(fm.documentsDirectory(), FICHIER_NOTIFS);
  let m = null;
  if (fm.fileExists(chemin)) {
    try { m = JSON.parse(fm.readString(chemin)); } catch (e) { m = null; }
  }
  return {
    m: m || { envoyes: {}, coupes: {}, initialise: false },
    sauver(x) { fm.writeString(chemin, JSON.stringify(x)); },
  };
}

const joursEntre = (a, b) => Math.round((Date.UTC(...b.split('-').map((v, i) => (i === 1 ? v - 1 : +v))) - Date.UTC(...a.split('-').map((v, i) => (i === 1 ? v - 1 : +v)))) / 86400000);
const lundiDe = (iso) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return isoJour(d);
};
const decaler = (iso, j) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + j);
  return isoJour(d);
};
const listeTitres = (arts) => {
  const t = arts.slice(0, 3).map((a) => `« ${a.titre || 'Article'} »`);
  return arts.length > 3 ? `${t.join(', ')} et ${arts.length - 3} autre${arts.length - 3 > 1 ? 's' : ''}` : t.join(t.length === 2 ? ' et ' : ', ');
};

/** Ce qui mérite une notification, d'après les données. Chaque événement a une clé unique. */
function evenements(d, maintenant = new Date()) {
  const articles = Array.isArray(d.articles) ? d.articles : [];
  const depenses = Array.isArray(d.depenses) ? d.depenses : [];
  const auj = isoJour(maintenant);
  const mois = auj.slice(0, 7);
  const nomMois = (cle) => MOIS_LONG[Number(cle.slice(5, 7)) - 1];
  const vendus = articles.filter((a) => a.statut === 'vendu' && a.dateVente);
  const bilan = (debut, fin) => {
    const v = vendus.filter((a) => a.dateVente >= debut && a.dateVente <= fin);
    const dep = depenses.filter((x) => x.date >= debut && x.date <= fin).reduce((s, x) => s + n(x.montant), 0);
    return { nb: v.length, ca: v.reduce((s, a) => s + n(a.prixVente), 0), benefice: v.reduce((s, a) => s + marge(a), 0) - dep };
  };
  const finMois = (cle) => { const [a, m] = cle.split('-').map(Number); return `${cle}-${pad(new Date(a, m, 0).getDate())}`; };
  const ev = [];

  // Objectif du mois.
  const objectifs = (d.reglages && d.reglages.objectifs) || {};
  const o = objectifs[mois] && objectifs[mois].montant > 0 ? objectifs[mois] : null;
  if (o) {
    const b = bilan(`${mois}-01`, auj);
    const valeur = o.type === 'ca' ? b.ca : b.benefice;
    const ratio = valeur / o.montant;
    const quoi = o.type === 'ca' ? 'de chiffre d’affaires' : 'de bénéfice';
    const restants = joursEntre(auj, finMois(mois));
    if (ratio >= 1) {
      ev.push({ type: 'objectif', cle: `objectif-atteint-${mois}`, titre: `🎯 : Objectif de ${nomMois(mois)} atteint`, corps: `${euros(valeur)} ${quoi} sur ${euros(o.montant)} visés. Bravo !` });
    } else if (ratio >= 0.8) {
      ev.push({ type: 'objectif', cle: `objectif-80-${mois}`, titre: '🔥 : Objectif presque atteint', corps: `Plus que ${euros(o.montant - valeur)} pour boucler ${nomMois(mois)} (${Math.round(ratio * 100)}\u00a0%).` });
    } else if (maintenant.getDate() >= 20 && ratio < 0.5) {
      ev.push({ type: 'objectif', cle: `objectif-retard-${mois}`, titre: '⏳ : Objectif en retard', corps: `${Math.round(ratio * 100)}\u00a0% de ton objectif, et il reste ${restants} jour${restants > 1 ? 's' : ''}. Une relance d’annonces peut aider.` });
    }
  }

  // Annonces qui dorment : à surveiller dès 30 jours, à relancer dès 60.
  const enVente = articles.filter((a) => a.statut === 'en_vente' && (a.dateMiseEnLigne || a.dateAchat));
  const age = (a) => joursEntre(a.dateMiseEnLigne || a.dateAchat, auj);
  const relancer = enVente.filter((a) => age(a) >= 60);
  const surveiller = enVente.filter((a) => age(a) >= 30 && age(a) < 60);
  // Regroupées : une seule notification pour toutes les annonces qui passent le cap en même temps.
  if (relancer.length) {
    ev.push({ type: 'annonces', groupe: relancer.map((a) => ({ cle: `relancer-${a.id}`, a })), message: (l) => ({
      titre: l.length > 1 ? `🔴 : ${l.length} annonces à relancer` : '🔴 : Annonce à relancer',
      corps: `${listeTitres(l)} ${l.length > 1 ? 'sont' : 'est'} en ligne depuis 60 jours. Baisse le prix ou republie.`,
    }) });
  }
  if (surveiller.length) {
    ev.push({ type: 'annonces', groupe: surveiller.map((a) => ({ cle: `surveiller-${a.id}`, a })), message: (l) => ({
      titre: l.length > 1 ? `🟡 : ${l.length} annonces à surveiller` : '🟡 : Annonce à surveiller',
      corps: `${listeTitres(l)} ${l.length > 1 ? 'sont' : 'est'} en ligne depuis 30 jours.`,
    }) });
  }

  // Bilan de la semaine passée, le lundi.
  if (maintenant.getDay() === 1) {
    const debut = decaler(lundiDe(auj), -7);
    const b = bilan(debut, decaler(debut, 6));
    if (b.nb > 0) ev.push({ type: 'bilans', cle: `semaine-${debut}`, titre: '📅 : Ta semaine', corps: `${b.nb} vente${b.nb > 1 ? 's' : ''} et ${euros(b.benefice)} de bénéfice la semaine dernière.` });
  }
  // Bilan du mois passé, dans les trois premiers jours.
  if (maintenant.getDate() <= 3) {
    const prec = isoJour(new Date(maintenant.getFullYear(), maintenant.getMonth() - 1, 1)).slice(0, 7);
    const b = bilan(`${prec}-01`, finMois(prec));
    const op = objectifs[prec] && objectifs[prec].montant > 0 ? objectifs[prec] : null;
    let suite = '';
    if (op) {
      const v = op.type === 'ca' ? b.ca : b.benefice;
      suite = v >= op.montant ? ' Objectif atteint.' : ` Objectif manqué de ${euros(op.montant - v)}.`;
    }
    if (b.nb > 0 || op) ev.push({ type: 'bilans', cle: `mois-${prec}`, titre: `📊 : Bilan de ${nomMois(prec)}`, corps: `${b.nb} vente${b.nb > 1 ? 's' : ''}, ${euros(b.benefice)} de bénéfice.${suite}${objectifs[mois] ? '' : ' Pense à fixer ton objectif du mois.'}` });
  }

  // Record : meilleur mois de bénéfice (à partir du deuxième mois d'activité).
  const parMois = {};
  for (const a of vendus) parMois[a.dateVente.slice(0, 7)] = (parMois[a.dateVente.slice(0, 7)] || 0) + marge(a);
  const anciens = Object.entries(parMois).filter(([m]) => m < mois).map(([, v]) => v);
  if (anciens.length && parMois[mois] > Math.max(...anciens)) {
    ev.push({ type: 'records', cle: `record-mois-${mois}`, titre: '🏆 : Record battu', corps: `${nomMois(mois).charAt(0).toUpperCase() + nomMois(mois).slice(1)} est déjà ton meilleur mois : ${euros(parMois[mois])} de bénéfice.` });
  }

  // Rien de nouveau depuis 7 jours (ni achat, ni mise en ligne, ni vente).
  const dates = articles.flatMap((a) => [a.dateAchat, a.dateMiseEnLigne, a.dateVente]).filter(Boolean).sort();
  if (dates.length && joursEntre(dates[dates.length - 1], auj) >= 7) {
    ev.push({ type: 'activite', cle: `activite-${lundiDe(auj)}`, titre: '😴 : Une semaine au calme', corps: `Rien de nouveau depuis le ${Number(dates[dates.length - 1].slice(8))} ${MOIS[Number(dates[dates.length - 1].slice(5, 7)) - 1]}. Une nouvelle annonce ?` });
  }
  return ev;
}

async function envoyer(titre, corps, quand) {
  const notif = new Notification();
  notif.title = titre;
  notif.body = corps;
  notif.threadIdentifier = 'vinted-pro';
  notif.openURL = URL_APP;
  if (quand) notif.setTriggerDate(quand);
  await notif.schedule();
}

/** Envoie les notifications nouvelles. La première fois, mémorise sans rien envoyer. */
async function notifier(d) {
  const { m, sauver } = memoireNotifs();
  const maintenant = new Date();
  const ev = evenements(d, maintenant);
  const quand = null; // envoyée tout de suite, à toute heure
  for (const e of ev) {
    // Pour un groupe, on ne parle que des articles qui viennent de passer le cap.
    const nouveaux = e.groupe ? e.groupe.filter((x) => !m.envoyes[x.cle]) : (m.envoyes[e.cle] ? [] : [{ cle: e.cle }]);
    if (!nouveaux.length) continue;
    for (const x of nouveaux) m.envoyes[x.cle] = isoJour(maintenant);
    if (!m.initialise || m.coupes[e.type]) continue;
    const { titre, corps } = e.groupe ? e.message(nouveaux.map((x) => x.a)) : e;
    await envoyer(titre, corps, quand);
  }
  // On oublie ce qui date de plus de 120 jours.
  const limite = isoJour(new Date(Date.now() - 120 * 86400000));
  for (const [c, jour] of Object.entries(m.envoyes)) if (jour < limite && !c.startsWith('relancer-') && !c.startsWith('surveiller-')) delete m.envoyes[c];
  m.initialise = true;
  sauver(m);
}

async function reglerNotifications() {
  const { m, sauver } = memoireNotifs();
  const types = Object.keys(TYPES_NOTIFS);
  const a = new Alert();
  a.title = 'Notifications';
  a.message = 'Touche un type pour l’activer ou le couper.';
  for (const t of types) a.addAction(`${m.coupes[t] ? '○' : '●'} ${TYPES_NOTIFS[t]}`);
  a.addAction('Envoyer une notification de test');
  a.addCancelAction('Fermer');
  const choix = await a.presentSheet();
  if (choix === -1) return;
  if (choix === types.length) {
    await envoyer('✅ : Notifications activées', 'Tu seras prévenu ici des moments importants de ton business.', null);
    return;
  }
  m.coupes[types[choix]] = !m.coupes[types[choix]];
  sauver(m);
  await reglerNotifications();
}

async function construire(taille) {
  const r = await chargerDonnees();
  let w;
  if (r.erreur === 'configurer') w = widgetMessage('À configurer', 'Ouvre ce script dans Scriptable et colle ton code GitHub.');
  else if (r.erreur) w = widgetMessage('Indisponible', r.erreur);
  else {
    const k = calculer(r.donnees);
    // Les notifications ne partent qu'avec des données fraîches.
    if (!r.horsLigne && !r.pushActif) {
      try { await notifier(r.donnees); } catch (e) { /* une notification ratée ne casse pas le widget */ }
    }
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
  a.title = 'Code GitHub de Resold';
  a.message = 'Colle le même code (ghp_…) que dans l’onglet « Synchro & données » de Resold. Il reste dans le trousseau de ton iPhone.';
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
    if (!code.includes('Vinted Pro — widget') && !code.includes('Resold — widget')) throw new Error('fichier inattendu');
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
  a.title = 'Resold';
  a.message = 'Aperçu du widget, ou réglages.';
  a.addAction('Aperçu petit');
  a.addAction('Aperçu moyen');
  a.addAction('Aperçu grand');
  a.addAction('Changer le code GitHub');
  a.addAction('Mettre à jour le widget');
  a.addAction('Notifications');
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
  if (choix === 5) await reglerNotifications();
}

if (config.runsInWidget) {
  Script.setWidget(await construire(config.widgetFamily));
} else {
  await menu();
}
Script.complete();
