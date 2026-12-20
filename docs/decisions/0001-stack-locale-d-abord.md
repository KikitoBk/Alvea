# 0001 — Stack v1 : app web locale d'abord, Supabase + PowerSync pour la sync

- Statut : acceptée
- Date : 2026-12-20

## Contexte

Alvéa doit être gratuit, utilisable hors ligne, sur web, desktop et mobile, par deux personnes au départ, sans serveur perso pour l'instant, et pouvoir passer sur un serveur perso plus tard sans refonte.

## Décision

- Une seule base de code TypeScript : React + Vite, livrée comme app web installable (PWA). Tauri pourra l'emballer plus tard.
- L'interface lit et écrit uniquement une base SQLite locale, gérée par le SDK web de PowerSync. Pas de sync tant que le backend n'est pas configuré (`localOnlySync`).
- Backend prévu : Supabase (Postgres, Auth, Storage, Edge Functions) + PowerSync Cloud, sur leurs offres gratuites. Branché par un adaptateur (`SyncAdapter`).
- Modèle générique : tables `objects` / `relations` / `object_types` / `views`, propriétés en JSON, types définis comme des données.

## Conséquences

- L'app fonctionne dès maintenant, sans compte.
- Les offres gratuites Supabase et PowerSync se mettent en pause après une semaine d'inactivité : un ping planifié (GitHub Actions) sera nécessaire.
- Les propriétés sont stockées dans une seule colonne JSON. Pour que deux personnes modifiant deux propriétés différentes ne s'écrasent pas, l'adaptateur d'envoi devra transmettre des patchs par propriété (le `diff` de `activity` les contient déjà) et le serveur les fusionner.
- Les tables ne sont pas encore triées par une bibliothèque (TanStack Table prévu) : le rendu de table est un composant maison, suffisant tant que les vues n'ont ni colonnes redimensionnables ni virtualisation.
