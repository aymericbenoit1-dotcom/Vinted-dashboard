# Vinted Pro — tableau de bord d'achat-revente

Application web personnelle pour suivre une activité de revente sur Vinted :
chiffre d'affaires, bénéfice, stock, délais de vente, bilan annuel.

Les données sont **saisies à la main ou importées en CSV** (export Vinteo,
tableur…). L'application ne se connecte jamais à Vinted : pas de risque pour le
compte.

## Le parcours achat-revente

1. **Achat** (onglet Achats ou bouton « + Achat ») : date, où, vendeur, prix
   payé, frais de port, protection acheteur, puis le ou les articles du lot.
   Le coût total est réparti à parts égales entre les articles (ajustable) :
   c'est le **coût de revient** de chaque article.
2. **Mettre en ligne** : bouton sur l'article, avec le prix affiché.
3. **Vendu** : bouton sur l'article, on saisit le prix final négocié
   (suggestions −10 / −20 / −30 %), la marge s'affiche aussitôt.

L'onglet Achats montre, pour chaque achat, ce qu'il a coûté, ce qu'il a déjà
rapporté et s'il est remboursé.

## Lancer

Aucune installation, aucune dépendance. Il faut juste servir le dossier
(les modules JavaScript ne se chargent pas en `file://`) :

```sh
# depuis le dossier du dépôt
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

Pour l'utiliser au quotidien, on peut le publier tel quel sur n'importe quel
hébergement statique (GitHub Pages, Netlify, Cloudflare Pages…).

## Installer comme une application

L'application est une PWA : une fois en ligne (par ex. sur GitHub Pages), elle
s'installe comme une vraie application et fonctionne **hors connexion**.

- **iPhone (Safari)** : ouvrir l'adresse → bouton Partager → « Sur l'écran
  d'accueil ».
- **Android (Chrome)** : ouvrir l'adresse → menu ⋮ → « Installer l'application ».
- **Ordinateur (Chrome ou Edge)** : ouvrir l'adresse → icône d'installation à
  droite de la barre d'adresse (ou menu → « Installer… »). Sur Mac avec Safari :
  Fichier → « Ajouter au Dock ».

### Publier sur GitHub Pages

1. Dépôt **public** contenant ces fichiers à la racine (aucune donnée
   personnelle n'y est : les données restent dans le navigateur).
2. Settings → Pages → Source « Deploy from a branch » → branche `main`,
   dossier `/ (root)` → Save.
3. Après une à deux minutes : `https://<identifiant>.github.io/<dépôt>/`.

Une mise à jour poussée sur `main` arrive toute seule dans l'application
installée à la prochaine ouverture avec connexion. Augmenter `VERSION` dans
`sw.js` à chaque modification pour nettoyer l'ancien cache.

Aucune dépendance externe, aucun serveur, aucun compte : l'application ne
dépend de rien d'autre que d'un hébergement de fichiers statiques.

## Synchronisation téléphone ↔ ordinateur

Onglet « Synchro & données ». Les données passent par un **Gist privé** sur le
compte GitHub de l'utilisateur (fichier `vinted-pro.json`), avec un jeton
GitHub limité au droit `gist`, collé sur chaque appareil. Pas de serveur, rien à
payer. Fusion par enregistrement : la modification la plus récente gagne, les
suppressions se propagent (`js/sync.js`).

## Où sont les données ?

Dans le `localStorage` du navigateur, **sur l'appareil uniquement** : le
téléphone et l'ordinateur ont chacun leurs propres données, elles ne se
synchronisent pas. Vider les
données du site les efface. Onglet « Import / export » : exporter une sauvegarde
JSON régulièrement (un bandeau le rappelle au bout de 30 jours), la restaurer
pour changer d'appareil.

## Définitions des indicateurs

| Indicateur | Calcul |
|---|---|
| Chiffre d'affaires | somme des prix de vente des articles vendus dans la période |
| Marge sur ventes | CA − prix d'achat des articles vendus − frais rattachés à ces articles |
| Bénéfice net | marge sur ventes − dépenses générales de la période |
| Délai de vente | jours entre la mise en ligne (à défaut l'achat) et la vente |
| Taux de vente | vendus dans la période ÷ (vendus + articles encore en vente à la fin de la période) |
| Capital immobilisé | prix d'achat des articles ni vendus ni retirés |
| Marge potentielle | prix affichés du stock − capital immobilisé |



Les frais d'un article (boost de l'annonce, port à ta charge…) se saisissent sur
l'article ; les dépenses qui ne concernent pas un article précis (emballages,
mise en avant du dressing, matériel) dans l'onglet « Dépenses ».

Le bilan annuel indique où l'on se situe par rapport aux seuils de la directive
européenne DAC7 (UE 2021/514) : la plateforme déclare à l'administration les
vendeurs ayant réalisé au moins 30 ventes ou 2 000 € de ventes dans l'année.
Ce n'est pas un avis fiscal.

## Thèmes

Style sombre et sobre, une seule couleur d'accent : Rose (par défaut), Violet,
Vert, Bleu, Ambre, plus un thème Clair. Pastilles dans l'en-tête, et un dé
pour en tirer un au hasard ; le choix est retenu par le navigateur. L'œil de la
carte Bénéfice masque tous les montants (pratique pour montrer l'écran).

Polices embarquées dans `polices/` (Unbounded pour les chiffres, Manrope pour
le texte, licence SIL OFL) : l'application ne charge rien depuis Internet.

## Structure

```
index.html          page unique
styles.css          thème clair / sombre, mobile
js/app.js           interface (onglets, formulaires, import)
js/calculs.js       tous les calculs, fonctions pures
js/achats.js        achats, lots, répartition du coût
js/sync.js          synchronisation (Gist GitHub)
js/animations.js    animations (transform/opacity, coupées si « réduire les animations »)
js/csv.js           lecture / écriture CSV (format Excel français)
js/stockage.js      localStorage + sauvegarde JSON
js/graphiques.js    graphiques SVG
js/exemple.js       données d'exemple fictives
js/icones.js        icônes au trait
sw.js               service worker (hors ligne)
manifest.webmanifest  installation comme application
icones/             icône de l'application
tests/              tests (node --test tests/*.test.mjs)
```
