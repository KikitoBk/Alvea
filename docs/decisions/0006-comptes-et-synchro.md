# 0006 — Comptes, synchronisation et mise en ligne

- Statut : adoptée
- Date : 2026-12-21
- Prolonge : 0001 (local d'abord, Supabase + PowerSync prévus)

## Décisions

- **Hébergement du site : GitHub Pages**, via un workflow à chaque push sur `main` (dépôt public : gratuit, aucun compte de plus). Sous-chemin `/Alvea/` (`ALVEA_BASE`).
- **Comptes : Supabase Auth, e-mail + mot de passe, sans confirmation par e-mail.** Le serveur d'e-mails par défaut de Supabase n'écrit qu'aux membres de l'équipe du projet, avec très peu d'envois par heure : la confirmation bloquerait le collaborateur. Les inscriptions pourront être fermées une fois les comptes créés.
- **Synchro : PowerSync Cloud (Sync Streams, édition 3)**, uploads envoyés à Supabase par l'API REST (`account.ts`). Les inserts consécutifs d'une même table partent en une requête (`planUpload`), sans réordonner.
- **Qui voit quoi : l'alvéole.** Postgres porte les mêmes tables que SQLite, en texte. Une ligne est visible si l'on est membre de son alvéole (`space_members`). Pour que ce soit vrai sans jointure, `relations`, `activity` et `view_items` portent une copie de `space_id`, et les vues d'accueil un `owner_id`. Une relation appartient à l'alvéole de son objet « de départ » : un lien depuis une alvéole perso vers un projet de groupe reste privé. Les droits d'écriture sont dans les politiques RLS (`backend/supabase/schema.sql`), les droits de lecture dans les Sync Streams (`backend/powersync/sync-config.yaml`), qui les reflètent.
- **Une base locale appartient à un compte** (`alvea.account`). Déconnecté : mode local, avec la démo. À la première connexion d'un appareil qui a des données, on demande : les ajouter au compte (réécrites au nom du compte par `adoptRows`, puis envoyées), ou ne garder que celles du compte. Déconnexion : l'appareil oublie les données du compte.
- **Rien n'attend le réseau.** La session est lue en arrière-plan, la synchro démarre quand elle peut. Une modification refusée par le serveur n'est pas réessayée sans fin : elle est abandonnée et signalée dans le panneau du compte.
- **Sans configuration (`apps/web/.env` vide), les comptes sont désactivés** : l'app est exactement celle d'avant.

## Conséquences

- Mise en veille des offres gratuites : Supabase est maintenu éveillé par un workflow planifié ; PowerSync se relance à la main après 7 jours sans connexion.
- Les tests de bout en bout tournent avec des hôtes Supabase et PowerSync factices, interceptés par Playwright (`e2e/account.spec.ts`).
- Inviter quelqu'un dans une alvéole de groupe : étape suivante (la table et les droits sont prêts).

## Quand ça ne passe pas (22/12/2026)

- La fenêtre du compte dit pourquoi, avec quoi faire, et montre les mots des deux serveurs (`syncProblem`).
- Une modification n'est abandonnée que si le serveur ne pourra jamais l'accepter (`isHopeless`) : valeur invalide ou droit refusé. Session à renouveler, base en retard, coupure : elle attend, et l'envoi est retenté même si PowerSync est injoignable.
- La première synchro rend l'appareil identique au serveur. Avant elle, rien n'est abandonné, et ce que le serveur n'a pas lui est renvoyé (`secure`) sans jamais écraser sa version.
