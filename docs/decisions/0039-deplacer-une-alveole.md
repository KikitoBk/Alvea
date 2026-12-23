# 0039 — Déplacer une alvéole

Date : 2026-12-23. Complète 0035 et 0038.

## Le besoin

Une alvéole créée au mauvais endroit devait être refaite. On doit pouvoir la changer de place facilement : projet, liste, dépôt, arbre ou groupe, d'un simple geste.

## Le geste

- **Glisser** la cellule sur une autre alvéole, sur une étape du chemin (pour l'en sortir), ou sur le rayon (Personnel, Partagé, là où l'on est). Au doigt : appui prolongé, car un doigt qui bouge tout de suite fait défiler.
- **Choisir dans une liste** : bouton « Déplacer » en haut de l'alvéole, dans ses réglages, dans le menu sous son nom et dans Ctrl+K. La liste montre tous les endroits possibles, imbriqués, avec une recherche.
- Pendant le geste, ce qui ne peut pas la recevoir s'estompe : elle-même, ce qu'elle contient, un dépôt.

## Ce que ça écrit

Pour la personne, tout est une alvéole. Dans la base, il y en a deux sortes : celles qui ont leurs membres (`spaces`) et les objets rangés dedans. Aucune nouvelle donnée ni colonne.

| Déplacement | Écriture | Annulable |
| --- | --- | --- |
| Projet dans un projet, ou en sortir | relation « appartient à » | oui |
| Projet vers une autre alvéole | `moveTo` (0035), puis la relation | oui, sauf avec un dépôt |
| Groupe vers Personnel, ou l'inverse | `spaces.kind` | oui |
| Groupe **dans** une autre alvéole | il devient un projet (une liste s'il ne contient que des médias) | non : à déplacer de nouveau |
| Projet **à part** | il devient une alvéole avec ses membres | non : à déplacer de nouveau |

Les deux derniers changent qui y a accès. On le dit avant, avec les noms de ceux qui y gagnent ou y perdent l'accès, et rien n'est écrit sans réponse.

## Garde-fous

- L'ancienne alvéole n'est supprimée que si elle est vide : si quelque chose n'a pas pu suivre, elle reste et on le dit.
- Seul un propriétaire peut mettre son groupe dans une autre alvéole, comme pour la supprimer.
- Une alvéole où il y a d'autres membres ne passe pas dans Personnel : son genre est le même pour tous.
- La corbeille et les vues réglées d'une alvéole qui devient un projet disparaissent. C'est annoncé.
- Le texte écrit sur un projet qui devient une alvéole reste, comme page.
- Annuler ne défait jamais une moitié d'un déplacement (`asOne`).
