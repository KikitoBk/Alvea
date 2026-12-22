# 0025 — Modèles de documents (GDD)

- Statut : adoptée
- Date : 2026-12-22

## Contexte

Chaque projet de jeu a son GDD, tous bâtis sur le même modèle. Modifier le GDD d'un projet ne doit toucher que lui ; modifier le modèle doit changer tous ceux qui en dépendent.

## Décision

**Un document suit un modèle, bloc par bloc**, comme une instance de composant suit son composant.

- Un bloc laissé tel quel prend la nouvelle version du modèle.
- Un bloc réécrit reste celui du projet. Si le modèle change ensuite ce même bloc, la page montre les deux versions et on choisit.
- Un bloc retiré reste retiré ; on peut le remettre.
- Ce que le projet ajoute reste dans sa section, même si le modèle ajoute, déplace ou retire des sections autour.

**La page garde tout son texte**, et note pour chaque bloc venu du modèle son empreinte au moment où il a été pris. Comparer le modèle, cette empreinte et la page dit quoi faire (`packages/model/src/templates.ts`, pur). Elle se lit donc hors ligne, sans le modèle, ou chez quelqu'un qui ne le voit pas.

**Ce lien voyage avec le texte** : c'est une clé du premier bloc de `content`, que l'éditeur ignore. Une ancienne version de l'app lit et enregistre la page normalement ; au pire, elle cesse de suivre. Une relation `follows` le montre dans le graphe ; retirer l'une retire l'autre.

**La propagation est un calcul répétable** (`useTemplateKeeper`) : chaque appareil apporte aux pages ce qui leur manque. Fait deux fois ou sur deux appareils, le résultat est le même. Un modèle peut en suivre un autre, sans boucle.

**Un modèle est un document ordinaire** avec `template` coché. « Créer un modèle de GDD » en fournit un de départ, avec des sections à adapter.

## Limites

- Le bloc est l'unité : corriger une faute dans une phrase du modèle garde ta version entière de cette phrase, et l'annonce.
- Vider entièrement un modèle ne vide pas ceux qui le suivent : c'est plus sûrement une erreur.
- Le titre, les propriétés et les fichiers joints ne suivent pas le modèle, seulement la page.
