# 0034 : annuler, corbeille, sauvegarde

**Statut :** acceptée (22/12/2026). Complète la 0006.

## Besoin

Revenir en arrière à trois échelles : à l'instant (Ctrl+Z), plus tard (la corbeille), et quand il ne reste rien (une sauvegarde).

## Annuler

- **Une action = les lignes qu'elle a changées**, avant et après. `act` (`data/acts.ts`) les note en regardant passer la transaction : les fonctions de `repo.ts` n'ont qu'un nom à donner.
- **On ne remet pas la ligne entière**, seulement ce que l'action a changé, et seulement là où personne ne l'a changé depuis (`reversal`, pur). Ce qu'un autre a fait entre-temps reste, et le message le dit.
- **Annuler est une écriture comme une autre** : elle a sa ligne d'historique, se synchronise, et peut être rétablie.
- Créer puis placer ou ranger aussitôt compte pour une seule action.
- **Le texte d'une page garde le Ctrl+Z de l'éditeur**, un champ celui du navigateur.
- Un changement parti sur GitHub ne s'annule pas ainsi : Ctrl+Z le dit, plutôt que d'annuler autre chose à la place.
- La liste vit le temps de la visite, sur cet appareil.

## Corbeille

- Un objet à la corbeille garde ses liens, ses fichiers et ses places : le restaurer suffit. **Rien n'en part tout seul.**
- Supprimer pour de bon efface l'objet, ses liens, ses places et ses fichiers (ici et en ligne), sauf si un autre objet a les mêmes. Sur le serveur, un déclencheur efface aussi ce que l'on ne voit pas : les liens faits depuis d'autres alvéoles, et l'historique.
- Ce qui vient de GitHub ou d'un compte relié laisse une ligne vide (`erased`), sinon la prochaine mise à jour le ramènerait. Un fichier rangé dans un dépôt GitHub y reste.

## Sauvegarde

- **Un .zip ordinaire** : `alvea.json` (les lignes, en clair) et `fichiers/` (les octets, sous leur empreinte). Fait et relu sur l'appareil, sans serveur. Ni jeton, ni code d'invitation, ni corbeille effacée dedans.
- **Restaurer n'efface jamais rien.** Au choix : récupérer ce qui manque, ou revenir à cette version (ce qui a changé redevient comme avant, ce qui a été créé depuis reste). Tout peut être annulé.
- **Avec un compte, une alvéole qui n'est plus ici revient sous de nouveaux ids**, à soi : sur le serveur, l'ancienne peut exister sans que l'on en soit membre, et ses ids seraient refusés.
- Le fichier est lu comme venant de n'importe où : colonnes connues seulement, types intégrés jamais touchés, fichiers acceptés si leur contenu correspond à leur empreinte.
- L'historique repris est le sien : le serveur n'accepte pas celui des autres.

## À savoir

Revenir à un texte plus ancien est un changement de plus, écrit aussitôt dans l'état partagé (`settled`). Sans cela, une page ouverte ailleurs prendrait ce retour pour une version qu'elle connaît déjà, et l'annulerait.

## Écarté

Une corbeille qui se vide au bout de trente jours (perdre sans l'avoir décidé), et des sauvegardes automatiques dans le navigateur (perdues avec lui).
