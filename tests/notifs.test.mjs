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
