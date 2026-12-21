# 0010 — Dépôts GitHub dans les alvéoles

- Statut : adoptée
- Date : 2026-12-21

## Contexte

Les tâches d'Alvéa et le travail fait dans le code vivaient à deux endroits sans lien. Il fallait voir les issues et pull requests d'un dépôt à côté des tâches, dans toutes les vues, sans serveur et sans rien payer.

## Décisions

- **Un dépôt est un objet « Dépôt »** de l'alvéole, avec sa propriété `repo` (`propriétaire/nom`). Le relier se fait dans les réglages de l'alvéole, ou par la palette : « Relier un dépôt GitHub ».
- **Issues et pull requests deviennent des objets** de deux nouveaux types, `issue` et `pull_request`. Ils ont une relation `belongs_to` vers le dépôt. Une pull request qui ferme une issue (« Fixes #1 ») a une relation `implements` vers elle. Comme tout objet, ils apparaissent dans le graphe, le canvas, les filtres et les pages, et on peut les relier aux tâches.
- **Propriétés « source GitHub » en lecture seule.** Les champs qui viennent de GitHub (état, numéro, étiquettes, auteur, adresse…) portent `source: 'github'` dans la définition du type. L'interface les affiche sans permettre de les modifier : ils se modifient sur GitHub. Les autres propriétés (la priorité d'une issue, une page, des relations) restent à Alvéa et l'import n'y touche jamais.
- **Ids stables** : `github:<alvéole>:<propriétaire/nom>#<numéro>`. Deux appareils qui importent le même dépôt écrivent les mêmes objets : la synchro les fusionne au lieu de les doubler.
- **L'import passe par `repo.ts`**, en une transaction. Il ne réécrit que les champs qui ont changé, et chaque changement ajoute une ligne d'historique (« État : Ouverte → Fermée »). La date de dernier import seule n'en ajoute pas.
- **Rien n'est supprimé** : une issue effacée sur GitHub reste dans Alvéa, où elle peut porter des notes et des relations.
- **Directement depuis le navigateur**, avec l'API REST publique de GitHub (gratuite, 60 requêtes par heure sans jeton). Après le premier import, seuls les éléments modifiés depuis le dernier passage sont demandés (`since`). Ouvrir une alvéole met ses dépôts à jour en arrière-plan si le dernier import date de plus de 15 minutes et que le réseau est là.
- **Jeton facultatif, propre à l'appareil.** Pour un dépôt privé, ou au-delà de 60 requêtes par heure : un jeton « fine-grained » en lecture seule (issues et pull requests). Il est rangé dans le navigateur (`localStorage`), n'est jamais synchronisé, et ne part que vers `api.github.com`.

## Conséquences

- Aucune table ni colonne nouvelle : tout tient dans les objets, les types et les relations, donc la synchro et le partage marchent sans changement côté serveur.
- Dans une alvéole partagée, un seul membre a besoin d'un jeton pour un dépôt privé : les objets importés arrivent chez les autres par la synchro.
- Hors ligne, les objets GitHub restent consultables et reliables ; la mise à jour attend le réseau.
- Pour plus tard : écrire vers GitHub (commenter, fermer), les commits et les branches, une connexion GitHub OAuth (demande un petit serveur pour l'échange du code).
