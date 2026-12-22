# 0033 : écrire une page à plusieurs

**Statut :** acceptée (22/12/2026). Complète les 0006 et 0008.

## Besoin

Deux personnes écrivent dans la même page au même moment, se voient écrire, et rien ne se perd, même si l'une était hors ligne. Avant, la dernière page envoyée écrasait l'autre.

## Choix

- **La page reste ce qu'elle était** : des blocs dans `objects.content`. À côté, sur le premier bloc comme le lien d'un modèle, `shared` porte un état Yjs, qui sait d'où vient chaque lettre. Deux versions se réunissent dans n'importe quel ordre, autant de fois qu'on veut, avec le même résultat. Ni table ni colonne nouvelle.
- **Une page sans état, ou dont l'état est dépassé** (ancienne page, modèle, ancienne version de l'app) : `print` le révèle, et la différence est écrite sous un auteur tiré du contenu. Deux appareils qui font ce travail chacun de leur côté obtiennent les mêmes lettres, pas le texte en double.
- **On n'écrase plus, à trois endroits** : dans l'éditeur (`absorb`), à l'enregistrement local (`savePage` et `known`), à l'envoi (`change` dans `account.ts`). L'envoi n'écrit que si `updated_at` n'a pas bougé depuis ce que l'appareil a vu ; sinon il lit la ligne, réunit, et recommence. Les propriétés sont réunies aussi, clé par clé (`mergeProperties`).
- **Après une réunion, `updated_at` ne vaut ni le mien ni le leur.** Sinon la modification suivante du même appareil, qui n'a pas encore reçu l'autre version, passerait par-dessus.
- **Le direct est en plus** (`data/live.ts`) : un canal Supabase Realtime par page, `page:<id>`, pour les lettres et les curseurs. Rien n'y est gardé et la page n'en dépend pas. Refusé ou coupé, les textes se réunissent quand même, à la vitesse de la synchro.
- **Seul, on n'envoie rien** : celui qui arrive demande ce qui lui manque.
- **L'historique** ne note que ce qu'on a écrit soi-même. Ce qui vient d'un autre est enregistré sans ligne, et seulement si son appareil ne l'a pas fait au bout de huit secondes.

## Protection

Le canal est privé : des règles sur `realtime.messages` n'y laissent entrer que les membres de l'alvéole de la page (`can_join_page`). Elles sont dans `schema.sql`, à relancer.

## Limites

- Le texte d'un diagramme PlantUML (type diagramme), une note et un design Penpot ne sont pas écrits à deux : le dernier gagne.
- Une même propriété changée des deux côtés : la dernière arrivée gagne, sauf une liste (tags, rappels), réunie.
- Un ajout de plus de 180 Ko d'un coup passe par la synchro, pas par le direct.
- L'état garde la trace des lettres effacées : une page très retravaillée pèse plus que son texte.

## Écarté

Un serveur Yjs (Hocuspocus, PartyKit) : un hébergement de plus. Une table des modifications : une donnée en double et des règles de synchro de plus.
