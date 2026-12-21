# 0014 — Inviter sur un dépôt depuis l'alvéole

- Statut : adoptée
- Date : 2026-12-21

## Contexte

Une alvéole partagée et son dépôt GitHub ont en général les mêmes personnes, mais il fallait les inviter deux fois, dont une sur GitHub.

## Décisions

- **« Qui a accès à ce dépôt »**, dans les réglages de l'alvéole et dans le panneau du dépôt : les membres de l'alvéole d'abord, avec leur état (propriétaire, a accès, invité, invitation expirée, absent), puis les autres personnes du dépôt. On invite un membre, tous les absents, ou quelqu'un d'autre par son nom GitHub ; on annule une invitation, on retire un accès.
- **Le compte GitHub d'un membre est connu de l'alvéole** par un objet « Personne » (`person:<alvéole>:<compte>`, propriété `github`). Il est écrit par l'appareil du membre dès qu'il connecte GitHub, seulement dans ses alvéoles partagées. En attendant, un autre membre peut donner ce nom ; il n'est gardé que si GitHub l'accepte.
  - Un objet plutôt qu'une colonne de `profiles` : les types sont des données (principe 3), donc aucune migration ni étape sur Supabase.
  - Le type est discret (`QUIET_TYPE_KEYS`) : absent des vues qui ne le choisissent pas. Une personne peut être citée dans une page et reliée à une tâche.
- **Accepter depuis Alvéa** : les invitations reçues s'affichent dans « Projets GitHub » et dans les accès du dépôt concerné.
- **En ligne et tout de suite**, sans passer par la file d'envoi (0011) : une invitation partie des heures plus tard surprendrait tout le monde.
- **Rôles** : au choix (lire, écrire, administrer) dans une organisation. Sur un dépôt personnel, GitHub ne le permet pas : une personne invitée peut écrire.
- **Historique** : qui a été invité ou retiré s'inscrit dans l'historique du dépôt.

## Conséquences

- Rejoindre l'alvéole ne donne pas accès au dépôt tout seul : un clic reste nécessaire, parce que cela ouvre le code.
- Quitter l'alvéole ne retire pas l'accès au dépôt.
- Un jeton « fine-grained » a besoin de « Administration » en écriture pour inviter, et GitHub ne documente pas l'acceptation d'une invitation avec ce type de jeton : Alvéa donne alors le lien. La connexion GitHub (0013) n'a pas cette limite.
- `VITE_TEST_DB` ouvre la base aux tests, pour y écrire ce que d'autres membres enverraient par la synchro. Jamais défini pour le site publié.
