# Mise a jour automatique de l'extension Resold (Windows, gratuit).
# Compare la version du dossier a celle publiee sur GitHub ; si elle a change,
# telecharge le depot, remplace les fichiers de ce dossier (manifest.json en
# dernier) et l'extension se recharge toute seule dans Chrome dans les 5 minutes.
# Ne touche a rien d'autre que ce dossier. Journal : mise-a-jour.log, ici.

$ErrorActionPreference = 'Stop'
$dossier = $PSScriptRoot
$journal = Join-Path $dossier 'mise-a-jour.log'
$depot = 'aymericbenoit1-dotcom/Vinted-dashboard'
function Noter($t) { Add-Content -Path $journal -Value ("{0:yyyy-MM-dd HH:mm}  {1}" -f (Get-Date), $t) -Encoding UTF8 }

# La tache lancait PowerShell directement : une fenetre noire clignotait a chaque passage.
# Elle passe une fois pour toutes par lancer-mise-a-jour.vbs, qui ne montre rien.
$vbs = Join-Path $dossier 'lancer-mise-a-jour.vbs'
$marque = Join-Path $dossier '.tache-sans-fenetre'
if ((Test-Path $vbs) -and -not (Test-Path $marque)) {
  try {
    schtasks.exe /Create /TN 'Resold - mise a jour extension' /SC HOURLY /TR "wscript.exe `"$vbs`"" /F | Out-Null
    if ($LASTEXITCODE -eq 0) { Set-Content -Path $marque -Value 'ok'; Noter 'Tache passee en mode sans fenetre' }
  } catch { Noter "Tache non modifiee : $($_.Exception.Message)" }
}

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $local = (Get-Content (Join-Path $dossier 'manifest.json') -Raw | ConvertFrom-Json).version
  $distant = (Invoke-RestMethod "https://raw.githubusercontent.com/$depot/main/extension/manifest.json?t=$([DateTimeOffset]::Now.ToUnixTimeSeconds())" -UseBasicParsing).version
  if (-not $distant) { throw 'version en ligne illisible' }
  if ($distant -eq $local) { exit 0 }

  $tmp = Join-Path $env:TEMP ("resold-maj-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $zip = Join-Path $tmp 'depot.zip'
  Invoke-WebRequest "https://codeload.github.com/$depot/zip/refs/heads/main" -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $source = Get-ChildItem $tmp -Directory | ForEach-Object { Join-Path $_.FullName 'extension' } | Where-Object { Test-Path (Join-Path $_ 'manifest.json') } | Select-Object -First 1
  if (-not $source) { throw 'dossier extension introuvable dans le telechargement' }

  # Tout sauf le manifest d'abord : l'extension ne se recharge qu'une fois les fichiers en place.
  Get-ChildItem $source -Recurse -File | Where-Object { $_.Name -ne 'manifest.json' -or $_.DirectoryName -ne $source } | ForEach-Object {
    $cible = Join-Path $dossier ($_.FullName.Substring($source.Length).TrimStart('\'))
    New-Item -ItemType Directory -Path (Split-Path $cible) -Force | Out-Null
    Copy-Item $_.FullName $cible -Force
  }
  Copy-Item (Join-Path $source 'manifest.json') (Join-Path $dossier 'manifest.json') -Force
  Remove-Item $tmp -Recurse -Force
  Noter "Mise a jour $local -> $distant"
} catch {
  Noter "Echec : $($_.Exception.Message)"
  exit 1
}
