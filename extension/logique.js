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
  return { articles: (o.items || []).map((i) => String(i.item_id)), prix: Number.isFinite(prix) ? prix : null };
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

/**
 * Les favoris d'une page de notifications : celles dont le lien mène à
 * « /inbox/want_it?receiver_id=…&item_id=… » (quelqu'un a aimé ton article).
 */
export function favorisDepuis(notifications) {
  const res = [];
  for (const n of notifications || []) {
    if (!n || !n.link || !/want_it/.test(n.link)) continue;
    let u;
    try { u = new URL(n.link, 'https://www.vinted.fr'); } catch { continue; }
    const membre = u.searchParams.get('receiver_id');
    const article = u.searchParams.get('item_id') || (n.subject_id != null ? String(n.subject_id) : null);
    if (!membre || !article) continue;
    res.push({ cle: `${membre}-${article}`, membre, article, notification: String(n.id), depuis: n.updated_at || null });
  }
  return res;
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
