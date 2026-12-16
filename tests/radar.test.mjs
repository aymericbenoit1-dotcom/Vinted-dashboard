import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/radar.js';

test('radar : extension, suivi des annonces de moins de 3 jours', async () => {
  const L = await import('../extension/logique.js');
  const t0 = '2026-12-16T10:00:00Z';
  const it = (id, fav, heuresAvant, extra = {}) => ({ id, title: `Robe satin ${id}`, price: { amount: '15.0' }, favourite_count: fav, user: { id: 7 }, photo: { url: 'p.jpg', high_resolution: { timestamp: (Date.parse(t0) - heuresAvant * 3600e3) / 1000 } }, ...extra });
  const radar = {};
  const annonces = [it(1, 12, 20), it(2, 2, 40), it(3, 50, 100), it(4, 9, 5, { user: { id: 123 } }), it(5, 1, 2, { price: { amount: '40' } })].map(L.annonceCatalogue);
  assert.equal(annonces[0].publie, '2026-12-15T14:00:00.000Z');
  const n = L.noterRecherche(radar, { id: 'r1', texte: 'robe satin', prixMax: 30 }, annonces, { moi: '123', maintenant: t0 });
  assert.equal(n, 2); // la 3 a plus de 3 jours, la 4 est à moi, la 5 dépasse le prix
  assert.deepEqual(Object.keys(radar.suivis).sort(), ['1', '2']);
  // 2 h plus tard : la fiche de la 1 a pris des favoris ; la 2 est vendue.
  const t1 = '2026-12-16T12:00:00Z';
  assert.deepEqual(L.aRevoir(radar, 10, t1).map((s) => s.id), ['1', '2']);
  L.releve(radar.suivis['1'], L.annonceCatalogue(it(1, 20, 22)), t1);
  L.releve(radar.suivis['2'], L.annonceCatalogue(it(2, 4, 42, { is_closed: true })), t1);
  assert.equal(radar.suivis['2'].fin.quoi, 'vendue');
  assert.equal(L.radarPermis({}, new Date(2026, 11, 16, 2)), false); // pas la nuit
  assert.equal(L.radarPermis({}, new Date(2026, 11, 16, 14)), true);
  assert.equal(L.radarPermis({ pause: { jusqua: '2999-01-01' } }, new Date(2026, 11, 16, 14)), false);
  // Côté Resold : le classement
  const a = R.analyser({ suivis: Object.values(radar.suivis), recherches: [{ id: 'r1', texte: 'robe satin' }], passes: radar.passes }, t1);
  assert.deepEqual(a.chauds.map((s) => s.id), ['1']);
  assert.equal(a.chauds[0].parJour, 21.8); // 20 favoris en 22 h
  assert.deepEqual(a.chauds[0].montee, { favoris: 8, parHeure: 4, heures: 2 });
  assert.deepEqual(a.partis.map((s) => s.id), ['2']);
  assert.equal(a.recherches[0].partis, 1);
  assert.equal(a.recherches[0].prixMedian, 15);
});

test('radar : mots pour Shein', () => {
  assert.equal(R.motsShein('Robe satin noire longue taille M neuve avec étiquette'), 'Robe satin noire longue');
  assert.match(R.lienShein('Robe satin'), /^https:\/\/fr\.shein\.com\/pdsearch\/Robe%20satin\/$/);
});
