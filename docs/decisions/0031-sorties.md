# 0031 — Les sorties de la médiathèque

**Statut :** acceptée (22/12/2026)

## Besoin

Savoir quand sort un film, un épisode, un chapitre ou un jeu qu'on a mis dans sa médiathèque.

## Choix

La prochaine sortie est une date de l'élément (`release`), donc visible dans le calendrier comme les autres, en lecture seule. L'app interroge des sources gratuites et sans clé, à un rythme propre à chaque genre :

| Genre | Source | Ce qu'on obtient |
|---|---|---|
| Anime | AniList | heure du prochain épisode |
| Série | TVmaze (ou TMDB par le relais) | heure du prochain épisode |
| Manga | MangaBaka | nombre de chapitres : on apprend une sortie après coup, un jour ou plus |
| Film | TMDB par le relais, sinon Wikidata | jour de sortie, en France si connu |
| Jeu | Steam par le relais, sinon Wikidata | jour de sortie quand il est annoncé |
| Livre | aucune | rien |

- Rien n'est annoncé de ce qui était sorti avant l'ajout. Un élément abandonné n'est plus suivi ; la cloche de sa fiche coupe ses annonces.
- Ces écritures ne remplissent pas l'historique : personne ne les a faites.
- Une source qui ne connaît pas l'élément n'efface pas ce qu'une autre a dit.

## Écarté

MangaUpdates (ses règles interdisent cet usage) et MangaDex (inaccessible depuis un site).
