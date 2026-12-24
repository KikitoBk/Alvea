# 0042 — Le widget Android

Date : 2026-12-24. Complète 0009 (appli installable) et 0018 (médiathèque).

## Le besoin

Depuis l'écran d'accueil du téléphone : voir ses mangas, films, séries et jeux, dire « en cours » ou « terminé », avancer d'un chapitre ou en choisir un, ajouter un titre à une liste. Sans ouvrir Alvéa.

## Pourquoi une petite app

Une appli web installée ne peut pas poser de widget sur Android : aucun navigateur ne l'offre. Il faut donc une app Android, `apps/android`. Elle ne fait que le widget ; Alvéa reste l'appli web.

- **Une donnée, plusieurs vues** : le widget est une vue de plus sur les mêmes objets. Il ne garde que son réglage (d'où, quoi, état, couleurs), propre à l'appareil.
- **Aucun changement sur le serveur** : l'app se connecte avec le compte Alvéa et passe par l'API de Supabase, sous les mêmes règles d'accès que PowerSync. Elle a sa propre session : partager celle du site déconnecterait l'un des deux.

## Comment c'est fait

- **`core`** (Kotlin pur, testé sans Android) : la bibliothèque lue du serveur, ce qui attend d'être envoyé, l'envoi. Un geste s'affiche tout de suite et reste sur le téléphone ; il part quand il y a du réseau, même l'app fermée (`JobScheduler`). Comme dans `account.ts` : une modification n'écrase jamais une version non vue (condition sur `updated_at`, sinon relire et réunir), ajoute sa ligne `activity`, et n'est abandonnée que si le serveur ne pourra jamais l'accepter.
- **Le widget** : les vues d'Android (`RemoteViews`), sans bibliothèque. Une liste laisse tous ses gestes à une seule cible, `TapActivity`, qui n'affiche rien. « Annuler » reste une minute après un geste : sur un téléphone, le doigt glisse.
- **La fenêtre** (état, chapitre, ajout, réglage, connexion) est une page du site, `apps/web/src/widget`, construite à part et rangée dans l'app : mêmes thèmes, et surtout les mêmes catalogues (`catalog.ts`, `CatalogResults`) au lieu d'une seconde version. Elle ne charge rien d'autre qu'elle-même, et ne touche pas aux données : elle demande (`phone.ts`), l'app répond (`Sheet.kt`).
- **Une règle, deux langages** : « un de plus » (`atProgress`) existe en TypeScript et en Kotlin. Les deux passent les mêmes cas, `packages/model/src/media-cases.json`.
- `relay.ts` ne connaît plus le compte : on lui dit qui appelle (`relayAs`).

## Limites

- Hors du Play Store (payant) : l'app s'installe depuis son fichier, et Android demande de l'autoriser.
- Une mise à jour ne s'installe que si elle est signée de la même clé. Elle n'est pas dans le dépôt, qui est public : voir `docs/widget-android.md`.
- Un changement fait ailleurs apparaît à la relecture suivante : après chaque geste, avec le bouton, ou toutes les trois heures.
- Pages, vidéos à coller et nouvelles listes se font dans Alvéa.
