# 0011 — Agir sur GitHub depuis Alvéa

- Statut : adoptée
- Date : 2026-12-21

## Contexte

La décision 0010 apportait les issues et pull requests dans Alvéa, en lecture. Pour suivre le travail sans aller-retour, il faut aussi agir dessus depuis l'objet : le fermer, le commenter, le renommer, et transformer une tâche d'Alvéa en issue.

## Décisions

- **Ce qu'on peut faire** depuis le panneau d'un objet :
  - fermer ou rouvrir une issue ou une pull request (jamais fusionner : cela reste sur GitHub, où l'on voit le code) ;
  - la commenter ;
  - la renommer, en modifiant son titre comme celui de n'importe quel objet ;
  - choisir ses étiquettes et les personnes assignées parmi celles du dépôt. La liste du dépôt est gardée sur l'appareil (`localStorage`, rafraîchie après une heure) : on peut choisir hors ligne. Les pastilles prennent la couleur que l'étiquette a sur GitHub : c'est une donnée, pas une couleur du thème ;
  - créer une issue à partir de n'importe quel autre objet d'une alvéole reliée à un dépôt. Le titre et la page de l'objet préremplissent l'issue (page convertie en Markdown, mentions écrites sans « @ » pour ne notifier personne). Une relation « suivi dans » relie ensuite l'objet à l'issue.
- **Local d'abord, avec une file d'envoi.** Le changement s'affiche tout de suite et s'inscrit dans l'historique. Il attend ensuite dans `github_outbox`, une table locale (`localOnly`) qui n'est jamais synchronisée : c'est l'appareil qui a fait le changement qui détient le jeton pour l'envoyer. Les envois partent dans l'ordre dès qu'il y a un réseau et un jeton : au démarrage, à chaque nouveau changement, au retour du réseau, et toutes les 30 secondes après un échec réseau.
- **Un titre ou un état plus récent remplace celui qui attend encore.** Fermer puis rouvrir avant l'envoi n'envoie rien.
- **Un import ne défait pas ce qui attend** : les champs concernés (`heldFields`) gardent la valeur choisie dans Alvéa tant que GitHub ne l'a pas reçue.
- **Refus** (jeton sans droit d'écriture, élément introuvable, règle de GitHub) : le changement reste affiché avec la raison, et deux choix, « Réessayer » ou « Annuler ». Annuler remet la valeur d'avant, sauf si elle a été modifiée depuis.
- **Jeton** : le même qu'en 0010, avec en plus la lecture et l'écriture des issues et des pull requests. Sans jeton, le panneau dit ce qui manque au lieu de proposer les actions.

## Conséquences

- La table `github_outbox` est la seule table locale : elle n'est ni dans `schema.sql` ni dans `sync-config.yaml`, par choix (voir plus haut).
- Ce que GitHub a reçu revient par l'import suivant, comme tout autre changement : un commentaire augmente le nombre de commentaires de l'issue.
- Les commentaires des autres ne sont pas copiés dans Alvéa, seul leur nombre l'est. Pour les lire, il faut passer par « Ouvrir sur GitHub ».
- La branche d'une pull request (« source → cible ») est importée en lecture seule. La liste des issues ne la donne pas : un appel de plus à la liste des pull requests, seulement quand des pull requests ont changé. S'il échoue, l'import continue sans elle.
- Commits et création de branches : décision 0012.
