// Centre des notifications : ce qui s'est passé, au même endroit. Module pur.
// Sources : le journal Vinted (ventes, annonces, reposts…), les notifications
// reçues sur le téléphone (gardées par le service worker), et les résumés que
// Resold note à chaque synchro (messages aux favoris, offres, radar).

/** Les familles, par ordre de vérification : icône, nom, vue à ouvrir, importance. */
const FAMILLES = [
  { cle: 'annulee', icone: '⚠️', re: /Vente annulée/i, vue: 'articles' },
  { cle: 'vente', icone: '💰', re: /^Vendu|Vente Vinted ajoutée/i, vue: 'articles' },
  { cle: 'repost', icone: '🔁', re: /Repost|republiée/i, vue: 'articles' },
  { cle: 'annonce', icone: '🆕', re: /Annonce Vinted ajoutée/i, vue: 'articles' },
  { cle: 'visible', icone: '👁️', re: /masquée|de nouveau visible/i, vue: 'articles' },
  { cle: 'offre', icone: '🏷️', re: /offre/i, vue: null },
  { cle: 'favoris', icone: '💬', re: /favori/i, vue: null },
  { cle: 'radar', icone: '🔥', re: /Radar/i, vue: 'radar' },
  { cle: 'prix', icone: '💶', re: /Prix d’annonce|Prix de vente corrigé/i, vue: 'articles', mineur: true },
  { cle: 'doublon', icone: '🧹', re: /Doublon/i, vue: null, mineur: true },
];

/** La famille d'une entrée du journal, d'après son type noté ou son texte. */
export function famille(entree) {
  if (entree.source === 'push') return { cle: 'push', icone: '🔔', vue: null };
  const f = FAMILLES.find((x) => x.cle === entree.type) || FAMILLES.find((x) => x.re.test(entree.texte || ''));
  return f ? { cle: f.cle, icone: f.icone, vue: f.vue, mineur: !!f.mineur } : { cle: 'autre', icone: '•', vue: null };
}

/** Toutes les notifications, de la plus récente à la plus ancienne, sur `jours` jours. */
export function entrees(journal, pushs, maintenant = new Date().toISOString(), jours = 30) {
  const limite = Date.parse(maintenant) - jours * 86400e3;
  const liste = [
    ...(journal || []).map((x) => ({ ...x, source: 'journal' })),
    ...(pushs || []).map((x) => ({ le: x.le, texte: x.corps ? `${x.titre} — ${x.corps}` : x.titre, source: 'push' })),
  ].filter((x) => x && x.le && x.texte && Date.parse(x.le) >= limite);
  return liste.sort((a, b) => b.le.localeCompare(a.le)).map((x) => {
    const f = { ...x, ...famille(x) };
    // Une vente commence par son emoji tiré au hasard (« 💥 BOOM ! … ») : il devient l'icône.
    const m = f.cle === 'vente' && /^(\p{Extended_Pictographic}[\u{FE0F}\u{200D}\p{Extended_Pictographic}]*)\s+(.+)$/u.exec(f.texte);
    return m ? { ...f, icone: m[1], texte: m[2] } : f;
  });
}

/** Non lues : arrivées après la dernière ouverture du centre (les mineures ne comptent pas). */
export const nonLues = (liste, vu) => liste.filter((x) => !x.mineur && (!vu || x.le > vu)).length;

/** Le jour d'une entrée, pour les regrouper : « Aujourd'hui », « Hier », ou la date. */
export function jourLibelle(iso, maintenant = new Date()) {
  const d = new Date(iso);
  const jour = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ecart = Math.round((jour(maintenant) - jour(d)) / 86400e3);
  if (ecart === 0) return 'Aujourd’hui';
  if (ecart === 1) return 'Hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

/**
 * Ce qui a changé côté PC depuis la dernière synchro : messages et offres
 * envoyés aux favoris. Renvoie les textes à noter et les nouveaux compteurs.
 */
export function resumeFavoris(favoris, compteurs = {}) {
  const textes = [];
  if (!favoris) return { textes, compteurs };
  const suivant = { envoyes: favoris.envoyes || 0, offres: favoris.offresEnvoyees || 0 };
  // Premier passage : on prend les compteurs tels quels, sans tout annoncer d'un coup.
  if (compteurs.envoyes === undefined) return { textes, compteurs: suivant };
  const m = suivant.envoyes - compteurs.envoyes;
  const o = suivant.offres - (compteurs.offres || 0);
  if (m > 0) textes.push({ type: 'favoris', texte: `${m} message${m > 1 ? 's' : ''} envoyé${m > 1 ? 's' : ''} aux favoris` });
  if (o > 0) textes.push({ type: 'offre', texte: `${o} offre${o > 1 ? 's' : ''} envoyée${o > 1 ? 's' : ''} aux favoris` });
  return { textes, compteurs: suivant };
}

/**
 * Messages aux favoris arrêtés (déposé par le PC, extension 0.13.4) : ce qu'il
 * faut afficher. `heure(iso)` formate une heure. null si rien n'est arrêté.
 */
export function blocageFavoris(fav, heure) {
  const b = fav && fav.actif && !fav.pause && fav.blocage;
  if (!b || !b.raison) return null;
  const depuis = b.depuis ? heure(b.depuis) : null;
  const reprise = b.reprise ? heure(b.reprise) : null;
  const titre = `Messages aux favoris arrêtés${depuis ? ` depuis ${depuis}` : ''}`;
  if (b.raison === 'boite') {
    return {
      titre,
      pourquoi: 'Le PC n’arrive pas à lire ta boîte de réception Vinted. Sans elle, il ne peut pas savoir si la personne te parle déjà, alors il n’écrit à personne.',
      afaire: 'Sur le PC, ouvre ta messagerie Vinted dans Chrome (une fois suffit) : l’extension apprend l’adresse que le site utilise, et les messages repartent tout seuls.',
      reprise: reprise ? `Nouvel essai vers ${reprise}. Rien n’est perdu, les favoris attendent dans la file.` : 'Rien n’est perdu, les favoris attendent dans la file.',
      essais: (b.essais || []).map((x) => `${x.adresse} → ${x.statut === 200 ? `réponse sans conversations${x.champs && x.champs.length ? ` (${x.champs.join(', ')})` : ''}` : `réponse ${x.statut || 'vide'}`}`),
    };
  }
  return {
    titre,
    pourquoi: b.raison === 'session' ? 'Ta connexion Vinted a expiré sur le PC.' : 'Aucun onglet Vinted ouvert et prêt sur le PC.',
    afaire: b.raison === 'session' ? 'Reconnecte-toi sur vinted.fr dans Chrome, sur le PC.' : 'Ouvre vinted.fr dans Chrome sur le PC (ou recharge l’onglet).',
    reprise: reprise ? `Nouvel essai vers ${reprise}. Rien n’est perdu.` : 'Rien n’est perdu.',
    essais: [],
  };
}
