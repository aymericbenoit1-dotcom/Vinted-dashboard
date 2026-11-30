// Ce qui mérite une notification, d'après les données synchronisées.
// Module pur (ni DOM, ni réseau) : utilisé par la tâche GitHub qui envoie les
// notifications (notifications/envoyer.mjs) et vérifié par les tests.
// Format : titre « smiley : texte court », puis le corps en dessous.
// Chaque événement porte une clé unique : il n'est envoyé qu'une fois.

export const TYPES_NOTIFS = {
  objectif: 'Objectif du mois',
  annonces: 'Annonces qui dorment (30 et 60 jours)',
  bilans: 'Bilans de la semaine et du mois',
  records: 'Records battus',
  activite: 'Rappel après 7 jours sans activité',
};

const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const pad = (x) => String(x).padStart(2, '0');
const n = (v) => (Number.isFinite(v) ? v : 0);
const marge = (a) => n(a.prixVente) - n(a.prixAchat) - n(a.frais);

export const isoJour = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const versUtc = (iso) => { const [a, m, j] = iso.split('-').map(Number); return Date.UTC(a, m - 1, j); };
const joursEntre = (a, b) => Math.round((versUtc(b) - versUtc(a)) / 86400000);
const decaler = (iso, j) => new Date(versUtc(iso) + j * 86400000).toISOString().slice(0, 10);
const lundiDe = (iso) => decaler(iso, -((new Date(versUtc(iso)).getUTCDay() + 6) % 7));
const finMois = (cle) => { const [a, m] = cle.split('-').map(Number); return `${cle}-${pad(new Date(Date.UTC(a, m, 0)).getUTCDate())}`; };
const nomMois = (cle) => MOIS_LONG[Number(cle.slice(5, 7)) - 1];
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);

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
  if (arts.length > 3) return `${t.join(', ')} et ${arts.length - 3} autre${arts.length - 3 > 1 ? 's' : ''}`;
  return t.length === 2 ? t.join(' et ') : t.join(', ');
};

/**
 * Les événements du moment. Un événement simple : { type, cle, titre, corps }.
 * Un groupe (annonces) : { type, groupe: [{ cle, a }], message(articles) } —
 * on n'y cite que les articles qui viennent de passer le cap.
 */
export function evenements(d, maintenant = new Date()) {
  const articles = Array.isArray(d.articles) ? d.articles : [];
  const depenses = Array.isArray(d.depenses) ? d.depenses : [];
  const auj = isoJour(maintenant);
  const mois = auj.slice(0, 7);
  const vendus = articles.filter((a) => a.statut === 'vendu' && a.dateVente);
  const bilan = (debut, fin) => {
    const v = vendus.filter((a) => a.dateVente >= debut && a.dateVente <= fin);
    const dep = depenses.filter((x) => x.date >= debut && x.date <= fin).reduce((s, x) => s + n(x.montant), 0);
    return { nb: v.length, ca: v.reduce((s, a) => s + n(a.prixVente), 0), benefice: v.reduce((s, a) => s + marge(a), 0) - dep };
  };
  const pl = (x, mot) => `${x} ${mot}${x > 1 ? 's' : ''}`;
  const ev = [];

  // Objectif du mois.
  const objectifs = (d.reglages && d.reglages.objectifs) || {};
  const o = objectifs[mois] && objectifs[mois].montant > 0 ? objectifs[mois] : null;
  if (o) {
    const b = bilan(`${mois}-01`, auj);
    const valeur = o.type === 'ca' ? b.ca : b.benefice;
    const ratio = valeur / o.montant;
    const quoi = o.type === 'ca' ? 'de chiffre d’affaires' : 'de bénéfice';
    const restants = joursEntre(auj, finMois(mois));
    if (ratio >= 1) {
      ev.push({ type: 'objectif', cle: `objectif-atteint-${mois}`, titre: `🎯 : Objectif de ${nomMois(mois)} atteint`, corps: `${euros(valeur)} ${quoi} sur ${euros(o.montant)} visés. Bravo !` });
    } else if (ratio >= 0.8) {
      ev.push({ type: 'objectif', cle: `objectif-80-${mois}`, titre: '🔥 : Objectif presque atteint', corps: `Plus que ${euros(o.montant - valeur)} pour boucler ${nomMois(mois)} (${Math.round(ratio * 100)} %).` });
    } else if (maintenant.getDate() >= 20 && ratio < 0.5) {
      ev.push({ type: 'objectif', cle: `objectif-retard-${mois}`, titre: '⏳ : Objectif en retard', corps: `${Math.round(ratio * 100)} % de ton objectif, et il reste ${pl(restants, 'jour')}. Une relance d’annonces peut aider.` });
    }
  }

  // Annonces qui dorment : à surveiller dès 30 jours, à relancer dès 60.
  const enVente = articles.filter((a) => a.statut === 'en_vente' && (a.dateMiseEnLigne || a.dateAchat));
  const age = (a) => joursEntre(a.dateMiseEnLigne || a.dateAchat, auj);
  const relancer = enVente.filter((a) => age(a) >= 60);
  const surveiller = enVente.filter((a) => age(a) >= 30 && age(a) < 60);
  if (relancer.length) {
    ev.push({ type: 'annonces', groupe: relancer.map((a) => ({ cle: `relancer-${a.id}`, a })), message: (l) => ({
      titre: l.length > 1 ? `🔴 : ${l.length} annonces à relancer` : '🔴 : Annonce à relancer',
      corps: `${listeTitres(l)} ${l.length > 1 ? 'sont' : 'est'} en ligne depuis 60 jours. Baisse le prix ou republie.`,
    }) });
  }
  if (surveiller.length) {
    ev.push({ type: 'annonces', groupe: surveiller.map((a) => ({ cle: `surveiller-${a.id}`, a })), message: (l) => ({
      titre: l.length > 1 ? `🟡 : ${l.length} annonces à surveiller` : '🟡 : Annonce à surveiller',
      corps: `${listeTitres(l)} ${l.length > 1 ? 'sont' : 'est'} en ligne depuis 30 jours.`,
    }) });
  }

  // Bilan de la semaine passée, le lundi.
  if (maintenant.getDay() === 1) {
    const debut = decaler(lundiDe(auj), -7);
    const b = bilan(debut, decaler(debut, 6));
    if (b.nb > 0) ev.push({ type: 'bilans', cle: `semaine-${debut}`, titre: '📅 : Ta semaine', corps: `${pl(b.nb, 'vente')} et ${euros(b.benefice)} de bénéfice la semaine dernière.` });
  }
  // Bilan du mois passé, dans les trois premiers jours.
  if (maintenant.getDate() <= 3) {
    const prec = isoJour(new Date(maintenant.getFullYear(), maintenant.getMonth() - 1, 1)).slice(0, 7);
    const b = bilan(`${prec}-01`, finMois(prec));
    const op = objectifs[prec] && objectifs[prec].montant > 0 ? objectifs[prec] : null;
    let suite = '';
    if (op) {
      const v = op.type === 'ca' ? b.ca : b.benefice;
      suite = v >= op.montant ? ' Objectif atteint.' : ` Objectif manqué de ${euros(op.montant - v)}.`;
    }
    const rappel = objectifs[mois] && objectifs[mois].montant > 0 ? '' : ' Pense à fixer ton objectif du mois.';
    if (b.nb > 0 || op) ev.push({ type: 'bilans', cle: `mois-${prec}`, titre: `📊 : Bilan de ${nomMois(prec)}`, corps: `${pl(b.nb, 'vente')}, ${euros(b.benefice)} de bénéfice.${suite}${rappel}` });
  }

  // Record : meilleur mois de bénéfice (dès le deuxième mois d'activité).
  const parMois = {};
  for (const a of vendus) parMois[a.dateVente.slice(0, 7)] = (parMois[a.dateVente.slice(0, 7)] || 0) + marge(a);
  const anciens = Object.entries(parMois).filter(([m]) => m < mois).map(([, v]) => v);
  if (anciens.length && parMois[mois] > Math.max(...anciens)) {
    ev.push({ type: 'records', cle: `record-mois-${mois}`, titre: '🏆 : Record battu', corps: `${majuscule(nomMois(mois))} est déjà ton meilleur mois : ${euros(parMois[mois])} de bénéfice.` });
  }

  // Une semaine sans rien de nouveau (ni achat, ni mise en ligne, ni vente).
  const dates = articles.flatMap((a) => [a.dateAchat, a.dateMiseEnLigne, a.dateVente]).filter(Boolean).sort();
  if (dates.length && joursEntre(dates[dates.length - 1], auj) >= 7) {
    const der = dates[dates.length - 1];
    ev.push({ type: 'activite', cle: `activite-${lundiDe(auj)}`, titre: '😴 : Une semaine au calme', corps: `Rien de nouveau depuis le ${Number(der.slice(8))} ${MOIS_COURT[Number(der.slice(5, 7)) - 1]}. Une nouvelle annonce ?` });
  }
  return ev;
}

/**
 * Ce qu'il faut envoyer maintenant, et la mémoire mise à jour.
 * memoire : { envoyes: { cle: date }, initialise } ; coupes : { type: true }.
 * Au tout premier passage, on mémorise sans rien envoyer (pas d'avalanche).
 */
export function aEnvoyer(d, memoire, coupes = {}, maintenant = new Date()) {
  const m = { envoyes: { ...((memoire && memoire.envoyes) || {}) }, initialise: !!(memoire && memoire.initialise) };
  const jour = isoJour(maintenant);
  const sortie = [];
  for (const e of evenements(d, maintenant)) {
    const nouveaux = e.groupe ? e.groupe.filter((x) => !m.envoyes[x.cle]) : (m.envoyes[e.cle] ? [] : [{ cle: e.cle }]);
    if (!nouveaux.length) continue;
    for (const x of nouveaux) m.envoyes[x.cle] = jour;
    if (!m.initialise || coupes[e.type]) continue;
    sortie.push(e.groupe ? { type: e.type, ...e.message(nouveaux.map((x) => x.a)) } : { type: e.type, titre: e.titre, corps: e.corps });
  }
  // On oublie au bout de 120 jours (sauf les annonces, pour ne jamais les re-signaler).
  const limite = isoJour(new Date(maintenant.getTime() - 120 * 86400000));
  for (const [c, j] of Object.entries(m.envoyes)) if (j < limite && !/^(relancer|surveiller)-/.test(c)) delete m.envoyes[c];
  m.initialise = true;
  return { notifications: sortie, memoire: m };
}
