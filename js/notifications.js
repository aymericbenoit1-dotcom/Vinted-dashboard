// Le planning des notifications, calculé dans l'application.
//
// Toutes les modifications passent par l'application : à chaque
// enregistrement, elle recalcule ce qu'il faudra annoncer et quand, et envoie
// ce planning au serveur de notifications (serveur-notifs/). Le serveur ne
// voit donc jamais les données : seulement des messages datés, qu'il envoie à
// l'heure dite. Une notification déjà partie (même clé) ne repart jamais.
//
// Module pur (ni DOM, ni réseau), vérifié par les tests.
// Format : titre « smiley : texte court », puis le corps en dessous.

import { planDe } from './plan.js';
import { periodes } from './urssaf.js';
import { tachesAuto } from './taches.js';
import { versObjectif } from './programme.js';

export const TYPES_NOTIFS = {
  objectif: 'Objectif du mois',
  annonces: 'Annonces qui dorment (30 et 60 jours)',
  matin: 'Programme du matin, 9 h (plan démarré)',
  soir: 'Bilan du soir, 21 h (plan démarré)',
  bilans: 'Bilan de la semaine (dimanche 20 h) et du mois',
  records: 'Records battus',
  activite: 'Rappel après 7 jours sans activité',
  urssaf: 'Déclaration URSSAF (7, 3 et 1 jour avant, le jour même matin et soir)',
  completer: 'Coût à indiquer après une vente Vinted ajoutée toute seule',
};

const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const pad = (x) => String(x).padStart(2, '0');
const n = (v) => (Number.isFinite(v) ? v : 0);
const part = (a) => (a.origine === 'perso' && Number.isFinite(a.partGardee) ? Math.max(0, Math.min(100, a.partGardee)) / 100 : 1);
const marge = (a) => n(a.prixVente) * part(a) - n(a.prixAchat) - n(a.frais);

export const isoJour = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Un instant à l'heure locale du téléphone : jour ISO + heure. */
const instant = (iso, heure, minute = 0) => { const [a, m, j] = iso.split('-').map(Number); return new Date(a, m - 1, j, heure, minute).getTime(); };
const decaler = (iso, j) => { const [a, m, d] = iso.split('-').map(Number); return isoJour(new Date(a, m - 1, d + j)); };
const joursEntre = (a, b) => Math.round((instant(b, 12) - instant(a, 12)) / 86400000);
const lundiDe = (iso) => { const [a, m, d] = iso.split('-').map(Number); return decaler(iso, -((new Date(a, m - 1, d).getDay() + 6) % 7)); };
const finMois = (cle) => { const [a, m] = cle.split('-').map(Number); return `${cle}-${pad(new Date(a, m, 0).getDate())}`; };
const moisSuivant = (cle) => { const [a, m] = cle.split('-').map(Number); return isoJour(new Date(a, m, 1)).slice(0, 7); };
const nomMois = (cle) => MOIS_LONG[Number(cle.slice(5, 7)) - 1];
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const pl = (x, mot) => `${x} ${mot}${x > 1 ? 's' : ''}`;

/** 786 € · 1 234 € · 12,50 € (centimes seulement sous 100 € et s'il y en a). */
export function euros(v) {
  if (!Number.isFinite(v)) return '—';
  const signe = v < 0 ? '−' : '';
  const a = Math.abs(v);
  const milliers = (x) => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  if (a < 100 && Math.round(a) !== a) {
    const [e, c] = a.toFixed(2).split('.');
    return `${signe}${milliers(e)},${c} €`;
  }
  return `${signe}${milliers(Math.round(a))} €`;
}

const listeTitres = (arts) => {
  const t = arts.slice(0, 3).map((a) => `« ${a.titre || 'Article'} »`);
  if (arts.length > 3) return `${t.join(', ')} et ${pl(arts.length - 3, 'autre')}`;
  return t.length === 2 ? t.join(' et ') : t.join(', ');
};

/**
 * Le planning : [{ cle, type, quand (ms), titre, corps }].
 * options.depuis (ms) : l'activation des notifications ; les annonces et
 * rappels dont l'échéance est passée avant ne sont pas annoncés (pas
 * d'avalanche au premier jour). options.coupes : types désactivés.
 * options.vinted : le résumé de l'extension (annonces, ventes), pour le
 * programme du matin.
 */
export function planning(d, { maintenant = new Date(), depuis = 0, coupes = {}, vinted = null } = {}) {
  const articles = Array.isArray(d.articles) ? d.articles : [];
  const depenses = Array.isArray(d.depenses) ? d.depenses : [];
  const t = maintenant.getTime();
  const auj = isoJour(maintenant);
  const mois = auj.slice(0, 7);
  const vendus = articles.filter((a) => a.statut === 'vendu' && a.dateVente);
  const bilan = (debut, fin) => {
    const v = vendus.filter((a) => a.dateVente >= debut && a.dateVente <= fin);
    const dep = depenses.filter((x) => x.date >= debut && x.date <= fin).reduce((s, x) => s + n(x.montant), 0);
    return { nb: v.length, ca: v.reduce((s, a) => s + n(a.prixVente), 0), benefice: v.reduce((s, a) => s + marge(a), 0) - dep };
  };
  const objectifs = (d.reglages && d.reglages.objectifs) || {};
  const objectifDe = (m) => (objectifs[m] && objectifs[m].montant > 0 ? objectifs[m] : null);
  const sortie = [];
  // « journee » : ancien nom du programme du matin (un réglage coupé le reste).
  const ajouter = (x) => { if (!coupes[x.type] && !(x.type === 'matin' && coupes.journee)) sortie.push({ ...x, quand: Math.max(x.quand, t) }); };

  // Objectif du mois.
  const o = objectifDe(mois);
  if (o) {
    const b = bilan(`${mois}-01`, auj);
    const valeur = o.type === 'ca' ? b.ca : b.benefice;
    const ratio = valeur / o.montant;
    const quoi = o.type === 'ca' ? 'de chiffre d’affaires' : 'de bénéfice';
    if (ratio >= 1) {
      ajouter({ type: 'objectif', cle: `objectif-atteint-${mois}`, quand: t, titre: `🎯 : Objectif de ${nomMois(mois)} atteint`, corps: `${euros(valeur)} ${quoi} sur ${euros(o.montant)} visés. Bravo !` });
    } else if (ratio >= 0.8) {
      ajouter({ type: 'objectif', cle: `objectif-80-${mois}`, quand: t, titre: '🔥 : Objectif presque atteint', corps: `Plus que ${euros(o.montant - valeur)} pour boucler ${nomMois(mois)} (${Math.round(ratio * 100)} %).` });
    } else if (ratio < 0.5) {
      // Le 20 à 10 h, si on en est toujours là (le planning est recalculé à chaque vente).
      const vingt = instant(`${mois}-20`, 10);
      const restants = joursEntre(t > vingt ? auj : `${mois}-20`, finMois(mois));
      ajouter({ type: 'objectif', cle: `objectif-retard-${mois}`, quand: vingt, titre: '⏳ : Objectif en retard', corps: `${Math.round(ratio * 100)} % de ton objectif, et il reste ${pl(restants, 'jour')}. Une relance d’annonces peut aider.` });
    }
  }

  // Annonces qui dorment : à surveiller à 30 jours, à relancer à 60 (10 h),
  // regroupées quand plusieurs passent le cap le même jour.
  for (const [jours, type, emoji, libelle, conseil] of [
    [30, 'surveiller', '🟡', 'à surveiller', ''],
    [60, 'relancer', '🔴', 'à relancer', ' Baisse le prix ou republie.'],
  ]) {
    const parJour = new Map();
    for (const a of articles) {
      const debut = a.statut === 'en_vente' && (a.dateMiseEnLigne || a.dateAchat);
      if (!debut) continue;
      const jour = decaler(debut, jours);
      if (instant(jour, 10) < depuis) continue;
      if (!parJour.has(jour)) parJour.set(jour, []);
      parJour.get(jour).push(a);
    }
    for (const [jour, liste] of parJour) {
      const ids = liste.map((a) => a.id).sort().join('.');
      ajouter({
        type: 'annonces',
        cle: `${type}-${jour}-${ids}`,
        quand: instant(jour, 10),
        titre: liste.length > 1 ? `${emoji} : ${liste.length} annonces ${libelle}` : `${emoji} : Annonce ${libelle}`,
        corps: `${listeTitres(liste)} ${liste.length > 1 ? 'sont' : 'est'} en ligne depuis ${jours} jours.${conseil}`,
      });
    }
  }

  // Bilan de la semaine, dimanche à 20 h (recalculé à chaque enregistrement).
  const plan = d.reglages && d.reglages.plan ? planDe(d.reglages, auj) : null;
  const dimanche = decaler(lundiDe(auj), 6);
  const sem = bilan(lundiDe(auj), dimanche);
  if (instant(dimanche, 20) > t && (sem.nb > 0 || plan)) {
    let suite = '';
    if (plan) {
      const o = versObjectif(d, plan, auj);
      suite = ` Au rythme du mois : ≈ ${euros(Math.max(0, o.mois.projection))} fin ${nomMois(mois)}, pour ${euros(o.mois.objectif)} visés.`;
      if (o.suivant !== null) suite += ` Prochain palier : ${euros(o.suivant)}/jour.`;
    }
    ajouter({ type: 'bilans', cle: `semaine-${lundiDe(auj)}`, quand: instant(dimanche, 20), titre: '📅 : Ta semaine', corps: `${majuscule(pl(sem.nb, 'vente'))} et ${euros(sem.benefice)} de bénéfice cette semaine.${suite}` });
  }
  // Bilan du mois, le 1er du mois suivant à 9 h.
  const bm = bilan(`${mois}-01`, finMois(mois));
  if (bm.nb > 0 || o) {
    let suite = '';
    if (o) {
      const v = o.type === 'ca' ? bm.ca : bm.benefice;
      suite = v >= o.montant ? ' Objectif atteint.' : ` Objectif manqué de ${euros(o.montant - v)}.`;
    }
    const suivant = moisSuivant(mois);
    ajouter({ type: 'bilans', cle: `mois-${mois}`, quand: instant(`${suivant}-01`, 9), titre: `📊 : Bilan de ${nomMois(mois)}`, corps: `${pl(bm.nb, 'vente')}, ${euros(bm.benefice)} de bénéfice.${suite}${objectifDe(suivant) ? '' : ' Pense à fixer ton objectif du mois.'}` });
  }

  // Record : le mois en cours devient le meilleur (dès le deuxième mois d'activité).
  const parMois = {};
  for (const a of vendus) parMois[a.dateVente.slice(0, 7)] = (parMois[a.dateVente.slice(0, 7)] || 0) + marge(a);
  const anciens = Object.entries(parMois).filter(([m]) => m < mois).map(([, v]) => v);
  if (anciens.length && parMois[mois] > Math.max(...anciens)) {
    ajouter({ type: 'records', cle: `record-mois-${mois}`, quand: t, titre: '🏆 : Record battu', corps: `${majuscule(nomMois(mois))} est déjà ton meilleur mois : ${euros(parMois[mois])} de bénéfice.` });
  }

  // Une semaine sans rien de nouveau : 7 jours après la dernière activité, à 18 h.
  const dates = articles.flatMap((a) => [a.dateAchat, a.dateMiseEnLigne, a.dateVente]).filter(Boolean).sort();
  if (dates.length) {
    const der = dates[dates.length - 1];
    const quand = instant(decaler(der, 7), 18);
    if (quand >= depuis) {
      ajouter({ type: 'activite', cle: `activite-${der}`, quand, titre: '😴 : Une semaine au calme', corps: `Rien de nouveau depuis le ${Number(der.slice(8))} ${MOIS_COURT[Number(der.slice(5, 7)) - 1]}. Une nouvelle annonce ?` });
    }
  }
  // Le programme du matin (9 h, les 7 prochains jours) et le bilan du soir
  // (21 h, aujourd'hui), tant que le plan est démarré. Calculés avec ce que
  // Resold sait au dernier enregistrement.
  if (plan) {
    const compte = (taches, debut) => taches.filter((x) => x.id.startsWith(debut)).length;
    for (let k = 0; k < 7; k++) {
      const jour = decaler(auj, k);
      const quand = instant(jour, 9);
      if (quand <= t || quand < depuis) continue;
      const taches = tachesAuto({ articles, direct: vinted ? { ventes: vinted.ventes || [], annonces: vinted.annonces || [] } : null, plan: { ...plan, actif: true }, reglages: d.reglages, ref: jour });
      const publiees = articles.filter((a) => a.dateMiseEnLigne === jour).length;
      const reste = Math.max(0, plan.annoncesJour - publiees);
      const morceaux = [];
      if (reste) morceaux.push(`${pl(reste, 'annonce')} à publier`);
      const rep = compte(taches, 'republier-');
      if (rep) morceaux.push(`${rep} à republier`);
      const off = compte(taches, 'offre-');
      if (off) morceaux.push(`${pl(off, 'offre')} aux favoris`);
      const bai = compte(taches, 'baisser-');
      if (bai) morceaux.push(`${bai} à baisser`);
      if (k === 0) {
        const colis = compte(taches, 'expedier-');
        if (colis) morceaux.push(`${pl(colis, 'colis')} à envoyer`.replace('coliss', 'colis'));
        const cmd = compte(taches, 'commander-');
        if (cmd) morceaux.push(`${pl(cmd, 'commande')} Shein`);
      }
      if (!morceaux.length) continue;
      ajouter({ type: 'matin', cle: `matin-${jour}`, quand, titre: '☀️ : Ton programme', corps: `${majuscule(morceaux.join(' · '))}.` });
    }
    const soir = instant(auj, 21);
    if (soir > t && soir >= depuis) {
      const publiees = articles.filter((a) => a.dateMiseEnLigne === auj).length;
      const jourB = bilan(auj, auj);
      const o = versObjectif(d, plan, auj);
      const ventes = jourB.nb ? `${pl(jourB.nb, 'vente')} (${jourB.benefice >= 0 ? '+' : ''}${euros(jourB.benefice)})` : 'pas de vente';
      ajouter({ type: 'soir', cle: `soir-${auj}`, quand: soir, titre: '🌙 : Ta journée', corps: `${publiees} / ${plan.annoncesJour} annonces publiées, ${ventes}. ${majuscule(nomMois(mois))} : ${euros(o.mois.benefice)} sur ${euros(o.mois.objectif)}.` });
    }
  }

  // Déclaration URSSAF : 7, 3 et 1 jour avant l'échéance à 10 h, puis le jour
  // même à 9 h et à 19 h (même à 0 €, la déclaration reste obligatoire).
  for (const p of periodes(d, d.reglages, auj)) {
    if (p.declaree || p.statut === 'en_retard') continue;
    for (const [avant, heure, suffixe] of [[7, 10, '7'], [3, 10, '3'], [1, 10, '1'], [0, 9, '0'], [0, 19, '0-soir']]) {
      const jour = decaler(p.echeance, -avant);
      const quand = instant(jour, heure);
      const soir = heure >= 18;
      if (quand <= t || quand < depuis) continue;
      const [a, m, j] = p.echeance.split('-').map(Number);
      ajouter({
        type: 'urssaf', cle: `urssaf-${p.cle}-${suffixe}`, quand,
        titre: soir ? '🚨 : Dernières heures pour l’URSSAF' : avant === 0 ? '🚨 : Déclaration URSSAF aujourd’hui' : avant === 1 ? '🧾 : Déclaration URSSAF demain' : `🧾 : Déclaration URSSAF dans ${avant} jours`,
        corps: soir
          ? `Tu n’as pas encore marqué ${p.libelle} comme déclaré. Il reste jusqu’à minuit : ${euros(p.ca)} de chiffre d’affaires Vinted, plus tes e-books.`
          : avant === 0
          ? `Dernier jour pour déclarer ${p.libelle} : ${euros(p.ca)} de chiffre d’affaires Vinted (environ ${euros(p.cotisations)} de cotisations). Pense à ajouter tes e-books.`
          : `${majuscule(p.libelle)} : ${euros(p.ca)} de chiffre d’affaires à déclarer avant le ${j} ${MOIS_LONG[m - 1]} ${a} (environ ${euros(p.cotisations)} de cotisations).`,
      });
    }
  }
  // Vente arrivée de Vinted dont il manque le coût ou l'origine : rappel le soir
  // même à 19 h (tout de suite si c'est déjà passé), puis 3 jours après.
  for (const a of articles) {
    if (a.statut !== 'vendu' || !a.dateVente || !(a.origineAConfirmer || a.aCompleter || a.coutAVenir)) continue;
    if (joursEntre(a.dateVente, auj) > 14) continue;
    const quoi = a.coutAVenir ? 'son coût d’achat (Shein et port)' : 'd’où il vient : à toi, partagé, ou acheté et combien';
    for (const [k, jours] of [['soir', 0], ['rappel', 3]]) {
      const quand = instant(decaler(a.dateVente, jours), 19);
      if (quand < depuis || (jours && quand <= t)) continue;
      ajouter({ type: 'completer', cle: `completer-${a.id}-${k}`, quand, titre: '🧾 : Vente à compléter', corps: `« ${a.titre || 'Article'} » vendu ${euros(n(a.prixVente))} : indique ${quoi}, pour un bénéfice juste.` });
    }
  }
  return sortie.sort((a, b) => a.quand - b.quand);
}
