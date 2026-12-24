# Le widget Android

Tes mangas, films, séries et jeux sur l'écran d'accueil du téléphone. Android 8 ou plus récent.

## L'installer

1. Sur le téléphone, ouvrir `alvea-widget.apk`. Android demande d'autoriser l'installation depuis cette source : accepter. Play Protect peut proposer d'analyser l'app : elle n'est pas sur le Play Store, c'est normal.
2. Ouvrir **Alvéa**, se connecter avec le même compte que dans l'appli web, puis **Placer le widget**.

Une nouvelle version s'installe par-dessus l'ancienne, sans rien perdre.

## S'en servir

- **+1** avance d'un chapitre ou d'un épisode, **✓** marque comme terminé. **Annuler** reste en bas une minute.
- Toucher une **ligne** : tous les états, et le chapitre au choix (dans la bande, ou en l'écrivant).
- **+** cherche un titre et l'ajoute, dans la liste que montre le widget.
- Toucher le **titre** du widget : quelle alvéole ou quelle liste, quoi, quel état, quelles couleurs. On peut poser plusieurs widgets, chacun réglé à sa façon.

## Se connecter avec GitHub (une seule fois)

Seulement si le compte Alvéa n'a pas de mot de passe. Dans Supabase, **Authentication → URL Configuration → Redirect URLs** : ajouter `alvea-widget://retour`, puis enregistrer.

## La clé et la publication

Le workflow « Widget Android » construit et teste l'app à chaque changement. Sur `main`, si la clé est dans les secrets du dépôt, il la publie à une adresse qui ne change pas :
`https://github.com/KikitoBk/Alvea/releases/download/android/alvea-widget.apk`

Les deux secrets, dans **Settings → Secrets and variables → Actions** :

| Nom | Contenu |
| --- | --- |
| `ANDROID_KEYSTORE` | le fichier de clé, en base64 |
| `ANDROID_KEYSTORE_PASSWORD` | son mot de passe |

Perdre la clé n'efface rien : il faut seulement désinstaller l'app avant d'installer une version signée d'une autre.

## Construire soi-même

```bash
pnpm --filter @alvea/web run widget     # la page qui s'ouvre au-dessus de l'écran d'accueil
cd apps/android
./gradlew :core:test :app:testDebugUnitTest :app:assembleRelease
./phone.sh                              # sur un téléphone branché ou un émulateur, après :app:assembleDebug :app:assembleDebugAndroidTest
```
