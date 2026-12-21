# 0009 — Appli installable, hors ligne au démarrage

- Statut : adoptée
- Date : 2026-12-21

## Contexte

Les données vivaient déjà sur l'appareil (SQLite local), mais le site lui-même avait besoin du réseau pour s'ouvrir.

## Décisions

- **Service worker (vite-plugin-pwa, Workbox, MIT).** Au premier passage, tout ce qu'il faut pour démarrer est mis en cache : l'app, ses vues chargées à la demande, l'éditeur, le moteur SQLite (WASM), les polices et les icônes. Ensuite, Alvéa s'ouvre sans réseau. Ne sont pas mis en cache d'avance : les versions chiffrées de SQLite (jamais utilisées) et les noms d'émojis des autres langues que le français (gardés une fois chargés).
- **Pas de mise à jour en douce.** Une nouvelle version attend que l'utilisateur clique « Mettre à jour » : une page en cours d'écriture ne se recharge jamais toute seule.
- **Installable** (manifeste, icônes, dont une « maskable » pour Android) : l'invite du navigateur quand il en a une (Chromium), sinon les étapes (iPhone : Partager, Sur l'écran d'accueil). Accès par la palette : « Installer l'app ».
- **Stockage protégé** : une fois installée, l'app demande au navigateur de ne pas effacer ses données sous pression d'espace (`navigator.storage.persist`). Pas avant, pour ne pas faire surgir de demande d'autorisation au premier chargement (Firefox).
- **Démarrage plus léger** : Supabase n'est chargé qu'une fois connecté, et les vues autres que le graphe et le tableau à leur première ouverture. Le code chargé au démarrage passe de 1 055 à 787 ko.
