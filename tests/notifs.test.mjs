// Tests du centre des notifications : node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../js/notifs.js';

test('notifications : familles, tri, non lues, 30 jours', () => {
  const journal = [
    { le: '2026-12-20T10:00:00Z', texte: 'Vendu sur Vinted : « Robe » à 25,00 € (article relié)' },
    { le: '2026-12-20T09:00:00Z', texte: 'Prix d’annonce suivi depuis Vinted : « Pull » 20 € → 18 €' },
    { le: '2026-12-19T09:00:00Z', texte: 'Radar : 4 nouvelles annonces en demande', type: 'radar' },
    { le: '2026-10-01T09:00:00Z', texte: 'Vendu sur Vinted : « Vieux »' },
  ];
  const pushs = [{ le: '2026-12-20T11:00:00Z', titre: 'Objectif atteint', corps: '10 ventes' }];
  const l = N.entrees(journal, pushs, '2026-12-20T12:00:00Z');
  assert.deepEqual(l.map((x) => x.cle), ['push', 'vente', 'prix', 'radar']);
  assert.equal(l[0].texte, 'Objectif atteint — 10 ventes');
  assert.equal(l[1].vue, 'articles');
  assert.equal(N.nonLues(l, '2026-12-19T12:00:00Z'), 2); // le prix est mineur
  assert.equal(N.nonLues(l, null), 3);
  assert.equal(N.jourLibelle('2026-12-20T08:00:00', new Date('2026-12-20T20:00:00')), 'Aujourd’hui');
  assert.equal(N.jourLibelle('2026-12-19T08:00:00', new Date('2026-12-20T20:00:00')), 'Hier');
});

test('notifications : messages et offres envoyés aux favoris depuis la dernière synchro', () => {
  assert.deepEqual(N.resumeFavoris({ envoyes: 40, offresEnvoyees: 2 }, {}), { textes: [], compteurs: { envoyes: 40, offres: 2 } });
  const r = N.resumeFavoris({ envoyes: 43, offresEnvoyees: 3 }, { envoyes: 40, offres: 2 });
  assert.deepEqual(r.textes.map((x) => x.texte), ['3 messages envoyés aux favoris', '1 offre envoyée aux favoris']);
  assert.equal(N.famille(r.textes[1]).cle, 'offre');
  assert.deepEqual(N.resumeFavoris({ envoyes: 5 }, { envoyes: 40, offres: 0 }).textes, []); // compteur remis à zéro : rien
});

test('statistiques des favoris : historique du PC, puis période sur le téléphone', async () => {
  const L = await import('../extension/logique.js');
  const SF = await import('../js/stats-favoris.js');
  const traites = {
    '11-500': { le: '2026-12-20T10:05:00', resultat: 'envoye', article: '500', depuis: '2026-12-20T09:00:00' },
    '12-500': { le: '2026-12-20T11:00:00', resultat: 'sans-objet', article: '500' },
    '13-600': { le: '2026-12-19T18:00:00', resultat: 'envoye' }, // ancienne note : annonce tirée de la clé, jour du message
    '14-600': { le: '2026-12-01T10:00:00', resultat: 'ignore-ancien' },
  };
  const file = [{ cle: '15-600', membre: '15', article: '600', depuis: '2026-12-21T08:00:00', ajoute: '2026-12-21T08:10:00' }];
  const offres = { '11-500': { le: '2026-12-21T09:00:00', resultat: 'envoye' } };
  const h = L.historiqueFavoris(traites, file, offres, { maintenant: '2026-12-21T12:00:00' });
  assert.deepEqual(h['2026-12-20'], { f: 2, m: 1, o: 0, a: { 500: 2 } });
  assert.deepEqual(h['2026-12-19'], { f: 1, m: 1, o: 0, a: { 600: 1 } });
  assert.deepEqual(h['2026-12-21'], { f: 1, m: 0, o: 1, a: { 600: 1 } });
  assert.ok(!h['2026-12-01']);
  const hier = SF.agreger(h, { debut: '2026-12-20', fin: '2026-12-20' }, '2026-12-21');
  assert.equal(hier.favoris, 2);
  const tout = SF.agreger(h, { debut: null, fin: '9999-12-31' }, '2026-12-21');
  assert.deepEqual([tout.favoris, tout.messages, tout.offres, tout.nbJours], [4, 2, 1, 3]);
  assert.deepEqual(tout.parAnnonce, [{ id: '500', favoris: 2 }, { id: '600', favoris: 2 }]);
  assert.equal(tout.meilleur.jour, '2026-12-20');
});

test('vente : phrase au hasard, jamais deux fois la même, « Et de {n}. » seulement à partir de la 2e', async () => {
  const VB = await import('../js/vente-boom.js');
  assert.equal(VB.phraseVente(1, () => 0), VB.PHRASES_VENTE[0]);
  assert.notEqual(VB.phraseVente(1, () => 0, VB.PHRASES_VENTE[0]), VB.PHRASES_VENTE[0]);
  assert.equal(VB.phraseVente(1, () => 0.999, null, 3), 'Et de 3.');
  assert.ok(!VB.phraseVente(1, () => 0.999, null, 1).includes('{n}'));
  assert.ok(!VB.PHRASES_VENTE.includes(VB.phraseVente(3, () => 0)));
  // Ancienne entrée avec emoji en tête : il devient l'icône.
  const [x] = N.entrees([{ le: '2026-12-21T10:00:00Z', texte: '💸 Ka-ching ! « Robe » vendue 25,00 €', type: 'vente' }], [], '2026-12-21T12:00:00Z');
  assert.deepEqual([x.cle, x.icone], ['vente', '💸']);
});

test('favoris d’un article : toutes ses annonces, même après la vente', async () => {
  const SF = await import('../js/stats-favoris.js');
  const h = { '2026-12-01': { f: 3, a: { 10: 2, 11: 1 } }, '2026-12-05': { f: 2, a: { 20: 2 } }, '2026-12-06': { f: 1, a: { 99: 1 } } };
  assert.deepEqual(SF.favorisArticle(h, [20, '10']), { favoris: 4, premier: '2026-12-01', dernier: '2026-12-05' });
  assert.deepEqual(SF.favorisArticle(h, ['x']), { favoris: 0, premier: null, dernier: null });
  assert.deepEqual(SF.favorisArticle(null, [10]), { favoris: 0, premier: null, dernier: null });
});

test('classement des plus vus : tri, filtre, sans vues écarté', async () => {
  const SF = await import('../js/stats-favoris.js');
  const l = [{ id: 'a', statut: 'en_vente', vues: 50, favoris: 5 }, { id: 'b', statut: 'vendu', vues: 120, favoris: 6 }, { id: 'c', statut: 'en_vente', vues: 50, favoris: 9 }, { id: 'd', statut: 'en_vente' }];
  assert.deepEqual(SF.classementVues(l).map((x) => x.id), ['b', 'c', 'a']);
  assert.deepEqual(SF.classementVues(l, 'en_vente').map((x) => x.id), ['c', 'a']);
  assert.equal(SF.classementVues(l, 'vendu')[0].taux, 0.05);
});

test('messages aux favoris arrêtés : ce que Resold affiche', () => {
  const h = (iso) => iso.slice(11, 16);
  assert.equal(N.blocageFavoris({ actif: true, blocage: null }, h), null);
  assert.equal(N.blocageFavoris({ actif: true, pause: true, blocage: { raison: 'boite' } }, h), null); // en pause : pas d'alerte
  const b = N.blocageFavoris({ actif: true, blocage: { raison: 'boite', depuis: '2026-12-21T22:41:00Z', reprise: '2026-12-21T23:11:00Z', essais: [{ adresse: 'www.vinted.fr/api/v2/inbox', statut: 404 }] } }, h);
  assert.equal(b.titre, 'Messages aux favoris arrêtés depuis 22:41');
  assert.match(b.afaire, /messagerie Vinted/);
  assert.match(b.reprise, /23:11/);
  assert.deepEqual(b.essais, ['www.vinted.fr/api/v2/inbox → réponse 404']);
  assert.match(N.blocageFavoris({ actif: true, blocage: { raison: 'session' } }, h).afaire, /Reconnecte-toi/);
});

test('favoris : premier jour d’envoi et nombre de jours', async () => {
  const SF = await import('../js/stats-favoris.js');
  assert.deepEqual(SF.debutMessages({ '2026-11-10': { f: 3, m: 0 }, '2026-11-12': { f: 2, m: 1 }, '2026-12-01': { m: 4 } }, '2026-12-23'), { le: '2026-11-12', jours: 42 });
  assert.equal(SF.debutMessages({}, '2026-12-23'), null);
});
