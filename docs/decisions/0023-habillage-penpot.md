# 0023 — Penpot habillé comme Alvéa

- Statut : proposée
- Date : 2026-12-22

## Contexte

L'éditeur de Penpot (décision 0022) s'ouvre dans Alvéa avec ses propres couleurs, sa police et ses intitulés en capitales : on change visiblement d'application. On veut la même apparence, sans toucher aux boutons ni aux fonctions.

## Décision

**Une feuille de style à nous, chargée après celles de Penpot** : `packages/penpot/web/alvea.css`.

- Elle redéfinit les variables de couleur de Penpot. Son thème sombre devient « Ambre vivant », son thème clair « Miel brut ». Les règles, la sélection et les repères du canvas lisent les mêmes variables, ils suivent.
- L'état actif est celui d'Alvéa : lueur ambrée en Ambre, encre et lettres miel en Miel.
- Instrument Sans remplace la police de l'interface, Bricolage Grotesque sert aux titres. Les polices des dessins ne changent pas.
- Elle ne déplace, ne masque, ne redimensionne et ne renomme rien.

**Coins et capitales deviennent réglables à la construction.** Penpot les écrit en dur dans environ 1 000 règles. `scripts/editor.mjs` remplace `8px` par `var(--alvea-radius, 8px)` et `uppercase` par `var(--alvea-caps, uppercase)` : sans notre feuille, le rendu est celui d'origine.

## Limites

- Le fond gris du canvas appartient au design (« Couleur de fond du canevas ») : il n'est pas changé.
- Quelques intitulés sont écrits en capitales dans la traduction française de Penpot : ils le restent.
- À un changement de version de Penpot, vérifier les deux thèmes ; la construction s'arrête si les styles ont trop changé.
