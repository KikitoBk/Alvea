# 0022 — Penpot intégré, sans serveur

- Statut : adoptée
- Date : 2026-12-22

## Contexte

Penpot doit faire partie de l'interface et être interactif, gratuitement. Trois faits :

- design.penpot.app interdit d'être affiché dans une autre page (`X-Frame-Options: SAMEORIGIN`) ;
- héberger Penpot (base de données, serveur Java, exporteur) demande une machine permanente. L'offre gratuite d'Oracle a été divisée par deux en 2026, demande une carte bancaire et peut reprendre une machine peu utilisée ;
- l'éditeur de Penpot est une page web libre (MPL 2.0) qui fait tout le travail dans le navigateur, et ne parle à son serveur que par une API. Le code qui applique une modification à un design est le même des deux côtés.

## Décision

**Alvéa tient le rôle du serveur, dans le navigateur.**

- `packages/penpot/server` : un petit module ClojureScript qui répond aux appels dont l'éditeur a besoin, avec le propre code de Penpot (`app.common` : format, migrations, modifications). Compilé dans `dist/server.js`, 330 Ko compressés, dans le dépôt.
- `packages/penpot/web/sw.js` : un service worker, limité à `/penpot/`, qui reçoit les requêtes de l'éditeur, appelle ce module, garde le design sur l'appareil (IndexedDB) et met l'éditeur en cache. Une modification n'est dite enregistrée qu'une fois écrite.
- `packages/penpot/web/alvea.js` : réglages, et retour vers Alvéa.
- L'éditeur lui-même vient de l'image officielle de Penpot, à une version figée vérifiée par son empreinte (`penpot.json`). `pnpm penpot` le met dans `apps/web/public/penpot` ; il n'est pas dans le dépôt.

**Un design est un objet** (`design`). Le fermer garde son état comme un fichier : empreinte sur l'objet, contenu dans le stockage choisi par l'alvéole (décisions 0016 et 0017). Dans Supabase, l'état remplacé est effacé ; dans GitHub, chaque état est un commit. Les images sont gardées à part, une fois chacune.

**Deux versions ne s'écrasent jamais.** Modifié sur deux appareils sans s'être vus, celui qui est en ligne reste le design et l'autre devient une copie à côté (`copyToOpen`).

**Une sortie** : tout design se télécharge en `.penpot`, le format de Penpot, par le code d'export de Penpot.

## Limites

- Pas d'édition à deux en même temps : chacun son tour.
- Pas de bibliothèques partagées entre designs, de polices personnelles, de liens publics ni d'import de `.penpot` pour l'instant.
- Le premier lancement télécharge une vingtaine de mégaoctets, gardés ensuite.
- Il faut WebGL. Sur téléphone, on présente plutôt qu'on ne dessine.
- Les polices Google demandent le réseau la première fois.

## Changer de version de Penpot

1. `version` et `layer` dans `packages/penpot/penpot.json` (empreinte de la dernière couche de `penpotapp/frontend:<version>`).
2. `pnpm --filter @alvea/penpot server` (Java 21 et Clojure), puis `pnpm --filter @alvea/penpot test`.
3. `pnpm penpot`, puis `e2e/designs.spec.ts`.
