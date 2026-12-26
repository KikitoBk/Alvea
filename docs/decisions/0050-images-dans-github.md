# 0050 — Les images aussi dans GitHub

- Statut : adoptée
- Date : 2026-12-26. Complète 0017 et 0048.

## Contexte

Une alvéole pouvait ranger ses fichiers dans un dépôt GitHub (0017), mais les images des pages de carnet et les photos des arbres allaient toujours sur le compte Alvéa, qui a 1 Go en tout.

## Décisions

- **Le même choix pour tout.** Quand une alvéole a choisi un dépôt privé, les images des carnets et les photos des arbres y vont aussi. Rien de plus à régler.
- **Le choix le plus proche l'emporte.** Il se fait dans les réglages de n'importe quelle alvéole, et vaut pour tout ce qui est dedans, sauf les alvéoles qui ont le leur. Une alvéole sans choix suit celle qui la contient ; elle peut aussi revenir à Alvéa alors que le reste va dans un dépôt.
- **Un choix suit son alvéole** quand elle entre dans une autre ou en sort. Si son dépôt n'est pas relié là où elle arrive, tout va au même endroit que le reste, et le réglage le dit.
- **Jamais dans un dépôt public.** Une photo qu'on y mettrait serait visible de tous, et resterait dans l'historique du dépôt. Elles vont alors sur le compte, et le réglage le dit. L'app redemande à GitHub si le dépôt est privé avant le premier envoi.
- **Rien n'attend en silence.** Un appareil sans GitHub envoie ces images sur le compte. Une image qu'on ne peut pas lire se montre comme telle, avec la raison.
- **Ce qui est déjà en ligne y reste**, comme pour les fichiers. Changer de choix ne déplace rien.

## Comment

- Le choix : pour une alvéole avec ses membres, `stores_files` sur l'objet dépôt (0017) ; pour une alvéole qui est dans une autre, `files_in` sur son objet (`propriétaire/dépôt`, ou `alvea`). Il se lit seulement par `readFileChoices` (`packages/model/src/places.ts`, pur ; `useFileChoice` dans l'interface) et s'écrit par `setFileRepository` ou `setPlaceFiles`.
- Ce qui est dans deux alvéoles suit celle où on l'a mis d'abord (`parentsOf`). `addFiles` crée le fichier et son lien d'un coup : l'envoi ne le voit jamais hors de sa place.
- Un dépôt qui refuse ne bloque pas les autres : une erreur par dépôt (`githubErrors`).
- Où est chaque image : `kept_at`, propriété cachée de la page ou de l'arbre, une ligne par image (`<début de l'empreinte> github:<propriétaire>/<dépôt>:<chemin>`). Une image sans ligne est sur le compte. Lire par `keptPlace`, écrire par `withPlace` (`packages/model/src/files.ts`, pur) ; dans l'app, `placeOf` répond pour n'importe quel objet et n'importe quel morceau.
- Pas dans le contenu partagé de la page : dire où est une image n'est pas changer la page.
- Même nom de fichier et même place que 0017 : `fichiers/Tarte-aux-pommes-1a2b3c4d.jpg`, la vignette dans `fichiers/.vignettes/`. Une image déjà dans le dépôt n'y est pas envoyée deux fois.
- `is_private` sur l'objet dépôt, mis à jour à chaque import.
- Aucune table, aucune colonne : rien à relancer dans Supabase.

## Corrigé au passage

- Une image posée sur une page n'était envoyée qu'à la prochaine ouverture de l'app. Elle part dès que la page est enregistrée.
- Déplacer une page vers une autre alvéole n'allait pas chercher ses images absentes de l'appareil.

## Limites

- Le dépôt créé depuis une alvéole qui est dans une autre est relié à celle qui a les membres : tous ceux qui s'y trouvent peuvent être choisis partout dedans.
- Mettre une page à la corbeille n'efface pas ses images du dépôt.
- Un membre sans accès au dépôt voit la page, pas ses images.
