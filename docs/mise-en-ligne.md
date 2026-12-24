# Mettre Alvéa en ligne et synchroniser

Le site est publié automatiquement sur **https://kikitobk.github.io/Alvea/** à chaque push sur `main`. Sans compte, il marche comme en local : tout reste sur l'appareil.

Pour retrouver ses alvéoles partout, il faut deux services gratuits : **Supabase** (comptes + base Postgres) et **PowerSync** (synchronisation). Aucune carte bancaire.

## 1. Supabase (≈ 5 min)

1. Créer un compte sur supabase.com, puis un projet (région Europe, mot de passe de base au choix : garde-le, PowerSync le demandera).
2. **SQL Editor** → nouvelle requête → coller tout `backend/supabase/schema.sql` → **Run**.
3. **Authentication → Sign In / Providers → Email** : désactiver **Confirm email** (sinon il faut un serveur d'e-mails).
4. Noter deux valeurs publiques :
   - l'URL du projet, `https://<id>.supabase.co`, où `<id>` est l'identifiant du projet : il apparaît dans l'adresse du tableau de bord (`supabase.com/dashboard/project/<id>`) et dans **Project Settings → General → Project ID** ;
   - la clé **publishable** (`sb_publishable_…`, ou l'ancienne clé « anon »). Jamais la clé secrète / service_role.

## 2. PowerSync (≈ 5 min)

1. Créer un compte sur powersync.com, un projet, puis une instance (région Europe).
2. Relier la base : bouton **Set Up with Supabase** (vue **Health** ou **Database Connection** de l'instance), qui crée tout. Sans lui, à la main :
   - dans Supabase, **SQL Editor**, en remplaçant le mot de passe :
     ```sql
     create role powersync_role with replication bypassrls login password 'UN-MOT-DE-PASSE-LONG';
     grant select on all tables in schema public to powersync_role;
     alter default privileges in schema public grant select on tables to powersync_role;
     create publication powersync for all tables;
     ```
   - dans Supabase, **Connect → Direct → Direct connection** : copier la chaîne de connexion ;
   - dans PowerSync, **Database Connection → Postgres** : la coller dans **URI**, mettre **Username** `powersync_role` et le mot de passe choisi, garder **SSL Mode** `verify-full`, **Test Connection**, puis **Save Connection**.

   Tant que la base n'est pas reliée, PowerSync affiche « No database connection configured » et grise **Validate** et **Deploy** des Sync Streams.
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

Le site est publié par le workflow « Mise en ligne ». Dans le dépôt GitHub, **Settings → Pages → Build and deployment → Source** doit être sur **GitHub Actions**. Avec « Deploy from a branch », GitHub publie aussi le README à chaque push, et celui des deux qui finit le dernier remplace l'autre. Le workflow attend la fin de cette autre publication pour passer en dernier, mais le README peut s'afficher un instant à chaque push.

## Mettre à jour le serveur

Quand `backend/supabase/schema.sql` ou `backend/powersync/sync-config.yaml` changent, il faut les reporter : relancer tout `schema.sql` dans le SQL Editor (il peut tourner plusieurs fois sans risque), et recoller `sync-config.yaml` dans Sync Streams (Validate, Deploy). `pnpm test:backend` vérifie le SQL et les droits sur un Postgres local.

### Écrire à plusieurs en direct

Relancer `schema.sql` suffit : il donne aux membres d'une alvéole le droit d'entrer dans le canal de ses pages (Supabase Realtime, compris dans l'offre gratuite). Pour vérifier : la même page ouverte sur deux appareils connectés, un nom coloré apparaît à côté du type. S'il n'apparaît pas, regarder si la fin de l'exécution de `schema.sql` montre l'avertissement « pages will be put together, but not live », puis rouvrir la page. Sans ce canal, les textes se réunissent quand même, à la vitesse de la synchro.

## 4. Premier compte

Sur l'appareil qui a tes vraies alvéoles : icône nuage dans la barre du haut (ou Ctrl+K → « Se connecter ») → **Créer un compte** → **Les ajouter à mon compte**.
Sur les autres appareils : se connecter → **Ne garder que celles du compte**.

Pour partager une alvéole : clique sur son nom dans la barre du haut → **Créer un lien d'invitation** → envoie le lien. La personne l'ouvre, se connecte, et l'alvéole arrive chez elle.

Une fois ton compte et celui de ton collaborateur créés, tu peux fermer les inscriptions : **Authentication → Sign In / Providers → Allow new users to sign up**.

## 5. Se connecter avec GitHub (≈ 5 min, une seule fois)

Ensuite, chacun se connecte d'un clic, sans fabriquer de jeton.

1. **Sur GitHub**, https://github.com/settings/developers → **New OAuth App** :
   - Application name : `Alvéa`
   - Homepage URL : `https://kikitobk.github.io/Alvea/`
   - Authorization callback URL : `https://<projet>.supabase.co/auth/v1/callback` (affichée aussi dans Supabase, à l'étape 2)
   - **Register application**, puis **Generate a new client secret**.
2. **Dans Supabase**, Authentication → Sign In / Providers → **GitHub** : activer, coller le Client ID et le Client Secret, enregistrer. Le secret ne va nulle part ailleurs.
3. **Dans Supabase**, au même endroit : activer **Allow manual linking** (pour relier GitHub à un compte Alvéa déjà créé par e-mail).
4. **Dans Supabase**, Authentication → URL Configuration : mettre `https://kikitobk.github.io/Alvea/` dans **Site URL** et dans **Redirect URLs**.

Dans Alvéa : Ctrl+K → « Ajouter ou créer un dépôt GitHub » → « Se connecter avec GitHub ».

## 6. La fonction `alvea` : notifications app fermée, Google Agenda, Steam, TMDB, MyAnimeList (≈ 5 min, facultatif)

Elle fait deux choses. **Les notifications quand Alvéa est fermée** : les points 1 et 2 suffisent, aucune clé à créer, à condition d'avoir relancé `schema.sql` (section « Mettre à jour le serveur »). Pour vérifier, dans Alvéa : cloche → **Essayer**, puis ferme l'app ; la notification arrive dans la minute.

Et **les jeux, films et livres**, qui marchent sans : elle y ajoute la recherche dans tout Steam, les affiches de films, « où regarder » par pays, et les comptes.

1. **Dans Supabase**, Edge Functions → **Deploy a new function** → **Via Editor**. Nom : `alvea`. Remplacer tout le contenu par celui de [`backend/supabase/functions/alvea/index.ts`](../backend/supabase/functions/alvea/index.ts), puis **Deploy**.
2. Dans les réglages de cette fonction, désactiver **Verify JWT with legacy secret** : la fonction vérifie elle-même qui appelle.
3. **Les clés des catalogues** (jeux, films), dans Edge Functions → **Secrets**. Chacune est facultative et gratuite ; elles ne vont nulle part ailleurs :

| Secret | Donne | Où l'obtenir |
|---|---|---|
| `TMDB_KEY` | films et séries avec affiches, où regarder, compte TMDB | https://www.themoviedb.org/settings/api (compte gratuit, usage personnel) |
| `STEAM_KEY` | heures de jeu et succès | https://steamcommunity.com/dev/apikey (domaine : `kikitobk.github.io`) |
| `MAL_CLIENT_ID` | compte MyAnimeList | https://myanimelist.net/apiconfig → Create ID, App Redirect URL `https://kikitobk.github.io/Alvea/` |
| `MAL_CLIENT_SECRET` | seulement si MyAnimeList en donne un | au même endroit |
| `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | jeux absents de Steam | https://dev.twitch.tv/console/apps |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Agenda dans le calendrier | section suivante |

Dans Alvéa : Ctrl+K → « Relier Steam, MyAnimeList ou TMDB ».

**Steam** : une fois `STEAM_KEY` ajoutée, « Se connecter avec Steam » suffit, pour toi comme pour les autres personnes. Steam ne donne une clé qu'à un compte qui a déjà acheté quelque chose, et peut demander de confirmer sur son app mobile. Les jeux ne sont visibles que si « Détails des jeux » est sur Public dans [la confidentialité du profil](https://steamcommunity.com/my/edit/settings). Une fois relié, la même fenêtre demande dans quelle alvéole les ranger.

### Google Agenda (≈ 10 min, une seule fois)

Gratuit. Une fois fait, chacun se connecte d'un clic avec son propre compte Google.

1. **Dans Supabase**, Edge Functions → `alvea` → remplacer le contenu par celui de [`index.ts`](../backend/supabase/functions/alvea/index.ts), puis **Deploy** (seulement si la fonction date d'avant Google Agenda ; Alvéa le dit).
2. **Sur Google Cloud**, [créer un projet](https://console.cloud.google.com/projectcreate) (nom : `Alvéa`), puis [activer l'API Google Calendar](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) dans ce projet.
3. [Google Auth Platform](https://console.cloud.google.com/auth/overview) → **Commencer** : nom `Alvéa`, ton e-mail, audience **Externe**. Pas de logo : il demanderait une vérification.
4. **Audience** → **Publier l'application** → confirmer. Laissée en test, Google déconnecte tout le monde au bout de 7 jours. La vérification proposée n'est pas nécessaire jusqu'à 100 personnes.
5. **Clients** → **Créer un client** → type **Application Web** → **URI de redirection autorisés** : `https://kikitobk.github.io/Alvea/` (avec la barre finale) → **Créer**. Google montre l'identifiant et le secret ; le secret ne se revoit pas ensuite.
6. **Dans Supabase**, Edge Functions → **Secrets** : `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET`. Ils ne vont nulle part ailleurs.

Dans Alvéa : calendrier → bouton agenda → « Montrer Google Agenda ici » → « C'est fait » → « Se connecter avec Google ». Google affiche « Google n'a pas validé cette application » : **Paramètres avancés → Accéder à Alvéa**. C'est normal, l'app n'est pas vérifiée par Google.

### Si la notification d'essai n'arrive pas

- La cloche dit « Alvéa fermée, elles attendent que tu l'ouvres » : la fonction n'est pas (ou plus) à jour, ou `schema.sql` n'a pas été relancé. Corriger, puis rouvrir Alvéa.
- Dans Supabase, **Integrations → Cron** doit montrer `alvea-notifications`. Sinon, activer les extensions `pg_cron` et `pg_net` (Database → Extensions) et relancer `schema.sql`.
- **Edge Functions → alvea → Logs** montre un envoi refusé, et pourquoi.

## Installer l'app

Ctrl+K (ou la loupe du rayon) → « Installer l'app ». Sur Android et dans Chrome ou Edge, le navigateur propose l'installation ; sur iPhone, dans Safari : Partager → Sur l'écran d'accueil. Une fois ouverte une première fois, l'app démarre sans réseau ; une nouvelle version s'annonce par « Mettre à jour ».

## Bon à savoir

- **Mise en veille** : un projet Supabase gratuit se met en pause après une semaine sans activité. Le workflow « Garder Supabase éveillé » l'interroge deux fois par semaine. Une instance PowerSync gratuite sans connexion pendant 7 jours est arrêtée : il suffit de la relancer depuis son tableau de bord (les données sont dans Supabase).
- **Hors ligne** : tout continue de marcher ; les modifications partent au retour du réseau. L'icône nuage dit où en est la synchro.
- **Serveur perso plus tard** : Supabase et PowerSync s'auto-hébergent ; il suffira de changer les trois URL.
