import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../js/taches.js';

test('tâches automatiques', () => {
  const ref = '2026-12-15';
  const articles = [
    { id: 'r', titre: 'Robe', statut: 'vendu', dateVente: '2026-12-15', aCommander: true, prixAchat: 12 },
    { id: 'p', titre: 'Pull', statut: 'en_vente', prixAffiche: 20, dateMiseEnLigne: '2026-11-10' },
    { id: 'n', titre: 'Nouvelle', statut: 'en_vente', origineAConfirmer: true, dateMiseEnLigne: ref },
    { id: 'c', titre: 'Jupe', statut: 'vendu', dateVente: '2026-12-14', coutAVenir: true },
  ];
  const direct = { ventes: [{ id: 'v1', titre: 'Robe', date: '2026-12-15T10:00:00Z', statut: 'En cours', etape: 'needs_action' }, { id: 'v2', titre: 'Vieux', date: '2026-12-01T10:00:00Z', statut: 'Terminée' }] };
  const t = T.tachesAuto({ articles, direct, plan: { actif: true, annoncesJour: 5 }, reglages: {}, ref });
  assert.deepEqual(t.map((x) => x.id), ['commander-r', 'expedier-v1', 'cout-c', 'trier', `publier-${ref}`, 'baisser-p']);
  assert.equal(t.find((x) => x.id === 'expedier-v1').echeance, '2026-12-22'); // 5 jours ouvrés après le mardi 15
  const b = T.badge(t, [{ fait: null, echeance: '2026-12-14' }], ref);
  assert.deepEqual(b, { urgentes: 2, total: 7 }); // le colis (7 jours) est « dans la semaine »
  assert.equal(t.find((x) => x.id === 'expedier-v1').groupe, 'semaine');
  // 3 jours avant la limite : urgent.
  const t2 = T.tachesAuto({ articles: [], direct, reglages: {}, ref: '2026-12-19' });
  assert.equal(t2.find((x) => x.id === 'expedier-v1').groupe, 'urgent');
  const t3 = T.tachesAuto({ articles: [], direct, reglages: {}, ref: '2026-12-18' });
  assert.equal(t3.find((x) => x.id === 'expedier-v1').groupe, 'semaine');
});

test('tâches à soi, répétées', () => {
  const ref = '2026-12-15';
  const t = { id: 'x', texte: 'Photos', echeance: '2026-12-15', repetition: 'semaine', fait: null };
  const c = T.cocher(t, ref);
  assert.equal(c.fait, null);
  assert.equal(c.echeance, '2026-12-22');
  assert.ok(T.cocher({ ...t, repetition: null }, ref).fait);
  assert.equal(T.prochaine('2026-12-31', 'mois', ref), '2027-01-28');
});

test('colis à expédier : seulement ceux qui ne sont pas partis, à la bonne date', () => {
  const ref = '2026-12-15';
  const ventes = [
    { id: 'a', titre: 'Envoyée', date: '2026-12-12T10:00:00Z', statut: 'Colis envoyé', etape: 'waiting' },
    { id: 'b', titre: 'Suivie, partie', date: '2026-12-12T10:00:00Z', aExpedier: false },
    { id: 'c', titre: 'À envoyer', date: '2026-12-12T10:00:00Z', aExpedier: true, limite: '2026-12-18T23:59:00+01:00' },
    { id: 'd', titre: 'Prolongée', date: '2026-12-10T10:00:00Z', aExpedier: true, limite: '2026-12-17T10:00:00Z' },
    { id: 'e', titre: 'Commande shipped', date: '2026-12-12T10:00:00Z', envoi: 'shipped' },
    { id: 'f', titre: 'Vieille mais suivie', date: '2026-11-20T10:00:00Z', aExpedier: true },
  ];
  const reglages = { taches: { delais: { d: '2026-12-22' } } };
  const t = T.tachesAuto({ articles: [], direct: { ventes }, reglages, ref }).filter((x) => x.id.startsWith('expedier'));
  assert.deepEqual(t.map((x) => x.id), ['expedier-f', 'expedier-c', 'expedier-d']); // le plus pressé d'abord
  assert.equal(t[1].echeance, '2026-12-18');
  assert.match(t[1].detail, /avant le ven\. 18 déc\./);
  assert.equal(t[2].echeance, '2026-12-22'); // prolongation notée, plus tardive que Vinted
  assert.match(t[2].detail, /prolongé/);
  assert.equal(T.ajouterJoursOuvres('2026-12-18', 1), '2026-12-21'); // vendredi → lundi
});

test('extension : statut d’envoi et date limite lus dans la commande', async () => {
  const L = await import('../extension/logique.js');
  const d = L.detailVente({ escrow_order: { items: [{ item_id: 1 }], status: 'shipped', transaction_status: 230, shipping_deadline: '2026-12-18T10:00:00Z', extension: { new_deadline: '2026-12-21T10:00:00Z' } } });
  assert.equal(d.envoi, 'shipped');
  assert.equal(d.limite, '2026-12-21T10:00:00Z');
  assert.equal(L.aExpedier({ ...d }), false);
  assert.equal(L.aExpedier({ envoi: 'payment_completed' }), true);
  assert.equal(L.aExpedier({ etape: 'waiting', statut: 'En cours' }), false);
  assert.equal(L.aExpedier({ etape: 'needs_action' }), true);
  assert.equal(L.aExpedier({ envoi: 'paid', annulee: '2026-12-14' }), false);
  assert.equal(L.chercherLimite({ created_at: '2026-12-01', price: 3 }), null);
});

test('annonces : republier, offre aux favoris, −10 % en dernier recours', () => {
  const ref = '2026-12-16';
  const articles = [
    { id: 'a', titre: 'Pull', statut: 'en_vente', prixAffiche: 20, prixAchat: 5, annonceVinted: 1 },
    { id: 'b', titre: 'Robe', statut: 'en_vente', prixAffiche: 30, prixAchat: 8, annonceVinted: 2 },
    { id: 'c', titre: 'Jupe', statut: 'en_vente', prixAffiche: 20, prixAchat: 5, annonceVinted: 3, republieLe: '2026-12-05' },
    { id: 'd', titre: 'Top', statut: 'en_vente', prixAffiche: 20, prixAchat: 5, annonceVinted: 4 },
  ];
  const annonces = [
    { id: 1, favoris: 0, vues: 12, publie: '2026-12-01T10:00:00' },
    { id: 2, favoris: 3, vues: 50, publie: '2026-12-01T10:00:00' },
    { id: 3, favoris: 0, vues: 5, publie: '2026-12-05T10:00:00' },
    { id: 4, favoris: 0, vues: 5, publie: '2026-12-14T10:00:00' },
  ];
  const t = T.tachesAuto({ articles, direct: { annonces }, reglages: {}, ref });
  assert.deepEqual(t.map((x) => x.id), ['republier-a', 'offre-b', 'baisser-c']);
  assert.match(t[1].detail, /27 €/);
  // Extension 0.12.11 : favoris connus → le PC envoie l'offre ; inconnus → baisse.
  const offre = (direct) => T.tachesAuto({ articles, direct: { annonces, ...direct }, reglages: {}, ref }).find((x) => x.id === 'offre-b');
  const auto = offre({ favoris: { connus: { 2: 3 } } });
  assert.equal(auto.action, 'offre-auto'); assert.equal(auto.vinted, '2'); assert.equal(auto.prix, 27); assert.equal(auto.connus, 3);
  assert.equal(offre({ favoris: { connus: {} } }).action, 'baisser');
  assert.match(offre({ favoris: { connus: { 2: 3 }, offresEnAttente: { 2: 3 } } }).detail, /en cours d’envoi/);
});

test('colis : photo, prix, conversation, même article vendu deux fois', () => {
  const ref = '2026-12-16';
  const ventes = [
    { id: 'a', titre: 'Pull bordeaux', date: '2026-12-09T10:00:00Z', aExpedier: true, prix: 18, photo: 'https://img/a.jpg', conversation: 555 },
    { id: 'b', titre: 'Pull bordeaux', date: '2026-12-11T10:00:00Z', aExpedier: true, prix: 20 },
  ];
  const articles = [{ id: 'x', titre: 'Pull bordeaux', statut: 'vendu', venteVinted: 'b', photoVinted: 'https://img/b.jpg' }];
  const t = T.tachesAuto({ articles, direct: { ventes }, reglages: {}, ref }).filter((x) => x.id.startsWith('expedier'));
  assert.equal(t[0].photo, 'https://img/a.jpg');
  assert.equal(t[0].lien, 'https://www.vinted.fr/inbox/555');
  assert.match(t[0].detail, /^Vendu le mer\. 9 déc\. · 18 € · /);
  assert.equal(t[1].photo, 'https://img/b.jpg');
  assert.equal(t[1].lien, null);
  assert.equal(t[0].jumeaux, 2);
});

test('tâches faites : ce qui disparaît passe en fait, jusqu’au lendemain', () => {
  const a = { id: 'expedier-1', titre: '📦 Expédier « Pull »', photo: 'p.jpg' };
  const b = { id: 'publier-x', titre: '✍️ Publier 2 annonces' };
  let j = T.journalFaites(null, [a, b], '2026-12-16', 't1');
  assert.equal(j.faites.length, 0);
  j = T.journalFaites(j, [b], '2026-12-16', 't2');
  assert.deepEqual(j.faites.map((f) => [f.id, f.le, f.photo]), [['expedier-1', 't2', 'p.jpg']]);
  j = T.journalFaites(j, [], '2026-12-16', 't3');
  assert.deepEqual(j.faites.map((f) => f.id), ['expedier-1', 'publier-x']);
  j = T.journalFaites(j, [b], '2026-12-16', 't4'); // revenue : plus faite
  assert.deepEqual(j.faites.map((f) => f.id), ['expedier-1']);
  assert.equal(T.journalFaites(j, [], '2026-12-17', 't5').faites.length, 0);
});

test('publier : compté aussi depuis les annonces Vinted du jour, plan démarré ou non', () => {
  const ref = '2026-12-16';
  const annonces = [{ id: 1, publie: '2026-12-16T09:00:00' }, { id: 2, publie: '2026-12-16T10:00:00' }, { id: 3, publie: '2026-12-15T10:00:00' }];
  const t = T.tachesAuto({ articles: [], direct: { annonces }, plan: { actif: false, annoncesJour: 5 }, reglages: {}, ref });
  const p = t.find((x) => x.id === `publier-${ref}`);
  assert.equal(p.titre, '✍️ Publier 3 annonces');
  assert.equal(p.detail, '2 / 5 publiées aujourd’hui');
});

test('repost : un article Shein vendu se remet en ligne 2 jours après', () => {
  const ref = '2026-12-19';
  const art = (id, titre, dateVente, extra = {}) => ({ id, titre, statut: 'vendu', origine: 'achat', prixVente: 25, dateVente, ...extra });
  const articles = [
    art('a', 'Robe satin noire', '2026-12-17'),
    art('b', 'Robe pull grise', '2026-12-18'), // trop tôt
    art('c', 'Robe longue', '2026-12-01'), // trop vieux
    art('d', 'Robe velours rouge', '2026-12-16'),
    art('e', 'Robe velours rouge', '2026-12-10'), // même titre : la dernière vente seule
    { ...art('f', 'Jean', '2026-12-16'), origine: 'perso' }, // pas Shein
    art('g', 'Robe bustier', '2026-12-15'),
    art('h', 'Robe fourreau', '2026-12-15', { repostLe: '2026-12-17' }),
  ];
  const direct = { annonces: [{ id: 9, titre: 'Robe bustier', etat: '', fermee: false }] }; // déjà remise en ligne
  const ids = T.repostsAFaire(articles, direct, ref).map((a) => a.id).sort();
  assert.deepEqual(ids, ['a', 'd']);
  const t = T.tachesAuto({ articles, direct, reglages: {}, ref }).filter((x) => x.id.startsWith('repost-'));
  assert.equal(t.length, 2);
  assert.equal(t.find((x) => x.cible === 'a').echeance, '2026-12-20');
});

test('repost : compté dans les annonces du jour, relié même avec un autre titre', () => {
  const ref = '2026-12-20';
  const articles = [
    { id: 'a', titre: 'Robe satin noire', statut: 'vendu', origine: 'achat', prixVente: 25, dateVente: '2026-12-17' },
    { id: 'b', titre: 'Robe pull', statut: 'vendu', origine: 'achat', prixVente: 18, dateVente: '2026-12-19' },
  ];
  const plan = { annoncesJour: 5 };
  const publier = T.tachesAuto({ articles, plan, reglages: {}, ref }).find((x) => x.id.startsWith('publier-'));
  assert.equal(publier.titre, '✍️ Publier 4 nouvelles annonces');
  assert.match(publier.detail, /\+ 1 repost à faire/);
  // Pour relier la nouvelle annonce : les ventes du jour comprises, la plus proche en prix d'abord.
  assert.deepEqual(T.repostsEnAttente(articles, ref, 18).map((a) => a.id), ['b', 'a']);
  assert.deepEqual(T.repostsEnAttente([{ ...articles[0], repostLe: '2026-12-18' }], ref).map((a) => a.id), ['a']); // noté « fait » : c'est ce repost qu'on relie
});

test('repost : « pas de repost » pour un achat unique', () => {
  const ref = '2026-12-19';
  const articles = [
    { id: 'p1', titre: 'Pull maille beige', statut: 'vendu', origine: 'achat', prixVente: 20, dateVente: '2026-12-16', sansRepost: true },
    { id: 'p2', titre: 'Pull maille beige', statut: 'vendu', origine: 'achat', prixVente: 20, dateVente: '2026-12-17' },
  ];
  assert.deepEqual(T.repostsAFaire(articles, null, ref), []);
  assert.deepEqual(T.repostsEnAttente(articles, ref), []);
  const publier = T.tachesAuto({ articles, plan: { annoncesJour: 5 }, reglages: {}, ref }).find((x) => x.id.startsWith('publier-'));
  assert.equal(publier.titre, '✍️ Publier 5 annonces');
});

test('offres en double : deux articles reliés à la même annonce ne font qu’une tâche', () => {
  const ref = '2026-12-20';
  const articles = [
    { id: 'a', titre: 'Blazer bordeaux cintrée à coupe élégante', statut: 'en_vente', prixAffiche: 30, prixAchat: 8, annonceVinted: '5' },
    { id: 'b', titre: 'Blazer bordeaux cintrée coupe élégante', statut: 'en_vente', prixAffiche: 30, prixAchat: 8, annonceVinted: '5' },
  ];
  const annonces = [{ id: '5', favoris: 34, vues: 300, publie: '2026-12-01T10:00:00' }];
  const offres = T.tachesAuto({ articles, direct: { annonces }, reglages: {}, ref }).filter((x) => x.id.startsWith('offre-'));
  assert.equal(offres.length, 1);
});

test('repost : un retard ancien ne vide pas les annonces du jour', () => {
  const ref = '2026-12-20';
  const v = (id, titre, dateVente) => ({ id, titre, statut: 'vendu', origine: 'achat', prixVente: 20, dateVente });
  const articles = [v('a', 'Robe a', '2026-12-17'), v('b', 'Robe b', '2026-12-15'), v('c', 'Robe c', '2026-12-14')];
  const t = T.tachesAuto({ articles, plan: { annoncesJour: 5 }, reglages: {}, ref });
  assert.equal(t.find((x) => x.id.startsWith('publier-')).titre, '✍️ Publier 4 nouvelles annonces');
  assert.equal(t.filter((x) => x.id.startsWith('repost-')).length, 3); // les tâches restent, sans réduire le compte
});

test('repost : la veille (2 jours après la vente), la tâche attend dans « Bientôt » sans réduire le compte du jour', () => {
  const articles = [{ id: 'r', titre: 'Robe courte noire velours', statut: 'vendu', origine: 'achat', prixVente: 40, dateVente: '2026-12-19' }];
  const veille = T.tachesAuto({ articles, plan: { annoncesJour: 5 }, reglages: {}, ref: '2026-12-21' });
  const r1 = veille.find((x) => x.id === 'repost-r');
  assert.equal(r1.groupe, 'bientot');
  assert.equal(r1.echeance, '2026-12-22');
  assert.match(r1.detail, /demain/);
  assert.equal(veille.find((x) => x.id.startsWith('publier-')).titre, '✍️ Publier 5 annonces');
  const jour = T.tachesAuto({ articles, plan: { annoncesJour: 5 }, reglages: {}, ref: '2026-12-22' });
  assert.equal(jour.find((x) => x.id === 'repost-r').groupe, 'jour');
  assert.equal(jour.find((x) => x.id.startsWith('publier-')).titre, '✍️ Publier 4 nouvelles annonces');
});
