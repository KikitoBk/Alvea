# 0013 — Tout GitHub depuis Alvéa

- Statut : adoptée
- Date : 2026-12-21

## Contexte

Objectif posé par Kilian : zéro étape à faire sur le site GitHub. Se connecter une fois, puis ajouter ses projets, en créer et tout gérer d'ici. Il manquait la connexion elle-même (un jeton à fabriquer à la main), le choix et la création d'un dépôt, la lecture des conversations et des changements, et la fusion.

## Décisions

- **Se connecter avec GitHub, par Supabase.** L'échange avec GitHub demande un secret, donc un serveur. Supabase le garde et fait l'échange gratuitement : aucun serveur à nous. Au retour, l'adresse porte le jeton GitHub (`provider_token`), rangé sur l'appareil comme le jeton manuel (0010), jamais synchronisé.
  - Sans compte Alvéa, GitHub crée le compte. Avec un compte, il s'y relie (`linkIdentity`).
  - Le bouton n'apparaît que si le projet Supabase a GitHub activé (`/auth/v1/settings`) ; sinon, le jeton manuel reste proposé.
  - Un retour que l'appareil n'a pas demandé est ignoré : un lien piégé ne peut pas imposer un autre compte ou un autre jeton.
- **Droits demandés : `repo` et `workflow`**, donc tous les dépôts de la personne. GitHub n'offre rien de plus fin pour ce type de connexion. Pour limiter l'accès à quelques dépôts, le jeton « fine-grained » reste possible.
- **Projets GitHub** : un dialogue liste les dépôts, en crée un (privé par défaut, avec un premier commit), et l'ajoute à une nouvelle alvéole ou à une existante. Il demande le réseau : créer un dépôt n'attend pas dans la file.
- **Conversation, fichiers changés, vérifications** : lus à l'ouverture du panneau et gardés dans `github_cache`, table locale (`localOnly`) vidée après 30 jours. Ce ne sont pas des objets : personne ne les filtre ni ne les relie, et ils peuvent être gros. Sans jeton, ils se lisent à la demande, pour ménager les 60 requêtes par heure.
- **Markdown des autres** : rendu par `react-markdown`, HTML ignoré. La page détient un jeton GitHub, rien de ce que d'autres écrivent ne doit s'y exécuter.
- **Fusion** : par la file d'envoi (0011), avec l'empreinte du commit relu. Si la branche a bougé depuis, GitHub refuse et Alvéa le dit. La branche est supprimée ensuite, sauf avis contraire, et seulement dans le même dépôt. Deux secondes après, un import ramène ce que la fusion a changé (issue fermée, commits).
- **Aussi dans la file** : sortir du brouillon (GraphQL, seule voie possible), mettre la branche à jour, approuver ou demander des changements, modifier la description.
- **Le type d'un objet se lit dans la base** au moment d'agir, pas dans l'écran : un clic plus rapide que le chargement des types était perdu.

## Conséquences

- Restent hors d'Alvéa : régler un conflit (dans le code, avec git), les réglages d'un dépôt (protections, suppression ; les accès : décision 0014) et l'édition d'un commentaire déjà envoyé.
- Le jeton est lisible par les pages de la même adresse (`kikitobk.github.io`) : n'y publier que des sites de confiance.
