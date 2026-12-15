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
  const direct = { ventes: [{ id: 'v1', titre: 'Robe', date: '2026-12-15T10:00:00Z', statut: 'En cours', etape: 'waiting' }, { id: 'v2', titre: 'Vieux', date: '2026-12-01T10:00:00Z', statut: 'Terminée' }] };
  const t = T.tachesAuto({ articles, direct, plan: { actif: true, annoncesJour: 5 }, reglages: {}, ref });
  assert.deepEqual(t.map((x) => x.id), ['commander-r', 'expedier-v1', 'cout-c', 'trier', `publier-${ref}`, 'baisser-p']);
  assert.equal(t.find((x) => x.id === 'expedier-v1').echeance, '2026-12-20');
  const b = T.badge(t, [{ fait: null, echeance: '2026-12-14' }], ref);
  assert.deepEqual(b, { urgentes: 3, total: 7 });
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
