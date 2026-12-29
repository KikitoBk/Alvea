# 0058 — Dessiner à la main, dans les carnets et sur le canvas

- Statut : terminée sur sa branche, en attente d'accord pour la mise en ligne.
- Date : 2026-12-29. Complète 0015, 0033, 0048, 0051.

## Contexte

Un schéma, une flèche, un mot en marge : ce qui va plus vite à la main qu'avec des formes. L'appareil visé d'abord est une tablette avec un stylet.

## Décisions

- **Un mode dessin, visible et facile à quitter** : le bouton « Dessin » de la page et du canvas l'ouvre, « Terminer » ou Échap le ferme. En dehors, rien ne trace jamais.
- **Stylo, surligneur, gomme, lasso**, trois épaisseurs, les couleurs de la page. La gomme enlève un trait entier. Le lasso déplace, agrandit, recolore, duplique. Le bouton du stylet, ou son autre bout, gomme.
- **Qui dessine** : dès qu'un stylet a été vu, lui seul trace, un doigt déplace, et la paume est ignorée. Sans stylet, un doigt trace et deux doigts déplacent.
- **Le trait** est lissé, plus épais quand on appuie si l'appareil le dit. Il s'affiche sur une couche à part, sans attendre le reste de l'écran, avec douze millisecondes d'avance devinées puis corrigées.
- **Dans un carnet** : en millimètres sur la page, net à tout zoom, et vectoriel dans le PDF.
- **Sur une image** : le trait est mesuré sur l'image, il la suit quand on la déplace, l'agrandit ou la tourne. L'image elle-même n'est jamais modifiée.
- **Sur le canvas** : un dessin est un objet, type `drawing`. Il se déplace, s'agrandit, se relie, se tague et se cherche comme une note.
  - On trace où l'on veut. Un trait rejoint le dessin d'à côté, sinon il en commence un autre.
  - Tracé sur une carte, il la suit quand elle bouge.
  - On le prend par ses traits : l'espace entre eux laisse passer jusqu'à ce qui est derrière.
  - L'encre par défaut est celle du thème ; sur une note, dont le papier est clair, elle est foncée.
- **Annuler** : trait par trait pendant qu'on dessine. Sur le canvas, une fois terminé, tout ce qu'on a dessiné est une seule action.
- **À deux** : chacun écrit ses lignes à lui. L'ordre d'arrivée ne change rien et aucun trait ne se perd.

## Où c'est stocké

Dans `view_items`, en lignes qui ne tiennent qu'à l'objet (`view_id` = `object_id`), comme le contenu d'un arbre (décision 0037). Une ligne porte quelques traits, est écrite une fois et ne change plus. Gommer ajoute une ligne qui nomme ce qui est enlevé.

Pourquoi pas ailleurs :

- **Dans le contenu de la page** (`objects.content`) : chaque trait renverrait toute la page, et deux personnes qui dessinent en même temps écriraient sur la même ligne.
- **Dans un fichier image** : plus net, plus modifiable, et rien à fusionner à deux.
- **Dans une table à part** : le serveur serait à modifier (table, droits, synchro) pour une ligne qui a exactement la forme de celles des arbres. Ici, synchro, droits, sauvegarde, corbeille et changement d'alvéole marchent déjà.

## Ce que ça pèse

Les points sont simplifiés avant l'enregistrement (écart maximal de 0,045 mm), puis écrits en différences courtes.

- Une page entière écrite à la main, environ mille lettres : **59 Ko**.
- Un schéma de quelques traits : 1 à 5 Ko.

## Comment

- Dans le modèle, pur : `ink.ts` (lisser, simplifier, écrire, gommer, réunir, à quel dessin va un trait) et `ink-hand.ts` (qui dessine, qui déplace), par `@alvea/model/ink`.
- Dans l'app : `src/data/ink.ts` tient chaque dessin affiché et l'écrit par `saveInk` ; `src/ink` est la surface et les outils, les mêmes partout ; `src/notebook/PageInk.tsx` et `src/views/canvas/useDrawings.ts` les posent sur la page et sur le canvas.
- Le trait suivi par le système (« delegated ink ») et l'affichage ordinaire existent dans `wet.ts` : `WET_WAY` choisit.

## Limites

- Pas de reconnaissance d'écriture : ce qui est écrit à la main ne se trouve pas par la recherche.
- La gomme enlève un trait entier, jamais un morceau.
- L'autre personne voit un trait une fois qu'il est écrit, pas pendant qu'on le trace.
- Un dessin fait sur un appareil qui a l'ancienne version de l'app n'y apparaît pas tant qu'elle n'est pas à jour.
