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
  assert.equal(p.annoncesJour, 7);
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
  assert.equal(b.articlesAchetables, 3); // moins de 5 achats : coût prévu de 14 €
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
  assert.equal(r.cibleSemaine, 21);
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

test('baisses de prix', () => {
  const a = art({ prixAffiche: 18, dateMiseEnLigne: '2026-11-01' });
  assert.equal(C.aBaisser(a, '2026-11-20'), false); // 19 jours
  assert.equal(C.aBaisser(a, '2026-12-01'), true); // 30 jours
  assert.equal(C.prixBaisse(18), 16);
  assert.equal(C.prixBaisse(5), 4);
  assert.equal(C.prixBaisse(2), 1);
  a.baisses = [{ date: '2026-12-01', avant: 18, apres: 16 }];
  assert.equal(C.aBaisser(a, '2026-12-10'), false);
  assert.equal(C.aBaisser(a, '2026-12-15'), true);
});

test('URSSAF : périodes, CA déclarable, échéances', async () => {
  const U = await import('../js/urssaf.js');
  assert.deepEqual(U.periodeDe('2026-12-15', 'mensuelle'), { cle: '2026-12', libelle: 'décembre 2026', debut: '2026-12-01', fin: '2026-12-31', echeance: '2027-01-31' });
  assert.equal(U.periodeDe('2026-11-03', 'trimestrielle').echeance, '2027-01-31');
  assert.equal(U.periodeDe('2027-02-03', 'trimestrielle').echeance, '2027-04-30');
  const d = { articles: [
    art({ statut: 'vendu', origine: 'achat', prixVente: 30, dateVente: '2026-12-10' }),
    art({ statut: 'vendu', origine: 'perso', prixVente: 50, dateVente: '2026-12-11' }),
    art({ statut: 'vendu', origine: 'achat', prixVente: 20, dateVente: '2026-12-02' }), // avant le début
    art({ statut: 'vendu', origine: 'achat', prixVente: 40, dateVente: '2027-01-05' }),
  ] };
  const reg = { urssaf: { debut: '2026-12-05', periodicite: 'mensuelle', taux: 12.3, declares: {} } };
  const ps = U.periodes(d, reg, '2027-01-10');
  assert.equal(ps.length, 2);
  assert.equal(ps[1].cle, '2026-12');
  assert.equal(ps[1].ca, 30);
  assert.equal(ps[1].cotisations, 3.69);
  assert.equal(ps[1].statut, 'a_declarer');
  assert.equal(ps[0].statut, 'en_cours');
  assert.equal(U.periodes(d, reg, '2027-02-02').find((p) => p.cle === '2026-12').statut, 'en_retard');
  reg.urssaf.declares['2026-12'] = '2027-01-20';
  assert.equal(U.periodes(d, reg, '2027-02-02').find((p) => p.cle === '2026-12').statut, 'declaree');
});

test('notifications : ta journée et URSSAF', async () => {
  const { planning } = await import('../js/notifications.js');
  const d = {
    articles: [art({ prixAffiche: 18, dateMiseEnLigne: '2026-11-01', origine: 'achat', prixAchat: 6 }), art({ statut: 'vendu', origine: 'achat', prixVente: 30, dateVente: '2026-12-02' })],
    achats: [], depenses: [],
    reglages: { plan: { debut: '2026-12-01', budget: 50 }, urssaf: { debut: '2026-12-01', periodicite: 'mensuelle' } },
  };
  const p = planning(d, { maintenant: new Date(2026, 11, 3, 9, 0) });
  const matins = p.filter((x) => x.type === 'matin');
  assert.equal(matins.length, 6); // aujourd'hui 9 h est passé
  assert.equal(matins[0].cle, 'matin-2026-12-04');
  assert.equal(matins[0].corps, '7 annonces à publier · 1 à baisser.'); // sans l'extension : ancienne règle des 30 jours
  const soir = p.find((x) => x.type === 'soir');
  assert.equal(soir.cle, 'soir-2026-12-03');
  assert.equal(new Date(soir.quand).getHours(), 21);
  assert.match(soir.corps, /^0 \/ 7 annonces publiées, pas de vente\. Décembre : 30\s€ sur 1\s500\s€\.$/);
  const sem = p.find((x) => x.cle === 'semaine-2026-11-30');
  assert.equal(new Date(sem.quand).getDay(), 0);
  assert.match(sem.corps, /^1 vente et 30\s€ de bénéfice cette semaine\. Au rythme du mois/);
  // avec l'extension : republier et offres
  const vinted = { ventes: [], annonces: [{ id: 'x1', favoris: 0, vues: 3, publie: '2026-11-01T10:00:00' }] };
  d.articles[0].annonceVinted = 'x1';
  const p2 = planning(d, { maintenant: new Date(2026, 11, 3, 9, 0), vinted });
  assert.equal(p2.find((x) => x.type === 'matin').corps, '7 annonces à publier · 1 à republier.');
  delete d.articles[0].annonceVinted;
  const u = p.filter((x) => x.type === 'urssaf');
  assert.deepEqual(u.map((x) => x.cle), ['urssaf-2026-12-7', 'urssaf-2026-12-3', 'urssaf-2026-12-1', 'urssaf-2026-12-0', 'urssaf-2026-12-0-soir']);
  assert.equal(new Date(u[4].quand).getHours(), 19);
  assert.equal(new Date(u[3].quand).getDate(), 31);
  assert.match(u[3].titre, /aujourd/);
  assert.ok(u[0].corps.startsWith('Décembre 2026 : 30') && u[0].corps.includes('avant le 31 janvier 2027'), u[0].corps);
  assert.equal(planning({ ...d, reglages: {} }, { maintenant: new Date(2026, 11, 3, 9, 0) }).filter((x) => x.type === 'matin' || x.type === 'soir').length, 0);
});

test('jours d’une période pour la moyenne par jour', () => {
  assert.equal(C.joursDePeriode([], [], { debut: '2026-12-01', fin: '2026-12-31' }, '2026-12-03'), 3);
  assert.equal(C.joursDePeriode([], [], { debut: '2026-11-04', fin: '2026-12-03' }, '2026-12-03'), 30);
  assert.equal(C.joursDePeriode([art({ dateVente: '2026-11-24' })], [], { debut: null, fin: null }, '2026-12-03'), 10);
});

test('notifications : vente Vinted à compléter', async () => {
  const { planning } = await import('../js/notifications.js');
  const d = { articles: [art({ id: 'x', titre: 'Robe', statut: 'vendu', prixVente: 25, dateVente: '2026-12-14', coutAVenir: true })], achats: [], depenses: [], reglages: {} };
  const p = planning(d, { maintenant: new Date(2026, 11, 14, 12, 0) }).filter((x) => x.type === 'completer');
  assert.deepEqual(p.map((x) => x.cle), ['completer-x-soir', 'completer-x-rappel']);
  assert.match(p[0].corps, /coût d’achat/);
});

test('doublons d’une annonce Vinted : on garde celui que tu as complété', async () => {
  const V = await import('../js/vinted.js');
  const articles = [
    { id: 'a', annonceVinted: 7, annonceAuto: true, origineAConfirmer: true, creeA: '2026-12-10' },
    { id: 'b', annonceVinted: 7, annonceAuto: true, origine: 'achat', creeA: '2026-12-12' }, // complété
    { id: 'c', annonceVinted: 8, annonceAuto: true, origineAConfirmer: true, creeA: '2026-12-12' },
    { id: 'd', annonceVinted: 8, annonceAuto: true, origineAConfirmer: true, creeA: '2026-12-11' },
    { id: 'e', annonceVinted: 9, origine: 'perso' },
    { id: 'f', annonceVinted: 9, origine: 'partage' }, // deux complétés : on n'y touche pas
  ];
  assert.deepEqual(V.doublonsAnnonces(articles).map((x) => [x.garde.id, x.doublon.id]), [['b', 'a'], ['d', 'c']]);
  // Un repost relié d'office sur un autre appareil est aussi un doublon.
  const deux = [
    { id: 'g', annonceVinted: 5, origine: 'achat', creeA: '2026-12-01' },
    { id: 'h', annonceVinted: 5, annonceAuto: true, statut: 'en_vente', origine: 'achat', repostDe: 'x', creeA: '2026-12-19' },
  ];
  assert.deepEqual(V.doublonsAnnonces(deux).map((x) => [x.garde.id, x.doublon.id]), [['g', 'h']]);
});
