# 0035 : changer d'alvéole

**Statut :** acceptée (23/12/2026). Complète les 0006, 0018 et 0034.

## Besoin

Une liste de jeux créée depuis l'Accueil est partie dans l'alvéole « Films », sans que rien ne le dise, ni moyen de la sortir de là. Et une alvéole de trop ne pouvait pas être supprimée : la quitter la laissait affichée, à moitié bloquée.

## Choix

- **Déplacer un objet** se fait là où l'on voit dans quelle alvéole il est, sur sa fiche et sur sa page. C'est le même objet : ses liens, sa page et son historique restent.
- **Ce qu'il contient le suit** (`belongs_to`, à toute profondeur) : les jeux d'une liste, les tâches d'un projet, les fichiers joints. Sauf ce qu'un autre objet qui reste contient aussi.
- **Son type aussi** : un type personnel devient celui du même nom là-bas, ou y est recréé ; une propriété ajoutée ici et remplie y est ajoutée.
- **Ses fichiers** sont rangés en ligne sous leur alvéole : ils descendent d'abord sur l'appareil, repartent sous la nouvelle, puis quittent l'ancienne.
- **Depuis l'Accueil**, ce que l'on crée va dans la dernière alvéole ouverte, et non dans la première alvéole de groupe.
- **Supprimer une alvéole** : réservé à son propriétaire, après confirmation, avec tout son contenu. Le serveur efface le reste par un déclencheur. « Quitter » n'est proposé que s'il y a d'autres membres.
- **Une liste vide** se voit dans les galeries, où l'on en crée aussi : sinon elle semble perdue.

## Limites

- Une issue, une pull request ou un commit GitHub ne se déplace pas seul, mais avec son dépôt (voir le complément).
- L'historique d'avant le déplacement reste lisible par les membres de l'ancienne alvéole, pas par ceux de la nouvelle : le serveur ne réécrit pas une ligne d'historique.

## Complément du 23/12/2026 : les dépôts GitHub

Un dépôt peut changer d'alvéole, avec ses issues, pull requests et commits. Leur id nomme l'alvéole (deux appareils importent ainsi la même ligne) : ils sont donc réécrits sous leur nouvel id (`idThere`), leurs liens suivent, puis l'ancienne ligne part. L'import suivant les retrouve. Refusé si le dépôt est déjà dans l'alvéole visée, ou si des modifications attendent d'être envoyées à GitHub.

Ce déplacement ne s'annule pas par Ctrl+Z : GitHub écrit dans ces lignes entre-temps, le retour serait à moitié fait. On le déplace de nouveau.

Limite : l'historique d'une issue déplacée repart du déplacement, et une mention @ de cette issue dans une page est à refaire.
