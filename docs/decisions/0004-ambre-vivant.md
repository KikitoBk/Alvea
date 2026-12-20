# 0004 — Proposition « Ambre vivant »

- Statut : proposée (branche `design/ambre-vivant`, à valider avant fusion)
- Date : 2026-12-20
- Prolonge : 0003 (verre de résine ambrée)

## Contexte

La refonte 0003 est jugée encore trop classique : barre latérale, en-tête, contenu encadré et panneau, comme la plupart des applications. Kilian demande une proposition plus osée.

## Proposition

- **Scène pleine page.** La vue occupe toute la fenêtre, directement posée sur le champ de lumière. Plus aucun cadre autour du contenu : l'interface flotte par-dessus.
- **Le nom de l'alvéole, en très grand, derrière tout.** Bricolage Grotesque très gras, coulé dans un dégradé cire → ambre → cuivre, à l'arrière-plan en bas à gauche. Les panneaux de verre qui passent devant le déforment.
- **Vrai verre liquide.** Sur Chromium, un filtre SVG de déplacement appliqué à l'arrière-plan (`backdrop-filter: url(#alv-lens)`) courbe le contenu au bord des panneaux, comme une lentille. Les autres navigateurs gardent le flou simple (`<html data-lens>` posé seulement quand c'est supporté).
- **Navigation en rayon de miel.** Les alvéoles sont de vraies cellules hexagonales en verre liquide, emboîtées en zigzag sur le bord gauche (en rangée en bas sur téléphone). L'alvéole ouverte est remplie d'ambre en fusion. Les noms apparaissent au survol.
- **Barre-lentille.** Une seule capsule flottante en haut au centre : nom de l'alvéole, vues, bouton « + » en gel ambré.
- **Panneau de contexte en plaque de verre** flottante, avec un titre en grand.
- **Kanban** : colonnes sans fond, titres de colonne en grand caractère. **Table** : chaque ligne est une lame de résine.

## Conséquences

- Le contenu des vues pleine page (graphe, canvas) se cadre en tenant compte de la place prise par l'interface flottante (`views/stage.ts`).
- Le filtre de lentille est coûteux : il est limité à la barre, aux cellules du rayon et au panneau de contexte.
- Safari et Firefox n'ont pas la réfraction, seulement le flou.
