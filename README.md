# Resold — tableau de bord d'achat-revente

Application web personnelle pour suivre une activité de revente sur Vinted :
chiffre d'affaires, bénéfice, stock, délais de vente, bilan annuel.

Les données sont **saisies à la main ou importées en CSV** (export Vinteo,
tableur…). L'application ne se connecte jamais à Vinted : pas de risque pour le
compte.

## Le parcours achat-revente

1. **Nouvel article** (bouton du tableau de bord, le seul point d'entrée) :
   « Acheté pour revendre » (par défaut) avec la bandelette *Ton achat* — prix
   payé, port, protection acheteur, date, où (Vinted, Shein, Leboncoin…) — ou
   « Je l'avais déjà » (aucun coût d'achat). Puis le prix affiché.
2. L'article apparaît dans **Articles → En vente**.
3. **Vendu** : bouton sur la carte, on saisit le prix final négocié
   (suggestions −10 / −20 / −30 %). Il passe dans **Articles → Vendus**.

Onglets : Tableau de bord · Articles (En vente / Vendus) · Achats (tout ce qui
a été acheté pour revendre, et ce que c'est devenu) · Bilan · Synchro & données.
Une erreur ? Corbeille sur la carte, ou « Supprimer » / « Annuler la vente »
dans la fiche de l'article.

## Mon plan (bouton « Plan » en haut à droite)

Pas d'onglet : le bouton ouvre la page du plan, « Retour » ramène à l'onglet
d'avant. Refait en décembre 2026 pour le dropshipping Shein : objectif
1 500 € par mois (50 €/jour), 1 à 2 h par jour, 5 annonces par jour, prix
jamais sous ×2 le coût. Tout se déduit des articles et des annonces relevées
par l'extension (`js/programme.js`, pur et testé) ; les réglages sont dans
`reglages.plan` (début, bénéfice visé par jour, annonces par jour, `coefMin`).

- **Aujourd'hui** : publier 5 annonces (comptées à la vraie date de
  publication sur Vinted, extension 0.12), la niche du moment d'après le Radar
  (coût Shein + port à ne pas dépasser pour tenir ×2 au prix médian), les
  annonces à republier, les offres aux favoris, le −10 % en dernier recours,
  les colis à envoyer. Les mêmes actions sont dans la bulle « À faire ».
- **Vers 1 500 €** : bénéfice du mois face à l'objectif (30 × l'objectif du
  jour), projection de fin de mois au rythme du mois, moyenne sur 30 jours,
  paliers (10, 20, 35, 50 €/jour), et l'écart traduit en ventes et en
  annonces par jour au taux de vente constaté. Des estimations, annoncées
  comme telles.
- **Santé des annonces** : en ligne, avec favoris, qui dorment, vues
  moyennes. Une annonce **dort** après 7 jours sans favori. Remèdes, dans
  l'ordre : **republier** (une tâche ; Resold reconnaît la nouvelle annonce au
  même titre et garde l'article, `annoncesPrecedentes`, `republieLe`), puis
  **offre aux favoris** (−10 %, jamais sous ×2 le coût, une par semaine,
  `offreLe`), puis **−10 %** en dernier recours, 7 jours après une
  republication restée sans favori.
- **Repost des ventes Shein** : 2 jours après la vente d'un article Shein
  (origine achat), une tâche « Remettre en ligne » (jusqu'à 14 jours après la
  vente, une par titre). Les reposts à faire comptent dans les annonces du
  jour : un repost, quatre nouvelles annonces. Titre, photos et description
  changent : la nouvelle annonce arrive dans « Trier », où « Ou c'est le
  repost d'une vente ? » propose les ventes Shein des 14 derniers jours (la
  plus proche en prix d'abord) ; Resold reprend l'origine Shein et le coût
  prévu (`repostDe`) et coche le repost (`repostLe`). Même titre : reconnu
  tout seul. « Fait » reste possible. « Pas de repost » (achat unique) note
  `sansRepost` sur les ventes de ce titre : plus de tâche, rien de compté.
- **Ce qui marche chez toi** : ventes par type d'article depuis le début du
  plan (nombre, marge moyenne, coefficient), et les ventes sous ×2.
- **Notifications** : programme du matin (9 h), bilan du soir (21 h), bilan
  de la semaine (dimanche 20 h).

Caisse, budget de rachat, phases et calculateur ont été retirés. Les seuils
sont des règles du plan, pas des garanties.

Dans la fiche d'un article acheté, le plan conseille le prix affiché
(coût × 3, au moins coût + 8 €) et le plancher (coût × 2, au moins coût + 5 €) ;
la feuille « Vendu » prévient quand une offre passe sous le plancher.

**Articles partagés** : « Je l'avais déjà » › « Partagé », avec ta part du prix
de vente (50 % par défaut, moitié moitié avec ta copine). Seule cette part
compte dans la marge, le bénéfice, les statistiques, les notifications et le
widget ; la tuile Chiffre d'affaires indique la part reversée. Tes propres
affaires ne comptent pas dans les ventes « sans prix d'achat ».

**Générateur d'annonce** : sans titre saisi, il part de la catégorie
(« Pulls & sweats » → « Pull »), puis la marque, la taille et la couleur. Les
mesures à plat ont été retirées de la fiche.

**Baisser un prix** : une annonce en ligne depuis 30 jours ou plus, sans baisse
dans les 14 derniers jours, a un bouton « −10 % » (arrondi à l'euro, alerte sous
le plancher). Chaque baisse est gardée (`baisses` : date, avant, après) et
s'affiche dans la fiche (« Historique du prix »), et sur la carte d'un article
vendu (« après 2 baisses »). Le prix est à changer aussi sur Vinted.

## À faire (la bulle en bas à droite)

Une bulle flottante, en bas à droite, ouvre la liste de ce qu'il reste à
faire. Son chiffre est rouge quand quelque chose presse. Rien n'est ajouté
au-dessus du tableau de bord.

- **Tâches ⚡ automatiques** (`js/taches.js`, calculées, jamais stockées) :
  commande Shein à passer dès qu'un article Shein se vend (bouton
  « Commandé »), colis à expédier (ventes Vinted en cours des 12 derniers
  jours, 5 jours pour envoyer), coût à compléter, annonces à trier, annonces
  du plan à publier, annonces à republier, offres aux favoris, −10 % en
  dernier recours (voir Mon plan), déclaration URSSAF. Elles
  disparaissent quand c'est fait ; cocher une tâche ⚡ la masque.
- **Colis à expédier** : seulement les ventes pas encore parties (l'extension
  0.10 relit chaque commande en attente : statut, colis, date limite). La date
  est celle de Vinted si l'extension la trouve ; sinon une estimation, 5 jours
  ouvrés après la vente, annoncée comme telle. « Délai prolongé ? » note la
  nouvelle date après une prolongation (`reglages.taches.delais`) ; la plus
  tardive des deux l'emporte. La carte Vinted en direct compte « À envoyer »
  avec la même règle.
- **Mes tâches** : texte, date, répétition (jour, semaine, mois). Une tâche
  répétée revient à sa prochaine date quand on la coche. Elles se
  synchronisent entre téléphone et ordinateur (`reglages.taches`).

## Radar (onglet Radar)

Pour trouver quoi vendre : tes recherches (5 au départ, 10 au plus) sont
faites par ton PC sur Vinted toutes les 4 h environ, de 9 h à minuit (extension 0.12.7). Resold
classe les annonces de moins de 3 jours des autres vendeurs (`js/radar.js`) :
**En demande** (favoris par jour depuis la mise en ligne, montée depuis le
dernier relevé), **Partis vite** (vendues ou disparues en moins de 3 jours avec
au moins 3 favoris), et **Recherches** classées par demande (moyenne des
favoris par jour du top 10, annonces parties, prix médian). Chaque annonce a
« Voir sur Vinted » et « Chercher sur Shein » (recherche Shein ouverte par toi,
rien n'est lu sur Shein). Réglage dans `reglages.radar`, déposé pour le PC dans
`resold-radar-reglages.json` ; résultats lus dans `resold-radar.json`.

## Photos des articles

Dans la fiche d'un article, « Ajouter une photo » (appareil photo ou galerie).
La photo est réduite en vignette (360 px, JPEG) et gardée sur l'appareil dans
IndexedDB (`js/photos.js`, base `resold-photos`) : ni réseau, ni synchro, ni
sauvegarde. Elle s'affiche sur la carte de l'article et dans la feuille « Vendu ».

Sans photo prise dans Resold, la carte affiche celle de l'annonce Vinted
(`photoVinted`, venue de l'extension), chargée depuis le site d'images de Vinted.

## Frais (onglet Achats)

Emballages, boosts, envois à sa charge : « Ajouter un frais » en bas de l'onglet
Achats (quoi, montant, date, catégorie). Ils comptent dans le bénéfice net, le
Bilan et la caisse du plan.

## Déclaration URSSAF (Bilan)

Pour une micro-entreprise d'achat-revente (`js/urssaf.js`, réglages
`reglages.urssaf`, synchronisés) : déclaration mensuelle, démarrée avec le plan
(même date de début) ; seul le taux se règle (12,3 % par défaut, indicatif).
« Arrêter le suivi » le coupe (il ne redémarre plus avec le plan) ; « Reprendre
le suivi » le relance. Le chiffre d'affaires à
déclarer ne compte que les articles achetés pour revendre, à la date de vente.
Échéance, cotisations estimées, « Copier le montant », « C'est déclaré », et un
rappels 7, 3 et 1 jour avant l'échéance (10 h) et le jour même (9 h et 19 h). Rien n'est envoyé à l'URSSAF.
Le suivi démarre tout seul avec le plan (déclaration mensuelle, même date de
début tant qu'aucune période n'est déclarée) ; il se règle aussi à la main.

## Notifications (au nom de Resold)

- L'application calcule elle-même le **planning** des notifications
  (`js/notifications.js`, pur et testé) à chaque enregistrement : objectif,
  annonces à 30 et 60 jours, programme du matin (9 h) et bilan du soir (21 h)
  quand le plan est démarré, bilan de la semaine (dimanche 20 h) et du mois,
  record, inactivité. Le programme et les bilans sont calculés avec ce que
  Resold sait à sa dernière ouverture.
- Le **serveur** `serveur-notifs/` (Cloudflare Worker gratuit, stockage
  Durable Object SQLite, passage chaque minute) reçoit ce planning et envoie
  chaque message à l'heure dite par Web Push (chiffrement RFC 8291 et
  signature VAPID RFC 8292 faits main avec WebCrypto, `src/webpush.js`).
  Il ne voit aucune donnée de vente, et aucun compte n'est nécessaire.
- Son adresse va dans `js/config.js` (`SERVEUR_NOTIFS`).
- Pour l'utilisateur : « Activer les notifications » dans Synchro & données,
  depuis l'application installée sur l'écran d'accueil (iOS 16.4 et plus).

### Déployer le serveur (une fois)

Cloudflare › Workers & Pages › Create › Import a repository › ce dépôt, avec
`serveur-notifs` comme dossier racine. Le stockage et la tâche de chaque
minute sont créés au déploiement. Test en local : `npm install` puis
`npx wrangler dev` dans `serveur-notifs/`.

## Extension Chrome « Resold · Vinted » (pour soi seul)

Dossier `extension/` (voir `extension/LISEZMOI.md`) : sur le Mac, Chrome ouvert,
elle relie le compte Vinted à Resold par le même Gist (fichier
`vinted-direct.json`). Version 0.4 : chaque vente porte l'identifiant exact de l'annonce vendue
(détail de la commande). Côté Resold, tes annonces Vinted entrent dans Resold dès
leur mise en ligne (« à compléter »), une vente est reliée à son annonce par cet
identifiant, et la fiche « D'où vient-il ? » règle l'origine en un toucher : à
moi, partagé 50/50, ou Shein (dropshipping : à la mise en vente, on note le prix
Shein et le port prévus, enregistrés mais pas comptés ; à la vente, ils deviennent
un vrai achat daté du jour de la vente ; sans coût prévu, il est demandé après la
vente, port réparti au prorata entre les articles d'une même commande). Le prix
de vente est celui réellement payé (détail de la commande, après négociation),
et il suit Vinted s'il change. « Tous Shein » et
« Tous à moi » trient d'un coup le premier import. Tant qu'une
vente est à compléter, le bénéfice est marqué provisoire et une notification le
rappelle (soir de la vente, puis 3 jours après). Version 0.3 : synchro des ventes, du dressing, du porte-monnaie et des
notifications ; messages aux favoris en file (3 à 6 minutes d'écart, rien de minuit à 9 h, sans
plafond par jour, rien de sauté) ; télécommande. Côté Resold (`js/vinted.js`) :
carte « Vinted en direct » (porte-monnaie, ventes en cours, favoris avec
Pause/Reprendre), chaque vente Vinted entre toute seule dans Resold : reliée à l'article
en vente de même titre (ou au titre nettement ressemblant), rattachée à une
vente déjà notée à la main (même titre, ou même prix le même jour), sinon créée
comme article vendu « à compléter » (coût d'achat) ; une vente annulée sur Vinted
est défaite ; les ventes d'avant le premier article de Resold sont ignorées ; quand Vinted donne l'annonce exacte d'une vente, Resold ne devine jamais par le titre ; une annonce supprimée sur Vinted (absente du dressing deux synchros de suite, sans vente) passe en « retiré » ; chaque changement est noté dans Bénéfice › Voir le détail, favoris et vues sur les cartes d'articles.

## Widget iPhone (Scriptable)

`widgets/vinted-pro-widget.js` : widget pour l'application gratuite
Scriptable (petit, moyen, grand). Il lit les données synchronisées (Gist) avec
le même code GitHub. Installation : coller `widgets/installer-scriptable.js`
dans un nouveau script Scriptable et l'exécuter (relancer pour mettre à jour).
Paramètre du widget : `rose`, `violet`, `vert`, `bleu` ou `ambre`.

Il affiche le plan : à gauche le compteur du jour (bénéfice net d'aujourd'hui
face à l'objectif par jour, en barre, remis à zéro chaque jour, avec la moyenne
sur 30 jours dessous) ; à droite l'objectif du mois, en arc ; dessous, annonces
du jour, ventes du mois, annonces en ligne. Le grand ajoute « À faire aujourd'hui » et les dernières ventes ; le petit
resserre l'arc, le compteur du jour, les annonces et les ventes du jour.

Tant que les notifications de l'application ne sont pas activées, le widget
envoie les siennes (au nom de Scriptable, à chaque rafraîchissement) : objectif atteint, presque atteint ou en retard, annonces à
surveiller (30 j) ou à relancer (60 j), bilan de la semaine et du mois, record
battu, une semaine sans activité. Chacune une seule fois, à toute heure, réglables dans le menu du script (« Notifications »).

`widgets/shadow-widget.js` : le widget de l'application Shadow (dépôt Muscu),
qui lit le résumé `shadow-widget.json` que Shadow dépose quand on active son
widget (Profil › Moi › Widget). Même code GitHub possible.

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

## Pas de zoom

L'application ne se zoome pas comme un site (viewport, `touch-action`, gestes
bloqués, champs à 16 px pour éviter le zoom automatique de l'iPhone).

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
Vert, Bleu, Ambre (le thème clair a été retiré ; s'il était choisi, l'app repasse en rose). Pastilles dans l'en-tête, et un dé
pour en tirer un au hasard ; le choix est retenu par le navigateur. L'œil de la
carte Bénéfice masque tous les montants (pratique pour montrer l'écran).

Polices embarquées dans `polices/` (Unbounded pour les chiffres, Manrope pour
le texte, licence SIL OFL) : l'application ne charge rien depuis Internet.


Style brillant (fin de `styles.css`) : boutons et filtres actifs en dégradé
avec un reflet, jauges en dégradé avec reflet, chiffres clés et logo en dégradé
nacré (thèmes sombres), cartes légèrement teintées, pastilles en billes. Les
couleurs dérivent de l'accent du thème (`--clair`, `--sombre`, `--chaud`).

## Structure

```
index.html          page unique
styles.css          thèmes sombres, style brillant, mobile
js/app.js           interface (onglets, formulaires, import)
js/calculs.js       tous les calculs, fonctions pures
js/achats.js        achats, lots, répartition du coût
js/photos.js        vignettes des articles (IndexedDB, sur l'appareil)
js/urssaf.js        déclaration URSSAF (périodes, CA, échéances)
js/plan.js          le plan : caisse, rythme, paliers, phases, prix conseillés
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
