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

test('radar : date par numéro d’annonce (repères des passages)', async () => {
  const L = await import('../extension/logique.js');
  const radar = {};
  assert.equal(L.noterEtalon(radar, [{ id: '1000' }, { id: '990' }], '2026-12-19T10:00:00Z'), 1000);
  assert.equal(L.dateParNumero('995', radar.etalons), null); // un seul repère : rien
  L.noterEtalon(radar, [{ id: '1400' }], '2026-12-19T14:00:00Z'); // 100 numéros par heure
  assert.equal(L.noterEtalon(radar, [{ id: '1300' }], '2026-12-19T15:00:00Z'), null); // pas plus récent : ignoré
  assert.equal(L.dateParNumero('1200', radar.etalons), '2026-12-19T12:00:00.000Z');
  assert.equal(L.dateParNumero('800', radar.etalons), '2026-12-19T08:00:00.000Z'); // avant le 1er repère : au rythme moyen
  assert.equal(L.dateParNumero('1500', radar.etalons), '2026-12-19T14:00:00Z');
  // Numéros qui ne croissent pas avec le temps : on ne devine rien.
  assert.equal(L.dateParNumero('5', [['2026-12-19T10:00:00Z', 10], ['2026-12-19T11:00:00Z', 9]]), null);
  // Une annonce sans date en reçoit une, et une trop vieille n'entre pas.
  radar.suivis = { 1100: { id: '1100', rel: [['2026-12-19T14:00:00Z', 0]] } };
  assert.equal(L.daterSuivis(radar), 1);
  assert.equal(radar.suivis['1100'].publie, '2026-12-19T11:00:00.000Z');
  assert.ok(radar.suivis['1100'].estime);
  L.noterRecherche(radar, { id: 'r', texte: 'robe' }, [{ id: '1350', favoris: 4 }, { id: '100', favoris: 9 }, { id: '7', favoris: 90, publie: '2026-12-10T10:00:00Z' }], { maintenant: '2026-12-19T14:00:00Z' });
  assert.equal(radar.suivis['1350'].publie, '2026-12-19T13:30:00.000Z');
  assert.equal(radar.suivis['100'].publie, '2026-12-19T01:00:00.000Z'); // 900 numéros avant le 1er repère : 9 h plus tôt
  assert.ok(!radar.suivis['7']); // 9 jours : écartée
  assert.equal(radar.passes.r.couvreH, 9 * 24 + 4);
});

test('radar : recherches en rotation', async () => {
  const L = await import('../extension/logique.js');
  const reglage = { recherches: [{ id: 'a', texte: 'robe satin' }], reservoir: ['x1', 'x2', 'x3', 'Robe satin'].map((t) => ({ id: t, texte: t })) };
  assert.deepEqual(L.choisirRecherches(reglage, 0, 3).map((x) => x.id), ['a', 'x1', 'x2']);
  assert.deepEqual(L.choisirRecherches(reglage, 1, 3).map((x) => x.id), ['a', 'x3', 'x1']);
  const dix = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, texte: `m${i}` }));
  assert.equal(L.choisirRecherches({ recherches: dix }, 0).length, 10);
  // Réservoir : tes ventes d'abord, sans tes recherches ni les écartées.
  const res = R.reservoir([{ statut: 'vendu', titre: 'Blazer noir oversize' }, { statut: 'vendu', titre: 'Blazer noir croisé' }, { statut: 'en_vente', titre: 'Jupe rouge' }], [{ texte: 'blazer femme' }], ['tailleur femme']);
  assert.equal(res[0].texte, 'blazer noir');
  assert.ok(!res.some((r) => r.texte === 'blazer femme' || r.texte === 'tailleur femme' || r.texte === 'jupe rouge'));
  // « Pas pour moi » : l'annonce disparaît du classement.
  const s = { id: '9', titre: 'x', publie: '2026-12-19T10:00:00Z', vu1: '2026-12-19T10:00:00Z', rel: [['2026-12-19T12:00:00Z', 6]] };
  assert.equal(R.analyser({ suivis: [s] }, '2026-12-19T13:00:00Z').chauds.length, 1);
  assert.equal(R.analyser({ suivis: [s] }, '2026-12-19T13:00:00Z', { caches: ['9'] }).chauds.length, 0);
});

test('radar Shein : coût avec port, coefficient, verdict, tes règles', async () => {
  const RAD = await import('../js/radar.js');
  const sh = { produits: [
    { id: '1', titre: 'Robe satin', prix: 14, note: 4.8, vinted: { n: 40, mediane: 38, favTop: 20 } },
    { id: '2', titre: 'Robe mini', prix: 12, vinted: { n: 40, mediane: 26, favTop: 5 } },
    { id: '3', titre: 'Robe dentelle', prix: 15 },
    { id: '4', titre: 'Robe trop chère', prix: 22 },
    { id: '5', titre: 'Robe mal notée', prix: 13, note: 4.1 },
    { id: '6', titre: 'Robe introuvable', prix: 11, vinted: { n: 1, mediane: 40 } },
    { id: '7', titre: 'Robe faible', prix: 15, vinted: { n: 30, mediane: 22 } },
  ] };
  const a = RAD.analyserShein(sh, {}, ['7']);
  assert.deepEqual(a.liste.map((x) => [x.id, x.verdict]), [['1', 'bon'], ['2', 'moyen'], ['3', 'a-verifier'], ['6', 'peu']]);
  const b = a.bons[0];
  assert.deepEqual([b.cout, b.ratio, b.marge], [16.5, 2.7, 21.5]);
  assert.equal(RAD.analyserShein(sh, { prixMax: 25 }).liste.some((x) => x.id === '4'), true);
  assert.equal(RAD.analyserShein(sh, { ratio: 2 }).bons.length, 2);
});
