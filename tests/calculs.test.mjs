// Tests des calculs et de l'import CSV : node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/calculs.js';
import { lireCSV, lireNombre, lireDate, devinerCorrespondance, lignesEnArticles, ecrireCSV } from '../js/csv.js';

const art = (o) => ({ id: Math.random().toString(36), titre: 'x', statut: 'en_vente', prixAchat: null, prixAffiche: null, prixVente: null, frais: null, dateAchat: null, dateMiseEnLigne: null, dateVente: null, ...o });

const articles = [
  art({ statut: 'vendu', prixAchat: 5, prixVente: 20, frais: 1, dateMiseEnLigne: '2026-01-01', dateVente: '2026-01-11', categorie: 'Jeans' }),
  art({ statut: 'vendu', prixAchat: 10, prixVente: 15, dateMiseEnLigne: '2026-01-05', dateVente: '2026-02-04', categorie: 'Jeans' }),
  art({ statut: 'en_vente', prixAchat: 8, prixAffiche: 25, dateMiseEnLigne: '2026-01-10', categorie: 'Pulls' }),
  art({ statut: 'retire', prixAchat: 3, dateMiseEnLigne: '2026-01-10' }),
];
const depenses = [{ id: 'd1', date: '2026-01-20', montant: 4 }, { id: 'd2', date: '2025-12-20', montant: 100 }];

test('joursEntre et bornes de période', () => {
  assert.equal(C.joursEntre('2026-02-28', '2026-03-01'), 1);
  assert.equal(C.joursEntre('2024-02-28', '2024-03-01'), 2);
  assert.deepEqual(C.bornesPeriode('mois', '2026-02-15'), { debut: '2026-02-01', fin: '2026-02-28' });
  assert.deepEqual(C.bornesPeriode('mois_precedent', '2026-01-15'), { debut: '2025-12-01', fin: '2025-12-31' });
  assert.deepEqual(C.bornesPeriode('3_mois', '2026-02-15'), { debut: '2025-12-01', fin: '2026-02-28' });
  assert.deepEqual(C.bornesPeriode('hier', '2026-03-01'), { debut: '2026-02-28', fin: '2026-02-28' });
  assert.deepEqual(C.bornesPeriode('7j', '2026-03-03'), { debut: '2026-02-25', fin: '2026-03-03' });
  assert.deepEqual(C.bornesPeriode('30j', '2026-01-10'), { debut: '2025-12-12', fin: '2026-01-10' });
});

test('indicateurs de janvier', () => {
  const k = C.indicateurs(articles, depenses, { debut: '2026-01-01', fin: '2026-01-31' }, '2026-03-01');
  assert.equal(k.nbVentes, 1);
  assert.equal(k.ca, 20);
  assert.equal(k.margeVentes, 14);
  assert.equal(k.depenses, 4);
  assert.equal(k.beneficeNet, 10);
  assert.equal(k.delaiMoyen, 10);
  // Fin janvier : encore en vente = article 2 (vendu en février) + article 3. Le retiré ne compte pas.
  assert.equal(k.tauxVente, 1 / 3);
});

test('indicateurs sur tout', () => {
  const k = C.indicateurs(articles, depenses, C.bornesPeriode('tout', '2026-03-01'), '2026-03-01');
  assert.equal(k.ca, 35);
  assert.equal(k.beneficeNet, 35 - 15 - 1 - 104);
  assert.equal(k.delaiMedian, 20);
  assert.equal(k.tauxVente, 2 / 3);
  assert.equal(k.coefficient, 35 / 15);
  assert.equal(k.nbSansCout, 0);
});

test('stock et ancienneté', () => {
  const s = C.stock(articles, '2026-03-01');
  assert.equal(s.nb, 1);
  assert.equal(s.capital, 8);
  assert.equal(s.margePotentielle, 17);
  assert.equal(s.tranches.find((t) => t.cle === '30a89').nb, 1);
});

test('groupes et bilan annuel', () => {
  const g = C.parGroupe(articles, 'categorie', C.bornesPeriode('tout', '2026-03-01'), '2026-03-01');
  const jeans = g.find((x) => x.cle === 'Jeans');
  assert.equal(jeans.nbVendus, 2);
  assert.equal(jeans.marge, 19);
  const b = C.bilanAnnuel(articles, depenses, '2026');
  assert.equal(b.serie.length, 12);
  assert.equal(b.total.ca, 35);
  assert.equal(b.dac7.atteint, false);
});

test('lecture CSV : séparateurs, guillemets, nombres, dates', () => {
  assert.deepEqual(lireCSV('a;b\n"x;y";"il dit ""oui"""\n'), [['a', 'b'], ['x;y', 'il dit "oui"']]);
  assert.deepEqual(lireCSV('a,b\r\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.equal(lireNombre('1 234,50 €'), 1234.5);
  assert.equal(lireNombre('1,234.50'), 1234.5);
  assert.equal(lireNombre(''), null);
  assert.equal(lireDate('03/11/2026'), '2026-11-03');
  assert.equal(lireDate('2026-11-03'), '2026-11-03');
  assert.equal(lireDate('31/02/2026'), null);
});

test('import : correspondance et statut déduit', () => {
  const lignes = lireCSV("Titre;Marque;Prix d'achat;Date de vente;Prix de vente\nJean;Levi's;8;10/11/2026;22\nPull;Zara;4;;\n");
  const corr = devinerCorrespondance(lignes[0]);
  assert.deepEqual(corr, ['titre', 'marque', 'prixAchat', 'dateVente', 'prixVente']);
  let k = 0;
  const { articles: a, erreurs } = lignesEnArticles(lignes.slice(1), corr, () => `i${k++}`);
  assert.equal(erreurs.length, 0);
  assert.equal(a[0].statut, 'vendu');
  assert.equal(a[0].dateVente, '2026-11-10');
  assert.equal(a[1].statut, 'en_vente');
});

test('écriture CSV au format Excel français', () => {
  const s = ecrireCSV([{ t: 'a;b', v: 12.5 }], [{ titre: 'T', valeur: (l) => l.t }, { titre: 'V', valeur: (l) => l.v }]);
  assert.equal(s, '﻿T;V\r\n"a;b";12,5\r\n');
});

import { totalAchat, repartir, assurerAchats, statsAchat, syntheseAchats } from '../js/achats.js';

test('achats : total, répartition au centime', () => {
  assert.equal(totalAchat({ montantArticles: 30, fraisPort: 4.99, fraisProtection: 2.2 }), 37.19);
  assert.deepEqual(repartir(10, 3), [3.34, 3.33, 3.33]);
  assert.equal(repartir(37.19, 4).reduce((s, x) => s + x, 0).toFixed(2), '37.19');
});

test('achats : migration des anciens articles et bilan d’un lot', () => {
  let k = 0;
  const d = { articles: [{ id: 'a', prixAchat: 5, dateAchat: '2026-01-01', statut: 'en_vente' }], achats: [{ id: 'vide' }] };
  assurerAchats(d, () => `x${k++}`);
  assert.equal(d.achats.length, 1);
  assert.equal(d.articles[0].achatId, 'x0');
  assert.equal(d.achats[0].montantArticles, 5);

  const lot = { id: 'L', montantArticles: 20, fraisPort: 5, fraisProtection: 0 };
  const arts = [
    { achatId: 'L', statut: 'vendu', prixVente: 18, frais: 1 },
    { achatId: 'L', statut: 'en_vente', prixAffiche: 15 },
  ];
  const s = statsAchat(lot, arts);
  assert.equal(s.cout, 25);
  assert.equal(s.recupere, 18);
  assert.equal(s.resultat, -8);
  assert.equal(s.rembourse, false);
  assert.equal(s.valeurRestante, 15);
  arts[1].statut = 'vendu'; arts[1].prixVente = 12;
  assert.equal(statsAchat(lot, arts).rembourse, true);
  assert.equal(syntheseAchats([lot], arts).resultat, 4);
});

import { instantane, horodater, fusionner } from '../js/sync.js';

test('synchro : horodatage des modifications et suppressions', () => {
  const d = { articles: [{ id: 'a', titre: 'A' }, { id: 'b', titre: 'B' }], achats: [], depenses: [] };
  const photo = instantane(d);
  d.articles[0].titre = 'A2';
  d.articles.pop();
  d.depenses.push({ id: 'd', montant: 3 });
  horodater(photo, d, 'T1');
  assert.equal(d.articles[0].maj, 'T1');
  assert.equal(d.depenses[0].maj, 'T1');
  assert.deepEqual(d.supprimes, { b: 'T1' });
});

test('synchro : fusion entre deux appareils', () => {
  const tel = {
    articles: [{ id: 'a', titre: 'vendu sur le téléphone', maj: '2026-11-29T10:00' }, { id: 't', titre: 'nouveau tel', maj: '2026-11-29T09:00' }],
    achats: [], depenses: [], supprimes: { x: '2026-11-29T11:00' }, reglages: { categories: ['Vintage'] },
  };
  const pc = {
    articles: [{ id: 'a', titre: 'ancien', maj: '2026-11-28T10:00' }, { id: 'x', titre: 'supprimé ailleurs', maj: '2026-11-29T08:00' }, { id: 'p', titre: 'nouveau pc', maj: '2026-11-29T09:30' }],
    achats: [], depenses: [], supprimes: {}, reglages: { categories: ['Sneakers'] },
  };
  const { donnees, changeLocal, changeDistant } = fusionner(pc, tel);
  const titres = donnees.articles.map((a) => a.titre).sort();
  assert.deepEqual(titres, ['nouveau pc', 'nouveau tel', 'vendu sur le téléphone']);
  assert.deepEqual(donnees.reglages.categories.sort(), ['Sneakers', 'Vintage']);
  assert.equal(changeLocal, true);
  assert.equal(changeDistant, true);
  // Deuxième passage : plus rien à échanger.
  const encore = fusionner(donnees, donnees);
  assert.equal(encore.changeLocal || encore.changeDistant, false);
});

test('achats : un article déjà possédé n’a pas d’achat', () => {
  const d = { articles: [{ id: 'p', origine: 'perso', prixAchat: 0, achatId: 'vieux' }, { id: 'a', prixAchat: 4 }], achats: [{ id: 'vieux' }] };
  assurerAchats(d, () => 'n1');
  assert.equal(d.articles[0].achatId, undefined);
  assert.equal(d.achats.length, 1);
  assert.equal(d.achats[0].id, 'n1');
});

test('objectif du mois et ancienneté', () => {
  const arts = [
    { id: '1', statut: 'vendu', prixAchat: 5, prixVente: 25, dateVente: '2026-11-10', dateMiseEnLigne: '2026-11-01' },
    { id: '2', statut: 'vendu', prixAchat: 5, prixVente: 15, dateVente: '2026-10-10', dateMiseEnLigne: '2026-10-01' },
  ];
  const o = C.objectifDuMois(arts, [], { type: 'benefice', montant: 40 }, '2026-11-20');
  assert.equal(o.valeur, 20);
  assert.equal(o.ratio, 0.5);
  assert.equal(o.reste, 20);
  assert.equal(o.joursRestants, 10);
  assert.equal(o.atteint, false);
  assert.equal(C.objectifDuMois(arts, [], { type: 'ca', montant: 20 }, '2026-11-20').atteint, true);
  assert.equal(C.objectifDuMois(arts, [], null, '2026-11-20'), null);
  assert.equal(C.niveauAnciennete(10), 'frais');
  assert.equal(C.niveauAnciennete(30), 'surveiller');
  assert.equal(C.niveauAnciennete(75), 'relancer');
});

test('synchro : l’objectif le plus récent gagne', () => {
  const a = { articles: [], achats: [], depenses: [], reglages: { categories: [], objectif: { montant: 300, type: 'benefice', maj: '2026-11-02' } } };
  const b = { articles: [], achats: [], depenses: [], reglages: { categories: [], objectif: { montant: 500, type: 'ca', maj: '2026-11-05' } } };
  const r = fusionner(a, b);
  assert.equal(r.donnees.reglages.objectif.montant, 500);
  assert.equal(r.changeLocal, true);
  assert.equal(r.changeDistant, false);
});

test('chiffres par jour, semaine, mois, total', () => {
  const arts = [
    { id: '1', statut: 'vendu', prixAchat: 5, prixVente: 20, dateVente: '2026-11-30' },
    { id: '2', statut: 'vendu', prixAchat: 4, prixVente: 10, dateVente: '2026-11-25' },
    { id: '3', statut: 'vendu', prixAchat: 2, prixVente: 12, dateVente: '2026-10-03' },
  ];
  assert.equal(C.lundiDe('2026-11-30'), '2026-11-30');
  assert.equal(C.lundiDe('2026-11-29'), '2026-11-23');
  const r = C.resumeTemporel(arts, [], '2026-11-30');
  assert.equal(r.jour.ca, 20);
  assert.equal(r.semaine.nbVentes, 1);
  assert.equal(r.mois.ca, 30);
  assert.equal(r.total.beneficeNet, 31);
  const j = C.serieJours(arts, [], '2026-11-30', 7);
  assert.equal(j.length, 7);
  assert.equal(j[6].cle, '2026-11-30');
  assert.equal(j[1].ca, 10);
  const s = C.serieSemaines(arts, [], '2026-11-30', 3);
  assert.deepEqual(s.map((x) => x.cle), ['2026-11-16', '2026-11-23', '2026-11-30']);
  assert.equal(s[1].ca, 10);
  const c = C.serieCumulee(arts, [], '2026-11-30');
  assert.deepEqual(c.map((x) => x.beneficeNet), [10, 31]);
});

import { titreAnnonce, descriptionAnnonce } from '../js/annonce.js';

test('annonce : titre sans tiret ni répétition, description naturelle', () => {
  const a = { titre: 'Veste en velours - vintage', marque: 'Kaporal', taille: 'M', couleur: 'Bleu marine', matiere: 'Coton', etat: 'tres_bon', mesures: { longueur: 68, largeur: 52.5 } };
  assert.equal(titreAnnonce(a), 'Veste en velours vintage Kaporal taille M bleu marine');
  assert.equal(titreAnnonce({ titre: 'Jean Levi’s 501', marque: 'Levi’s', taille: 'W30' }), 'Jean Levi’s 501 taille W30');
  const d = descriptionAnnonce(a, { phraseFin: 'Envoi rapide.' });
  assert.equal(d, 'Veste en velours vintage Kaporal, taille M.\nCouleur bleu marine, en coton.\nTrès bon état, aucun défaut.\nMesures à plat : longueur 68 cm, largeur 52,5 cm.\n\nEnvoi rapide.');
  const d2 = descriptionAnnonce({ titre: 'Pull', etat: 'bon', defauts: 'Une petite tache sur la manche.' }, { phraseFin: '' });
  assert.equal(d2, 'Pull.\nBon état, quelques légères traces d’usure. Petit défaut à signaler : une petite tache sur la manche (visible sur les photos).');
  for (const t of [titreAnnonce(a), d, d2]) {
    assert.ok(!/undefined|null|NaN|  /.test(t), t);
  }
});

test('objectifs mois par mois : migration, reprise, historique, synchro', () => {
  const reglages = { objectif: { type: 'benefice', montant: 30, maj: '2026-11-10T08:00:00Z' } };
  C.migrerObjectifs(reglages, '2026-11-20');
  assert.equal(reglages.objectif, undefined);
  assert.equal(reglages.objectifs['2026-11'].montant, 30);
  assert.equal(C.objectifDe(reglages, '2026-12'), null, 'un objectif ne passe pas au mois suivant');
  assert.equal(C.objectifPrecedent(reglages, '2026-12').montant, 30);
  reglages.objectifs['2026-10'] = { type: 'ca', montant: 20, maj: 'x' };
  const arts = [
    { id: '1', statut: 'vendu', prixAchat: 5, prixVente: 25, dateVente: '2026-10-10' },
    { id: '2', statut: 'vendu', prixAchat: 5, prixVente: 15, dateVente: '2026-11-03' },
  ];
  const h = C.historiqueObjectifs(arts, [], reglages, '2026', '2026-11-20');
  assert.deepEqual(h.map((x) => [x.mois, x.valeur, x.atteint, x.enCours]), [['2026-10', 25, true, false], ['2026-11', 10, false, true]]);
  // Un objectif posé avant de commencer ne compte pas.
  const h2 = C.historiqueObjectifs([{ id: '3', statut: 'en_vente', dateAchat: '2026-12-02' }], [], reglages, '2026', '2026-12-18');
  assert.deepEqual(h2.map((x) => x.mois), []);
  assert.equal(C.moisDebutActivite(arts, [{ date: '2026-09-30', montant: 1 }]), '2026-09');
  const a = { articles: [], achats: [], depenses: [], reglages: { categories: [], objectifs: { '2026-11': { montant: 30, maj: '1' } } } };
  const b = { articles: [], achats: [], depenses: [], reglages: { categories: [], objectifs: { '2026-11': { montant: 50, maj: '2' }, '2026-10': { montant: 20, maj: '1' } } } };
  const r = fusionner(a, b);
  assert.equal(r.donnees.reglages.objectifs['2026-11'].montant, 50);
  assert.equal(r.donnees.reglages.objectifs['2026-10'].montant, 20);
});

import { planning } from '../js/notifications.js';

test('notifications : le planning', () => {
  const maintenant = new Date(2026, 10, 30, 14, 0); // lundi 30 novembre 2026, 14 h
  const t = maintenant.getTime();
  const d = {
    articles: [
      { id: 'a', titre: 'Veste', statut: 'en_vente', dateMiseEnLigne: '2026-11-10' },
      { id: 'g', titre: 'Pull', statut: 'en_vente', dateMiseEnLigne: '2026-11-10' },
      { id: 'b', titre: 'Jean', statut: 'vendu', prixAchat: 8, prixVente: 30, dateVente: '2026-11-30' },
      { id: 'c', titre: 'Robe', statut: 'vendu', prixAchat: 5, prixVente: 25, dateVente: '2026-11-30' },
      { id: 'v', titre: 'Vieux', statut: 'en_vente', dateMiseEnLigne: '2026-08-01' },
    ],
    depenses: [],
    reglages: { objectifs: { '2026-11': { type: 'benefice', montant: 40 } } },
  };
  const p = planning(d, { maintenant, depuis: t });
  const par = Object.fromEntries(p.map((x) => [x.cle.split('-').slice(0, 2).join('-'), x]));
  assert.equal(par['objectif-atteint'].titre, '🎯 : Objectif de novembre atteint');
  assert.equal(par['objectif-atteint'].quand, t);
  const surv = p.find((x) => x.cle.startsWith('surveiller-'));
  assert.equal(surv.titre, '🟡 : 2 annonces à surveiller');
  assert.equal(new Date(surv.quand).getDate(), 10); // 10 décembre
  assert.equal(new Date(surv.quand).getHours(), 10);
  assert.ok(!p.some((x) => x.corps.includes('Vieux')), 'pas d’avalanche : les caps passés avant l’activation sont ignorés');
  const sem = p.find((x) => x.cle.startsWith('semaine-'));
  assert.equal(new Date(sem.quand).getDate(), 6); // dimanche 6 décembre, 20 h
  assert.equal(new Date(sem.quand).getHours(), 20);
  const bilanMois = p.find((x) => x.cle === 'mois-2026-11');
  assert.equal(new Date(bilanMois.quand).getMonth(), 11);
  assert.ok(bilanMois.corps.includes('Objectif atteint. Pense à fixer ton objectif du mois.'));
  assert.ok(p.find((x) => x.cle === 'activite-2026-11-30'));
  assert.equal(planning(d, { maintenant, depuis: t, coupes: { annonces: true, objectif: true, bilans: true, activite: true } }).length, 0);
});

test('période « Dates » : dates remises dans l’ordre, fin par défaut aujourd’hui', async () => {
  const C = await import('../js/calculs.js');
  assert.deepEqual(C.bornesPeriode('perso', '2026-12-20', { debut: '2026-12-15', fin: '2026-12-05' }), { debut: '2026-12-05', fin: '2026-12-15' });
  assert.deepEqual(C.bornesPeriode('perso', '2026-12-20', { debut: '2026-12-01' }), { debut: '2026-12-01', fin: '2026-12-20' });
});

test('vente annulée : reconnue aussi par sa date d’annulation', async () => {
  const V = await import('../js/vinted.js');
  assert.equal(V.venteAnnulee({ statut: 'Paiement validé', annulee: '2026-12-21T22:40:00Z' }), true);
  assert.equal(V.venteAnnulee({ statut: 'Transaction annulée' }), true);
  assert.equal(V.venteAnnulee({ statut: 'Envoyé' }), false);
});

test('refus GitHub : limite d’envois reconnue, pas confondue avec un problème de droits', async () => {
  const { erreurGitHub } = await import('../js/sync.js');
  const h = (o) => (n) => o[n] ?? null;
  assert.equal(erreurGitHub(403, 'You have exceeded a secondary rate limit', h({})).code, 'limite');
  assert.equal(erreurGitHub(403, '', h({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2000000000' })).code, 'limite');
  assert.equal(erreurGitHub(429, '', h({ 'retry-after': '60' })).code, 'limite');
  assert.equal(erreurGitHub(403, 'Resource not accessible by personal access token', h({ 'x-ratelimit-remaining': '4000' })).code, 'droits');
  assert.equal(erreurGitHub(404, 'Not Found', h({})).code, 'introuvable');
  assert.equal(erreurGitHub(502, '', h({})).code, 'serveur');
});

test('vente remboursée après envoi : la tâche demande revendre ou renvoyer, sans repost', async () => {
  const T = await import('../js/taches.js');
  const t = T.tachesAuto({ articles: [{ id: 'p', titre: 'Pull', statut: 'en_vente', annuleeLe: '2026-12-22', retourPossible: true }], ref: '2026-12-22' });
  assert.ok(t.some((x) => x.id === 'retour-p' && x.action === 'retour'));
  assert.ok(!t.some((x) => x.id === 'republier-annulee-p'));
});

test('reposts à relier : une vente notée « repost fait » reste proposée, sauf déjà reliée', async () => {
  const T = await import('../js/taches.js');
  const V = await import('../js/vinted.js');
  const vendue = { id: 'v', titre: 'Robe courte noire en velours et dentelle florale', statut: 'vendu', origine: 'achat', dateVente: '2026-12-21', prixVente: 40, repostLe: '2026-12-22' };
  assert.deepEqual(T.repostsEnAttente([vendue], '2026-12-22', 45).map((a) => a.id), ['v']);
  assert.deepEqual(T.repostsEnAttente([vendue, { id: 'n', statut: 'en_vente', repostDe: 'v', titre: 'x' }], '2026-12-22').length, 0);
  assert.equal(V.titreRacine('Robe courte noire en velours et dentelle florales'), V.titreRacine(vendue.titre));
});

test('« Supprimer » sur une relance : plus de republication proposée tant qu’elle n’est pas remise en ligne', async () => {
  const T = await import('../js/taches.js');
  const art = { id: 'a', titre: 'Pull', statut: 'en_vente', origine: 'achat', prixAchat: 5, prixAffiche: 20, dateMiseEnLigne: '2026-11-01', annonceVinted: '1' };
  const direct = { annonces: [{ id: '1', titre: 'Pull', favoris: 0, vues: 4, publie: '2026-11-01T10:00:00Z' }] };
  const avant = T.tachesAuto({ articles: [art], direct, ref: '2026-12-22' }).filter((x) => x.cible === 'a');
  const apres = T.tachesAuto({ articles: [{ ...art, sansRelance: '2026-12-22' }], direct, ref: '2026-12-22' }).filter((x) => x.cible === 'a');
  assert.ok(avant.length > 0 && avant.every((x) => x.relance));
  assert.equal(apres.length, 0);
});

test('reposts à relier : une vente dont le repost a été vendu puis annulé redevient proposable', async () => {
  const T = await import('../js/taches.js');
  const v1 = { id: 'v1', titre: 'Robe longue marron bustier en satin', statut: 'vendu', origine: 'achat', dateVente: '2026-12-21', prixVente: 43 };
  const annule = { id: 'r', titre: 'Robe longue bustier floral et satin marron', statut: 'en_vente', repostDe: 'v1', annuleeLe: '2026-12-22' };
  assert.deepEqual(T.repostsEnAttente([v1, annule], '2026-12-22').map((a) => a.id), ['v1']);
  assert.deepEqual(T.repostsEnAttente([v1, { ...annule, annuleeLe: undefined }], '2026-12-22').map((a) => a.id), []);
});

test('vente par lot : chaque article vendu, prix partagé au prorata', async () => {
  const V = await import('../js/vinted.js');
  assert.deepEqual(V.partagerPrix(50, [30, 20]), [30, 20]);
  assert.deepEqual(V.partagerPrix(10, [1, 1, 1]), [3.34, 3.33, 3.33]);
  const articles = [
    { id: 'a', titre: 'Robe A', statut: 'en_vente', annonceVinted: '1', prixAffiche: 30 },
    { id: 'b', titre: 'Robe B', statut: 'en_vente', annonceVinted: '2', prixAffiche: 10 },
  ];
  const { reliees, aRelier } = V.relierVentes(articles, [{ id: 'v', titre: 'Lot', prix: 36, date: '2026-12-24', articles: ['1', '2'] }]);
  assert.equal(aRelier.length, 0);
  assert.deepEqual(reliees.map((x) => [x.article.id, x.vente.prix, x.vente.lot.n]), [['a', 27, 2], ['b', 9, 2]]);
});

test('commande groupée : un seul port, partagé au prorata', async () => {
  const A = await import('../js/achats.js');
  const d = {
    achats: [
      { id: 'x', montantArticles: 12, fraisPort: 2.5, fraisProtection: 0 },
      { id: 'y', montantArticles: 8, fraisPort: 2.5, fraisProtection: 0 },
    ],
    articles: [
      { id: 'a', statut: 'vendu', origine: 'achat', achatId: 'x', prixAchat: 14.5, dateVente: '2026-12-23' },
      { id: 'b', statut: 'vendu', origine: 'achat', achatId: 'y', prixAchat: 10.5, dateVente: '2026-12-23' },
    ],
  };
  const g = A.grouperAchats(d, ['a', 'b'], { port: 2.5, creerId: () => 'z' });
  assert.equal(A.totalAchat(g), 22.5);
  assert.deepEqual(d.achats.map((x) => x.id), ['z']);
  assert.deepEqual(d.articles.map((a) => [a.achatId, a.prixAchat]), [['z', 13.5], ['z', 9]]);
});
