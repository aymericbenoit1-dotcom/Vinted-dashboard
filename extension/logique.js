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
  };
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
  'Bonjour ! J’ai vu que {article} vous plaisait 😊 Il est toujours disponible, n’hésitez pas si vous avez une question !',
  'Bonjour 🙂 Merci pour le favori sur {article} ! Je peux vous faire un petit prix si vous êtes intéressé(e).',
  'Hello ! {article} vous a tapé dans l’œil ? Il est toujours là, je reste dispo pour toute question 😊',
];

/** Le message envoyé : une des formulations, au hasard, avec le nom de l'article. */
export function composerMessage(modeles, titre, alea = Math.random) {
  const liste = (modeles || []).map((m) => String(m).trim()).filter(Boolean);
  const choisis = liste.length ? liste : MESSAGES_DEFAUT;
  const m = choisis[Math.floor(alea() * choisis.length) % choisis.length];
  const nom = titre ? `« ${titre} »` : 'cet article';
  return m.replace(/\{article\}/g, nom);
}

/** Délai avant le prochain message, en secondes, entre min et max. */
export function delaiSuivant(min = 120, max = 180, alea = Math.random) {
  const a = Math.max(30, Math.min(min, max));
  const b = Math.max(a, max);
  return Math.round(a + alea() * (b - a));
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
