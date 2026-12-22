# 0024 — Le design relié au reste d'Alvéa

- Statut : adoptée
- Date : 2026-12-22

## Contexte

Penpot s'ouvrait dans Alvéa (décisions 0022 et 0023), mais dessiner coupait du reste : ni tâches, ni documents à côté, et aucun lien possible avec un bouton précis. La vision demande un contexte dans les deux sens, et des exports rangés dans Alvéa.

## Décision

**Un élément de design relié est un objet**, de type `component` : son nom, une petite image, et `anchor` (design, page, élément). Il `belongs_to` le design. Il n'est créé que lorsqu'on relie quelque chose. Son id vient du design et de l'élément : deux appareils n'en font pas deux. Aucune table ni colonne nouvelle, et il se voit partout : canvas, graphe, recherche.

**Le contexte à côté du dessin** (`DesignContext`) : les mêmes sections que le panneau d'un objet. Il suit la sélection de Penpot. On y crée une tâche pour l'élément (`implements`), on le relie à un objet, on l'exporte. Depuis un objet, « Voir dans le design » ouvre Penpot sur l'élément.

**Les exports** (PNG, SVG, PDF) deviennent des fichiers joints à l'élément, ou au design s'il n'est pas relié. Le même export refait met le fichier à jour (`replaceFile`).

**Le pont passe par l'interface des extensions de Penpot**, la seule qu'il garde stable : `alveaDrawing()` dans `packages/penpot/web/alvea.js`. Dans l'app, seul `src/data/elements.ts` lui parle.

**Moteur de rendu WebGL de Penpot, activé.** L'autre, choisi par défaut par Penpot 2.20, confie l'export à un serveur : le bouton « Exporter » de Penpot ne marchait donc pas depuis la décision 0022. Le nouveau ne fabrique pas les images des planches ; Alvéa dessine elle-même celle du design en le quittant (`drawCover`).

## Limites

- Sans WebGL 2, Penpot revient à l'ancien moteur : on dessine, mais on n'exporte pas.
- En mode Présenter, le contexte est celui du design : il n'y a pas de sélection.
- Les images des éléments sont redessinées en quittant, pour la page ouverte.
- Un élément supprimé du dessin garde son objet et ses relations ; « Voir dans le design » le dit.
- L'ancien contenu d'un export remplacé reste dans le stockage en ligne.
