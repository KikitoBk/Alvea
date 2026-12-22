# 0026 — Types et propriétés personnels

**Statut :** acceptée (22/12/2026)

## Besoin

Créer ses propres types d'objets (« Personnage », « Quête », « Recette ») et ses propres propriétés, comme dans une base Notion, et s'en servir dans toutes les vues.

## Choix

- **Un type appartient à une alvéole.** C'est une ligne d'`object_types` avec son `space_id` : les membres de l'alvéole le voient et le modifient, personne d'autre. Le serveur l'acceptait déjà (droits et synchro) : **aucune étape à faire dans Supabase**.
- **Ajouter une propriété à un type fourni** passe par une ligne à part, l'extension (`ext.<alvéole>.<type>`), parce que la ligne d'un type fourni est réécrite à chaque démarrage. `typesIn` (modèle, pur) recompose le tout ; le reste de l'app ne voit que des types ordinaires.
- **`types.of(objet)` plutôt que `byId`.** Un type n'a pas les mêmes propriétés d'une alvéole à l'autre. L'accueil voit celles de tout le monde.
- **Pas de colonne ajoutée.** La couleur est écrite après l'icône (`crown/lagon`), le type étendu dans `renderer` (`extends:type.task`). Seul `rows.ts` connaît ces écritures.
- **Une clé ne change jamais.** Renommer une propriété ou un choix ne touche aucune valeur.
- **Rien ne se perd en silence.** Retirer une propriété la marque `archived` : les objets gardent leurs valeurs et on peut la remettre. Changer sa sorte convertit les valeurs dans la même transaction, et annonce d'abord combien n'y entrent pas. Supprimer un type transforme ses objets en un autre type ; ce que celui-ci ne connaît pas reste dans l'objet, sans être montré.
- **Les propriétés courantes gardent leur clé** (`status`, `priority`, `due`, `assignee`, `tags`) : un Kanban mêle ainsi tâches et quêtes, et une échéance personnelle compte dans le tableau de bord.

## Limites

- Les propriétés d'un type tiennent dans une seule colonne : si deux personnes modifient le même type au même moment, chacune hors ligne, la dernière synchronisée l'emporte. Les valeurs déjà dans les objets ne sont pas touchées.
- Pas de propriété « relation » : les relations existent déjà, pour tous les objets.
- À la première connexion, les types personnels partent après les membres de leur alvéole, sinon le serveur les refuse (`account.ts`).
