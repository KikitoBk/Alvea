# Mettre Alvéa en ligne et synchroniser

Le site est publié automatiquement sur **https://kikitobk.github.io/Alvea/** à chaque push sur `main`. Sans compte, il marche comme en local : tout reste sur l'appareil.

Pour retrouver ses alvéoles partout, il faut deux services gratuits : **Supabase** (comptes + base Postgres) et **PowerSync** (synchronisation). Aucune carte bancaire.

## 1. Supabase (≈ 5 min)

1. Créer un compte sur supabase.com, puis un projet (région Europe, mot de passe de base au choix : garde-le, PowerSync le demandera).
2. **SQL Editor** → nouvelle requête → coller tout `backend/supabase/schema.sql` → **Run**.
3. **Authentication → Sign In / Providers → Email** : désactiver **Confirm email** (sinon il faut un serveur d'e-mails).
4. Noter deux valeurs publiques (bouton **Connect**, ou **Project Settings → API Keys**) :
   - l'URL du projet (`https://xxxx.supabase.co`) ;
   - la clé **publishable** (`sb_publishable_…`, ou l'ancienne clé « anon »). Jamais la clé secrète / service_role.

## 2. PowerSync (≈ 5 min)

1. Créer un compte sur powersync.com, un projet, puis une instance (région Europe).
2. Dans l'instance : **Set Up with Supabase** et suivre les étapes (il crée son utilisateur et la publication dans Supabase).
3. **Client Auth** : cocher **Use Supabase Auth**, laisser le champ secret vide, **Save and Deploy**.
4. **Sync Streams** : remplacer le contenu par `backend/powersync/sync-config.yaml` → **Validate** → **Deploy**.
5. Noter l'URL de l'instance (bouton **Connect** : `https://xxxx.powersync.journeyapps.com`).

## 3. Brancher l'app

Mettre les trois valeurs publiques dans `apps/web/.env` et pousser :

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_…
VITE_POWERSYNC_URL=https://xxxx.powersync.journeyapps.com
```

Ces valeurs sont publiques par conception (elles sont dans l'app) : ce sont les règles d'accès de Supabase qui protègent les données.

## 4. Premier compte

Sur l'appareil qui a tes vraies alvéoles : icône nuage dans la barre du haut (ou Ctrl+K → « Se connecter ») → **Créer un compte** → **Les ajouter à mon compte**.
Sur les autres appareils : se connecter → **Ne garder que celles du compte**.

Une fois ton compte et celui de ton collaborateur créés, tu peux fermer les inscriptions : **Authentication → Sign In / Providers → Allow new users to sign up**.

## Bon à savoir

- **Mise en veille** : un projet Supabase gratuit se met en pause après une semaine sans activité. Le workflow « Garder Supabase éveillé » l'interroge deux fois par semaine. Une instance PowerSync gratuite sans connexion pendant 7 jours est arrêtée : il suffit de la relancer depuis son tableau de bord (les données sont dans Supabase).
- **Hors ligne** : tout continue de marcher ; les modifications partent au retour du réseau. L'icône nuage dit où en est la synchro.
- **Serveur perso plus tard** : Supabase et PowerSync s'auto-hébergent ; il suffira de changer les trois URL.
