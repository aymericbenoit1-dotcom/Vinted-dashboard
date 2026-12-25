// Tests de la logique de l'extension : node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../extension/logique.js';

test('ventes et annonces au format de Resold', () => {
  const v = L.venteDepuis({ transaction_id: 77, escrow_order_id: 5, title: 'Robe', price: { amount: '12.5', currency_code: 'EUR' }, date: '2026-12-10T10:00:00+01:00', status: 'Terminée', transaction_user_status: 'completed', conversation_id: 'c1' });
  assert.equal(v.id, '77');
  assert.equal(v.prix, 12.5);
  const a = L.annonceDepuis({ id: 9, title: 'Pull', price: { amount: '20.0' }, favourite_count: 11, view_count: 230, is_reserved: false, photos: [{ url: 'p.jpg' }] });
  assert.deepEqual([a.id, a.prix, a.favoris, a.vues, a.photo], ['9', 20, 11, 230, 'p.jpg']);
});

test('favoris : lecture des notifications, file sans doublon ni oubli', () => {
  const notifs = [
    { id: 'n3', link: 'https://www.vinted.fr/inbox/want_it?receiver_id=42&item_id=9', updated_at: '2026-12-14T10:00:00Z' },
    { id: 'n2', link: '/items/9', updated_at: '2026-12-14T09:00:00Z' },
    { id: 'n1', link: '/inbox/want_it?receiver_id=43&item_id=9', updated_at: '2026-12-14T08:00:00Z' },
  ];
  const fav = L.favorisDepuis(notifs);
  assert.deepEqual(fav.map((f) => f.cle), ['42-9', '43-9']);
  const file = []; const traites = {};
  L.ajouterAFile(file, traites, fav);
  assert.deepEqual(file.map((f) => f.cle), ['43-9', '42-9']); // le plus ancien d'abord
  L.ajouterAFile(file, traites, fav); // relu : pas de doublon
  assert.equal(file.length, 2);
  traites['43-9'] = { le: 'x', resultat: 'envoye' };
  file.shift();
  L.ajouterAFile(file, traites, fav); // déjà envoyé : ne revient pas
  assert.deepEqual(file.map((f) => f.cle), ['42-9']);
  const f2 = []; const t2 = {};
  L.ajouterAFile(f2, t2, fav, { ignorerAvant: '2026-12-14T09:30:00Z' });
  assert.deepEqual(f2.map((f) => f.cle), ['42-9']);
  assert.equal(t2['43-9'].resultat, 'ignore-ancien');
});

test('messages et délais', () => {
  assert.equal(L.composerMessage(['Coucou {article} !'], 'Robe satin'), 'Coucou cette robe !');
  assert.match(L.composerMessage([], ''), /cet article/i);
  for (let i = 0; i < 50; i++) { const d = L.delaiSuivant(120, 180); assert.ok(d >= 120 && d <= 180); }
  assert.equal(L.delaiSuivant(10, 20, () => 0), 30); // jamais sous 30 s
  assert.deepEqual(L.reglagesFavoris({ min: 120, max: 180, actif: true }), { min: 180, max: 360, actif: true }); // ancien défaut
  assert.deepEqual(L.reglagesFavoris({ min: 60, max: 90 }), { min: 60, max: 90 }); // choix personnel gardé
});

test('Resold : relier les ventes Vinted aux articles', async () => {
  const V = await import('../js/vinted.js');
  const articles = [
    { id: 'a', statut: 'en_vente', titre: 'Pull', marque: 'H&M', taille: 'M', couleur: 'Blanc' },
    { id: 'b', statut: 'en_vente', titre: 'Robe satin' },
    { id: 'c', statut: 'en_vente', titre: 'Jean' }, { id: 'd', statut: 'en_vente', titre: 'Jean' },
  ];
  const ventes = [
    { id: '1', titre: 'Pull H&M taille M blanc', statut: 'Terminée' }, // titre du générateur
    { id: '2', titre: 'Robe Satin', statut: 'Terminée' },
    { id: '3', titre: 'Jean', statut: 'Terminée' }, // deux articles possibles : à relier à la main
    { id: '4', titre: 'Robe satin', statut: 'Annulée' },
  ];
  const r = V.relierVentes(articles, ventes);
  assert.deepEqual(r.reliees.map((x) => `${x.vente.id}>${x.article.id}`), ['1>a', '2>b']);
  assert.deepEqual(r.aRelier.map((v) => v.id), ['3']);
  assert.equal(V.annonceDe(articles[0], [{ titre: 'Pull H&M taille M blanc', favoris: 3 }]).favoris, 3);
});

test('Resold : anciennes ventes et ventes déjà notées à la main', async () => {
  const V = await import('../js/vinted.js');
  const articles = [
    { id: 'v', statut: 'vendu', titre: 'Lot Lego', prixVente: 30, dateVente: '2026-12-02' },
    { id: 'w', statut: 'vendu', titre: 'Livre', prixVente: 8, dateVente: '2026-12-03' },
    { id: 'e', statut: 'en_vente', titre: 'Pull', dateMiseEnLigne: '2026-12-01' },
  ];
  const ventes = [
    { id: '1', titre: 'Lot de Lego Duplo', prix: 30, date: '2026-12-02T10:00:00Z', statut: 'Terminée' }, // même prix, même jour
    { id: '2', titre: 'Livre', prix: 9, date: '2026-12-03T10:00:00Z', statut: 'Terminée' }, // même titre
    { id: '3', titre: 'Mangas', prix: 52, date: '2026-11-25T10:00:00Z', statut: 'Terminée' }, // avant Resold
    { id: '4', titre: 'Jupe', prix: 10, date: '2026-12-10T10:00:00Z', statut: 'Terminée' },
  ];
  const r = V.relierVentes(articles, ventes, { depuis: V.debutResold(articles) });
  assert.deepEqual(r.dejaVendues.map((x) => `${x.vente.id}>${x.article.id}`), ['1>v', '2>w']);
  assert.deepEqual(r.aRelier.map((v) => v.id), ['4']);
});

test('Resold : titre ressemblant relié, sinon rien', async () => {
  const V = await import('../js/vinted.js');
  const arts = [{ id: 'p', statut: 'en_vente', titre: 'Pull beige col montant' }, { id: 'q', statut: 'en_vente', titre: 'Pull marron oversize' }];
  assert.equal(V.tresProche({ titre: 'Pull beige clair à col montant et manches longues' }, arts), null); // 3 mots sur 7 : trop loin
  assert.equal(V.tresProche({ titre: 'Pull beige col montant' }, arts).id, 'p');
  assert.equal(V.tresProche({ titre: 'Pull oversize marron chaud' }, arts).id, 'q');
});

test('Resold : annonces Vinted, vente par identifiant, port réparti', async () => {
  const V = await import('../js/vinted.js');
  const arts = [
    { id: 'r1', statut: 'en_vente', titre: 'Robe satin', prixAffiche: 30 },
    { id: 'r2', statut: 'en_vente', titre: 'Top', annonceVinted: '501', prixAffiche: 15 },
  ];
  const annonces = [
    { id: '500', titre: 'Robe Satin', prix: 30 },
    { id: '501', titre: 'Top court noir', prix: 12 }, // déjà relié, prix baissé sur Vinted
    { id: '502', titre: 'Jean', prix: 20 },
    { id: '503', titre: 'Brouillon', prix: 5, brouillon: true },
  ];
  const c = V.comparerAnnonces(arts, annonces);
  assert.deepEqual(c.liees.map((x) => `${x.annonce.id}>${x.article.id}`), ['500>r1']);
  assert.deepEqual(c.nouvelles.map((x) => x.id), ['502']);
  assert.deepEqual(c.prix.map((x) => `${x.article.id}=${x.prix}`), ['r2=12']);
  // La vente porte l'identifiant de l'annonce : reliée même si le titre a changé.
  const r = V.relierVentes(arts, [{ id: '9', titre: 'Titre modifié', articles: ['501'], statut: 'Terminée' }]);
  assert.equal(r.reliees[0].article.id, 'r2');
  assert.deepEqual(V.repartirCommande([10, 15, 5], 4.99, 1), [12, 18, 5.99]); // total 35,99 €
  assert.ok(V.aCompleter({ coutAVenir: true, statut: 'vendu' }) && !V.aCompleter({}));
});

test('Shein acheté après la vente : aucun achat compté avant la vente', async () => {
  const { assurerAchats } = await import('../js/achats.js');
  const V = await import('../js/vinted.js');
  let k = 0;
  const d = { articles: [{ id: 'g', titre: 'Gilet rose', statut: 'en_vente', origine: 'achat', prixAchat: null, coutAVenir: true, achatId: 'vieux' }], achats: [{ id: 'vieux', montantArticles: 0, fraisPort: 0, fraisProtection: 0 }] };
  assurerAchats(d, () => `id${k++}`);
  assert.equal(d.achats.length, 0); // l'achat vide d'une ancienne version est retiré
  assert.equal(d.articles[0].achatId, undefined);
  assert.equal(V.aCompleter(d.articles[0]), false); // en vente : rien à compléter
  assert.equal(V.aCompleter({ ...d.articles[0], statut: 'vendu' }), true); // vendu : son coût est demandé
});

test('extension : prix réellement payé dans le détail de la commande', async () => {
  const L = await import('../extension/logique.js');
  const d = L.detailVente({ escrow_order: { items: [{ item_id: 501 }], payment_data: { items_price: { price: { amount: '30.0' } }, shipment_price: { price: { amount: '2.88' } } } } });
  assert.deepEqual(d, { articles: ['501'], prix: 30 });
  assert.deepEqual(L.detailVente({}), { articles: [], prix: null });
  assert.deepEqual(L.detailVente({ escrow_order: { items: [{ item_id: 501 }] } }), { articles: ['501'], prix: null });
});

test('Resold : pas de mauvais article vendu, annonces supprimées', async () => {
  const V = await import('../js/vinted.js');
  const arts = [
    { id: 'sup', statut: 'en_vente', titre: 'Pull beige col montant', annonceVinted: '700' }, // supprimé sur Vinted
    { id: 'ok', statut: 'en_vente', titre: 'Robe', annonceVinted: '701' },
  ];
  // Vente d'une autre annonce (702) au titre ressemblant : ne doit PAS toucher « sup ».
  const r = V.relierVentes(arts, [{ id: '9', titre: 'Pull beige col montant', articles: ['702'], statut: 'Terminée' }]);
  assert.equal(r.reliees.length, 0);
  assert.deepEqual(r.aRelier.map((v) => v.id), ['9']);
  // Annonce 700 absente du dressing, sans vente : supprimée sur Vinted.
  const s = V.annoncesSupprimees(arts, [{ id: '701', titre: 'Robe' }], []);
  assert.deepEqual(s.map((a) => a.id), ['sup']);
  assert.deepEqual(V.annoncesSupprimees(arts, [], []), []); // dressing non lu : rien
});

test('favoris : une notification regroupée et mise à jour n’est pas « déjà vue »', async () => {
  const L = await import('../extension/logique.js');
  const avant = { id: 'n1', updated_at: '2026-12-14T08:00:00Z', link: '/inbox/want_it?receiver_id=43&item_id=9' };
  const apres = { ...avant, updated_at: '2026-12-15T09:00:00Z', link: '/inbox/want_it?receiver_id=44&item_id=9' };
  assert.notEqual(L.cleNotif(avant), L.cleNotif(apres));
  const a = L.apercuNotifs([apres, { id: 'x', entry_type: 7, link: 'https://www.vinted.fr/items/123-robe?ref=4' }]);
  assert.deepEqual(a.map((x) => [x.favori, x.lien]), [[true, '/inbox/want_it?receiver_id=…&item_id=…'], [false, '/items/#-robe?ref=…']]);
});

test('favoris : le lien de l’API « vintedfr://messaging?item_id&user_id » (type 20)', async () => {
  const L = await import('../extension/logique.js');
  const fav = L.favorisDepuis([
    { id: 'a', entry_type: 20, link: 'vintedfr://messaging?item_id=9&user_id=55&portal=fr', updated_at: '2026-12-16T11:55:00Z' },
    { id: 'b', entry_type: 290, link: 'vintedfr://user/leave_transaction_feedback?transaction_id=3' },
    { id: 'c', entry_type: 20, link: 'vintedfr://messaging?item_id=9&user_id=123&portal=fr' },
  ], '123');
  assert.deepEqual(fav.map((f) => [f.membre, f.article]), [['55', '9']]);
});

test('favoris : message naturel, nom court de l’article', async () => {
  const L = await import('../extension/logique.js');
  assert.equal(L.nomCourt('Pull femme ample en maille épaisse col rond'), 'ce pull');
  assert.equal(L.nomCourt('Ensemble femme marron côtelé'), 'cet ensemble');
  assert.equal(L.nomCourt('Chaussons femme noirs fourrés'), 'ces chaussons');
  assert.equal(L.nomCourt('Robe femme rayée'), 'cette robe');
  assert.equal(L.nomCourt('Lot divers'), 'cet article');
  const m = L.composerMessage(['Hello ! {article} vous a tapé dans l’œil ? Il est toujours là, je reste dispo pour toute question 😊'], 'Robe satin noire', () => 0);
  assert.equal(m, 'Hello, cette robe vous a tapé dans l’œil ? Toujours dispo, et je reste là si vous avez une question 😊'); // ancien modèle remplacé
  assert.doesNotMatch(L.composerMessage(null, 'Robe satin noire longue fendue taille M', () => 0), /«|satin/);
});

test('date de publication d\'une annonce', () => {
  const t = Math.floor(Date.UTC(2026, 11, 3, 18) / 1000);
  assert.equal(L.datePublication({ photos: [{ high_resolution: { timestamp: t } }] }), '2026-12-03T18:00:00.000Z');
  assert.equal(L.datePublication({ created_at_ts: '2026-12-01T10:00:00+01:00', photos: [{ high_resolution: { timestamp: t } }] }), '2026-12-01T09:00:00.000Z');
  assert.equal(L.datePublication({ photos: [] }), null);
  assert.equal(L.annonceDepuis({ id: 1, photos: [{ high_resolution: { timestamp: t } }] }).publie, '2026-12-03T18:00:00.000Z');
});

test('radar : adresse de recherche apprise du site, bilan de chaque recherche', () => {
  assert.equal(L.rechercheDecouverte({}), null);
  const dec = {
    'GET /api/v2/catalog/items': { methode: 'GET', chemin: '/api/v2/catalog/items', requete: ['page', 'search_text', 'order'], statut: 200, champs: ['items', 'pagination'], vu: 3 },
    'GET /api/v2/items/{id}': { methode: 'GET', chemin: '/api/v2/items/{id}', requete: ['search_text'], statut: 200, champs: ['item'], vu: 9 },
    'GET api.vinted.fr/search': { methode: 'GET', chemin: 'api.vinted.fr/search', requete: ['search_text'], statut: 404, champs: ['items'], vu: 9 },
  };
  assert.equal(L.rechercheDecouverte(dec), 'www.vinted.fr/api/v2/catalog/items');
  assert.equal(L.urlRecherche('robe noel', 20, 'exemple.vinted.fr/x'), 'https://exemple.vinted.fr/x?page=1&per_page=96&search_text=robe+noel&order=newest_first&price_to=20');
  const m = '2026-12-16T18:00:00.000Z';
  assert.deepEqual(L.bilanRecherche(404, null, m), { le: m, statut: 404, echec: true });
  const b = L.bilanRecherche(200, [{ publie: '2026-12-15T10:00:00Z' }, { publie: '2026-12-01T10:00:00Z' }, { publie: null }], m);
  assert.deepEqual([b.resultats, b.recentes, b.sansDate], [3, 1, 1]);
});

test('messages types : la liste jamais retouchée suit les nouveaux messages', () => {
  assert.equal(L.MESSAGES_DEFAUT.length, 10);
  assert.deepEqual(L.modelesEffectifs(L.MESSAGES_DEFAUT.slice(0, 4)), L.MESSAGES_DEFAUT); // liste de la 0.12.3 → les 10
  assert.ok(L.MESSAGES_DEFAUT.every((m) => m.includes('{article}')));
  for (const m of L.MESSAGES_DEFAUT) assert.doesNotMatch(L.composerMessage([m], 'Pull femme ample'), /\{|undefined/);
  assert.deepEqual(L.modelesEffectifs(L.MESSAGES_DEFAUT.slice(0, 3)), L.MESSAGES_DEFAUT);
  assert.deepEqual(L.modelesEffectifs(['Mon message à moi {article}']), ['Mon message à moi {article}']);
  assert.equal(L.composerMessage([L.MESSAGES_DEFAUT[3]], 'Robe satin noire'), 'Bonjour, je vois que cette robe vous plaît 😊 Je déménage bientôt et j’essaie d’alléger mon dressing avant de partir, donc je peux vous faire une petite remise si ça vous dit');
  // Plus naturels : ni deux-points, ni cœur ; l'ancienne liste type passe d'office à la nouvelle.
  for (const m of [...L.MESSAGES_DEFAUT, ...L.MESSAGES_OFFRE]) assert.doesNotMatch(m, /:|❤|!/);
  const ancienneListe = ['Bonjour ! J’ai vu que {article} vous plaisait 😊 Toujours disponible, n’hésitez pas si vous avez une question !', 'Hello ! Merci pour le petit cœur sur {article} ❤️ J’accepte volontiers les offres raisonnables, n’hésitez pas !'];
  assert.deepEqual(L.modelesEffectifs(ancienneListe), [L.MESSAGES_DEFAUT[0], L.MESSAGES_DEFAUT[9]]);
});

test('favori sans objet : annonce vendue ou retirée, pas de message', () => {
  const annonces = [{ id: '1', fermee: false }, { id: '2', fermee: true }];
  assert.equal(L.favoriSansObjet(annonces, 1), null);
  assert.equal(L.favoriSansObjet(annonces, '2'), 'annonce vendue ou fermée');
  assert.equal(L.favoriSansObjet(annonces, '3'), 'annonce retirée');
  assert.equal(L.favoriSansObjet([], '3'), null); // dressing inconnu : on tente
  assert.ok(L.echecIntrouvable({ erreur: 'Vinted a répondu 404.' }));
  assert.ok(!L.echecIntrouvable({ erreur: 'Vinted a répondu 500.' }));
});

test('offre aux favoris : membres connus, pas de doublon, message avec les prix', () => {
  const traites = { '11-500': { resultat: 'envoye' }, '12-500': { resultat: 'ignore-ancien' }, '13-600': {}, '1-2-500': {} };
  const file = [{ cle: '14-500', membre: '14', article: '500' }];
  assert.deepEqual(L.membresFavoris(traites, file, 500).sort(), ['1-2', '11', '12', '14']);
  assert.deepEqual(L.favorisConnus(traites, file, ['500', '600', '700']), { 500: 4, 600: 1 });
  const maintenant = '2026-12-19T10:00:00Z';
  const o = L.offresAEnvoyer({ membres: ['11', '12'], article: '500', prix: 18, ancien: 20, offresFaites: { '12-500': { le: '2026-12-15T10:00:00Z' } }, maintenant });
  assert.deepEqual(o.map((x) => x.cle), ['offre-11-500']);
  assert.deepEqual(L.offresAEnvoyer({ membres: ['11'], article: '500', prix: 18, ancien: 20, file: o, maintenant }), []);
  for (let i = 0; i < L.MESSAGES_OFFRE.length; i++) {
    const m = L.composerOffre('Blazer noir femme', 18.5, 20, () => i / L.MESSAGES_OFFRE.length);
    assert.match(m, /18,50 €/); assert.match(m, /20 €/); assert.match(m, /blazer/i); assert.doesNotMatch(m, /\{|undefined|NaN/);
  }
});

test('déjà en contact avec un favori : pas de message automatique', () => {
  const boite = L.conversationsBoite({ conversations: [
    { id: 1, opposite_user: { id: 11 }, updated_at: '2026-12-20T10:00:00Z' },
    { id: 2, opposite_user: { id: 12 }, updated_at: '2026-12-18T09:01:00Z' },
  ] });
  assert.deepEqual(boite.map((c) => c.membre), ['11', '12']);
  assert.equal(L.conversationsBoite({ autre: [] }), null); // format inconnu : illisible, rien n'est envoyé
  // La personne t'a écrit (aucun message automatique encore) : on s'abstient.
  assert.equal(L.dejaEnContact(boite, '11', null), true);
  // Personne inconnue de ta boîte : le message part.
  assert.equal(L.dejaEnContact(boite, '99', null), false);
  // Seul ton message automatique est là (conversation pas bougée depuis) : l'offre peut partir.
  const traites = { '12-500': { resultat: 'envoye', le: '2026-12-18T09:00:00Z' }, '12-501': { resultat: 'ignore-ancien', le: '2026-12-19T09:00:00Z' } };
  assert.equal(L.dernierAutoVers('12', traites, {}), '2026-12-18T09:00:00Z');
  assert.equal(L.dejaEnContact(boite, '12', L.dernierAutoVers('12', traites, {})), false);
  // Elle a répondu à ton message automatique (ou toi à elle) : plus rien d'automatique.
  assert.equal(L.dejaEnContact(boite, '12', '2026-12-17T09:00:00Z'), true);
  assert.equal(L.dernierAutoVers('1-2', { '1-2-500': { resultat: 'envoye', le: 'x' } }, {}), 'x');
  // Dans la conversation : le membre a-t-il écrit ?
  const conv = { conversation: { messages: [{ entity_type: 'message', entity: { user_id: 7, body: 'Bonjour' } }, { entity_type: 'message', entity: { user_id: 11, body: 'Dispo ?' } }] } };
  assert.equal(L.membreAEcrit(conv, '11'), true);
  assert.equal(L.membreAEcrit(conv, '12'), false);
  assert.equal(L.membreAEcrit(null, '11'), false);
});

test('boîte de réception : adresse apprise du site', () => {
  assert.equal(L.boiteDecouverte({}), null);
  const dec = {
    'GET /api/v2/conversations/{id}': { methode: 'GET', chemin: '/api/v2/conversations/{id}', statut: 200, champs: ['conversation'], vu: 9 },
    'GET /api/v2/inbox': { methode: 'GET', chemin: '/api/v2/inbox', statut: 200, champs: ['conversations', 'pagination'], vu: 2 },
    'GET api.vinted.fr/x': { methode: 'GET', chemin: 'api.vinted.fr/x', statut: 404, champs: ['conversations'], vu: 9 },
  };
  assert.equal(L.boiteDecouverte(dec), 'www.vinted.fr/api/v2/inbox');
  assert.equal(L.urlBoite('www.vinted.fr/api/v2/inbox', 2), 'https://www.vinted.fr/api/v2/inbox?page=2&per_page=20');
});

test('radar Shein : pages en rotation, suivi, robes à vérifier sur Vinted', () => {
  assert.equal(L.choisirPagesShein({}, 0).length, 3);
  assert.deepEqual(L.choisirPagesShein({}, 0).map((p) => p.libelle), ['robe longue', 'robe mini', 'robe bustier']);
  assert.deepEqual(L.choisirPagesShein({ shein: { recherches: ['robe satin'] } }, 5).map((p) => p.url), ['https://fr.shein.com/pdsearch/robe%20satin/']);
  assert.equal(L.pageShein('https://exemple.com/x'), null);
  assert.equal(L.pageShein({ url: 'https://fr.shein.com/pdsearch/robe/?filtre=ue', ue: true }).ue, true);
  assert.equal(L.motsShein('SHEIN Privé Robe longue moulante à col bénitier en satin'), 'robe longue moulante bénitier');
  const sh = {};
  const m = '2026-12-22T10:00:00.000Z';
  L.noterShein(sh, { cle: 'robe longue', libelle: 'robe longue', ue: true }, [
    { id: '11', titre: 'Robe longue satin', prix: 13.99, note: 4.8 },
    { id: '12', titre: 'Robe mini', prix: 24 },
    { id: '13', titre: 'Robe dentelle', prix: 12, note: 3.9 },
    { id: '14', titre: 'sans prix' },
  ], m);
  assert.deepEqual(Object.keys(sh.produits).sort(), ['11', '12', '13']);
  assert.equal(sh.produits['11'].ue, true);
  assert.equal(sh.pages['robe longue'].lus, 4);
  // Fourchette 10-16 € et note minimale 4,5 : seule la robe satin est à vérifier.
  assert.deepEqual(L.candidatsVerif(sh, { shein: { noteMin: 4.5 } }, m).map((p) => p.id), ['11']);
  sh.produits['11'].vinted = { le: m };
  assert.deepEqual(L.candidatsVerif(sh, { shein: { noteMin: 4.5 } }, m), []); // déjà vérifiée il y a moins de 3 jours
  const b = L.bilanVinted([{ prix: 30, favoris: 5 }, { prix: 40, favoris: 20 }, { prix: 35, favoris: 1 }], 'robe longue satin', m);
  assert.deepEqual([b.n, b.mediane, b.favTop], [3, 35, 8.7]);
  assert.equal(b.exemples[0].prix, 40);
});

test('résumé du PC : redéposé seulement s’il a changé, sauf urgence', async () => {
  const L = await import('../extension/logique.js');
  const r = { maj: 'a', etat: 'ok', ventes: [{ id: 'v1', statut: 'Payé' }], favoris: { envoyes: 3, ajoutesCetteSynchro: 1 } };
  const e = L.empreinteResume(r);
  assert.equal(L.empreinteResume({ ...r, maj: 'b', favoris: { envoyes: 3, ajoutesCetteSynchro: 0 } }), e);
  const t0 = Date.parse('2026-12-22T12:00:00Z');
  const dernier = { le: '2026-12-22T12:00:00Z', empreinte: e, urgence: L.urgenceResume(r) };
  assert.equal(L.fautDeposer({ empreinte: e, urgence: dernier.urgence, dernier }, t0 + 5 * 60000), false);
  const e2 = L.empreinteResume({ ...r, favoris: { envoyes: 4 } });
  assert.equal(L.fautDeposer({ empreinte: e2, urgence: dernier.urgence, dernier }, t0 + 5 * 60000), false);
  assert.equal(L.fautDeposer({ empreinte: e2, urgence: dernier.urgence, dernier }, t0 + 10 * 60000), true);
  assert.equal(L.fautDeposer({ empreinte: e, urgence: dernier.urgence, dernier }, t0 + 30 * 60000), true);
  const u = L.urgenceResume({ ...r, ventes: [...r.ventes, { id: 'v2' }] });
  assert.equal(L.fautDeposer({ empreinte: e2, urgence: u, dernier }, t0 + 60000), true);
  assert.equal(L.fautDeposer({ empreinte: e, urgence: L.urgenceResume({ ...r, etat: 'reconnecter' }), dernier }, t0 + 60000), true);
});

test('résumé du PC : une nouvelle annonce part tout de suite', async () => {
  const L = await import('../extension/logique.js');
  const r = { etat: 'ok', ventes: [], annonces: [{ id: '1', favoris: 2 }] };
  assert.notEqual(L.urgenceResume(r), L.urgenceResume({ ...r, annonces: [...r.annonces, { id: '2' }] }));
  assert.equal(L.urgenceResume(r), L.urgenceResume({ ...r, annonces: [{ id: '1', favoris: 5 }] }));
});

test('statsOffres : offres envoyées et en attente, par annonce', async () => {
  const L = await import('../extension/logique.js');
  const m = '2026-12-23T18:00:00.000Z';
  const r = L.statsOffres({
    'a-1': { le: '2026-12-23T10:00:00.000Z', resultat: 'envoye', article: '1', prix: 40, ancien: 45 },
    'b-1': { le: '2026-12-22T10:00:00.000Z', resultat: 'envoye', article: '1', prix: 41, ancien: 46 },
    'c-1': { le: '2026-12-23T11:00:00.000Z', resultat: 'introuvable', article: '1' },
    'd-2': { le: '2026-10-01T10:00:00.000Z', resultat: 'envoye', article: '2', prix: 30 },
  }, [{ type: 'offre', article: '1', prix: 40, ancien: 45 }, { type: 'offre', article: '3', prix: 20, ancien: 25 }, { cle: 'x', article: '3' }], { 1: 'Robe A' }, { maintenant: m });
  assert.deepEqual(r['1'], { titre: 'Robe A', envoyees: 2, enAttente: 1, introuvables: 1, prix: 40, ancien: 45, derniere: '2026-12-23T10:00:00.000Z' });
  assert.equal(r['2'], undefined);
  assert.equal(r['3'].enAttente, 1);
});

test('offreDepassee : prix changé depuis la demande', () => {
  assert.equal(L.offreDepassee({ prix: 45 }, { prix: 40, ancien: 45 }), null);
  assert.match(L.offreDepassee({ prix: 35 }, { prix: 40, ancien: 45 }), /déjà à 35/);
  assert.match(L.offreDepassee({ prix: 42 }, { prix: 40, ancien: 45 }), /passé de 45 € à 42 €/);
  assert.equal(L.offreDepassee(null, { prix: 40, ancien: 45 }), null);
});
