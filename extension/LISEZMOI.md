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
