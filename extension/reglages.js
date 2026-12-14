const $ = (s) => document.querySelector(s);

async function afficher() {
  const { jeton, decouverte = {} } = await chrome.storage.local.get(['jeton', 'decouverte']);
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

$('#copier').addEventListener('click', async () => {
  const { decouverte = {} } = await chrome.storage.local.get('decouverte');
  const texte = Object.values(decouverte).map((n) => `${n.methode} ${n.chemin} [${n.statut}] ?${(n.requete || []).join('&')} → ${(n.champs || []).join(', ')}`).join('\n');
  await navigator.clipboard.writeText(texte);
  $('#copier').textContent = 'Copié ✓';
});

$('#vider').addEventListener('click', async () => { await chrome.storage.local.set({ decouverte: {} }); afficher(); });

afficher();
