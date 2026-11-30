// Shadow — widget pour l'application Scriptable (iPhone).
// Lit le petit résumé que Shadow dépose dans un Gist privé (« shadow-widget.json »,
// activé dans Shadow › Profil › Moi › Widget) et affiche : ce qui est prévu
// aujourd'hui, ta semaine jour par jour, ton rang, ta dernière séance, la
// tendance de ton poids. Tailles : petit, moyen, grand.

const FICHIER = 'shadow-widget.json';
const CLE_JETON = 'shadow-jeton';
const CLE_JETON_VINTED = 'vinted-pro-jeton'; // même code GitHub possible
const CLE_GIST = 'shadow-gist';
const URL_SCRIPT = 'https://aymericbenoit1-dotcom.github.io/Vinted-dashboard/widgets/shadow-widget.js';

const C = {
  fond: '#0a0c16', fond2: '#161a33', carte: '#141833', texte: '#eef0ff', texte2: '#a5abd0', texte3: '#6e7499',
  indigo: '#6366f1', violet: '#8b5cf6', magenta: '#c026d3', valide: '#3ddc97', alerte: '#ff6b6b',
};
const RAYONS = { boxe: '#ff6b4a', mma: '#f5a524', musculation: '#4f8cff', cardio: '#22c995' };
const ACTIVITE = {
  combat: { couleur: RAYONS.boxe, court: 'Combat', symbole: 'figure.boxing' },
  musculation: { couleur: RAYONS.musculation, court: 'Muscu', symbole: 'dumbbell.fill' },
  cardio: { couleur: RAYONS.cardio, court: 'Cardio', symbole: 'figure.run' },
  repos: { couleur: '#6e7499', court: 'Repos', symbole: 'moon.zzz.fill' },
};
const LETTRES = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const col = (h, a) => new Color(h, a === undefined ? 1 : a);
const pad = (n) => String(n).padStart(2, '0');

// ---------- Données ----------
function jeton() {
  if (Keychain.contains(CLE_JETON)) return Keychain.get(CLE_JETON);
  if (Keychain.contains(CLE_JETON_VINTED)) return Keychain.get(CLE_JETON_VINTED);
  return null;
}

async function appel(code, url) {
  const req = new Request(url);
  req.headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${code}`, 'X-GitHub-Api-Version': '2022-11-28' };
  const json = await req.loadJSON();
  const statut = req.response ? req.response.statusCode : 200;
  if (statut === 401) throw new Error('Code GitHub refusé ou expiré');
  if (statut >= 400) throw new Error(`GitHub a répondu ${statut}`);
  return json;
}

async function charger() {
  const code = jeton();
  if (!code) return { erreur: 'configurer' };
  const fm = FileManager.local();
  const cache = fm.joinPath(fm.documentsDirectory(), 'shadow-widget-cache.json');
  try {
    let id = Keychain.contains(CLE_GIST) ? Keychain.get(CLE_GIST) : null;
    if (!id) {
      const liste = await appel(code, 'https://api.github.com/gists?per_page=100');
      const trouve = Array.isArray(liste) ? liste.find((g) => g.files && g.files[FICHIER]) : null;
      if (!trouve) return { erreur: 'Active le widget dans Shadow : Profil › Moi › Widget.' };
      id = trouve.id;
      Keychain.set(CLE_GIST, id);
    }
    const gist = await appel(code, `https://api.github.com/gists/${id}`);
    const f = gist.files && gist.files[FICHIER];
    if (!f) { Keychain.remove(CLE_GIST); throw new Error('Résumé introuvable (widget arrêté dans Shadow ?)'); }
    const r = JSON.parse(f.truncated ? await new Request(f.raw_url).loadString() : f.content);
    fm.writeString(cache, JSON.stringify({ le: new Date().toISOString(), r }));
    return { r, le: new Date() };
  } catch (e) {
    if (fm.fileExists(cache)) {
      const c = JSON.parse(fm.readString(cache));
      return { r: c.r, le: new Date(c.le), horsLigne: true };
    }
    return { erreur: e.message || 'Pas de connexion' };
  }
}

// ---------- Dessin ----------
function fond(w) {
  const g = new LinearGradient();
  g.colors = [col(C.fond2), col(C.fond), col('#1a0f2e')];
  g.locations = [0, 0.6, 1];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(1, 1);
  w.backgroundGradient = g;
}

function texte(pile, contenu, taille, poids, couleur, opts = {}) {
  const t = pile.addText(contenu);
  t.font = { titre: Font.heavyRoundedSystemFont(taille), gras: Font.boldRoundedSystemFont(taille), moyen: Font.semiboldSystemFont(taille) }[poids] || Font.mediumSystemFont(taille);
  t.textColor = couleur;
  t.lineLimit = opts.lignes || 1;
  t.minimumScaleFactor = opts.min || 0.6;
  return t;
}

function symbole(pile, nom, taille, couleur) {
  const s = SFSymbol.named(nom) || SFSymbol.named('circle.fill');
  s.applyFont(Font.boldSystemFont(taille));
  const img = pile.addImage(s.image);
  img.imageSize = new Size(taille, taille);
  img.tintColor = couleur;
  return img;
}

// Le logo : un octogone au trait dégradé et un « S ».
function logo() {
  const dc = new DrawContext();
  dc.size = new Size(40, 40);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const p = new Path();
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    pts.push(new Point(20 + 17 * Math.cos(a), 20 + 17 * Math.sin(a)));
  }
  p.addLines(pts);
  p.closeSubpath();
  dc.addPath(p);
  dc.setStrokeColor(col(C.violet));
  dc.setLineWidth(3);
  dc.strokePath();
  dc.setFont(Font.heavyRoundedSystemFont(20));
  dc.setTextColor(col(C.texte));
  dc.setTextAlignedCenter();
  dc.drawTextInRect('S', new Rect(0, 7, 40, 26));
  return dc.getImage();
}

function entete(pile, droite) {
  const l = pile.addStack();
  l.centerAlignContent();
  const i = l.addImage(logo());
  i.imageSize = new Size(16, 16);
  l.addSpacer(5);
  texte(l, 'SHADOW', 10, 'gras', col(C.texte2));
  l.addSpacer();
  if (droite) texte(l, droite, 10, 'moyen', col(C.texte3));
}

// Barre de progression au dégradé de la marque.
function barre(largeur, ratio, hauteur = 6) {
  const dc = new DrawContext();
  dc.size = new Size(largeur, hauteur);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const fondP = new Path();
  fondP.addRoundedRect(new Rect(0, 0, largeur, hauteur), hauteur / 2, hauteur / 2);
  dc.addPath(fondP);
  dc.setFillColor(col('#ffffff', 0.1));
  dc.fillPath();
  const r = Math.max(0, Math.min(1, ratio || 0));
  const n = Math.max(1, Math.round(largeur * r));
  // Dégradé dessiné par tranches (DrawContext n'a pas de dégradé).
  const de = [0x63, 0x66, 0xf1];
  const a = [0xc0, 0x26, 0xd3];
  for (let x = 0; x < n; x += 2) {
    const t = n > 1 ? x / (largeur - 1) : 0;
    const c = de.map((v, k) => Math.round(v + (a[k] - v) * t));
    const tranche = new Path();
    tranche.addRect(new Rect(x, 0, Math.min(2, n - x), hauteur));
    dc.addPath(tranche);
    dc.setFillColor(new Color(`#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`));
    dc.fillPath();
  }
  return dc.getImage();
}

/** La semaine : une pastille par jour (pleine si une séance est faite, au trait si prévue). */
function semaine(jours, largeur, tailleRond) {
  const dc = new DrawContext();
  const h = tailleRond + 14;
  dc.size = new Size(largeur, h);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const pas = largeur / 7;
  dc.setFont(Font.semiboldSystemFont(9));
  dc.setTextAlignedCenter();
  jours.forEach((j, i) => {
    const cx = i * pas + pas / 2;
    const rect = new Rect(cx - tailleRond / 2, 0, tailleRond, tailleRond);
    const prevu = ACTIVITE[j.prevu] || ACTIVITE.repos;
    const fait = j.rayons && j.rayons.length;
    const e = new Path();
    e.addEllipse(rect);
    dc.addPath(e);
    if (fait) {
      dc.setFillColor(col(RAYONS[j.rayons[0]] || C.violet));
      dc.fillPath();
    } else if (j.prevu !== 'repos') {
      dc.setStrokeColor(col(prevu.couleur, j.avenir || j.aujourdhui ? 0.9 : 0.35));
      dc.setLineWidth(2);
      dc.strokePath();
    } else {
      dc.setFillColor(col('#ffffff', 0.07));
      dc.fillPath();
    }
    if (j.aujourdhui) {
      const halo = new Path();
      halo.addEllipse(new Rect(rect.x - 3, rect.y - 3, rect.width + 6, rect.height + 6));
      dc.addPath(halo);
      dc.setStrokeColor(col(C.texte, 0.85));
      dc.setLineWidth(1.5);
      dc.strokePath();
    }
    dc.setTextColor(j.aujourdhui ? col(C.texte) : col(C.texte3));
    dc.drawTextInRect(LETTRES[i], new Rect(i * pas, tailleRond + 3, pas, 11));
  });
  return dc.getImage();
}

function blocAujourdhui(pile, r, tailleTitre) {
  const a = ACTIVITE[r.aujourdhui.prevu] || ACTIVITE.repos;
  texte(pile, "AUJOURD'HUI", 9, 'gras', col(C.texte3));
  pile.addSpacer(3);
  const l = pile.addStack();
  l.centerAlignContent();
  symbole(l, r.aujourdhui.fait ? 'checkmark.circle.fill' : a.symbole, tailleTitre * 0.8, r.aujourdhui.fait ? col(C.valide) : col(a.couleur));
  l.addSpacer(6);
  texte(l, a.court, tailleTitre, 'titre', col(C.texte), { min: 0.5 });
  pile.addSpacer(2);
  const sous = r.aujourdhui.fait ? 'Fait. Bien joué.' : r.aujourdhui.prevu === 'repos' ? 'Récupère.' : 'Pas encore fait';
  texte(pile, sous, 11, 'moyen', r.aujourdhui.fait ? col(C.valide) : col(C.texte2));
}

function decompte(pile, r) {
  const d = r.premierJour;
  const [, m, j] = d.date.split('-');
  texte(pile, 'PREMIER JOUR', 9, 'gras', col(C.texte3));
  pile.addSpacer(2);
  texte(pile, d.dans > 0 ? `J-${d.dans}` : "C'est aujourd'hui", 30, 'titre', col(C.texte), { min: 0.5 });
  texte(pile, `lundi ${Number(j)} ${MOIS[Number(m) - 1]}`, 11, 'moyen', col(C.texte2));
}

// ---------- Widgets ----------
function petit(r, info) {
  const w = new ListWidget();
  fond(w);
  w.setPadding(13, 13, 13, 13);
  entete(w, info);
  w.addSpacer();
  if (r.premierJour) decompte(w, r);
  else blocAujourdhui(w, r, 22);
  w.addSpacer();
  const img = w.addImage(semaine(r.semaine.jours, 136, 12));
  img.imageSize = new Size(136, 26);
  w.addSpacer(4);
  const l = w.addStack();
  texte(l, `${r.semaine.faites}/${r.semaine.objectif} cette semaine`, 10, 'moyen', col(C.texte2));
  return w;
}

function moyen(r, info) {
  const w = new ListWidget();
  fond(w);
  w.setPadding(13, 15, 13, 15);
  entete(w, info);
  w.addSpacer(8);
  const corps = w.addStack();
  const g = corps.addStack();
  g.layoutVertically();
  if (r.premierJour) decompte(g, r);
  else blocAujourdhui(g, r, 24);
  corps.addSpacer();
  const d = corps.addStack();
  d.layoutVertically();
  texte(d, 'TA SEMAINE', 9, 'gras', col(C.texte3));
  d.addSpacer(4);
  const img = d.addImage(semaine(r.semaine.jours, 150, 15));
  img.imageSize = new Size(150, 29);
  d.addSpacer(3);
  const ligne = d.addStack();
  texte(ligne, `${r.semaine.faites}/${r.semaine.objectif}`, 13, 'gras', col(C.texte));
  texte(ligne, ' séances', 11, 'moyen', col(C.texte2));
  if (r.serie > 0) {
    ligne.addSpacer();
    texte(ligne, `🔥 ${r.serie} sem.`, 11, 'moyen', col(C.texte2));
  }
  w.addSpacer();
  const bas = w.addStack();
  bas.centerAlignContent();
  if (r.rang) {
    const rg = bas.addStack();
    rg.layoutVertically();
    const t = rg.addStack();
    t.centerAlignContent();
    symbole(t, 'shield.lefthalf.filled', 12, col(r.rang.couleurs ? r.rang.couleurs[0] : C.violet));
    t.addSpacer(4);
    texte(t, r.rang.nom, 12, 'gras', col(C.texte));
    rg.addSpacer(4);
    const b = rg.addImage(barre(150, r.rang.avancee));
    b.imageSize = new Size(150, 5);
  }
  bas.addSpacer();
  if (r.poids) {
    const p = bas.addStack();
    p.layoutVertically();
    const v = texte(p, `${String(r.poids.tendance).replace('.', ',')} kg`, 14, 'gras', col(C.texte));
    v.rightAlignText();
    const s = texte(p, 'tendance', 9, 'moyen', col(C.texte3));
    s.rightAlignText();
  }
  return w;
}

function grand(r, info) {
  const w = moyen(r, info);
  w.addSpacer(14);
  texte(w, 'DERNIÈRE SÉANCE', 9, 'gras', col(C.texte3));
  w.addSpacer(5);
  if (!r.derniere) {
    texte(w, 'Pas encore de séance.', 12, 'moyen', col(C.texte2));
  } else {
    const l = w.addStack();
    l.setPadding(10, 12, 10, 12);
    l.cornerRadius = 14;
    // Contour plutôt que fond plein : lisible aussi en mode « teinté » d'iOS.
    l.borderWidth = 1;
    l.borderColor = col('#ffffff', 0.14);
    l.centerAlignContent();
    const couleur = RAYONS[r.derniere.rayon] || C.violet;
    symbole(l, 'flame.fill', 16, col(couleur));
    l.addSpacer(8);
    const t = l.addStack();
    t.layoutVertically();
    texte(t, r.derniere.nom || 'Séance', 13, 'gras', col(C.texte));
    const quand = r.derniere.ilYa === 0 ? "aujourd'hui" : r.derniere.ilYa === 1 ? 'hier' : `il y a ${r.derniere.ilYa} jours`;
    texte(t, `${quand}${r.derniere.dureeMinutes ? ` · ${r.derniere.dureeMinutes} min` : ''}`, 10, 'moyen', col(C.texte3));
    l.addSpacer();
  }
  if (r.rang && r.rang.suivant) {
    w.addSpacer(10);
    texte(w, `Prochain rang : ${r.rang.suivant} · encore ${r.rang.manque} points de cote`, 10, 'moyen', col(C.texte3));
  }
  w.addSpacer();
  return w;
}

function message(titre, detail) {
  const w = new ListWidget();
  fond(w);
  w.setPadding(13, 13, 13, 13);
  entete(w, '');
  w.addSpacer();
  texte(w, titre, 15, 'gras', col(C.texte), { lignes: 2 });
  w.addSpacer(4);
  texte(w, detail, 11, 'moyen', col(C.texte2), { lignes: 3 });
  w.addSpacer();
  return w;
}

async function construire(taille) {
  const d = await charger();
  let w;
  if (d.erreur === 'configurer') w = message('À configurer', 'Ouvre ce script dans Scriptable et colle ton code GitHub.');
  else if (d.erreur) w = message('Indisponible', d.erreur);
  else {
    const h = `${pad(d.le.getHours())}:${pad(d.le.getMinutes())}`;
    const info = d.horsLigne ? `hors ligne · ${h}` : h;
    try {
      w = taille === 'small' ? petit(d.r, info) : taille === 'large' ? grand(d.r, info) : moyen(d.r, info);
    } catch (e) {
      w = message(`Erreur (${taille})`, `${e.message || e}${e.line ? ` · ligne ${e.line}` : ''}`);
    }
  }
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  return w;
}

// ---------- Réglages (script lancé dans Scriptable) ----------
async function demanderJeton() {
  const a = new Alert();
  a.title = 'Code GitHub de Shadow';
  a.message = 'Le même code (ghp_…) que celui collé dans Shadow › Profil › Moi › Widget. Il reste dans le trousseau de ton iPhone.';
  a.addSecureTextField('ghp_…', '');
  a.addAction('Enregistrer');
  a.addCancelAction('Annuler');
  if ((await a.presentAlert()) === -1) return false;
  const code = a.textFieldValue(0).trim();
  if (!code) return false;
  Keychain.set(CLE_JETON, code);
  if (Keychain.contains(CLE_GIST)) Keychain.remove(CLE_GIST);
  return true;
}

async function mettreAJour() {
  const a = new Alert();
  try {
    const code = await new Request(`${URL_SCRIPT}?v=${Date.now()}`).loadString();
    if (!code.includes('Shadow — widget')) throw new Error('fichier inattendu');
    const fm = module.filename.includes('/Mobile Documents/') ? FileManager.iCloud() : FileManager.local();
    fm.writeString(module.filename, code);
    a.title = 'Widget mis à jour';
    a.message = 'La nouvelle version sera utilisée au prochain rafraîchissement.';
  } catch (e) {
    a.title = 'Mise à jour impossible';
    a.message = `Vérifie ta connexion. (${e.message})`;
  }
  a.addAction('OK');
  await a.present();
}

async function menu() {
  if (!jeton() && !(await demanderJeton())) return;
  const a = new Alert();
  a.title = 'Shadow';
  a.message = Keychain.contains(CLE_JETON) ? 'Aperçu du widget, ou réglages.' : 'Code GitHub repris de Vinted Pro.';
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

if (config.runsInWidget) Script.setWidget(await construire(config.widgetFamily));
else await menu();
Script.complete();
