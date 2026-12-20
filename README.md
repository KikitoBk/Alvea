# Alvéa

Environnement unifié : un seul modèle d'objets et de relations (projets, tâches, documents, designs, 3D, collections…), affiché par plusieurs vues (table, Kanban, canvas, graphe…). Modifier un objet dans une vue le modifie partout.

## État actuel

Première tranche du noyau, qui tourne entièrement dans le navigateur, sans compte ni serveur :

- modèle de données : espaces (alvéoles), types d'objets définis comme des données, objets, relations, vues, historique ;
- base SQLite locale (PowerSync, sans synchronisation pour l'instant) : tout fonctionne hors ligne et persiste ;
- navigation par alvéoles et Accueil (vue sur toutes les alvéoles) ;
- vues Table et Kanban sur les mêmes objets, glisser-déposer dans le Kanban ;
- **vue Graphe** : tous les objets et leurs relations, regroupés en alvéoles hexagonales (par espace ou par type) ; survoler un objet fait ressortir ses voisins et le nom des liens ;
- **vue Canvas** : les objets en cartes, placés librement (positions enregistrées par vue), reliés par leurs relations ; tirer un lien d'une carte à une autre crée une vraie relation, double-cliquer crée une tâche ;
- panneau de contexte : propriétés, relations (dans les deux sens), historique ;
- palette Ctrl+K : recherche d'objets, d'alvéoles et d'actions (sans tenir compte des accents), dont « Réinitialiser les données de cet appareil ».

Au premier lancement, l'app crée deux alvéoles (« Personnel » et « Alvéa ») avec la feuille de route de la spécification : projet, jalons, fonctionnalités, tâches, décision et document, tous reliés. L'Accueil s'ouvre sur le graphe global.

## Apparence

Interface « verre de résine ambrée » : panneaux translucides teintés miel au-dessus d'un champ de lumière ambre et cuivre, typographies Instrument Sans et Bricolage Grotesque. Les règles sont dans `CLAUDE.md` et `docs/decisions/0003-identite-verre-ambre.md`.

## Lancer

```bash
pnpm install
pnpm dev          # http://localhost:5173
```

Node 22+ et pnpm 10 sont nécessaires.

## Vérifier

```bash
pnpm typecheck    # TypeScript, tout le monorepo
pnpm test         # tests unitaires du modèle (Vitest)
pnpm --filter @alvea/web e2e   # tests de bout en bout (Playwright)
```

Les tests de bout en bout ont besoin d'un navigateur : `pnpm --filter @alvea/web exec playwright install chromium` une fois, ou `CHROME_PATH=/chemin/vers/chrome` pour utiliser un Chrome déjà installé.

## Organisation

```
packages/model   modèle de données pur : types, types de base, requêtes, patchs (aucune dépendance UI ou stockage)
apps/web         l'application (React + Vite)
  src/data       base locale : schéma, conversion lignes ↔ modèle, écritures, lectures réactives, adaptateur de sync
  src/views      moteurs de vues (Table, Kanban, canvas/, graph/)
  src/components interface partagée (barre latérale, panneau de contexte, palette, éditeurs de propriétés)
  e2e            tests Playwright
docs/decisions   décisions d'architecture
```

## Suite prévue

1. Adaptateur Supabase + PowerSync Cloud (synchronisation, connexion GitHub).
2. Vues liste et dashboard ; vues configurables (filtres, tri, colonnes) ; notes libres sur le canvas.
3. Documents (éditeur par blocs), puis fichiers, 3D, collections, intégration GitHub.
4. Penpot en v2, collaboration temps réel en v3.

La spécification complète est tenue à jour dans un document séparé (« Alvéa — spécification v2 »).
