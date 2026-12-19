// Tests du programme (nouveau plan) : node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as PG from '../js/programme.js';
import { planDe } from '../js/plan.js';

const art = (o) => ({ id: Math.random().toString(36).slice(2), titre: 'Robe satin noire', statut: 'en_vente', prixAchat: null, prixAffiche: 20, prixVente: null, frais: null, dateAchat: null, dateMiseEnLigne: null, dateVente: null, ...o });
const REF = '2026-12-16';

test('type d\'article depuis le titre', () => {
  assert.equal(PG.typeArticle('Robe longue satin'), 'Robes');
  assert.equal(PG.typeArticle('Pull col roulé'), 'Pulls');
  assert.equal(PG.typeArticle('Chaussons fourrés'), 'Chaussures');
  assert.equal(PG.typeArticle('Ensemble jogging'), 'Ensembles');
  assert.equal(PG.typeArticle('Truc'), 'Autres');
});

test('offre aux favoris : −10 %, jamais sous ×2 le coût', () => {
  assert.equal(PG.prixOffre(art({ prixAffiche: 30, prixAchat: 8 })), 27);
  assert.equal(PG.prixOffre(art({ prixAffiche: 30, prixAchat: 14 })), 28); // plancher 28
  assert.equal(PG.prixOffre(art({ prixAffiche: 30, prixAchat: 15 })), null); // plancher 30 : pas d'offre
  assert.equal(PG.prixOffre(art({ prixAffiche: 20, coutPrevu: { prix: 6, port: 1, protection: 0 } })), 18);
});

test('santé : dort → republier, puis −10 % en dernier recours ; favoris → offre', () => {
  const a1 = art({ annonceVinted: 1, prixAchat: 5 });
  const a2 = art({ annonceVinted: 2, prixAchat: 5, republieLe: '2026-12-01' });
  const a3 = art({ annonceVinted: 3, prixAchat: 5 });
  const a4 = art({ annonceVinted: 4, prixAchat: 5 });
  const a5 = art({ annonceVinted: 5, prixAchat: 5, offreLe: '2026-12-12' });
  const annonces = [
    { id: 1, favoris: 0, vues: 10, publie: '2026-12-01T10:00:00' },
    { id: 2, favoris: 0, vues: 20, publie: '2026-12-01T10:00:00' },
    { id: 3, favoris: 2, vues: 30, publie: '2026-12-01T10:00:00' },
    { id: 4, favoris: 1, vues: 40, publie: '2026-12-14T10:00:00' },
    { id: 5, favoris: 1, vues: 40, publie: '2026-12-01T10:00:00' },
  ];
  const s = PG.santeAnnonces([a1, a2, a3, a4, a5], annonces, REF);
  const par = Object.fromEntries(s.liste.map((x) => [x.annonce.id, x]));
  assert.equal(par[1].etat, 'dort'); assert.equal(par[1].remede, 'republier');
  assert.equal(par[2].remede, 'baisser');
  assert.equal(par[3].remede, 'offre'); assert.equal(par[3].offre, 18);
  assert.equal(par[4].etat, 'marche'); assert.equal(par[4].remede, null);
  assert.equal(par[5].remede, null); // offre faite il y a 4 jours
  assert.equal(s.enLigne, 5); assert.equal(s.dorment, 2); assert.equal(s.avecFavoris, 3); assert.equal(s.vuesMoyennes, 28);
  // une baisse récente : pas de deuxième baisse
  const a2b = { ...a2, baisses: [{ date: '2026-12-10', de: 22, a: 20 }] };
  assert.equal(PG.santeAnnonces([a2b], annonces, REF).liste[0].remede, null);
});

test('ce qui marche : par type, et ventes sous ×2', () => {
  const v = (titre, achat, vente, d) => art({ titre, statut: 'vendu', prixAchat: achat, prixVente: vente, dateVente: d });
  const r = PG.parType([v('Robe a', 5, 20, '2026-12-05'), v('Robe b', 6, 18, '2026-12-06'), v('Pull c', 10, 15, '2026-12-07'), v('Robe vieille', 5, 20, '2026-10-01')], '2026-12-01', REF);
  assert.equal(r.lignes[0].type, 'Robes'); assert.equal(r.lignes[0].ventes, 2);
  assert.equal(r.lignes[0].coefficient, 3.5);
  assert.equal(r.sousRegle.length, 1); assert.equal(r.sousRegle[0].titre, 'Pull c');
});

test('vers l\'objectif : mois, projection, paliers', () => {
  const plan = planDe({ plan: { debut: '2026-12-01', objectifJour: 50 } });
  const articles = Array.from({ length: 8 }, (_, i) => art({ statut: 'vendu', prixAchat: 6, prixVente: 20, dateVente: `2026-12-${String(i + 1).padStart(2, '0')}`, dateMiseEnLigne: '2026-12-01' }))
    .concat(Array.from({ length: 12 }, () => art({ dateMiseEnLigne: '2026-12-02' })));
  const o = PG.versObjectif({ articles, depenses: [] }, plan, REF);
  assert.equal(o.mois.objectif, 1500);
  assert.equal(o.mois.ventes, 8);
  assert.equal(o.mois.benefice, 112);
  assert.equal(o.mois.projection, 217);
  assert.equal(o.mois.joursRestants, 15);
  assert.ok(o.suivant > 0);
  assert.equal(o.taux, 8 / 20);
  assert.ok(o.ventesEnPlus > 0);
  assert.ok(o.annoncesJour > 0);
});

test('republication reconnue : même titre, ancienne annonce partie ou endormie', () => {
  const a = art({ annonceVinted: 10, titre: 'Robe satin noire' });
  const b = art({ annonceVinted: 11, titre: 'Pull rouge' });
  const annonces = [{ id: 11, favoris: 2, publie: '2026-12-10T10:00:00' }, { id: 20, titre: 'Robe satin noire', publie: '2026-12-16T09:00:00' }];
  assert.equal(PG.republication({ id: 20, titre: 'Robe satin noire' }, [a, b], annonces, REF), a);
  assert.equal(PG.republication({ id: 21, titre: 'Pull rouge' }, [a, b], annonces, REF), null); // l'ancienne marche encore
  const c = art({ annonceVinted: 12, titre: 'Robe satin noire' });
  assert.equal(PG.republication({ id: 20, titre: 'Robe satin noire' }, [a, c], annonces, REF), null); // deux candidates
});

test('niche du moment : coût max pour tenir ×2', () => {
  assert.equal(PG.nicheDuMoment([]), null);
  const n = PG.nicheDuMoment([{ texte: 'robe satin', demande: 12, partis: 3, prixMedian: 25 }]);
  assert.equal(n.coutMax, 12.5);
  assert.equal(PG.publieesLe([art({ dateMiseEnLigne: REF }), art({ dateMiseEnLigne: '2026-12-15' })], REF), 1);
});

test('republication après un retrait automatique récent', () => {
  const a = { id: 'r', titre: 'Robe satin noire', statut: 'retire', retireAuto: '2026-12-12', annonceVinted: 10 };
  assert.equal(PG.republication({ id: 30, titre: 'Robe satin noire' }, [a], [], REF), a);
  assert.equal(PG.republication({ id: 30, titre: 'Robe satin noire' }, [{ ...a, retireAuto: '2026-11-01' }], [], REF), null);
  assert.equal(PG.republication({ id: 30, titre: 'Robe satin noire' }, [{ ...a, retireAuto: undefined }], [], REF), null);
});

test('republiée il y a moins de 7 jours : on attend avant de baisser', () => {
  const a = art({ annonceVinted: 1, prixAchat: 5, republieLe: '2026-12-14' });
  const s = PG.santeAnnonces([a], [{ id: 1, favoris: 0, vues: 3, publie: '2026-12-01T10:00:00' }], REF).liste[0];
  assert.equal(s.etat, 'dort'); assert.equal(s.remede, null);
});

test('annonce masquée : article retiré, et proposé pour relier son repost au titre changé', async () => {
  const V = await import('../js/vinted.js');
  const blazer = { id: 'b', titre: 'Blazer noir', statut: 'en_vente', annonceVinted: '1', prixAffiche: 35, coutAVenir: true };
  const nouvel = { id: 'n', titre: 'Veste tailleur élégante', statut: 'en_vente', annonceVinted: '2', prixAffiche: 32, annonceAuto: true };
  const annonces = [{ id: '1', titre: 'Blazer noir', masquee: true }, { id: '2', titre: 'Veste tailleur élégante' }];
  assert.deepEqual(V.annoncesSupprimees([blazer, nouvel], annonces, []).map((a) => a.id), ['b']);
  const ref = '2026-12-19';
  assert.deepEqual(PG.republicationsPossibles(nouvel, [blazer, nouvel], annonces, ref).map((a) => a.id), ['b']);
  // Toujours visible : rien à proposer.
  assert.deepEqual(PG.republicationsPossibles(nouvel, [blazer, nouvel], [{ id: '1', titre: 'Blazer noir' }, annonces[1]], ref), []);
  // Retiré tout seul il y a plus de 14 jours : plus proposé.
  assert.deepEqual(PG.republicationsPossibles(nouvel, [{ ...blazer, statut: 'retire', retireAuto: '2026-12-01' }, nouvel], annonces, ref), []);
  assert.deepEqual(PG.republicationsPossibles(nouvel, [{ ...blazer, statut: 'retire', retireAuto: '2026-12-15' }, nouvel], annonces, ref).map((a) => a.id), ['b']);
});

test('repost d’une annonce masquée : prix proche seulement, doublons regroupés', () => {
  const robe = { id: 'n', titre: 'Robe marron', statut: 'en_vente', annonceVinted: '9', prixAffiche: 50 };
  const ch = (id, annonce, prix) => ({ id, titre: 'Chemise vert sauge', statut: 'retire', retireAuto: '2026-12-18', annonceVinted: annonce, prixAffiche: prix });
  const annonces = [{ id: '9', titre: 'Robe marron' }];
  assert.deepEqual(PG.republicationsPossibles(robe, [robe, ch('a', '1', 20), ch('b', '2', 20)], annonces, '2026-12-19'), []);
  const veste = { ...robe, prixAffiche: 22 };
  assert.deepEqual(PG.republicationsPossibles(veste, [veste, ch('a', '1', 20), ch('b', '2', 20), ch('c', '1', 20)], annonces, '2026-12-19').map((a) => a.id), ['a']);
});
