# 0040 — Chercher dans tout ce qui est écrit

Date : 2026-12-23. Reprend la « recherche globale » de la fiche (§23).

## Avant

Ctrl+K ne cherchait que dans les titres, le type et le nom de l'alvéole.

## Maintenant

Un même champ, au même endroit (Ctrl+K, la loupe du rayon, le menu), répond en trois groupes :

- **Éléments** : trouvés par leur nom (ou leur type) ;
- **Dans le contenu** : le mot est dans la page, dans une propriété, dans le texte d'un diagramme ou parmi les personnes d'un arbre. Le passage est montré ;
- **Liés** : le mot est dans le titre d'un élément relié. « jeu spatial dégâts » trouve la tâche « Équilibrer les dégâts » du projet « Jeu spatial ».

On peut réduire à un type, ou à l'endroit où l'on est. Ouvrir un passage ouvre la page à cet endroit, les mots surlignés jusqu'à ce qu'on écrive ou qu'on appuie sur Échap.

## Règles

- Tous les mots doivent se trouver quelque part. Accents, majuscules et pluriels simples sont ignorés, les petits mots aussi ; entre guillemets, la suite exacte.
- Dans un texte, un mot de quatre lettres ou moins doit commencer un mot (« art » ne trouve pas « carte »).
- Les actions suivent la même règle. Un mot écrit en entier dans une page passe avant une action qui ne fait que commencer pareil (« ail » avant « Déplacer ailleurs »).
- Le nom d'une alvéole trouve cette alvéole, pas tout son contenu.
- Ce qui vient de GitHub en nombre (commits) passe après le reste.

## Choix

- **Pas d'index en base.** Le texte est lu depuis les objets déjà en mémoire et gardé le temps que la fenêtre est ouverte. Rien à synchroniser, rien qui puisse être en retard, et ça marche hors ligne. Une vraie table d'index (FTS5) ne deviendrait utile qu'avec bien plus de pages.
- **Surlignage par le navigateur** (CSS Custom Highlight) : la page n'est pas modifiée, donc rien n'est enregistré ni envoyé aux autres. Un navigateur trop ancien ouvre quand même au bon endroit.

## Pas couvert

Le texte des PDF, des livres et des designs, les conversations GitHub (cache propre à l'appareil) et la corbeille.
