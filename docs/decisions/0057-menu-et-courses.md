# 0057 — Le menu de la semaine et la liste de courses

- Statut : terminée sur sa branche, en attente d'accord pour la mise en ligne.
- Date : 2026-12-29. Complète 0045, 0048, 0049, 0053, 0056.

## Contexte

Les recettes sont des pages de carnet. Entre elles et le magasin, on recopiait tout : le menu quelque part, les courses ailleurs.

## Décisions

- **Un repas est un objet**, type `meal` : une date, un moment (midi, soir), un nombre de personnes, et une relation « suit la recette » vers la page. Il est donc aussi dans le calendrier et dans la Frise. Sans recette, il n'a qu'un titre (« restes », « resto »).
- **Un repas porte le nom de sa recette**, lu en direct : renommer la page renomme le repas. Si la page n'est plus lisible, le dernier nom connu reste.
- **Une vue « Menu », deux faces** : la semaine et les courses. Elle est derrière « … » dès qu'une page se lit comme une recette, et devient un onglet dès qu'il y a un repas. Il y a aussi un type d'alvéole « Menu de la semaine ».
- **Remplir la semaine** : glisser une recette sur un jour, ou toucher la case. Les recettes sont à côté de la semaine sur un écran large, dessous sur une tablette tenue debout ; sur téléphone, un jour sous l'autre, et on touche. Tout ce qui se glisse se fait aussi sans glisser, en touchant le repas.
- **« Reprendre une semaine »** ne remplit que les cases vides. C'est une seule action, qui s'annule d'un coup.
- **« Une idée ? »** tire au sort parmi les recettes des tags choisis, de préférence celles qu'on n'a pas faites depuis trois semaines, et les plus anciennes plus souvent. Jamais ce qui est déjà au menu, sauf s'il n'y a rien d'autre.
- **La liste de courses n'est pas stockée** : elle se calcule depuis les repas de la semaine. Seul est écrit ce qu'on y fait : coché, déjà à la maison, ajouté, changé de rayon.
- **On n'additionne que ce qui est sûr** : même ingrédient, unités compatibles (g et kg, cl et l). « 2 c. à soupe d'huile » et « 10 cl d'huile » font deux lignes.
- **On achète des choses entières** : la ligne dit « 3 poireaux » quand il en faut 2⅔, et « … » donne le compte exact. Ce qui se mesure à la cuillère reste tel quel.
- **Pour combien** : lu sur la page (« 4 personnes ») et corrigeable. La correction est gardée à côté de la page, qui ne change pas. Si rien ne le dit, les quantités vont telles quelles et la liste le dit.
- **Une photo, ou une page sans liste**, va au menu ; la liste signale que ses ingrédients manquent et propose de les écrire, la page sous les yeux. Ils sont gardés à côté de la page. Le texte lu dans l'image ne sert pas à les remplir : il se trompe trop pour une quantité.
- **Ce qui est coché le reste** quand le menu change. S'il en faut davantage, la ligne revient et dit combien on en a pris. Si plus personne n'en demande, elle reste, « n'est plus au menu ».
- **Un ajout à la main suit** de semaine en semaine tant qu'on ne l'a pas pris.
- **Rayons** : un petit dictionnaire intégré, onze rayons dans l'ordre d'un magasin. Changer un article de rayon est retenu pour toutes les semaines de cette alvéole.
- **À deux** : chaque coche est une ligne de la base, donc deux personnes cochent en même temps sans rien perdre. Si une recette est dans une alvéole à soi seul, la liste dit que les autres n'en voient pas les ingrédients.
- **Un repas est à part** des vues mélangées (accueil, liste, kanban), comme ce qui vient de Google Agenda : quatorze repas par semaine noieraient le reste.

## Comment

- Dans le modèle, pur : `meals.ts` (la semaine, la copie, les idées), `ingredients.ts` (lire une ligne, écrire une quantité, `bought`), `recipes.ts` (ce qu'une page dit), `aisles.ts` (les rayons), `shopping.ts` (la liste). Les quatre derniers passent par `@alvea/model/kitchen`, chargé avec la vue et jamais au démarrage.
- Ce qu'on fait à la liste est dans `view_items` de la vue, une ligne par geste, `object_id` commençant par `courses:` (`isShopRow`). Écrit seulement par `writeShop`.
- Le nom d'un repas est calculé par la requête (`dish()` dans `rows.ts`).
- Dans l'app : `apps/web/src/menu`. La face et les recettes ouvertes sont retenues sur l'appareil ; la semaine regardée, tant que l'app est ouverte.

## Limites

- Les ingrédients se lisent dans les listes à cases, pas dans un texte libre.
- « Ail » et « ail en poudre » sont deux articles ; « tomates » et « tomates cerises » aussi.
- « Sel » sans quantité et « 1 pincée de sel » font deux lignes : les additionner serait deviner.
- Pas de petit-déjeuner ni de goûter : midi et soir, comme demandé.
