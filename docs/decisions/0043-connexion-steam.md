# 0043 — Se connecter avec Steam

Date : 2026-12-24. Complète 0020 (comptes extérieurs).

## Le besoin

Relier Steam comme on relie GitHub : un bouton, « oui » sur la page de Steam, et c'est fait. Avant, il fallait aller chercher l'adresse de son profil.

## Maintenant

- **« Se connecter avec Steam »** mène à la page de connexion de Steam (OpenID 2.0, la seule que Steam offre aux sites). On en revient avec l'identifiant du compte. Alvéa ne voit jamais le mot de passe, et Steam ne donne aucun jeton.
- **Rien à changer au relais** : l'adresse et la réponse sont calculées dans `packages/model/src/accounts.ts` (`steamSignIn`, `steamSignedIn`).
- **La réponse n'est pas revérifiée auprès de Steam.** Elle n'ouvre aucun droit : elle dit seulement quel profil public lire, ce qu'on pouvait déjà écrire à la main. Un secret (`state`) garantit qu'elle répond bien à la demande partie de cet onglet. Le jour où un compte Steam servirait à entrer dans Alvéa, il faudrait la vérifier (`check_authentication`, par le relais).
- **L'adresse du profil** reste possible.
- **La clé manque** : la fenêtre dit quoi faire, avec les deux liens et les valeurs à copier, puis « C'est fait » vérifie. Steam ne montre les jeux d'un compte qu'avec une clé ; elle est à créer une fois, par qui a mis Alvéa en ligne.
- **Les jeux sont cachés** : la fenêtre mène à la page « Confidentialité » de Steam.
- Pour Steam, MyAnimeList et TMDB, on revient là où l'on était (`keepPlace`), avec l'alvéole choisie avant de partir.
