# Resold · Vinted (extension Chrome, pour toi seul)

Relie ton compte Vinted à Resold : ton Mac (Chrome ouvert) lit tes données
Vinted et les dépose dans ton Gist ; Resold les affiche sur ton téléphone, et
pourra envoyer des commandes (republier, relancer, messages aux favoris) que
l'extension exécute.

Rien ne part ailleurs que sur api.github.com, dans ton propre Gist.

## Installer (gratuit, sans Chrome Web Store)

1. Chrome › `chrome://extensions` › active « Mode développeur » (en haut à droite).
2. « Charger l'extension non empaquetée » › choisis le dossier `extension/`.
   Mise à jour : remplace le dossier par la nouvelle version, puis ↻ sur la
   carte de l'extension dans `chrome://extensions`, et recharge (F5) tes
   onglets Vinted.
3. Clique l'icône de l'extension › colle ton code GitHub (le même que dans
   Resold) › « Enregistrer et tester ».

## Mise à jour automatique (Windows, 0.14.4)

Une seule fois : dans le dossier de l'extension (celui chargé dans Chrome),
double-clique `installer-mise-a-jour.cmd`. Il programme dans le Planificateur
de tâches de Windows le script `mise-a-jour.ps1`, toutes les heures : il
compare la version du dossier à celle publiée sur GitHub et, si elle a
changé, télécharge le dépôt et remplace les fichiers du dossier (le manifest
en dernier). L'extension voit la nouvelle version sur le disque et se
recharge toute seule dans les 5 minutes, entre deux travaux. Plus de zip à
extraire ni de bouton ↻. Journal : `mise-a-jour.log` dans le dossier. Pour
arrêter : `desinstaller-mise-a-jour.cmd`.

## Ce qu'elle fait (version 0.3)

- **Synchro** toutes les 5 minutes (et au réveil du PC) tant qu'un onglet
  vinted.fr est ouvert : ventes (`escrow-orders/current-user`), dressing
  (`wardrobe/{toi}/items`, il faut avoir ouvert une fois son profil),
  porte-monnaie (`ledger/wallet/balance`), notifications. Résumé déposé dans le
  Gist (`vinted-direct.json`), lu par Resold sur le téléphone.
- **Messages aux favoris** (coupés par défaut, à activer dans l'extension ou
  depuis Resold) : chaque notification « favori » (lien `/inbox/want_it`) entre
  dans une file gardée sur le PC, du plus ancien au plus récent ; un message
  part toutes les 3 à 6 minutes, de 9 h à minuit (création de la conversation
  `messaging/main/inquiries`, puis `…/replies`). Un seul message par personne
  et par article, pas de limite par jour. Après une veille, les notifications
  sont relues jusqu'à la dernière déjà vue : rien n'est sauté. Pas d'onglet ou
  session expirée : la file attend. Trois échecs : l'entrée passe en
  « échecs », à réessayer d'un bouton. Au tout premier lancement, les favoris
  de plus de 7 jours (réglable) sont notés comme vus, sans message.
- **Télécommande** : Resold dépose `resold-commandes.json` (pause, reprise,
  activation des messages) ; l'extension l'exécute à sa synchro.
- **Onglet Vinted toujours prêt** (0.6) : Chrome ne peut plus le mettre en veille
  (économiseur de mémoire) ; s'il ne répond plus (onglet figé, extension mise à
  jour, sortie de veille du PC) ou si Vinted refuse un appel (en-têtes périmés),
  l'extension recharge l'onglet et réessaie. Sans onglet Vinted, elle en ouvre un,
  épinglé, en arrière-plan.
- **Panne** (0.7) : après un échec, nouvel essai 1 minute plus tard, puis 2, puis
  5 ; au 3e échec d'affilée, notification sur le PC et alerte dans Resold avec la
  cause (les dernières données restent affichées). Dès que ça repart, l'alerte
  disparaît.
- **Veille du PC** (0.8) : si Resold l'a activée (Notifications › « PC qui ne
  synchronise plus »), l'extension envoie un signe de vie au serveur de
  notifications à chaque synchro (jeton qui ne permet rien d'autre). Sans
  nouvelles depuis 45 min, ou en cas d'erreur, l'iPhone reçoit une alerte, même
  Resold fermé ; puis « refonctionne » au retour.
- **Colis à envoyer** (0.10) : tant qu'une vente des 30 derniers jours n'est
  pas expédiée, sa commande est relue à chaque synchro (statut de la commande,
  du colis, et la date limite d'envoi si Vinted la donne, prolongation
  comprise). Resold ne demande d'envoyer que les colis pas encore partis.
- **Favoris regroupés** (0.10.1) : Vinted réunit les favoris d'un même article
  dans une seule notification qu'il met à jour. Une notification est désormais
  notée avec sa date : quand elle change, le nouveau favori entre dans la file.
  Au passage à cette version, seuls les favoris des 3 derniers jours sont
  rattrapés. Resold montre ce que le PC voit des dernières notifications (type
  et forme du lien, sans nom) et la dernière erreur d'envoi.
- **Favoris au format de l'API** (0.10.2) : une notification de type 20 au lien
  « vintedfr://messaging?item_id=…&user_id=… » est un favori (forme vue sur ton
  compte), comme « /inbox/want_it?receiver_id=… ». Jamais de message à toi-même.
- **Radar** (0.11) : si Resold l'a activé (onglet Radar), le PC fait tes
  recherches (10 au plus, réglées dans Resold, fichier
  `resold-radar-reglages.json`) toutes les 4 h environ, de 9 h à minuit : 1re
  page, tri par pertinence, une recherche toutes les 4 à 9 s. Il suit les
  annonces de moins de 3 jours des autres vendeurs (favoris à chaque relevé),
  relit la fiche des 10 plus prometteuses pour voir la montée des favoris et
  celles qui partent, et dépose le tout dans `resold-radar.json`. Au moindre
  refus de Vinted (401, 403, 429 ou pas de réponse) : arrêt 24 h. Vinted
  interdit les recherches automatiques : c'est un risque assumé, tenu bas.
- **Message naturel** (0.11.1) : `{article}` devient « ce pull », « cette
  robe », « ces chaussons »… (premier mot connu du titre, sinon « cet article »),
  avec une majuscule en début de phrase ; plus de titre entier entre guillemets.
- **Date de publication** (0.12) : chaque annonce du dressing porte sa date de
  mise en ligne (champ de création, sinon horodatage de la première photo).
  Resold compte ainsi les annonces publiées du jour et l'âge réel de chaque
  annonce (une annonce dort après 7 jours sans favori).
- **Quatrième message type** (0.12.3) : « Bonjour ! Je viens de voir que
  {article} vous plaît 😊 Je vais bientôt déménager et j’aimerais alléger mon
  dressing avant de partir, alors je peux vous faire une petite remise :
  dites-moi si ça peut vous convenir ! ». La liste type jamais
  retouchée le reçoit d'office ; une liste à toi reste telle quelle.
- **Radar, adresse apprise** (0.12.1) : le PC note le résultat de chaque
  recherche (réponse de Vinted, annonces reçues, de moins de 3 jours, sans
  date), que Resold affiche dans Radar › Recherches. Il utilise l'adresse de
  recherche que le site Vinted appelle lui-même, apprise la première fois que
  tu fais une recherche sur vinted.fr dans Chrome ; à défaut,
  `/api/v2/catalog/items`.
- **Radar, vitesses justes** (0.12.4) : la recherche de Vinted ne donne pas
  la date de mise en ligne. Une annonce sans date n'est plus jugée sur le
  temps écoulé depuis que le radar l'a vue (d'où des « 220 ❤ en 1 h »), mais
  sur les favoris gagnés entre deux passages. Le PC relit d'abord les fiches
  sans date pour apprendre leur vraie date quand la fiche la donne.
- **Liens du radar** (0.12.5) : l'adresse d'une annonce trouvée par la
  recherche est toujours complète (`https://www.vinted.fr/items/…`) ; avant,
  un chemin seul ouvrait une page 404 sur github.io.
- **Message de favori introuvable** (0.12.6) : si Vinted répond 404 ou 410
  (annonce retirée ou vendue, compte supprimé), le message est abandonné tout
  de suite, sans trois essais, et Resold l'affiche comme une simple note.
- **Rythme plus humain** (0.12.7) : messages aux favoris toutes les 3 à 6
  minutes (au lieu de 2 à 3), sans limite par jour ; rien de minuit à 9 h, la
  file reprend vers 9 h. Radar toutes les 4 h environ, de 9 h à minuit. Un
  délai que tu as réglé toi-même dans l'extension est gardé.
- **Dix messages types** (0.12.8) : six de plus pour varier (taille et
  matière, offre à proposer, réduction sur les lots, tri avant déménagement,
  « vous avez craqué ? », offres raisonnables). La liste type jamais retouchée
  passe d'office à dix ; une liste à toi reste telle quelle.
- **Favoris sans objet** (0.12.9) : avant d'écrire, le PC regarde ton
  dressing. Si l'annonce a été vendue ou retirée (repost) depuis le favori, il
  passe au suivant sans rien demander à Vinted. Les 404 gardés des versions
  d'avant ne comptent plus comme échecs.
- **Radar et session expirée** (0.12.10) : un 401 (ou pas de réponse) veut
  dire que la session de l'onglet Vinted a expiré, pas que Vinted refuse. Le
  PC recharge l'onglet et réessaie une fois ; si ça ne passe toujours pas,
  nouvel essai dans 1 h au lieu de 24. Les vrais refus (403, 429) gardent
  l'arrêt de 24 h. Une pause de 24 h posée pour un 401 par une version
  d'avant est levée à la mise à jour.
- **Offre aux favoris automatique** (0.12.11) : sur la tâche « Offre aux
  favoris » de Resold, « Envoyer aux N favoris » demande au PC d'écrire à
  chaque membre connu (ceux qui ont mis l'annonce en favori depuis
  l'activation des messages) : le prix proposé et le prix affiché, quatre
  tournures. Les offres passent avant les nouveaux favoris, au même rythme
  (3 à 6 min, rien de minuit à 9 h), une par membre et par article tous les
  7 jours au plus. Si aucun favori n'est connu (annonce d'avant
  l'extension), Resold propose plutôt la baisse de 10 %.
- **Radar renouvelé** (0.13.0) : les recherches sont triées par « plus
  récentes » (la pertinence redonnait les mêmes annonces chaque jour).
  Chaque passage note le plus grand numéro d'annonce reçu avec l'heure ; ces
  repères datent toutes les annonces à quelques heures près (les numéros
  Vinted croissent avec le temps ; s'ils ne croissaient pas, rien n'est
  deviné). 10 recherches par passage : les tiennes, puis celles du réservoir
  (tiré de tes ventes par Resold) à tour de rôle. 15 fiches relues au plus,
  seulement celles qui ont déjà des favoris. Les annonces écartées dans
  Resold (« Pas pour moi ») ne sont plus suivies.
- **Statistiques des favoris** (0.13.1) : à chaque synchro, le PC dépose
  l'historique jour par jour (favoris reçus, messages et offres envoyés, et
  sur quelles annonces), tiré de ce qu'il a déjà noté depuis l'activation des
  messages. Resold l'affiche par période (bouton « 📊 Statistiques »).
- **Messages plus naturels** (0.13.2) : les dix messages aux favoris et les
  quatre messages d'offre sont réécrits comme on écrit vraiment sur Vinted :
  ni deux-points, ni cœur, ni point d'exclamation à chaque phrase. La liste
  type jamais retouchée passe d'office à la nouvelle ; une liste à toi reste
  telle quelle.
- **Pas de message automatique à qui te parle déjà** (0.13.3) : avant chaque
  message ou offre, le PC lit ta boîte de réception Vinted (3 pages au plus).
  Si une conversation existe avec cette personne (elle t'a écrit, ou toi à
  elle), ou si elle a bougé depuis le dernier message automatique, rien ne
  part. Seconde vérification dans la conversation elle-même, juste avant
  d'écrire. Boîte illisible : rien ne part, et Resold affiche l'erreur.
- **Boîte de réception apprise, arrêts visibles** (0.13.4) : l'adresse de la
  boîte de réception s'apprend quand tu ouvres ta messagerie Vinted dans
  Chrome (comme pour la recherche du radar). Boîte illisible : la file
  attend 30 minutes et réessaie, sans rien compter comme échec (les favoris
  tombés en échec en 0.13.3 reviennent dans la file). Quand les messages
  s'arrêtent (boîte illisible, onglet fermé, connexion expirée), Resold
  affiche depuis quand, pourquoi, quoi faire et le prochain essai, avec une
  notification à l'arrêt et à la reprise.
- **Vérification jamais bloquante** (0.13.5) : la vérification « déjà en
  contact » ne lit plus que la première page de la boîte de réception (un seul
  appel, comme quand tu ouvres ta messagerie), sans relire la conversation.
  Si la boîte est illisible ou son adresse inconnue, le message part comme
  avant : rien n'est bloqué, rien ne compte comme échec. L'adresse par défaut
  qui a échoué n'est retentée qu'une fois par jour. Les arrêts affichés dans
  Resold ne concernent plus que l'onglet fermé et la connexion expirée.
- **Pas de message en pleine discussion** (0.14.11) : la lecture des 5 pages
  de la boîte de réception (100 conversations, gardées 30 min) vaut maintenant
  aussi pour les messages aux nouveaux favoris, pas seulement les offres.
- **Offres plus prudentes** (0.14.10) : une offre n'est plus envoyée si le
  prix de l'annonce a changé depuis la demande (baissé ou négocié), et avant
  une offre le PC regarde 5 pages de ta boîte de réception (100 conversations,
  gardées 30 min) au lieu d'une, pour ne pas écrire à quelqu'un avec qui tu
  as déjà négocié.
- **Prix Shein juste** (0.14.9) : le radar prenait parfois le montant
  « Économiser 10,13 € » pour le prix de la robe. Les montants d'économie
  et de réduction sont maintenant écartés.
- **Fini les onglets Shein en série** (0.14.8) : quand Chrome arrêtait
  l'extension au milieu d'une lecture de Shein, l'onglet restait ouvert et un
  nouveau passage était reprogrammé quelques minutes plus tard. Maintenant :
  jamais plus d'une lecture de Shein toutes les 3 h, une alarme perdue n'est
  remise qu'à l'heure prévue (4 h après le dernier passage), l'extension reste
  éveillée pendant la lecture, et un onglet resté ouvert est refermé au
  passage suivant ou au redémarrage.
- **Offres après les messages** (0.14.7) : les messages aux nouveaux favoris
  partent d'abord, les offres seulement quand aucun message n'attend. Le
  résumé donne les offres annonce par annonce (envoyées, en attente, prix),
  affichées par le bouton « 💬 Offres » de la carte Vinted en direct.
- **Radar suivi de près** (0.14.6) : à chaque synchro, le PC dit à Resold où
  en est le radar (prochain passage, dernière lecture de Shein, erreur) et le
  reprogramme si son alarme a disparu. Un radar Vinted en pause n'empêche plus
  de lire Shein.
- **Mise à jour sans fenêtre** (0.14.5) : la tâche passe par
  `lancer-mise-a-jour.vbs`, qui ne montre rien ; plus de fenêtre noire qui
  clignote. Une tâche déjà installée est corrigée toute seule au passage
  suivant.
- **Mise à jour automatique** (0.14.4) : voir plus haut. L'extension se
  recharge d'elle-même quand ses fichiers sur le disque changent de version.
- **Radar relancé après une mise à jour** (0.14.3) : Chrome efface les alarmes
  quand l'extension est mise à jour ; le radar ne repartait qu'au prochain
  changement de réglage. Il est reprogrammé quelques minutes après. Un radar
  lu pendant une pause de GitHub est redéposé à la reprise.
- **Annonces publiées sans attendre** (0.14.2) : une annonce publiée ou
  retirée part tout de suite vers Resold, comme une vente, au lieu
  d'attendre le dépôt des 10 minutes.
- **Moins d'écritures sur GitHub** (0.14.1) : GitHub n'accepte que 100
  modifications de Gist par heure pour tout le compte. Le PC ne redépose son
  résumé que s'il a changé, au plus toutes les 10 minutes (une vente ou une
  alerte part tout de suite), et au moins toutes les 30 minutes. Si GitHub
  freine quand même, le PC se tait jusqu'à la reprise au lieu d'insister.
- **Radar Shein** (0.14.0) : le gros du radar regarde maintenant Shein. À
  chaque passage, le PC ouvre un onglet Shein en arrière-plan, lit 3 de tes
  recherches (des mots, ou une adresse copiée avec tes filtres, par exemple
  l'entrepôt UE), en défilant doucement, 25 s à 1 min entre deux pages, sans
  aucun clic ni panier, puis referme l'onglet. Il relève prix, prix barré,
  photo, lien, note et entrepôt UE quand la carte l'affiche. Ensuite il
  cherche sur Vinted 8 robes de ta fourchette de prix (10 à 16 € par défaut,
  note 4,5 et plus) par leurs mots-clés : prix médian, fourchette, favoris.
  Resold juge chaque robe sur tes règles (port 2,50 €, ×2,5 visé). Au moindre
  captcha, le radar Shein s'arrête 48 h et Resold te prévient. Le radar Vinted
  ne fait plus que 3 recherches et 5 fiches par passage (les pépites).
  Nouvelle autorisation : `shein.com` (lecture des pages seulement).
- Les appels passent par l'onglet Vinted, avec la session et les en-têtes de la
  page (gardés en mémoire dans l'onglet, jamais enregistrés).

## Étapes

1. **Lien et découverte** (cette version) : l'extension se relie au Gist de
   Resold et note quelles adresses internes Vinted utilise quand tu navigues,
   pour savoir quoi lire. Aucune action sur ton compte.
2. Lecture de tes ventes, annonces et porte-monnaie, toutes les 5 minutes
   tant qu'un onglet Vinted est ouvert, affichées dans Resold.
3. Télécommande : Resold (téléphone) dépose des commandes, l'extension les
   exécute (republier, relancer).
4. Messages aux favoris, avec des limites pour réduire le risque.

Risque : ces outils ne sont pas autorisés par Vinted. L'extension reste lente,
lancée quand Chrome est ouvert, et plafonnée.
