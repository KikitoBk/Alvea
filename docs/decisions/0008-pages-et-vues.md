# 0008 — Pages et vues configurables

- Statut : adoptée
- Date : 2026-12-21

## Pages

- **Tout objet peut avoir une page**, stockée dans `objects.content` (le format de blocs de l'éditeur). Les documents et décisions s'ouvrent directement sur leur page depuis la recherche ; les autres objets, depuis la section « Page » du panneau de contexte.
- **Éditeur : BlockNote** (MPL-2.0, gratuit), chargé seulement à l'ouverture d'une page (React.lazy) : le reste de l'app ne porte pas son poids. Il est peint avec les jetons du thème, donc il suit les deux thèmes sans variante.
- **Les mentions sont des relations.** « @ » propose les objets (ou en crée un) ; à chaque enregistrement, les relations `mentionne` de la page sont alignées sur ses mentions, dans la même transaction (`savePage`, `diffMentions`). Elles apparaissent dans le graphe, le canvas, le panneau de contexte, et la page citée liste « Mentionné dans ».
- **Une ligne d'historique par séance d'écriture**, pas par frappe : une nouvelle ligne « Page modifiée » au plus toutes les 15 minutes par personne. Les mentions ajoutées ou retirées ont chacune leur ligne.
- **Édition à tour de rôle** : deux personnes qui écrivent la même page en même temps, c'est la dernière enregistrée qui reste. L'édition simultanée reste prévue en v3.

## Vues

- **Régler une vue sur place** (icône réglages dans la barre du haut) : affichage, types, filtres, tri, regroupement, colonnes. Les réglages s'appliquent tout de suite au panneau et s'écrivent derrière, pour que des changements rapprochés ne s'écrasent pas.
- **Deux rendus de plus** : Liste (une ligne par objet, groupes optionnels) et Tableau de bord, nommé « Bilan » (comptes, retards, échéances proches, répartitions en barres d'une seule teinte, valeurs écrites en clair).
- **Les vues sont à l'utilisateur** : créer, dupliquer, renommer, supprimer. Le démarrage ne remet plus une vue manquante (elle reviendrait sur chaque appareil synchronisé) ; il ne remplit qu'une alvéole ou un accueil sans aucune vue.
