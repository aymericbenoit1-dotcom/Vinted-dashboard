// La liste « À faire » : des tâches automatiques, déduites des données (ventes
// Shein à commander, envois, coûts manquants, plan, annonces qui dorment,
// URSSAF), et tes tâches à toi. Module pur, vérifié par les tests.

import { joursEntre, ajouterJoursIso, aBaisser } from './calculs.js';
import { periodes } from './urssaf.js';

const pl = (x, mot) => `${x} ${mot}${x > 1 ? 's' : ''}`;
const enCoursVinted = (v) => !/annul|cancel|rembours|refund|termin|complet/i.test(`${v.statut} ${v.etape}`);

/**
 * Les tâches automatiques : [{ id, groupe: urgent|jour|bientot, source, titre, detail, echeance, action, cible }].
 * Elles disparaissent d'elles-mêmes quand la chose est faite.
 */
export function tachesAuto({ articles = [], direct = null, plan = null, reglages = {}, ref }) {
  const t = [];
  // Article Shein vendu : à commander tout de suite.
  for (const a of articles) {
    if (a.statut !== 'vendu' || !a.aCommander) continue;
    t.push({ id: `commander-${a.id}`, groupe: 'urgent', source: 'Vente', titre: `🛒 Commander « ${a.titre} » sur Shein`, detail: `Vendu le ${a.dateVente ? a.dateVente.split('-').reverse().join('/') : '—'}${a.prixAchat > 0 ? ` · coût ${a.prixAchat.toFixed(2).replace('.', ',')} €` : ''}`, echeance: a.dateVente, action: 'commande', cible: a.id });
  }
  // Ventes Vinted en cours : à expédier (ou à suivre), sauf si déjà terminées.
  if (direct && Array.isArray(direct.ventes)) {
    for (const v of direct.ventes) {
      const jour = (v.date || '').slice(0, 10);
      if (!enCoursVinted(v) || !jour || joursEntre(jour, ref) > 12) continue;
      t.push({ id: `expedier-${v.id}`, groupe: 'urgent', source: 'Vinted', titre: `📦 Expédier « ${v.titre} »`, detail: `Vendu le ${jour.split('-').reverse().join('/')} · se coche quand Vinted voit l’envoi terminé`, echeance: ajouterJoursIso(jour, 5), action: null, cible: v.id });
    }
  }
  // Coût à compléter (hors Shein à commander, déjà rappelé au-dessus).
  for (const a of articles) {
    if (a.statut !== 'vendu' || a.aCommander || !(a.origineAConfirmer || a.aCompleter || a.coutAVenir)) continue;
    t.push({ id: `cout-${a.id}`, groupe: 'jour', source: 'Chiffres', titre: `🧾 Indiquer le coût de « ${a.titre} »`, detail: 'Pour un bénéfice juste', echeance: null, action: 'origine', cible: a.id });
  }
  // Annonces arrivées de Vinted à trier.
  const aTrier = articles.filter((a) => a.statut === 'en_vente' && a.origineAConfirmer).length;
  if (aTrier) t.push({ id: 'trier', groupe: 'jour', source: 'Vinted', titre: `🏷️ Trier ${pl(aTrier, 'annonce')} : à toi, partagé ou Shein`, detail: 'Arrivées toutes seules depuis Vinted', echeance: null, action: 'trier', cible: null });
  // Plan : annonces à publier aujourd'hui.
  if (plan && plan.actif) {
    const publiees = articles.filter((a) => a.dateMiseEnLigne === ref).length;
    const reste = Math.max(0, (plan.annoncesJour || 0) - publiees);
    if (reste) t.push({ id: `publier-${ref}`, groupe: 'jour', source: 'Plan', titre: `✍️ Publier ${pl(reste, 'annonce')}`, detail: `${publiees} / ${plan.annoncesJour} publiées aujourd’hui`, echeance: ref, action: null, cible: null });
  }
  // Annonces qui dorment : baisser le prix (5 au plus).
  for (const a of articles.filter((x) => aBaisser(x, ref)).slice(0, 5)) {
    t.push({ id: `baisser-${a.id}`, groupe: 'jour', source: 'Annonce qui dort', titre: `📉 Baisser « ${a.titre} » de 10 %`, detail: `En ligne depuis ${joursEntre(a.dateMiseEnLigne || a.dateAchat, ref)} jours`, echeance: null, action: 'baisser', cible: a.id });
  }
  // URSSAF : période à déclarer.
  for (const p of periodes({ articles }, reglages, ref)) {
    if (p.statut !== 'a_declarer' && p.statut !== 'en_retard') continue;
    const jours = joursEntre(ref, p.echeance);
    t.push({ id: `urssaf-${p.cle}`, groupe: p.statut === 'en_retard' || jours <= 3 ? 'urgent' : 'bientot', source: 'URSSAF', titre: `🧾 Déclarer ${p.libelle}`, detail: `${p.ca.toFixed(2).replace('.', ',')} € de chiffre d’affaires`, echeance: p.echeance, action: 'urssaf', cible: p.cle });
  }
  return t;
}

/** Prochaine date d'une tâche répétée. */
export function prochaine(echeance, repetition, ref) {
  const base = echeance && echeance >= ref ? echeance : ref;
  if (repetition === 'jour') return ajouterJoursIso(base, 1);
  if (repetition === 'semaine') return ajouterJoursIso(base, 7);
  if (repetition === 'mois') {
    const [a, m, j] = base.split('-').map(Number);
    const d = new Date(Date.UTC(a, m, Math.min(j, 28)));
    return d.toISOString().slice(0, 10);
  }
  return null;
}

/** Tes tâches : à faire (triées par date) et faites aujourd'hui. */
export function tachesPerso(liste = [], ref) {
  const aFaire = liste.filter((x) => !x.fait).sort((a, b) => String(a.echeance || '9999').localeCompare(String(b.echeance || '9999')));
  const faites = liste.filter((x) => x.fait && x.fait.slice(0, 10) === ref);
  return { aFaire, faites };
}

/** Coche une tâche à toi : une tâche répétée revient à sa prochaine date. */
export function cocher(tache, ref, maintenant = new Date().toISOString()) {
  if (tache.repetition) return { ...tache, echeance: prochaine(tache.echeance, tache.repetition, ref), derniereFois: maintenant, fait: null };
  return { ...tache, fait: maintenant };
}

/** Le chiffre de la bulle : urgent (rouge) d'abord. */
export function badge(auto, perso, ref) {
  const urgentes = auto.filter((x) => x.groupe === 'urgent').length + perso.filter((x) => !x.fait && x.echeance && x.echeance <= ref).length;
  const total = auto.length + perso.filter((x) => !x.fait).length;
  return { urgentes, total };
}
