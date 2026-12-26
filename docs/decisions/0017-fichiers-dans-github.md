# 0017 — Ranger les fichiers dans GitHub

- Statut : adoptée
- Date : 2026-12-22. Vaut aussi pour les images des carnets et des arbres : 0050.

## Contexte

L'offre gratuite de Supabase donne 1 Go en tout et 50 Mo par fichier : vite rempli par des modèles 3D. GitHub accepte 100 Mo par fichier et conseille de rester sous 10 Go par dépôt.

## Décisions

- **Un choix par alvéole**, dans ses réglages : Alvéa (Supabase), un dépôt GitHub déjà relié, ou un nouveau dépôt privé créé sur place. Le choix est une propriété (`stores_files`) de l'objet dépôt, donc le même pour tous les membres. Une alvéole qui est dans une autre peut avoir le sien (0050).
- **Un fichier = un commit** sur la branche principale, dans `fichiers/`, sous un nom lisible suivi du début de son empreinte. Le message porte `[skip ci]` pour ne lancer aucune automatisation. La vignette est à côté.
- **L'objet dit où il est** : `stored` = `github:<propriétaire>/<dépôt>:<chemin>`. Un autre appareil va le chercher là, quel que soit le choix actuel de l'alvéole. Les fichiers déjà dans Supabase y restent.
- **Aussi dans l'autre sens** : le panneau d'un dépôt parcourt ses modèles 3D, images, PDF et livres, et les ajoute à l'alvéole sans les copier dans le dépôt.

## Limites

- Qui voit le dépôt voit les fichiers, et un membre sans accès au dépôt ne peut pas les ouvrir (décision 0014 pour l'inviter).
- Mettre un fichier à la corbeille ne l'efface pas du dépôt.
- Le jeton doit pouvoir écrire « Contents » ; la connexion GitHub (décision 0013) le permet.
