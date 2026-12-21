# 0012 — Commits et branches GitHub

- Statut : adoptée
- Date : 2026-12-21

## Contexte

Avec les décisions 0010 et 0011, Alvéa suivait les issues et les pull requests, mais pas le code entre les deux : ni les commits, ni la création d'une branche, ni l'ouverture d'une pull request.

## Décisions

- **Un commit est un objet** de type `commit`, avec un id stable (`github:<alvéole>:<propriétaire/nom>@<sha>`). On peut donc le relier à une tâche, le citer dans une page, en faire une vue. Tout y vient de GitHub, titre compris : il ne se modifie pas.
- **Liens** : un commit appartient au dépôt (`belongs_to`) ; il appartient aussi à sa pull request, et implémente (`implements`) son issue. Le lien vient de la branche où il a été lu, ou d'un numéro cité dans le message (« Corrige #12 », « Titre (#14) »).
- **Types discrets** (`QUIET_TYPE_KEYS`) : les commits sont nombreux et noieraient le reste. Une vue ne les montre que si elle choisit le type « Commits ». Ailleurs, ils apparaissent dans une section « Commits » du panneau des objets liés, et en dernier dans la recherche.
- **Quantité** : le premier import prend les 100 derniers commits de la branche principale, les suivants tout ce qui est nouveau. S'y ajoutent les commits des pull requests qui viennent de changer et des branches d'issues dont le dernier commit n'est pas encore là, au plus 10 de chaque par import, pour ménager la limite de GitHub.
- **Branche d'une issue** : propriété `branch`, reconnue à son nom (`12-…` ou `fix/12-…`) ou créée depuis Alvéa. Elle se vide quand la branche n'existe plus sur GitHub.
- **Créer une branche, ouvrir une pull request** : deux nouveaux changements dans la file d'envoi (0011), avec les mêmes règles hors ligne, de refus et d'annulation. Le nom proposé suit le style de GitHub (`12-le-graphe-saute`). La pull request part de la branche de l'issue, avec « Fixes #12 » dans la description ; elle n'est proposée qu'une fois la branche créée.
- **Droits du jeton** : « Contents » s'ajoute à « Issues » et « Pull requests ». Sans lui, le reste continue de marcher et l'import dit ce qui n'a pas pu être lu.
- **Lectures toujours fraîches** (`cache: 'no-cache'`) : GitHub autorise le navigateur à réutiliser une réponse pendant une minute, ce qui pouvait cacher un changement tout juste envoyé.

## Conséquences

- Les types nouveaux n'ont demandé aucune colonne : la synchro ne change pas.
- Écrire du code reste l'affaire de git : Alvéa ne crée pas de commit et ne fusionne pas. Un bouton copie la commande pour passer sur la branche.
- Une branche se crée à partir d'une issue. Pour une tâche, on crée d'abord son issue.
- Une vue Kanban groupée par l'état GitHub ne change plus cet état en local seulement : fermer ou rouvrir passe par la file d'envoi, les autres déplacements sont ignorés.
