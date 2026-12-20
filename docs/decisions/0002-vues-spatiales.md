# 0002 — Vues spatiales : React Flow pour le canvas et le graphe, d3-force pour le placement

- Statut : acceptée
- Date : 2026-12-20

## Contexte

Le canvas et le graphe sont les vues qui distinguent Alvéa d'un outil à tableaux. Elles doivent afficher les mêmes objets et relations que les autres vues, sans copie, et permettre de créer des relations directement.

## Décision

- **React Flow** (`@xyflow/react`, licence MIT) gère le zoom, le déplacement, la sélection et les connexions pour les deux vues. Version 13 : les changements de nœuds s'appliquent par `changes.applyTo(...)`, et il n'y a pas de prop `colorMode` ; le thème passe par les variables CSS `--xy-*` (voir `styles.css`).
- **d3-force** (licence ISC) calcule le placement :
  - graphe : simulation continue, animée ; les objets sont attirés vers le centre de leur groupe (alvéole ou type) et chaque groupe est dessiné comme un hexagone ;
  - canvas : un seul calcul à la première ouverture, enregistré dans `view_items`, puis le canvas appartient à l'utilisateur.
- Les positions du canvas sont des données de la vue (`view_items`), pas des objets. L'id d'une ligne est `<vue>.<objet>`, pour que deux appareils qui placent le même objet mettent à jour la même ligne.
- Le graphe ne stocke rien : son placement est recalculé à chaque ouverture.
- Les connecteurs du canvas sont « flottants » : ils partent du côté de la carte qui fait face à l'autre carte, quel que soit le point d'accroche utilisé.

## Conséquences

- Relier deux cartes dans le canvas crée une vraie relation, visible aussitôt dans le graphe, le panneau de contexte et l'historique.
- Au-delà de quelques centaines d'objets, la simulation du graphe devra passer dans un worker ou être limitée au voisinage de l'objet sélectionné.
