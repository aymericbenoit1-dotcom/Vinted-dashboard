// Tests du plan : node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/plan.js';
import * as C from '../js/calculs.js';

const art = (o) => ({ id: Math.random().toString(36), titre: 'x', statut: 'en_vente', prixAchat: null, prixAffiche: null, prixVente: null, frais: null, dateAchat: null, dateMiseEnLigne: null, dateVente: null, ...o });

test('part gardée sur un article confié', () => {
  const a = art({ origine: 'perso', partGardee: 30, statut: 'vendu', prixVente: 20, prixAchat: 0, dateVente: '2026-12-01' });
  assert.equal(C.margeArticle(a), 6);
  assert.equal(C.margeArticle({ ...a, partGardee: undefined }), 20); // à soi : tout
  assert.equal(C.margeArticle({ ...a, origine: 'achat', prixAchat: 5 }), 15); // ignoré si acheté
  const k = C.indicateurs([a], [], { debut: '2026-12-01', fin: '2026-12-01' }, '2026-12-01');
  assert.equal(k.ca, 20);
  assert.equal(k.partReversee, 14);
  assert.equal(k.margeVentes, 6);
});

test('plan par défaut et réglages', () => {
  const p = P.planDe({}, '2026-12-01');
  assert.equal(p.budget, 50);
  assert.equal(p.objectifJour, 50);
  assert.equal(p.annoncesJour, 5);
  assert.equal(p.actif, false);
  const q = P.planDe({ plan: { budget: 80, coefficient: 0.5, debut: 'n’importe' } }, '2026-12-01');
  assert.equal(q.budget, 80);
  assert.equal(q.coefficient, 1);
  assert.equal(q.debut, '2026-12-01');
});

test('prix conseillés et verdict d’achat', () => {
  assert.deepEqual(P.prixConseilles(5), { affiche: 15, plancher: 10 });
  assert.deepEqual(P.prixConseilles(2), { affiche: 10, plancher: 7 });
  assert.equal(P.prixConseilles(0), null);
  assert.equal(P.verdictAchat({ prix: 4, port: 1, revente: 18 }).verdict, 'oui');
  assert.equal(P.verdictAchat({ prix: 6, revente: 13 }).verdict, 'limite');
  assert.equal(P.verdictAchat({ prix: 10, revente: 15 }).verdict, 'non');
  assert.equal(P.verdictAchat({ prix: 0, revente: 15 }), null);
});

test('caisse du plan', () => {
  const plan = { ...P.planParDefaut('2026-12-01'), miseDeCote: 10 };
  const d = {
    achats: [{ id: 'a1', date: '2026-12-01', montantArticles: 20, fraisPort: 3, fraisProtection: 2 }],
    depenses: [{ id: 'd', date: '2026-12-02', montant: 5 }],
    articles: [
      art({ achatId: 'a1', prixAchat: 12.5, dateAchat: '2026-12-01', statut: 'vendu', prixVente: 40, dateVente: '2026-12-03' }),
      art({ achatId: 'a1', prixAchat: 12.5, dateAchat: '2026-12-01' }),
      art({ origine: 'perso', partGardee: 25, statut: 'vendu', prixVente: 20, prixAchat: 0, dateVente: '2026-12-03' }),
      art({ statut: 'vendu', prixVente: 99, dateVente: '2026-11-20', prixAchat: 1 }), // avant le plan
    ],
  };
  const b = P.budgetPlan(d, plan, '2026-12-04');
  assert.equal(b.encaisse, 45);
  assert.equal(b.reverse, 15);
  assert.equal(b.achats, 25);
  assert.equal(b.frais, 5);
  assert.equal(b.caisse, 65);
  assert.equal(b.miseDeCote, 4);
  // bénéfice = 27,5 + 5 − 5 = 27,5 ; pour toi = (27,5 − 4) × 30 %.
  assert.equal(b.benefice, 27.5);
  assert.equal(b.pourToi, 7.05);
  assert.equal(b.pourAcheter, 53.95);
  assert.equal(b.articlesAchetables, 5); // moins de 5 achats : coût prévu de 10 €
  assert.equal(P.tauxReinvest(plan, '2027-03-01'), 0.5);
});

test('rythme, progression et phases', () => {
  const plan = P.planParDefaut('2026-11-30'); // un lundi
  const articles = [];
  for (let i = 0; i < 6; i++) articles.push(art({ dateMiseEnLigne: '2026-12-02', prixAchat: 3, origine: 'achat', dateAchat: '2026-12-01' }));
  for (let i = 0; i < 3; i++) articles.push(art({ dateMiseEnLigne: '2026-11-30', dateVente: '2026-12-01', statut: 'vendu', prixVente: 13, prixAchat: 3, origine: 'achat', dateAchat: '2026-11-30', categorie: 'Robes' }));
  const d = { articles, achats: [], depenses: [] };
  const r = P.rythme(d, plan, '2026-12-02');
  assert.equal(r.jour, 6);
  assert.equal(r.semaine, 9);
  assert.equal(r.cibleSemaine, 15);
  const p = P.progression(d, plan, '2026-12-02');
  assert.equal(p.trente.jours, 3);
  assert.equal(p.trente.benefice, 30);
  assert.equal(p.palierAtteint, 1); // 10 €/jour
  assert.deepEqual(p.paliers, [10, 20, 35, 50]);
  assert.equal(p.margeMoyenne, 10);
  assert.equal(p.ventesJourNecessaires, 5);
  assert.equal(p.enLigneNecessaires, 5);
  assert.equal(P.objectifMoisSuggere(d, plan, '2026-12-02'), 650); // 20 €/jour × 31 j
  const ph = P.phases(d, plan, '2026-12-02');
  assert.equal(ph.actuelle, 0);
  assert.equal(ph.liste[0].etapes.find((e) => e.texte === 'Première vente').fait, true);
  assert.equal(ph.liste[0].etapes[0].fait, false);
});
