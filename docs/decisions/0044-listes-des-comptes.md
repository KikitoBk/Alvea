# 0044 — Choisir la liste où arrivent les jeux, films et animes

Date : 2026-12-24. Complète 0020 (comptes extérieurs) et 0043 (Steam).

## Le besoin

Relier Steam versait tous les jeux en vrac dans l'alvéole. On ne pouvait choisir que l'alvéole, et le menu « Ranger dans » restait affiché sans effet une fois le compte relié.

## Maintenant

- Sous chaque compte relié : « **Dans quelle liste ranger tes jeux ?** », avec les listes de l'alvéole et « Nouvelle liste ». Animes et mangas se rangent à part, films et séries aussi. On peut en choisir plusieurs.
- Un clic y met tout de suite ce que le compte a déjà apporté, et ce qui arrivera ensuite suivra. Un autre clic l'en retire. Les deux s'annulent.
- **Sortir un jeu d'une liste à la main tient** : une mise à jour ne range que ce qui est nouveau.
- L'alvéole se choisit à côté du bouton « Se connecter », et disparaît ensuite : elle ne servait plus à rien.

## Comment

- C'est **la liste qui dit ce qu'elle reçoit** (propriété cachée `takes`, des catégories de médias), pas le compte. Le choix suit donc sur les autres appareils, dans les sauvegardes, et s'annule avec le reste. Aucune table ni colonne de plus.
- « Apporté par un compte » se lit sur l'objet (`isBrought`) : Steam a dit ses heures, ou un accord existe (`agreed`). Un jeu ajouté à la main reste où il est, jusqu'à ce que le compte l'apporte aussi.
- Dans une alvéole partagée, la liste reçoit donc ce qu'apportent les comptes de chacun.
- Le lien porte un id tiré du jeu et de la liste : deux appareils qui mettent à jour en même temps ne le créent pas en double.
- Une bibliothèque peut compter mille jeux : liens et lignes d'historique s'écrivent en une fois (`linkMany`), et `act` sait annuler ces écritures (`INSERT … SELECT … FROM json_each(?)`). L'annulation passe par le même chemin. 900 jeux : moins d'une seconde, contre 42 un par un.
