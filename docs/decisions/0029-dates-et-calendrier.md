# 0029 — Des dates partout, et un calendrier

**Statut :** acceptée (22/12/2026)

## Besoin

Donner une date à n'importe quel élément et la voir dans un calendrier.

## Choix

- **Une date est un texte** : un jour (`2026-12-22`), un moment en temps universel (`2026-12-22T13:00Z`), ou deux séparés par `/`, le dernier compris. Les dates déjà écrites restent valables, aucune migration.
- **Tous les types en ont une.** Ceux qui n'avaient ni `date` ni échéance reçoivent la propriété « Date ». Elle est calculée au chargement des types, pas ajoutée à chacun, et ne prend pas de colonne dans les tableaux tant qu'on ne la choisit pas.
- **Un type « Événement »** pour ce qui est d'abord une date : réunion, voyage, repas.
- **Le calendrier est une vue comme les autres** : filtres, types et dates montrées se règlent, il ne garde rien. Y déplacer un élément change sa date partout. Mois, semaine heure par heure, liste ; sur téléphone, le mois montre des points et le jour choisi se lit dessous. Le mode est propre à l'appareil.
- **Export `.ics`** d'une date ou de tout un calendrier, rappels compris, pour l'agenda du téléphone. C'est une copie : elle ne suit pas les changements faits ensuite dans Alvéa.

Les alvéoles déjà créées ajoutent leur calendrier depuis « Créer » : le démarrage n'ajoute jamais de vue à la place de quelqu'un.

## Écarté

Les événements qui se répètent, et la synchronisation avec Google Agenda (il faudrait un compte Google et un serveur). À reprendre si le besoin se confirme.
