# 0030 — Rappels et notifications

**Statut :** acceptée (22/12/2026), complétée par la 0032 (app fermée)

## Besoin

Être prévenu avant une réunion ou la fin d'une tâche, gratuitement et sans serveur à tenir.

## Choix

- **Un rappel appartient à l'élément** : `reminders` contient « combien de minutes avant quelle date ». Il est donc partagé avec l'alvéole, et suit la date quand elle bouge. Une tâche finie ne sonne plus.
- **Chaque appareil calcule ce qui doit sonner** et retient ce qu'il a dit (`notices`, table locale). Lu ici ne veut pas dire lu ailleurs.
- **Trois endroits** : un bandeau dans l'app, la cloche qui garde la liste et montre les sept jours à venir, et la notification du système si on l'a autorisée. L'autorisation n'est demandée que sur un clic.

## Limite, à dire à l'utilisateur

Un site sans serveur ne peut pas réveiller un téléphone à l'heure dite. Les rappels sont exacts tant qu'Alvéa est ouverte, même en arrière-plan. App fermée : Chrome et Edge peuvent réveiller une app installée de temps en temps, elle annonce alors ce qui vient dans les douze heures. Pour une alarme sûre, l'export `.ics` confie la date à l'agenda du téléphone.

**Plus tard, si besoin :** des notifications envoyées par Supabase (Web Push), à l'heure même app fermée. Cela demande une fonction planifiée et une clé à poser côté Supabase.
