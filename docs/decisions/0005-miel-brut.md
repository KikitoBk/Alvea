# 0005 — Thème « Miel brut »

- Statut : adoptée comme second thème, au choix ; « Ambre vivant » reste le thème par défaut
- Date : 2026-12-21
- Prolonge : 0004 (Ambre vivant, gardée sur `main`)

## Contexte

« Ambre vivant » est retenue, mais jugée trop proche de la première refonte. Kilian demande une proposition beaucoup plus poussée. Une piste 3D a été écartée : l'audace attendue est visuelle, pas un changement de nature de l'interface.

## Proposition

On garde la structure d'Ambre vivant (scène pleine page, rayon de miel, barre-lentille, verre liquide) et on renverse la matière.

- **Le miel devient le fond.** Plus de fond sombre avec un accent ambré : tout l'écran est un champ de miel saturé, éclairé par derrière en haut à gauche, plus foncé et cuivré en bas à droite.
- **L'encre est le seul accent.** Ce qui est actif est coulé en encre (brun presque noir) : l'alvéole ouverte, la vue choisie, l'action principale, l'option sélectionnée, la ligne sélectionnée.
- **Typographie d'affiche.** Titres de colonnes du Kanban à 46 px très gras, compteurs en exposant, nom de l'alvéole creusé dans le miel en arrière-plan.
- **Verre clair.** Sur un fond vif, la réfraction du verre liquide se voit enfin : la barre-lentille et les cellules du rayon courbent le miel et le nom géant.
- **L'important est coulé en encre.** Le panneau de l'objet ouvert et les cartes de priorité haute (Kanban, canvas) sont des plaques d'encre. Une colonne se lit d'un coup d'œil : ce qui est urgent est noir.
- **Lentille élastique.** L'indicateur de vue est une goutte d'encre qui s'étire : le bord avant part d'abord, le bord arrière rattrape.

## Décision

Kilian préfère « Ambre vivant » mais veut garder les deux. « Miel brut » devient un thème qu'on choisit dans la palette (Ctrl+K, groupe « Apparence »). Le choix est propre à l'appareil (`localStorage`, clé `alvea.theme`) : ce n'est pas une donnée, il n'est pas synchronisé.

## Conséquences

- Un thème est un bloc `html[data-theme="…"]` à la fin de `styles.css` : il redéfinit les jetons, les matières et les variables de composants (`--hex-*`, `--node-*`, `--comb-*`…). Les composants ne connaissent aucun thème : ils utilisent des jetons, ces variables, ou des classes d'état communes (`ui-active`, `is-picked`, `is-drop`, `edge-chip`, `card-heavy`, `panel-slab`, `kanban-*`).
- `index.html` pose le thème avant le premier affichage, pour éviter un flash de l'autre thème.

- Les noms de jetons ne changent pas (`ink`, `amber`, `wax`…) mais leurs rôles s'inversent : `amber` est désormais l'accent encre, `wax` le texte posé sur l'encre.
- Dans Miel brut, `.on-ink` redéfinit les jetons pour un sous-arbre (sans effet dans Ambre vivant) : tout composant placé dans une plaque d'encre s'affiche correctement sans variante propre. Pas de couleur blanche ou noire en dur dans les composants : utiliser les jetons.
- Les couleurs de types sont des encres foncées sur le miel, et des tons clairs dans `.on-ink`.
- Le contraste du texte secondaire (`ink-faint`) sur le miel est le point à surveiller.
