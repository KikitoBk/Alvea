# 0016 — Fichiers et modèles 3D

- Statut : adoptée
- Date : 2026-12-22

## Contexte

Images, PDF, sons et modèles 3D font partie des projets, mais restaient hors d'Alvéa.

## Décisions

- **Un fichier est un objet** : `model3d` pour les formats 3D, `file` pour les autres. Le joindre à une tâche crée une relation `belongs_to`. L'objet garde le format, la taille et l'empreinte (SHA-256) du contenu ; les octets sont ailleurs.
- **Sur l'appareil d'abord** : les octets vont dans IndexedDB (`blobs.ts`), rangés par empreinte. Le même fichier ajouté deux fois n'est gardé qu'une fois. Au-delà de 500 Mo, les fichiers les moins récents qui sont aussi en ligne quittent l'appareil.
- **Puis en ligne**, une fois connecté : un espace de stockage Supabase privé (`files`), au chemin `<alvéole>/<empreinte>`. Seuls les membres de l'alvéole y ont accès. Rien n'y est jamais réécrit. Un autre appareil télécharge un fichier quand on l'ouvre. Changer de serveur = remplacer l'objet `online` de `files.ts`.
- **Tant que l'espace n'existe pas** sur le serveur, les fichiers restent sur l'appareil et l'interface le dit. Rien n'est perdu, l'envoi reprend ensuite.
- **Vignettes** : une petite image est faite à l'ajout pour les images et les modèles 3D, puis envoyée avec le fichier, pour que le canvas n'ait pas à tout télécharger.
- **Visionneuse 3D** (three.js, MIT), chargée à la demande : GLB, glTF autonome, STL, 3MF, OBJ, PLY, FBX, DAE. Dimensions, nombre de triangles, fil de fer. Elle ne dessine que lorsque quelque chose change. L'axe vertical est une propriété, car les formats d'impression mettent Z en haut.
- **Sécurité** : un fichier venu d'un autre membre n'est jamais ouvert comme une page, seulement montré (image, son, vidéo, PDF, texte) ou enregistré. Un modèle 3D ne peut appeler aucun autre site.

## Limites

- Offre gratuite de Supabase : 1 Go au total, 50 Mo par fichier. Un fichier plus gros reste sur l'appareil.
- Mettre un fichier à la corbeille ne libère pas sa place en ligne.
- Un `.gltf` accompagné d'autres fichiers, ou compressé avec Draco, n'est pas lu : l'exporter en `.glb` simple. Un OBJ s'affiche sans ses matériaux, qui sont dans un autre fichier.
- Changer l'axe vertical ne refait pas la vignette.
