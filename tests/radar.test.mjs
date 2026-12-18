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
  assert.equal(L.radarPermis({}, new Date(2026, 11, 16, 8, 30)), false); // nuit jusqu'à 9 h
  assert.equal(L.radarPermis({}, new Date(2026, 11, 16, 23, 30)), true);
  const f = L.finDeNuit(new Date(2026, 11, 16, 3), () => 0.5);
  assert.equal(f.getHours(), 9); assert.equal(f.getMinutes(), 10);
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
  assert.equal(R.lienVinted({ url: '/items/12-robe' }), 'https://www.vinted.fr/items/12-robe');
  assert.equal(R.lienVinted({ url: 'https://www.vinted.fr/items/1' }), 'https://www.vinted.fr/items/1');
  assert.equal(R.lienVinted({ id: '7', url: null }), 'https://www.vinted.fr/items/7');
  assert.match(R.lienShein('Robe satin'), /^https:\/\/fr\.shein\.com\/pdsearch\/Robe%20satin\/$/);
});

test('radar : date inconnue, seulement les favoris gagnés pendant le suivi', async () => {
  const L = await import('../extension/logique.js');
  const m = '2026-12-16T22:00:00.000Z';
  const vieille = { id: 'v', r: 'r1', titre: 'Robe soirée', prix: 20, publie: null, vu1: '2026-12-16T21:00:00Z', rel: [['2026-12-16T21:00:00Z', 220]] };
  const suivie = { id: 's', r: 'r1', titre: 'Robe satin', prix: 14, publie: null, vu1: '2026-12-16T16:00:00Z', rel: [['2026-12-16T16:00:00Z', 150], ['2026-12-16T22:00:00Z', 156]] };
  const a = R.analyser({ suivis: [vieille, suivie], recherches: [{ id: 'r1', texte: 'robe' }] }, m);
  assert.deepEqual(a.chauds.map((s) => s.id), ['s']); // 220 ❤ vus une fois : rien à en dire
  assert.equal(a.chauds[0].parJour, 24); // +6 en 6 h
  assert.deepEqual(a.chauds[0].gagnes, { favoris: 6, heures: 6 });
  assert.equal(a.recherches[0].sansDate, 2);
  // L'extension relit d'abord les fiches sans date, et la fiche donne la date.
  const radar = { suivis: { v: { ...vieille, rel: [['2026-12-16T18:00:00Z', 220]] }, s: suivie } };
  assert.equal(L.aRevoir(radar, 1, m)[0].id, 'v');
  L.releve(radar.suivis.v, { favoris: 221, vues: 10, publie: '2026-11-20T10:00:00Z' }, m);
  assert.equal(radar.suivis.v.publie, '2026-11-20T10:00:00Z');
  L.nettoyerRadar(radar, m);
  assert.ok(!radar.suivis.v); // vieille de 3 semaines : oubliée
});

test('pause du radar : une session expirée (401) ne bloque qu’une heure', async () => {
  const L = await import('../extension/logique.js');
  const d = new Date('2026-12-18T13:11:00Z');
  const ancienne = { jusqua: '2026-12-19T13:11:00Z', raison: 'Vinted a refusé la recherche « robes de fête femme » (401) : radar arrêté 24 h par prudence.' };
  assert.equal(L.pauseSession(ancienne, new Date('2026-12-18T13:40:00Z')), false);
  assert.equal(L.pauseSession(ancienne, new Date('2026-12-18T21:43:00Z')), true);
  assert.equal(L.radarPermis({ pause: ancienne }, new Date(2026, 11, 18, 21, 43)), true);
  const refus = { le: d.toISOString(), statut: 403, jusqua: '2026-12-19T13:11:00Z', raison: '…' };
  assert.equal(L.pauseSession(refus, new Date('2026-12-18T21:43:00Z')), false);
  assert.equal(L.radarPermis({ pause: refus }, new Date('2026-12-18T21:43:00Z')), false);
});
