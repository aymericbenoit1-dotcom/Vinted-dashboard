import { MESSAGES_DEFAUT, modelesEffectifs, DELAI_FAVORIS, reglagesFavoris } from './logique.js';
const $ = (s) => document.querySelector(s);
const heure = (iso) => (iso ? new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '—');

function texteListe(decouverte) {
  return Object.values(decouverte).sort((a, b) => a.chemin.localeCompare(b.chemin))
    .filter((n) => !/tracking-events|phishing|info_banners|banners|j3r4zw|vinted\.lt|search-bar|seller_badges/.test(n.chemin))
    .map((n) => `${n.methode} ${n.chemin} [${n.statut}] ?${(n.requete || []).join('&')}${n.formeEnvoyee ? `\n  ENVOI ${JSON.stringify(n.formeEnvoyee)}` : ''}${n.forme ? `\n  REPONSE ${JSON.stringify(n.forme)}` : ''}`).join('\n');
}

async function afficher() {
  const s = await chrome.storage.local.get(['jeton', 'decouverte', 'actifLe', 'etat', 'derniereSynchro', 'moi', 'favoris', 'file', 'echecs', 'envoyes', 'prochainEnvoi']);
  if (s.jeton) $('#jeton').placeholder = 'Code enregistré (colle-en un autre pour le changer)';
  const e = s.etat || {};
  $('#etat-synchro').innerHTML = !s.derniereSynchro && !e.le ? '<p>Pas encore de synchro.</p>'
    : e.ok ? `<p class="ok">✓ Synchro à ${heure(e.le)} · ${e.ventes} ventes · ${e.annonces} annonces${e.favorisAjoutes ? ` · ${e.favorisAjoutes} nouveaux favoris` : ''}</p>`
    : `<p class="ko">✗ ${e.erreur || 'Erreur'} (${heure(e.le)})</p>`;
  $('#moi').innerHTML = s.moi ? '<small>Ton dressing est repéré.</small>' : '<small>Ouvre une fois ton profil Vinted (ton dressing) pour que tes annonces soient lues.</small>';
  const f = { actif: false, pause: false, modeles: MESSAGES_DEFAUT, ...DELAI_FAVORIS, ignorerJours: 7, ...reglagesFavoris(s.favoris || {}) };
  $('#fav-actif').checked = !!f.actif;
  $('#fav-pause').checked = !!f.pause;
  if (document.activeElement !== $('#fav-modeles')) $('#fav-modeles').value = modelesEffectifs(f.modeles).join('\n');
  $('#fav-min').value = f.min; $('#fav-max').value = f.max; $('#fav-jours').value = f.ignorerJours;
  $('#n-attente').textContent = (s.file || []).length;
  $('#n-envoyes').textContent = s.envoyes || 0;
  $('#n-echecs').textContent = (s.echecs || []).length;
  $('#reessayer').hidden = !(s.echecs || []).length;
  $('#prochain').innerHTML = !f.actif ? '<small>Messages coupés.</small>' : f.pause ? '<small>En pause.</small>'
    : (s.file || []).length ? `<small>Prochain message vers ${heure(s.prochainEnvoi)}.</small>` : '<small>File vide : chaque nouveau favori y entrera.</small>';
  $('#actif').textContent = s.actifLe ? `✓ Active sur Vinted (dernière page : ${heure(s.actifLe)}).` : '✗ Pas encore active : recharge ton onglet Vinted (F5).';
  $('#texte-liste').value = texteListe(s.decouverte || {});
}

const enregistrerFavoris = async (extra = {}) => {
  await chrome.runtime.sendMessage({ type: 'reglages-favoris', valeurs: {
    actif: $('#fav-actif').checked, pause: $('#fav-pause').checked,
    modeles: $('#fav-modeles').value.split('\n').map((l) => l.trim()).filter(Boolean),
    min: Number($('#fav-min').value) || DELAI_FAVORIS.min, max: Number($('#fav-max').value) || DELAI_FAVORIS.max, ignorerJours: Number($('#fav-jours').value) || 0, ...extra,
  } });
  afficher();
};
$('#fav-actif').addEventListener('change', () => enregistrerFavoris());
$('#fav-pause').addEventListener('change', () => enregistrerFavoris());
$('#fav-enregistrer').addEventListener('click', async () => { await enregistrerFavoris(); $('#fav-ok').textContent = '✓'; });
$('#reessayer').addEventListener('click', async () => { await chrome.runtime.sendMessage({ type: 'reessayer-echecs' }); afficher(); });
$('#synchroniser').addEventListener('click', async () => {
  $('#synchroniser').textContent = 'Synchro…';
  await chrome.runtime.sendMessage({ type: 'synchroniser' });
  $('#synchroniser').textContent = 'Synchroniser maintenant';
  afficher();
});
$('#enregistrer').addEventListener('click', async () => {
  const v = $('#jeton').value.trim();
  if (v) await chrome.storage.local.set({ jeton: v });
  $('#jeton').value = '';
  $('#etat').textContent = 'Test du lien…';
  const r = await chrome.runtime.sendMessage({ type: 'tester-gist' });
  $('#etat').textContent = r && r.ok ? '✓ Relié à Resold.' : `✗ ${r ? r.erreur : 'Pas de réponse'}`;
  afficher();
});
$('#copier').addEventListener('click', async () => {
  const zone = $('#texte-liste'); zone.focus(); zone.select();
  let ok = false;
  try { await navigator.clipboard.writeText(zone.value); ok = true; } catch { ok = document.execCommand && document.execCommand('copy'); }
  $('#copier').textContent = ok ? 'Copié ✓' : 'Sélectionné : fais Ctrl + C';
});
$('#vider').addEventListener('click', async () => { await chrome.storage.local.set({ decouverte: {} }); afficher(); });
chrome.storage.onChanged.addListener(() => afficher());
afficher();
