# 0051 — Un carnet en PDF

- Statut : adoptée
- Date : 2026-12-26. Complète 0048.

## Contexte

Un carnet doit pouvoir s'imprimer et se donner, en entier ou seulement les pages qu'on a filtrées. Sans service, sans réseau, et avec un texte qu'on peut chercher et copier.

## Décisions

- **Un bouton « PDF »** dans la vue Carnet, à droite de « Lire ». Il prend les pages qu'on voit : toutes, ou celles des tags choisis. Une page A5 du PDF est une page du carnet, dans le même ordre.
- **Le même dessin qu'à l'écran.** Le navigateur met la page en forme hors de l'écran (`Paper`), puis chaque mot est écrit dans le PDF là où il est tombé. Les lignes finissent au même mot ; il n'y a pas de deuxième mise en page à tenir à jour.
- **Du vrai texte**, avec les polices du carnet, réduites aux lettres utilisées. Ce que ces polices n'ont pas (emoji, autres alphabets) est posé en image, comme l'écran le montre.
- **Les photos recadrées** à ce que la page montre, 300 points par pouce au plus.
- **Une image qui manque ne bloque pas** : le PDF se fait, et on dit combien manquent.

## Comment

- `src/notebook/pdf.tsx`, chargé à la demande : `@cantoo/pdf-lib` (MIT) pour le fichier, `fontkit` (MIT) pour les polices, dont seulement la lecture des `.woff`. Ces fichiers et ces deux bibliothèques sont dans le service worker : l'export marche hors ligne.
- Ce qui se dessine pareil des deux côtés est dans le modèle : `pictureIn`, `HEXAGON`, `noteColor`, `shapeColor`. Un élément nouveau sur les pages se dessine donc à deux endroits : `Paper.tsx` et `pdf.tsx`.
- Donner un fichier à la personne : `saveFile` (`src/components/saveFile.ts`), nom par `fileNameOf`.

## Limites

- Ce qui est posé en image (emoji, fractions comme ½ dans la police simple) se voit mais ne se cherche pas.
- Le gras italique de deux polices n'existe pas : il est épaissi, comme le fait le navigateur, à un trait près.
- Un long carnet de photos fait un gros fichier : environ 0,5 à 1 Mo par photo pleine page.
