const $ = (s) => document.querySelector(s);

async function afficher() {
  const { jeton, decouverte = {}, actifLe } = await chrome.storage.local.get(['jeton', 'decouverte', 'actifLe']);
  $('#actif').textContent = actifLe ? `✓ Extension active sur Vinted (dernière page : ${new Date(actifLe).toLocaleTimeString('fr-FR')}).` : '✗ Pas encore active sur une page Vinted : recharge ton onglet Vinted (F5).';
  $('#texte-liste').value = texteListe(decouverte);
  if (jeton) $('#jeton').placeholder = 'Code enregistré (colle-en un autre pour le changer)';
  const lignes = Object.values(decouverte).sort((a, b) => a.chemin.localeCompare(b.chemin));
  $('#notes').innerHTML = lignes.length
    ? lignes.map((n) => `<tr><td><code>${n.methode} ${n.chemin}</code><br><small>${n.statut} · vu ${n.vu} fois${n.champs && n.champs.length ? ` · ${n.champs.join(', ')}` : ''}</small></td></tr>`).join('')
    : '<tr><td><small>Rien encore : ouvre vinted.fr dans un onglet et navigue un peu.</small></td></tr>';
}

$('#enregistrer').addEventListener('click', async () => {
  const v = $('#jeton').value.trim();
  if (v) await chrome.storage.local.set({ jeton: v });
  $('#jeton').value = '';
  $('#etat').textContent = 'Test du lien…';
  const r = await chrome.runtime.sendMessage({ type: 'tester-gist' });
  $('#etat').textContent = r && r.ok ? '✓ Relié à Resold.' : `✗ ${r ? r.erreur : 'Pas de réponse'}`;
  afficher();
});

function texteListe(decouverte) {
  return Object.values(decouverte).sort((a, b) => a.chemin.localeCompare(b.chemin))
    .filter((n) => !/tracking-events|phishing|info_banners|banners|j3r4zw|vinted\.lt|search-bar|seller_badges/.test(n.chemin))
    .map((n) => `${n.methode} ${n.chemin} [${n.statut}] ?${(n.requete || []).join('&')}${n.formeEnvoyee ? `\n  ENVOI ${JSON.stringify(n.formeEnvoyee)}` : ''}${n.forme ? `\n  REPONSE ${JSON.stringify(n.forme)}` : ''}`).join('\n');
}

$('#copier').addEventListener('click', async () => {
  const zone = $('#texte-liste');
  zone.focus();
  zone.select();
  let ok = false;
  try { await navigator.clipboard.writeText(zone.value); ok = true; } catch { ok = document.execCommand && document.execCommand('copy'); }
  $('#copier').textContent = ok ? 'Copié ✓' : 'Sélectionné : fais Ctrl + C';
});

$('#vider').addEventListener('click', async () => { await chrome.storage.local.set({ decouverte: {} }); afficher(); });

afficher();
