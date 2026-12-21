# 0007 — Alvéoles partagées

- Statut : adoptée
- Date : 2026-12-21
- Prolonge : 0006

## Décisions

- **On invite avec un lien.** Le propriétaire crée une ligne `space_invites` dont l'id est le code ; le lien est l'adresse de l'app avec `?rejoindre=CODE`. Pas de recherche par e-mail : personne n'a besoin de connaître les adresses des autres, et le serveur n'expose aucune liste de comptes.
- **Entrer passe par le serveur.** `accept_invite(code)` (fonction Postgres) ajoute le membre si le code existe. C'est la seule écriture faite en direct plutôt que par la file d'envoi : on ne peut pas recevoir une alvéole hors ligne de toute façon. L'alvéole arrive ensuite par la synchro.
- **Un lien vaut jusqu'à révocation.** Les membres déjà entrés restent.
- **Les noms : une table `profiles`** (id = compte), lisible par qui partage une alvéole avec la personne. Le nom part de l'e-mail et se change dans le panneau du compte. L'historique affiche l'auteur quand ce n'est pas soi.
- **Créer une alvéole** se fait depuis la cellule « + » du rayon ; ses réglages (nom, perso ou groupe, membres, invitation, quitter) s'ouvrent en cliquant son nom dans la barre du haut. Créer un lien sur une alvéole perso la passe en groupe.
- **Les droits sont testés sur un vrai Postgres** (PGlite) : `pnpm test:backend` lance `schema.sql` deux fois puis vérifie, pour trois utilisateurs, qui peut lire, écrire, inviter, entrer et partir.
