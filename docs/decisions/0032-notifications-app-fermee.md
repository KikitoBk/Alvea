# 0032 — Être prévenu, Alvéa fermée

**Statut :** acceptée (22/12/2026). Complète la 0030.

## Besoin

Un rappel doit sonner à l'heure même si l'app est fermée. Seul un serveur peut réveiller un téléphone, et il doit rester gratuit, sans étape de plus.

## Choix

- **Le serveur ne fait que tenir l'heure.** Un appareil sait déjà ce qui va sonner (0030). Il laisse à Supabase l'agenda des soixante prochains jours de chaque alvéole ; toute modification le remplace. Les règles des dates ne vivent donc qu'à un endroit, `packages/model`.
- **Un agenda par alvéole**, envoyé à tous les appareils de ses membres : si l'un déplace la réunion, le rappel de l'autre suit, même app fermée.
- **Une tâche planifiée** (`pg_cron`) regarde chaque minute s'il y a quelque chose à dire. S'il n'y a rien, la fonction n'est pas appelée. Sinon elle prend ce qui est dû, une seule fois, et l'envoie (Web Push).
- **Aucune étape de plus** : tout est dans `schema.sql` et dans la fonction `alvea`, déjà à installer. La paire de clés qui signe les envois est créée par la fonction au premier appel et gardée dans la base.
- **Sans compte, ou tant que le serveur n'est pas à jour**, rien ne change : les rappels sonnent app ouverte, et la cloche le dit.

## Protection

- Les tables sont dans un schéma à part, `alvea`, hors de l'API et de la synchro : on n'y touche que par des fonctions, qui vérifient l'appartenance à l'alvéole.
- Le contenu est chiffré pour le navigateur qui le reçoit : Google, Apple ou Mozilla transportent le message sans le lire.
- La fonction n'écrit qu'aux services d'envoi connus.

## Limites

- À la minute près.
- Sur iPhone et iPad, il faut avoir installé l'app sur l'écran d'accueil.
- Une sortie est annoncée si un appareil l'a vue venir : les catalogues ne sont interrogés qu'app ouverte.
- Un rappel en retard de plus de deux heures (serveur en pause) n'est pas envoyé ; il reste dans la cloche.

## Écarté

Un service d'envoi tiers (compte de plus, contenu lisible par lui) et le calcul des rappels en SQL (deux fois les mêmes règles).
