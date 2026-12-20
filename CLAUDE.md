# Alvéa — instructions pour l'assistant de développement

## Principes non négociables

1. **Une donnée, plusieurs vues.** Une vue est une requête + une configuration ; elle ne stocke jamais de copie des objets. Seules les données propres à une vue (positions sur un canvas…) vont dans `view_items`.
2. **Relations de première classe.** Appartenir à un projet est une relation `belongs_to`, pas un dossier. Un objet partagé reste un seul objet.
3. **Les types sont des données.** Ajouter un type ou une propriété ne demande aucune migration de schéma. Les types de base ont des id fixes (`type.task`) et sont mis à jour à chaque démarrage (`seed.ts`).
4. **Local d'abord.** L'interface lit et écrit uniquement la base SQLite locale. Rien n'attend le réseau. Les ids sont générés côté client.
5. **Adaptateurs.** Tout service externe (sync, auth, stockage, Git, médias, Penpot) passe par une interface dans `apps/web/src/data` (ex. `SyncAdapter`). Passer à un serveur perso = changer d'adaptateur.
6. **Historique.** Toute écriture passe par `src/data/repo.ts`. Une modification d'objet ou de relation ajoute une ligne `activity` dans la même transaction ; les données propres à une vue (positions sur un canvas) n'en ajoutent pas.
7. **Outils spécialisés intégrés, pas réimplémentés** (Penpot, moteur 3D, GitHub).
8. **Gratuit obligatoire**, open source préféré.

Avant d'ajouter une fonctionnalité : quelle donnée ? nouvel objet, relation ou vue ? affichable dans plusieurs vues ? duplique-t-elle une donnée ? crée-t-elle un silo ? fonctionne-t-elle hors ligne ?

## Conventions

- Code, identifiants et commentaires en anglais ; interface en français.
- `packages/model` reste pur : pas de React, pas de stockage. Toute logique testable (filtres, tri, regroupement, patchs, validation) y va, avec ses tests.
- Les colonnes JSON (`properties`, `query`, `config`…) ne sont lues et écrites que dans `rows.ts`, `repo.ts` et `seed.ts`.
- Thème : jetons Tailwind définis dans `apps/web/src/styles.css` (`bg-surface`, `text-ink-muted`, `text-amber`…). L'ambre est un accent, jamais un fond de page. L'hexagone sert à la navigation et aux espaces, jamais autour des boutons.

## Commandes

```bash
pnpm dev
pnpm typecheck
pnpm test
pnpm --filter @alvea/web e2e
```

Toujours lancer `typecheck`, `test` et `e2e` avant de pousser.
