# 0050 — Les images aussi dans GitHub

- Statut : adoptée
- Date : 2026-12-26. Complète 0017 et 0048.

## Contexte

Une alvéole pouvait ranger ses fichiers dans un dépôt GitHub (0017), mais les images des pages de carnet et les photos des arbres allaient toujours sur le compte Alvéa, qui a 1 Go en tout.

## Décisions

- **Le même choix pour tout.** Quand une alvéole a choisi un dépôt privé, les images des carnets et les photos des arbres y vont aussi. Rien de plus à régler. Le choix se trouve maintenant dans les réglages de toutes les alvéoles ; il vaut pour toutes celles qui partagent les mêmes membres.
- **Jamais dans un dépôt public.** Une photo qu'on y mettrait serait visible de tous, et resterait dans l'historique du dépôt. Elles vont alors sur le compte, et le réglage le dit. L'app redemande à GitHub si le dépôt est privé avant le premier envoi.
- **Rien n'attend en silence.** Un appareil sans GitHub envoie ces images sur le compte. Une image qu'on ne peut pas lire se montre comme telle, avec la raison.
- **Ce qui est déjà en ligne y reste**, comme pour les fichiers. Changer de choix ne déplace rien.

## Comment

- Où est chaque image : `kept_at`, propriété cachée de la page ou de l'arbre, une ligne par image (`<début de l'empreinte> github:<propriétaire>/<dépôt>:<chemin>`). Une image sans ligne est sur le compte. Lire par `keptPlace`, écrire par `withPlace` (`packages/model/src/files.ts`, pur) ; dans l'app, `placeOf` répond pour n'importe quel objet et n'importe quel morceau.
- Pas dans le contenu partagé de la page : dire où est une image n'est pas changer la page.
- Même nom de fichier et même place que 0017 : `fichiers/Tarte-aux-pommes-1a2b3c4d.jpg`, la vignette dans `fichiers/.vignettes/`. Une image déjà dans le dépôt n'y est pas envoyée deux fois.
- `is_private` sur l'objet dépôt, mis à jour à chaque import.
- Aucune table, aucune colonne : rien à relancer dans Supabase.

## Corrigé au passage

- Une image posée sur une page n'était envoyée qu'à la prochaine ouverture de l'app. Elle part dès que la page est enregistrée.
- Déplacer une page vers une autre alvéole n'allait pas chercher ses images absentes de l'appareil.

## Limites

- Mettre une page à la corbeille n'efface pas ses images du dépôt.
- Un membre sans accès au dépôt voit la page, pas ses images.
