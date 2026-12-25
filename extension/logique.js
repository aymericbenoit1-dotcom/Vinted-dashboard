// Logique pure de l'extension (ni Chrome, ni réseau) : vérifiée par
// tests/extension.test.mjs. Les formats viennent de la découverte faite sur
// le compte (adresses et champs réellement utilisés par Vinted).

const montant = (p) => (p && p.amount !== undefined ? Number(p.amount) : null);

/** Une vente (liste « Mes commandes » › Ventes). */
export function venteDepuis(o) {
  return {
    id: String(o.transaction_id ?? o.escrow_order_id),
    commande: o.escrow_order_id ?? null,
    titre: o.title || '',
    prix: montant(o.price),
    date: o.date || null,
    statut: o.status || '',
    etape: o.transaction_user_status || '',
    photo: o.photo_url || null,
    conversation: o.conversation_id || null,
  };
}

/**
 * Le détail d'une commande : les annonces vendues et le prix des articles
 * réellement payé (après une offre ou une négociation), hors port et frais.
 */
export function detailVente(d) {
  const o = (d && d.escrow_order) || {};
  const pd = o.payment_data || {};
  const prix = montant(pd.items_price && pd.items_price.price);
  const res = { articles: (o.items || []).map((i) => String(i.item_id)), prix: Number.isFinite(prix) ? prix : null };
  // Où en est l'envoi : relu tant que la vente n'est pas expédiée.
  if (o.status) res.envoi = String(o.status);
  if (o.transaction_status !== undefined && o.transaction_status !== null) res.etatTransaction = String(o.transaction_status);
  if (o.canceled_at) res.annulee = o.canceled_at;
  if (o.completed_at) res.terminee = o.completed_at;
  const limite = chercherLimite(o);
  if (limite) res.limite = limite;
  return res;
}

// Statuts d'une commande où le vendeur n'a plus rien à envoyer.
// Statuts où le colis n'est pas encore parti (testés avant les autres :
// « payment_completed » contient « complet » mais attend l'envoi).
const PAS_PARTI = /payment|paid|pending|to_ship|ready|label|bordereau|à envoyer|a envoyer|needs|awaiting_ship|waiting_for_ship/i;
const DEJA_PARTI = /ship|sent|deliver|transit|complet|cancel|refund|return|disput|receiv|collect|pick|envoy|expédi|livr|termin|annul|rembours|récupér|en route|en chemin/i;

/**
 * Le colis reste-t-il à envoyer ? D'abord le statut de la commande (détail),
 * puis l'étape du vendeur dans la liste (« needs_action » : à toi de jouer),
 * enfin le texte du statut. null : on ne sait pas.
 */
export function aExpedier(v) {
  if (!v) return null;
  if (v.annulee || v.terminee) return false;
  if (v.envoi) return PAS_PARTI.test(v.envoi) || !DEJA_PARTI.test(v.envoi);
  if (/needs?_action|action_required|to_ship|pending_shipment/i.test(v.etape || '')) return true;
  if (v.etape && v.etape !== 'needs_action') return false; // « waiting » : la balle est dans l'autre camp
  if (v.statut) return PAS_PARTI.test(v.statut) || !DEJA_PARTI.test(v.statut);
  return null;
}

/**
 * La date limite d'envoi, si Vinted la donne quelque part (prolongation
 * comprise) : un champ dont le nom parle d'échéance et qui contient une date.
 * Renvoie la plus tardive trouvée (une prolongation repousse la limite).
 */
export function chercherLimite(objet, profondeur = 0) {
  let meilleure = null;
  if (!objet || typeof objet !== 'object' || profondeur > 6) return null;
  for (const [cle, val] of Object.entries(objet)) {
    let date = null;
    if (/deadline|due|expir|ship_by|send_by|ship_until|until|limit|extended_to|extension/i.test(cle) && !/created|updated|price/i.test(cle)) {
      if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val)) date = val;
      else if (typeof val === 'number' && val > 1.5e9 && val < 4e9) date = new Date(val * 1000).toISOString();
      else if (typeof val === 'number' && val > 1.5e12 && val < 4e12) date = new Date(val).toISOString();
    }
    if (!date && val && typeof val === 'object') date = chercherLimite(val, profondeur + 1);
    if (date && (!meilleure || date > meilleure)) meilleure = date;
  }
  return meilleure;
}

/** Une annonce de ton dressing. */
export function annonceDepuis(it) {
  return {
    id: String(it.id),
    titre: it.title || '',
    prix: montant(it.price),
    favoris: Number(it.favourite_count) || 0,
    vues: Number(it.view_count) || 0,
    etat: it.status || '',
    reservee: !!it.is_reserved,
    fermee: !!it.is_closed,
    masquee: !!it.is_hidden,
    brouillon: !!it.is_draft,
    marque: it.brand || '',
    taille: it.size || '',
    photo: (it.photos && it.photos[0] && (it.photos[0].url || it.photos[0].full_size_url)) || null,
    url: it.url || it.path || null,
    publie: datePublication(it),
  };
}

/**
 * La date de mise en ligne d'une annonce (ISO), pour que Resold compte l'âge
 * réel : le champ de création s'il existe, sinon l'horodatage de la première
 * photo (envoyée à la publication). null si rien d'exploitable.
 */
export function datePublication(it) {
  const iso = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const num = Number(v);
    const d = Number.isFinite(num) ? new Date(num < 1e12 ? num * 1000 : num) : new Date(v);
    const t = d.getTime();
    return Number.isFinite(t) && t > Date.UTC(2015, 0, 1) && t < Date.now() + 86400000 ? d.toISOString() : null;
  };
  const p = (it.photos && it.photos[0]) || it.photo || null;
  return iso(it.created_at_ts) || iso(it.created_at) || (p && p.high_resolution && iso(p.high_resolution.timestamp)) || null;
}

// Une notification de favori : type 20 chez Vinted. Son lien a deux formes
// vues sur ton compte : « /inbox/want_it?receiver_id=…&item_id=… » (site) et
// « vintedfr://messaging?item_id=…&user_id=…&portal=… » (celle de l'API).
export const TYPE_FAVORI = 20;
export const estFavori = (n) => !!n && (Number(n.entry_type) === TYPE_FAVORI || /want_it/.test(n.link || ''));

/**
 * Les favoris d'une page de notifications : qui a aimé quel article.
 * `moi` (ton identifiant) : jamais de message à toi-même.
 */
export function favorisDepuis(notifications, moi = null) {
  const res = [];
  for (const n of notifications || []) {
    if (!estFavori(n) || !n.link) continue;
    let u;
    try { u = new URL(n.link, 'https://www.vinted.fr'); } catch { continue; }
    // « vintedfr://messaging?… » : selon le navigateur, la requête est lue telle quelle.
    const q = u.search ? u.searchParams : new URLSearchParams(String(n.link).split('?')[1] || '');
    const membre = q.get('receiver_id') || q.get('user_id');
    const article = q.get('item_id') || (n.subject_id != null ? String(n.subject_id) : null);
    if (!membre || !article || (moi && String(membre) === String(moi))) continue;
    res.push({ cle: `${membre}-${article}`, membre, article, notification: String(n.id), depuis: n.updated_at || null });
  }
  return res;
}

/**
 * Clé d'une notification : son identifiant ET sa date de mise à jour. Vinted
 * regroupe les favoris d'un même article dans une seule notification, qu'il
 * met à jour : avec l'identifiant seul, le 2e favori passait pour déjà vu.
 */
export const cleNotif = (n) => `${n.id}@${n.updated_at || ''}`;

/**
 * Aperçu anonyme des dernières notifications, pour comprendre un favori raté :
 * le type et la forme du lien (chiffres masqués), jamais de nom ni de texte.
 */
export function apercuNotifs(notifications, n = 12) {
  return (notifications || []).slice(0, n).map((x) => ({
    type: x.entry_type ?? null,
    lien: String(x.link || '').replace(/^https?:\/\/[^/]+/, '').replace(/=[^&]*/g, '=…').replace(/\d+/g, '#').slice(0, 80),
    favori: estFavori(x),
    le: x.updated_at || null,
  }));
}

/**
 * Ajoute les nouveaux favoris à la file, sans doublon ni retour d'un favori déjà
 * traité. La file reste triée du plus ancien au plus récent : rien n'est sauté.
 * `ignorerAvant` (ISO) : au tout premier lancement, les favoris plus anciens
 * sont notés comme vus, sans message.
 */
export function ajouterAFile(file, traites, nouveaux, { ignorerAvant = null, maintenant = new Date().toISOString() } = {}) {
  const dans = new Set(file.map((f) => f.cle));
  const ajoutes = [];
  for (const f of nouveaux) {
    if (dans.has(f.cle) || traites[f.cle]) continue;
    if (ignorerAvant && f.depuis && f.depuis < ignorerAvant) { traites[f.cle] = { le: maintenant, resultat: 'ignore-ancien' }; continue; }
    dans.add(f.cle);
    const e = { ...f, essais: 0, ajoute: maintenant };
    file.push(e);
    ajoutes.push(e);
  }
  file.sort((a, b) => String(a.depuis || a.ajoute).localeCompare(String(b.depuis || b.ajoute)));
  return ajoutes;
}

export const MESSAGES_DEFAUT = [
  'Bonjour, j’ai vu que {article} vous plaisait 🙂 Toujours disponible, n’hésitez pas si vous avez la moindre question',
  'Bonjour, merci pour le favori sur {article}. Si ça vous intéresse, je peux vous faire un petit prix',
  'Hello, {article} vous a tapé dans l’œil ? Toujours dispo, et je reste là si vous avez une question 😊',
  'Bonjour, je vois que {article} vous plaît 😊 Je déménage bientôt et j’essaie d’alléger mon dressing avant de partir, donc je peux vous faire une petite remise si ça vous dit',
  'Coucou, merci d’avoir mis {article} en favori 😊 Si vous avez besoin d’une info sur la taille ou la matière, demandez-moi',
  'Bonjour, j’ai vu votre favori sur {article}. Si le prix vous fait hésiter, faites-moi une offre, on devrait pouvoir s’arranger 🙂',
  'Bonjour, merci de l’intérêt pour {article}. Si d’autres choses vous plaisent dans mon dressing, je fais une réduction sur les lots 😉',
  'Hello 😊 Je fais un peu de tri avant mon déménagement, et {article} cherche une nouvelle maison. Je peux vous faire un prix si vous voulez',
  'Bonjour, vous avez craqué pour {article} ? 😄 Si vous avez une question, je réponds vite',
  'Hello, merci d’avoir liké {article} 🙂 J’accepte volontiers les offres raisonnables, n’hésitez pas',
];
// Les anciennes versions des messages types, remplacées d'office par la nouvelle formulation.
const ANCIENS_MESSAGES = new Map([
  ['Bonjour ! J’ai vu que {article} vous plaisait 😊 Il est toujours disponible, n’hésitez pas si vous avez une question !', 0],
  ['Bonjour 🙂 Merci pour le favori sur {article} ! Je peux vous faire un petit prix si vous êtes intéressé(e).', 1],
  ['Hello ! {article} vous a tapé dans l’œil ? Il est toujours là, je reste dispo pour toute question 😊', 2],
  ['Bonjour ! Je viens de voir que {article} vous plaît 😊 Si ça peut vous décider, je peux vous faire une petite offre : dites-moi ce qui vous conviendrait !', 3],  // Les dix messages types de la 0.12.8 à la 0.13.1, réécrits plus naturels (0.13.2).
  ['Bonjour ! J’ai vu que {article} vous plaisait 😊 Toujours disponible, n’hésitez pas si vous avez une question !', 0],
  ['Bonjour 🙂 Merci pour le favori sur {article} ! Je peux vous faire un petit prix si ça vous intéresse.', 1],
  ['Hello ! {article} vous a tapé dans l’œil ? Toujours dispo, je reste là pour toute question 😊', 2],
  ['Bonjour ! Je viens de voir que {article} vous plaît 😊 Je vais bientôt déménager et j’aimerais alléger mon dressing avant de partir, alors je peux vous faire une petite remise : dites-moi si ça peut vous convenir !', 3],
  ['Coucou ! Merci d’avoir ajouté {article} à vos favoris 😊 S’il vous faut une info sur la taille ou la matière, demandez-moi !', 4],
  ['Bonjour à vous ! J’ai remarqué votre favori sur {article} 🙂 Si le prix vous fait hésiter, proposez-moi une offre, on devrait pouvoir s’arranger !', 5],
  ['Bonjour, merci pour votre intérêt pour {article} ! N’hésitez pas à jeter un œil à mon dressing : je fais une réduction sur les lots 😉', 6],
  ['Hello 😊 Je fais un peu de tri avant mon déménagement et {article} doit trouver une nouvelle maison ! Je vous fais un prix si vous le souhaitez.', 7],
  ['Bonjour ! Vous avez craqué pour {article} ? 😄 Dites-moi si vous avez la moindre question, je réponds vite !', 8],
  ['Hello ! Merci pour le petit cœur sur {article} ❤️ J’accepte volontiers les offres raisonnables, n’hésitez pas !', 9],
]);

/**
 * Les messages à utiliser : les anciens messages types deviennent les
 * nouveaux, et la liste type jamais retouchée (les trois messages d'avant)
 * reçoit les nouveaux messages types. Tes propres messages, ou une liste
 * que tu as réduite, restent tels quels.
 */
export function modelesEffectifs(modeles) {
  const liste = (modeles || []).map((m) => String(m).trim()).filter(Boolean)
    .map((m) => (ANCIENS_MESSAGES.has(m) ? MESSAGES_DEFAUT[ANCIENS_MESSAGES.get(m)] : m));
  if (!liste.length) return MESSAGES_DEFAUT;
  // Les trois messages types d'avant, gardés tels quels : on y ajoute les nouveaux.
  const anciensTypes = MESSAGES_DEFAUT.slice(0, 3);
  if (liste.every((m) => MESSAGES_DEFAUT.includes(m)) && anciensTypes.every((m) => liste.includes(m))) return MESSAGES_DEFAUT;
  return liste;
}

// Le nom court d'un article, avec son déterminant, tiré du premier mot connu du titre.
const NOMS = [
  ['cette', 'robe|jupe|veste|chemise|blouse|doudoune|parka|combinaison|salopette|écharpe|echarpe|ceinture|casquette|montre|trousse|pochette|tunique|marinière|mariniere|polaire|brassière|brassiere|nuisette|culotte'],
  ['ce', 'pull|top|jean|pantalon|manteau|gilet|sweat|hoodie|cardigan|blouson|short|legging|jogging|body|débardeur|debardeur|crop top|t-shirt|tee-shirt|tshirt|chemisier|sac|bonnet|pyjama|maillot|kimono|trench|blazer|tailleur|corset|bustier|collier|bracelet|foulard|plaid|bijou|pantacourt|bermuda|survêtement|survetement|peignoir|soutien-gorge|string|collant|portefeuille'],
  ['cet', 'ensemble|article'],
  ['ces', 'chaussons|chaussures|baskets|bottes|bottines|sandales|escarpins|mocassins|boucles|chaussettes|lunettes|claquettes|tongs|derbies|sneakers|gants|mules|ballerines|boots'],
];
const DETERMINANT = new Map();
for (const [det, mots] of NOMS) for (const m of mots.split('|')) DETERMINANT.set(m, det);

/** « Pull femme ample en maille épaisse » → « ce pull » ; rien de connu → « cet article ». */
export function nomCourt(titre) {
  const bas = String(titre || '').toLowerCase();
  for (const composé of ['crop top', 'soutien-gorge', 't-shirt', 'tee-shirt']) if (new RegExp(`(^|[^a-zà-ÿ])${composé}`).test(bas)) return `${DETERMINANT.get(composé)} ${composé}`;
  for (const mot of bas.split(/[^a-zà-ÿ'-]+/)) {
    const m = mot.replace(/^l'|^d'/, '');
    if (DETERMINANT.has(m)) return `${DETERMINANT.get(m)} ${m}`;
    if (m.endsWith('s') && DETERMINANT.get(m.slice(0, -1)) && !DETERMINANT.has(m)) return `ces ${m}`;
  }
  return 'cet article';
}

/** Le message envoyé : une des formulations, au hasard, avec le nom court de l'article. */
export function composerMessage(modeles, titre, alea = Math.random) {
  const choisis = modelesEffectifs(modeles);
  const m = choisis[Math.floor(alea() * choisis.length) % choisis.length];
  const nom = nomCourt(titre);
  // En début de phrase, une majuscule : « Ce pull vous a tapé dans l'œil ? »
  return m.replace(/(^|[.!?]\s+|\n\s*)?\{article\}/g, (_, debut) => (debut !== undefined ? debut + nom[0].toUpperCase() + nom.slice(1) : nom));
}

/**
 * Faut-il renoncer au message d'un favori sans rien demander à Vinted ?
 * Oui si l'annonce est fermée (vendue) ou n'est plus dans le dressing
 * (supprimée, ou retirée pour un repost) : Vinted répondrait 404.
 * Dressing inconnu ou tronqué (960 annonces lues) : on ne sait pas, on tente.
 */
export function favoriSansObjet(annonces, articleId) {
  if (!Array.isArray(annonces) || !annonces.length || annonces.length >= 960) return null;
  const a = annonces.find((x) => x.id === String(articleId));
  if (!a) return 'annonce retirée';
  if (a.fermee) return 'annonce vendue ou fermée';
  return null;
}

/** Un échec « introuvable » (404, 410) : rien à réparer. */
export const echecIntrouvable = (e) => /\b(404|410)\b/.test((e && e.erreur) || '');

/** Délais des messages aux favoris, en secondes : 3 à 6 minutes (avant 0.12.7 : 2 à 3). */
export const DELAI_FAVORIS = { min: 180, max: 360 };
/** Réglages de favoris enregistrés : l'ancien délai par défaut passe au nouveau. */
export function reglagesFavoris(f = {}) {
  const r = { ...f };
  if ((r.min === undefined || r.min === 120) && (r.max === undefined || r.max === 180)) Object.assign(r, DELAI_FAVORIS);
  return r;
}

/** Délai avant le prochain message, en secondes, entre min et max. */
export function delaiSuivant(min = 180, max = 360, alea = Math.random) {
  const a = Math.max(30, Math.min(min, max));
  const b = Math.max(a, max);
  return Math.round(a + alea() * (b - a));
}

// ---------- Offre aux favoris d'un article ----------
/**
 * Les membres qui ont mis un article en favori, connus du PC : ceux de la
 * file et ceux déjà traités (clé « membre-article »). Les favoris d'avant
 * l'activation des messages ne sont pas connus.
 */
export function membresFavoris(traites, file, articleId) {
  const art = String(articleId);
  const membres = new Set();
  for (const cle of Object.keys(traites || {})) {
    const i = cle.lastIndexOf('-');
    if (i > 0 && cle.slice(i + 1) === art) membres.add(cle.slice(0, i));
  }
  for (const e of file || []) if (e && e.type !== 'offre' && String(e.article) === art && e.membre) membres.add(String(e.membre));
  return [...membres];
}

/** La date locale (AAAA-MM-JJ) d'un instant ISO, comme l'affiche le PC. */
export const jourLocal = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Statistiques des favoris, jour par jour (date locale), sur `jours` jours :
 * { 'AAAA-MM-JJ': { f: favoris reçus, m: messages envoyés, o: offres envoyées, a: { annonce: favoris } } }.
 * Un favori compte le jour où il a été mis (à défaut, le jour où le PC l'a traité) ;
 * ceux d'avant l'activation des messages (« ignore-ancien ») ne comptent pas.
 */
export function historiqueFavoris(traites, file, offresFaites, { jours = 400, maintenant = new Date().toISOString() } = {}) {
  const limite = jourLocal(new Date(Date.parse(maintenant) - jours * 86400e3).toISOString());
  const res = {};
  const ajout = (iso, champ, article) => {
    const j = iso && jourLocal(iso);
    if (!j || j < limite) return;
    const d = res[j] || (res[j] = { f: 0, m: 0, o: 0, a: {} });
    d[champ] += 1;
    if (champ === 'f' && article) d.a[article] = (d.a[article] || 0) + 1;
  };
  for (const [cle, t] of Object.entries(traites || {})) {
    if (!t || t.resultat === 'ignore-ancien') continue;
    ajout(t.depuis || t.le, 'f', t.article || cle.split('-')[1]);
    if (t.resultat === 'envoye') ajout(t.le, 'm');
  }
  for (const e of file || []) if (e && e.type !== 'offre') ajout(e.depuis || e.ajoute, 'f', e.article && String(e.article));
  for (const t of Object.values(offresFaites || {})) if (t && t.resultat === 'envoye') ajout(t.le, 'o');
  return res;
}

/**
 * Pour Resold : les offres aux favoris annonce par annonce, des 30 derniers
 * jours et de la file. { [article]: { titre, envoyees, enAttente,
 * introuvables, prix, ancien, derniere } }
 */
export function statsOffres(offresFaites, file, titres = {}, { jours = 30, maintenant = new Date().toISOString() } = {}) {
  const limite = Date.parse(maintenant) - jours * 86400e3;
  const res = {};
  const fiche = (id) => res[id] || (res[id] = { titre: titres[id] || null, envoyees: 0, enAttente: 0, introuvables: 0, prix: null, ancien: null, derniere: null });
  for (const t of Object.values(offresFaites || {})) {
    if (!t || !t.article || !(Date.parse(t.le) >= limite)) continue;
    const f = fiche(String(t.article));
    if (t.resultat === 'envoye') {
      f.envoyees += 1;
      if (!f.derniere || t.le > f.derniere) { f.derniere = t.le; if (t.prix) { f.prix = t.prix; f.ancien = t.ancien || null; } }
    } else if (t.resultat === 'introuvable') f.introuvables += 1;
  }
  for (const e of file || []) {
    if (!e || e.type !== 'offre') continue;
    const f = fiche(String(e.article));
    f.enAttente += 1;
    if (e.prix) { f.prix = e.prix; f.ancien = e.ancien || null; }
  }
  return res;
}

/** Pour Resold : combien de favoris connus par annonce en ligne. */
export function favorisConnus(traites, file, annonceIds) {
  const res = {};
  for (const id of annonceIds || []) {
    const n = membresFavoris(traites, file, id).length;
    if (n) res[String(id)] = n;
  }
  return res;
}

/** Une offre par membre et par article tous les 7 jours au plus. */
export const DELAI_OFFRE_JOURS = 7;

/** Les offres à mettre en file : une par membre connu, sans doublon ni offre trop récente. */
export function offresAEnvoyer({ membres, article, prix, ancien, file = [], offresFaites = {}, maintenant = new Date().toISOString() }) {
  const deja = new Set(file.filter((e) => e && e.type === 'offre').map((e) => e.cle));
  const limite = Date.parse(maintenant) - DELAI_OFFRE_JOURS * 86400e3;
  const res = [];
  for (const membre of membres || []) {
    const cle = `offre-${membre}-${article}`;
    const faite = offresFaites[`${membre}-${article}`];
    if (deja.has(cle) || (faite && Date.parse(faite.le) > limite)) continue;
    res.push({ cle, type: 'offre', membre: String(membre), article: String(article), prix, ancien, essais: 0, ajoute: maintenant });
  }
  return res;
}

const prixTexte = (v) => (Number.isFinite(Number(v)) ? `${Number(v).toFixed(2).replace(/[.,]00$/, '').replace('.', ',')} €` : '');
export const MESSAGES_OFFRE = [
  'Bonjour, vous aviez mis {article} en favori 😊 Si ça vous intéresse toujours, je peux vous faire {prix} au lieu de {ancien}',
  'Hello, je vous propose {article} à {prix} au lieu de {ancien} 🙂 Faites-moi une offre à ce prix et je l’accepte tout de suite',
  'Bonjour 🙂 Je fais un peu de place avant mon déménagement, donc je peux vous faire {article} à {prix} au lieu de {ancien}. Dites-moi si ça vous tente',
  'Coucou, comme {article} vous plaisait, je descends à {prix} au lieu de {ancien} pour vous 😉 Envoyez-moi une offre à ce prix et c’est réglé',
];
/** Le message d'offre : prix proposé et prix affiché, nom court de l'article. */
export function composerOffre(titre, prix, ancien, alea = Math.random) {
  const m = MESSAGES_OFFRE[Math.floor(alea() * MESSAGES_OFFRE.length) % MESSAGES_OFFRE.length];
  return composerMessage([m], titre, () => 0).replace('{prix}', prixTexte(prix)).replace('{ancien}', prixTexte(ancien));
}

/** Le résumé déposé dans le Gist pour Resold (téléphone). */
export function resume({ ventes, annonces, portefeuille, favoris, etat, version, maintenant = new Date().toISOString() }) {
  return {
    format: 'resold-vinted', version: 1, extension: version, maj: maintenant,
    etat: etat || 'ok',
    portefeuille: portefeuille || null,
    ventes: ventes || [],
    annonces: annonces || [],
    favoris: favoris || null,
  };
}

// ---------- Économie d'écritures GitHub ----------
// GitHub n'accepte que 100 modifications de Gist par heure, pour tout le compte
// (téléphone, PC et widgets ensemble). Le PC ne redépose son résumé que s'il a
// changé, au plus toutes les 10 minutes, sauf ce qui presse (vente, alerte) ;
// et au moins toutes les 30 minutes, pour dire qu'il est en vie.
export const DEPOT_MIN_MIN = 10;
export const DEPOT_VIE_MIN = 30;
const sansHeure = (r) => JSON.stringify({ ...r, maj: null, favoris: r && r.favoris ? { ...r.favoris, ajoutesCetteSynchro: null } : null });
export function empreinteResume(r) {
  const t = sansHeure(r || {});
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
  return `${t.length}:${h}`;
}
/** Ce qui ne doit pas attendre : ventes (nouvelle, annulée, envoyée), annonce publiée ou retirée, état du PC. */
export function urgenceResume(r) {
  return JSON.stringify({ etat: (r && r.etat) || null, annonces: ((r && r.annonces) || []).map((x) => x.id).sort(), ventes: ((r && r.ventes) || []).map((v) => [v.id, v.statut || null, v.etape || null, v.annulee || null, v.envoi || null]) });
}
export function fautDeposer({ empreinte, urgence, dernier }, maintenant = Date.now()) {
  if (!dernier || !dernier.le) return true;
  const ecoule = (maintenant - Date.parse(dernier.le)) / 60000;
  if (urgence !== dernier.urgence) return true;
  if (ecoule >= DEPOT_VIE_MIN) return true;
  return empreinte !== dernier.empreinte && ecoule >= DEPOT_MIN_MIN;
}

// ---------- Radar : ce qui part vite sur Vinted, pour tes recherches ----------
// Pages de recherche lues avec ta session, à petite dose (voir fond.js) ;
// ici seulement la logique pure : lire une annonce, tenir le suivi.

export const RADAR_JOURS = 3; // une annonce est suivie pendant ses 3 premiers jours
export const RADAR_MAX = 500; // annonces gardées au plus

const nombre = (x) => (x === null || x === undefined || x === '' ? null : Number(x));

/** Une annonce du catalogue (résultat de recherche ou fiche). */
export function annonceCatalogue(it) {
  if (!it || it.id === undefined) return null;
  const ph = it.photo || (it.photos && it.photos[0]) || {};
  const ts = (ph.high_resolution && ph.high_resolution.timestamp) || null;
  const prix = it.price && typeof it.price === 'object' ? nombre(it.price.amount) : nombre(it.price);
  return {
    id: String(it.id),
    titre: it.title || '',
    prix: Number.isFinite(prix) ? prix : null,
    favoris: Number(it.favourite_count ?? it.favorite_count) || 0,
    vues: nombre(it.view_count),
    marque: it.brand_title || (it.brand && it.brand.title) || '',
    taille: it.size_title || (it.size && it.size.title) || '',
    photo: ph.url || ph.full_size_url || null,
    url: /^https?:/i.test(it.url || '') ? it.url : (it.url || it.path) ? `https://www.vinted.fr/${String(it.url || it.path).replace(/^\/+/, '')}` : `https://www.vinted.fr/items/${it.id}`,
    vendeur: it.user && it.user.id !== undefined ? String(it.user.id) : (it.user_id !== undefined ? String(it.user_id) : null),
    publie: ts ? new Date(Number(ts) * 1000).toISOString() : (it.created_at_ts ? new Date(it.created_at_ts).toISOString() : null),
    // Fiche d'une annonce : vendue, fermée, réservée ?
    vendue: it.is_closed === true || it.item_closing_action === 'sold' || /sold|vendu/i.test(String(it.status || '')) || undefined,
    reservee: it.is_reserved === true || undefined,
  };
}

/** Le seul âge qui compte : depuis la mise en ligne (à défaut, depuis la 1re fois vue). */
export const ageHeures = (s, maintenant) => (Date.parse(maintenant) - Date.parse(s.publie || s.vu1)) / 3600e3;

/**
 * Ajoute les résultats d'une recherche au suivi. Seules les annonces de moins
 * de 3 jours entrent (et pas les tiennes) ; chaque passage ajoute un relevé.
 */
export function noterRecherche(radar, recherche, annonces, { moi = null, maintenant = new Date().toISOString() } = {}) {
  radar.suivis = radar.suivis || {};
  let nouvelles = 0;
  for (const a of annonces) {
    if (!a || (moi && a.vendeur === String(moi))) continue;
    if (recherche.prixMax && a.prix > recherche.prixMax) continue;
    const s = radar.suivis[a.id];
    if (!s) {
      // Pas de date dans les résultats : on la déduit du numéro de l'annonce.
      const estimee = a.publie ? null : dateParNumero(a.id, radar.etalons);
      const essai = { publie: a.publie || estimee, vu1: maintenant };
      if (ageHeures(essai, maintenant) > RADAR_JOURS * 24) continue;
      if (radar.caches && radar.caches.includes(a.id)) continue;
      radar.suivis[a.id] = { id: a.id, r: recherche.id, titre: a.titre, prix: a.prix, photo: a.photo, url: a.url, marque: a.marque, taille: a.taille, publie: a.publie || estimee, ...(estimee ? { estime: true } : {}), vu1: maintenant, rel: [[maintenant, a.favoris, a.vues]] };
      nouvelles += 1;
    } else {
      releve(s, a, maintenant);
    }
  }
  radar.passes = radar.passes || {};
  // Combien d'heures d'annonces la page couvre (la plus ancienne reçue).
  const ages = annonces.map((a) => a && (a.publie || dateParNumero(a.id, radar.etalons))).filter(Boolean).map((d) => ageHeures({ publie: d }, maintenant));
  const couvreH = ages.length ? Math.round(Math.max(...ages) * 10) / 10 : null;
  radar.passes[recherche.id] = { ...bilanRecherche(200, annonces, maintenant, radar.etalons), nouvelles, couvreH, texte: recherche.texte };
  return nouvelles;
}

// ---------- Date d'une annonce par son numéro ----------
// Les numéros d'annonce Vinted croissent avec le temps. À chaque passage, le
// plus grand numéro reçu (tri « plus récents ») est noté avec l'heure : ces
// repères donnent la date de mise en ligne de n'importe quelle annonce, à
// quelques heures près. Si les numéros ne croissent pas, on ne devine rien.
export const ETALONS_MAX = 60;

/** Note le repère du passage : le plus grand numéro reçu, à cette heure. */
export function noterEtalon(radar, annonces, maintenant) {
  const ids = (annonces || []).map((a) => Number(a && a.id)).filter((n) => Number.isFinite(n) && n > 0);
  if (!ids.length) return null;
  const max = Math.max(...ids);
  const e = radar.etalons || [];
  const dernier = e[e.length - 1];
  if (dernier && max <= dernier[1]) return null; // rien de plus récent : pas de repère
  radar.etalons = [...e, [maintenant, max]].slice(-ETALONS_MAX);
  return max;
}

/** Date de mise en ligne estimée (ISO) d'une annonce, d'après les repères. null si impossible. */
export function dateParNumero(id, etalons) {
  const n = Number(id);
  const e = (etalons || []).filter((x) => Array.isArray(x) && Number.isFinite(Date.parse(x[0])) && Number.isFinite(x[1]));
  if (!Number.isFinite(n) || e.length < 2) return null;
  for (let i = 1; i < e.length; i += 1) if (e[i][1] <= e[i - 1][1] || Date.parse(e[i][0]) <= Date.parse(e[i - 1][0])) return null;
  const t = (x) => Date.parse(x[0]);
  const der = e[e.length - 1];
  if (n >= der[1]) return der[0]; // plus récente que le dernier repère : au plus tard maintenant
  let a = e[0];
  let b = der;
  if (n >= e[0][1]) {
    const i = e.findIndex((x) => x[1] > n);
    a = e[i - 1]; b = e[i];
  }
  // Entre deux repères : au prorata ; avant le premier : au rythme moyen de toute la série.
  const rythme = (b[1] - a[1]) / (t(b) - t(a)); // numéros par milliseconde
  return new Date(t(a) + (n - a[1]) / rythme).toISOString();
}

/** Les annonces suivies sans date en reçoivent une dès que les repères le permettent. */
export function daterSuivis(radar) {
  let n = 0;
  for (const s of Object.values(radar.suivis || {})) {
    if (s.publie) continue;
    const d = dateParNumero(s.id, radar.etalons);
    if (d) { s.publie = d; s.estime = true; n += 1; }
  }
  return n;
}

// ---------- Recherches en rotation ----------
/**
 * Les recherches d'un passage : les tiennes d'abord, puis, pour compléter
 * jusqu'à `n`, celles du réservoir (déduites de tes ventes par Resold), à
 * tour de rôle d'un passage à l'autre.
 */
export function choisirRecherches(reglage, tour = 0, n = 10) {
  const norm = (t) => String(t || '').trim().toLowerCase();
  const miennes = ((reglage && reglage.recherches) || []).filter((x) => x && x.texte);
  const prises = new Set(miennes.map((x) => norm(x.texte)));
  const reservoir = ((reglage && reglage.reservoir) || []).filter((x) => x && x.texte && !prises.has(norm(x.texte)));
  if (miennes.length >= n || !reservoir.length) {
    if (miennes.length <= n) return miennes;
    const d = (tour * n) % miennes.length;
    return [...miennes.slice(d), ...miennes.slice(0, d)].slice(0, n);
  }
  const place = Math.min(n - miennes.length, reservoir.length);
  const d = (tour * place) % reservoir.length;
  return [...miennes, ...[...reservoir.slice(d), ...reservoir.slice(0, d)].slice(0, place)];
}

/** Un relevé de plus pour une annonce suivie (au plus 16, le premier gardé). */
export function releve(s, a, maintenant) {
  // La fiche donne parfois la date de mise en ligne que la recherche taisait.
  if (a.publie && !s.publie) s.publie = a.publie;
  if (a.prix !== null && a.prix !== undefined) s.prix = a.prix;
  if (a.photo) s.photo = a.photo;
  s.rel.push([maintenant, a.favoris, a.vues]);
  if (s.rel.length > 16) s.rel.splice(1, s.rel.length - 16);
  if (a.vendue) s.fin = s.fin || { le: maintenant, quoi: 'vendue' };
  if (a.reservee) s.reservee = true;
}

/** La fiche ne répond plus (supprimée ou vendue). */
export function disparue(s, maintenant) {
  s.fin = s.fin || { le: maintenant, quoi: 'disparue' };
}

const derniers = (s) => s.rel[s.rel.length - 1];
/**
 * Favoris par jour : depuis la mise en ligne si on la connaît, sinon
 * seulement ceux gagnés depuis le premier relevé (0 tant qu'il n'y en a qu'un).
 */
export function favorisParJour(s, maintenant) {
  const fin = s.fin ? s.fin.le : maintenant;
  if (s.publie) {
    const h = Math.max(3, ageHeures(s, fin));
    return Math.round((derniers(s)[1] / (h / 24)) * 10) / 10;
  }
  if (s.rel.length < 2) return 0;
  const h = Math.max(3, (Date.parse(derniers(s)[0]) - Date.parse(s.rel[0][0])) / 3600e3);
  return Math.round((Math.max(0, derniers(s)[1] - s.rel[0][1]) / (h / 24)) * 10) / 10;
}

/**
 * Les annonces à revoir à ce passage (fiche relue) : les plus prometteuses,
 * pas revues depuis 2 h, encore dans leurs 3 jours. Au plus `n`.
 */
export function aRevoir(radar, n, maintenant) {
  return Object.values(radar.suivis || {})
    .filter((s) => !s.fin && ageHeures(s, maintenant) <= RADAR_JOURS * 24 && Date.parse(maintenant) - Date.parse(derniers(s)[0]) >= 2 * 3600e3)
    // Datées : seulement celles qui ont déjà des favoris (les autres ne disent encore rien).
    .filter((s) => !s.publie || derniers(s)[1] > 0)
    // D'abord celles dont on ignore la date (la fiche la donne), les plus aimées en tête.
    .sort((a, b) => (!a.publie - !b.publie) * -1 || (!a.publie && !b.publie ? derniers(b)[1] - derniers(a)[1] : favorisParJour(b, maintenant) - favorisParJour(a, maintenant)))
    .slice(0, n);
}

/** Oublie ce qui est trop vieux, et garde au plus RADAR_MAX annonces. */
export function nettoyerRadar(radar, maintenant) {
  const garder = Object.values(radar.suivis || {}).filter((s) => {
    const repere = s.fin ? s.fin.le : (s.publie || s.vu1);
    return (Date.parse(maintenant) - Date.parse(repere)) / 3600e3 <= (RADAR_JOURS + (s.fin ? 4 : 1)) * 24;
  }).sort((a, b) => favorisParJour(b, maintenant) - favorisParJour(a, maintenant)).slice(0, RADAR_MAX);
  radar.suivis = Object.fromEntries(garder.map((s) => [s.id, s]));
  return radar;
}

/** Peut-on passer maintenant ? Pas la nuit (23 h – 8 h), pas pendant une pause. */
export function radarPermis(radar, date = new Date()) {
  if (radar.pause && Date.parse(radar.pause.jusqua) > date.getTime() && !pauseSession(radar.pause, date)) return false;
  return !estNuit(date);
}

/**
 * Une pause due à la session (401, pas de réponse) et non à un refus net
 * (403, 429) : elle ne dure qu'une heure, même posée en 24 h par une
 * version d'avant la 0.12.10.
 */
export const PAUSE_SESSION_H = 1;
export function pauseSession(pause, date = new Date()) {
  if (!pause) return false;
  const session = pause.statut !== undefined ? (pause.statut === 401 || !pause.statut) : /\((401|pas de réponse)\)/.test(pause.raison || '');
  if (!session) return false;
  const debut = pause.le ? Date.parse(pause.le) : Date.parse(pause.jusqua) - 24 * 3600e3;
  return date.getTime() >= debut + PAUSE_SESSION_H * 3600e3;
}

/** La nuit, de minuit à 9 h : ni message aux favoris, ni recherche du radar. */
export const NUIT_FIN = 9;
export const estNuit = (date = new Date()) => date.getHours() < NUIT_FIN;

/** Le prochain réveil après la nuit : 9 h, plus 0 à 20 minutes au hasard. */
export function finDeNuit(date = new Date(), alea = Math.random) {
  const d = new Date(date);
  d.setHours(NUIT_FIN, 0, 0, 0);
  return new Date(d.getTime() + Math.round(alea() * 20 * 60) * 1000);
}

/** Adresse d'une recherche (tri par plus récentes, 1re page seulement). */
export const RECHERCHE_DEFAUT = 'www.vinted.fr/api/v2/catalog/items';

/**
 * L'adresse de recherche que le site Vinted utilise lui-même, apprise des
 * notes de découverte (un appel GET avec « search_text » qui a répondu 200).
 * `hote` : le site de l'onglet, pour les chemins notés sans nom de site.
 */
export function rechercheDecouverte(decouverte, hote = 'www.vinted.fr') {
  const notes = Object.values(decouverte || {}).filter((n) => n && n.methode === 'GET' && n.statut === 200
    && (n.requete || []).includes('search_text') && !/\{id\}/.test(n.chemin || '') && (n.champs || []).includes('items'));
  if (!notes.length) return null;
  notes.sort((a, b) => (b.vu || 0) - (a.vu || 0));
  const c = notes[0].chemin;
  return c.startsWith('/') ? `${hote}${c}` : c;
}

export function urlRecherche(texte, prixMax, adresse = RECHERCHE_DEFAUT) {
  // Les plus récentes : chaque passage ramène des annonces nouvelles (la pertinence redonnait les mêmes).
  const q = new URLSearchParams({ page: '1', per_page: '96', search_text: texte, order: 'newest_first' });
  if (prixMax) q.set('price_to', String(prixMax));
  return `https://${adresse}?${q}`;
}

/** Ce qu'une recherche a donné : réponse de Vinted, annonces reçues, récentes, sans date. */
export function bilanRecherche(statut, items, maintenant, etalons = null) {
  if (!Array.isArray(items)) return { le: maintenant, statut, echec: true };
  const dates = items.map((a) => a.publie || dateParNumero(a.id, etalons)).filter(Boolean);
  return {
    le: maintenant, statut, resultats: items.length,
    recentes: dates.filter((d) => ageHeures({ publie: d }, maintenant) <= RADAR_JOURS * 24).length,
    sansDate: items.length - dates.length,
  };
}

// ---------- Déjà en contact : pas de message automatique ----------
// Si la personne t'a écrit, ou que tu lui as écrit toi-même, un message
// automatique qui arrive par-dessus ferait bizarre : on s'abstient.

/** Membre d'une clé `${membre}-${article}` (le membre peut contenir un tiret). */
const membreDeCle = (cle) => String(cle).slice(0, String(cle).lastIndexOf('-'));

/** Date du dernier message automatique (favori ou offre) envoyé à ce membre, ou null. */
export function dernierAutoVers(membre, traites, offresFaites) {
  let d = null;
  for (const src of [traites, offresFaites]) {
    for (const [cle, t] of Object.entries(src || {})) {
      if (!t || t.resultat !== 'envoye' || membreDeCle(cle) !== String(membre)) continue;
      if (!d || t.le > d) d = t.le;
    }
  }
  return d;
}

/** Les conversations d'une page de la boîte de réception Vinted : { id, membre, maj }. null si illisible. */
export function conversationsBoite(data) {
  const liste = data && (data.conversations || data.inbox || data.items);
  if (!Array.isArray(liste)) return null;
  return liste.map((c) => ({
    id: String(c.id ?? c.conversation_id ?? ''),
    membre: String((c.opposite_user && c.opposite_user.id) ?? c.opposite_user_id ?? c.user_id ?? ''),
    maj: c.updated_at || c.last_message_at || null,
  })).filter((c) => c.membre);
}

/**
 * Déjà en contact avec ce membre ? Oui s'il existe une conversation avec lui
 * et qu'aucun message automatique ne lui a été envoyé, ou si la conversation a
 * bougé après le dernier message automatique (2 minutes de marge).
 */
export function dejaEnContact(conversations, membre, dernierAuto) {
  const avec = (conversations || []).filter((c) => c.membre === String(membre));
  if (!avec.length) return false;
  if (!dernierAuto) return true;
  const seuil = Date.parse(dernierAuto) + 120e3;
  return avec.some((c) => !c.maj || Date.parse(c.maj) > seuil);
}

/**
 * Une offre en file est-elle dépassée ? Oui si le prix de l'annonce a changé
 * depuis la demande (tu l'as baissé, ou négocié ailleurs) : le message
 * « je descends à X au lieu de Y » serait faux. Renvoie la raison, ou null.
 */
export function offreDepassee(annonce, e) {
  if (!annonce || !Number.isFinite(annonce.prix)) return null;
  if (Number.isFinite(e.prix) && annonce.prix <= e.prix) return `prix déjà à ${annonce.prix} €`;
  if (Number.isFinite(e.ancien) && Math.abs(annonce.prix - e.ancien) > 0.001) return `prix passé de ${e.ancien} € à ${annonce.prix} €`;
  return null;
}

/** Dans une conversation lue chez Vinted, le membre a-t-il déjà écrit ? */
export function membreAEcrit(data, membre) {
  const conv = data && (data.conversation || data);
  const msgs = conv && Array.isArray(conv.messages) ? conv.messages : [];
  return msgs.some((m) => {
    const auteur = (m.entity && (m.entity.user_id ?? (m.entity.user && m.entity.user.id))) ?? m.user_id;
    return auteur != null && String(auteur) === String(membre);
  });
}

/** Adresse par défaut de la boîte de réception (messagerie) Vinted. */
export const BOITE_DEFAUT = 'www.vinted.fr/api/v2/inbox';

/**
 * L'adresse de la boîte de réception que le site Vinted appelle lui-même,
 * apprise des notes de découverte : un GET qui a répondu 200 avec une liste
 * « conversations », sans identifiant dans le chemin.
 */
export function boiteDecouverte(decouverte, hote = 'www.vinted.fr') {
  const notes = Object.values(decouverte || {}).filter((n) => n && n.methode === 'GET' && n.statut === 200
    && (n.champs || []).includes('conversations') && !/\{id\}/.test(n.chemin || ''));
  if (!notes.length) return null;
  notes.sort((a, b) => (b.vu || 0) - (a.vu || 0));
  const c = notes[0].chemin;
  return c.startsWith('/') ? `${hote}${c}` : c;
}

export const urlBoite = (adresse, page) => `https://${adresse}?page=${page}&per_page=20`;

// ---------- Radar Shein : les robes à acheter, vérifiées sur Vinted ----------
// La plus grande part du radar (environ trois quarts) : le PC lit des pages de
// recherche Shein, puis vérifie sur Vinted à quel prix ces robes se vendent.

/** Tes recherches Shein par défaut : la niche du moment, les robes. */
export const SHEIN_RECHERCHES_DEFAUT = ['robe longue', 'robe mini', 'robe bustier', 'robe dentelle', 'robe fendue', 'robe moulante', 'robe de soirée', 'robe satin'];
export const SHEIN_PAGES_PAR_PASSAGE = 3;
export const SHEIN_VERIFS_PAR_PASSAGE = 8;
export const VERIF_VALIDE_JOURS = 3;

/** Une recherche Shein : des mots (« robe satin ») ou une adresse copiée depuis Shein. */
export function pageShein(entree) {
  if (entree && typeof entree === 'object') { const p = pageShein(entree.url || entree.texte); if (p && entree.texte && entree.url) p.libelle = entree.texte; return p && { ...p, ue: !!entree.ue }; }
  const t = String(entree || '').trim();
  if (!t) return null;
  if (/^https:\/\/([a-z]+\.)?shein\.com\//i.test(t)) return { cle: t, url: t, libelle: decodeURIComponent((t.match(/pdsearch\/([^/?]+)/) || [])[1] || '') || t.replace(/^https:\/\/[^/]+/, '').slice(0, 40) };
  if (/^https?:/i.test(t)) return null; // autre site : ignoré
  return { cle: t.toLowerCase(), url: `https://fr.shein.com/pdsearch/${encodeURIComponent(t)}/`, libelle: t };
}

/** Les pages Shein de ce passage : à tour de rôle, `n` par passage. */
export function choisirPagesShein(reglage, tour = 0, n = SHEIN_PAGES_PAR_PASSAGE) {
  const s = (reglage && reglage.shein) || {};
  const liste = (Array.isArray(s.recherches) && s.recherches.length ? s.recherches : SHEIN_RECHERCHES_DEFAUT).map(pageShein).filter(Boolean);
  if (liste.length <= n) return liste;
  const debut = (tour * n) % liste.length;
  return Array.from({ length: n }, (_, i) => liste[(debut + i) % liste.length]);
}

/** Les produits lus sur une page Shein, ajoutés au suivi. */
export function noterShein(shein, page, produits, maintenant) {
  shein.produits = shein.produits || {};
  shein.pages = shein.pages || {};
  (produits || []).forEach((p, rang) => {
    if (!p || !p.id || !Number.isFinite(p.prix)) return;
    const avant = shein.produits[p.id] || { vu1: maintenant, pages: [] };
    shein.produits[p.id] = {
      ...avant, id: String(p.id), titre: p.titre || avant.titre || '', prix: p.prix, prixBarre: p.prixBarre ?? avant.prixBarre ?? null,
      photo: p.photo || avant.photo || null, lien: p.lien || avant.lien || null, vendus: p.vendus || avant.vendus || null,
      note: p.note ?? avant.note ?? null, avis: p.avis || avant.avis || null,
      // Entrepôt UE : lu sur la carte, ou déduit d'une page où tu as coché le filtre (« ue » dans tes réglages).
      ue: p.ue || page.ue || avant.ue || null,
      vu: maintenant, rang, pages: [...new Set([...(avant.pages || []), page.cle])].slice(-5),
    };
  });
  shein.pages[page.cle] = { le: maintenant, libelle: page.libelle, lus: (produits || []).length };
}

const MOTS_VIDES = new Set(['shein', 'privé', 'prive', 'ezwear', 'bae', 'belle', 'sxy', 'mod', 'frenchy', 'dazy', 'vcay', 'lune', 'curve', 'icon', 'slayr', 'motf', 'clasi', 'essnce', 'aloruh', 'romwe', 'emery', 'qualité', 'femme', 'femmes', 'pour', 'avec', 'de', 'du', 'des', 'la', 'le', 'les', 'à', 'a', 'en', 'et', 'un', 'une', 'au', 'aux', 'sans', 'style', 'mode', 'tenue', 'vêtement', 'vetement', 'vêtements', 'élégant', 'élégante', 'elegant', 'elegante', 'chic', 'sexy', 'été', 'hiver', 'printemps', 'automne', 'vacances', 'plage', 'quotidien', 'décontracté', 'décontractée', 'casual', 'nouveau', 'nouvelle', 'neuf', 'neuve', 'taille', 'grande', 'petite', 'unie', 'uni', 'col', 'manches', 'manche', 'à', 'd', 'l', 'aussi', 'sur', 'par']);
/** Les mots d'un titre Shein qui servent à le retrouver sur Vinted (4 au plus, « robe » d'abord). */
export function motsShein(titre) {
  const mots = String(titre || '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-zà-ÿ\s-]/g, ' ').split(/\s+/)
    .filter((m) => m.length > 2 && !MOTS_VIDES.has(m));
  const uniques = [...new Set(mots)];
  const sansRobe = uniques.filter((m) => m !== 'robe' && m !== 'robes');
  return ['robe', ...sansRobe].slice(0, 4).join(' ');
}

/** Les produits à vérifier sur Vinted ce passage : dans ta fourchette de prix, pas vérifiés depuis 3 jours. */
export function candidatsVerif(shein, reglage, maintenant, n = SHEIN_VERIFS_PAR_PASSAGE) {
  const s = (reglage && reglage.shein) || {};
  const min = Number.isFinite(s.prixMin) ? s.prixMin : 10;
  const max = Number.isFinite(s.prixMax) ? s.prixMax : 16;
  const noteMin = Number.isFinite(s.noteMin) ? s.noteMin : 4.5;
  const caches = new Set((s.caches || []).map(String));
  const limite = Date.parse(maintenant) - VERIF_VALIDE_JOURS * 86400e3;
  return Object.values((shein && shein.produits) || {})
    .filter((p) => p.prix >= min && p.prix <= max && !caches.has(p.id) && !(p.note !== null && p.note !== undefined && p.note < noteMin) && (!p.vinted || Date.parse(p.vinted.le) < limite))
    .sort((a, b) => (b.vu || '').localeCompare(a.vu || '') || (a.rang ?? 99) - (b.rang ?? 99))
    .slice(0, n);
}

/** Ce que Vinted dit d'une robe : combien d'annonces, à quel prix, quelle demande. */
export function bilanVinted(items, requete, maintenant) {
  const prix = (items || []).map((x) => x.prix).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  const mediane = prix.length ? (prix.length % 2 ? prix[(prix.length - 1) / 2] : (prix[prix.length / 2 - 1] + prix[prix.length / 2]) / 2) : null;
  const favs = (items || []).map((x) => x.favoris || 0).sort((a, b) => b - a).slice(0, 10);
  return {
    le: maintenant, requete, n: (items || []).length, mediane,
    bas: prix.length ? prix[Math.floor(prix.length * 0.25)] : null,
    haut: prix.length ? prix[Math.floor(prix.length * 0.75)] : null,
    favTop: favs.length ? Math.round((favs.reduce((x, y) => x + y, 0) / favs.length) * 10) / 10 : 0,
    exemples: (items || []).slice().sort((a, b) => (b.favoris || 0) - (a.favoris || 0)).slice(0, 3).map((x) => ({ id: x.id, titre: x.titre, prix: x.prix, favoris: x.favoris, photo: x.photo, url: x.url })),
  };
}

/** Le suivi Shein allégé : produits vus dans les 10 derniers jours, 300 au plus. */
export function nettoyerShein(shein, maintenant) {
  const limite = Date.parse(maintenant) - 10 * 86400e3;
  const liste = Object.values(shein.produits || {}).filter((p) => Date.parse(p.vu) >= limite)
    .sort((a, b) => (b.vu || '').localeCompare(a.vu || '')).slice(0, 300);
  shein.produits = Object.fromEntries(liste.map((p) => [p.id, p]));
}
