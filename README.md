# Mon business Vinted — tableau de bord

Application web personnelle pour suivre une activité de revente sur Vinted :
chiffre d'affaires, bénéfice, stock, délais de vente, bilan annuel.

Les données sont **saisies à la main ou importées en CSV** (export Vinteo,
tableur…). L'application ne se connecte jamais à Vinted : pas de risque pour le
compte.

## Lancer

Aucune installation, aucune dépendance. Il faut juste servir le dossier
(les modules JavaScript ne se chargent pas en `file://`) :

```sh
cd vinted-dashboard
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

Pour l'utiliser au quotidien, on peut le publier tel quel sur n'importe quel
hébergement statique (GitHub Pages, Netlify, Cloudflare Pages…).

## Où sont les données ?

Dans le `localStorage` du navigateur, **sur l'appareil uniquement**. Vider les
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
js/csv.js           lecture / écriture CSV (format Excel français)
js/stockage.js      localStorage + sauvegarde JSON
js/graphiques.js    graphiques SVG
js/exemple.js       données d'exemple fictives
js/icones.js        icônes au trait
tests/              node --test vinted-dashboard/tests/*.test.mjs
```
