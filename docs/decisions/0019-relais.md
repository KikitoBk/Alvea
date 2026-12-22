# 0019 — Un relais pour les services qui refusent un site

- Statut : adoptée
- Date : 2026-12-22

## Contexte

Steam, IGDB et MyAnimeList ne répondent pas à une page web (pas de CORS), et TMDB demande une clé qui ne doit pas être publique.

## Décisions

- **Une fonction Supabase**, `alvea` (`backend/supabase/functions/alvea/index.ts`), gratuite (500 000 appels par mois). Un seul fichier sans dépendance, à coller dans l'éditeur du tableau de bord.
- **Réservée aux comptes Alvéa** : la fonction vérifie elle-même la session.
- **Une liste fermée d'appels** : seulement ceux que fait l'app. Ce n'est pas un proxy ouvert.
- **Les clés sont des secrets de la fonction.** Un service sans clé est simplement éteint, et l'interface le dit. Rien d'autre ne dépend du relais.
- **Changer de serveur** = héberger ce même fichier ailleurs (il n'utilise que `fetch`).
