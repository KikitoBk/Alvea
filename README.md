# Alvéa

Environnement unifié : un seul modèle d'objets et de relations (tâches, documents, designs, 3D, jeux, livres…), rangés dans des alvéoles et affichés par plusieurs vues (liste, galerie, tableau, Kanban, canvas, graphe…). Modifier un objet dans une vue le modifie partout.

## État actuel

En ligne sur **https://kikitobk.github.io/Alvea/**. Sans compte, tout tourne dans le navigateur ; avec un compte, les alvéoles se synchronisent entre appareils (voir `docs/mise-en-ligne.md`).

- modèle de données : espaces (alvéoles), types d'objets définis comme des données, objets, relations, vues, historique ;
- base SQLite locale (PowerSync) : tout fonctionne hors ligne et persiste ;
- appli installable (téléphone, tablette, ordinateur) qui s'ouvre sans réseau ; Ctrl+K → « Installer l'app » ;
- pages : un éditeur par blocs pour chaque objet ; « @ » cite un objet et crée la relation, visible dans le graphe ;
- **écrire une page à plusieurs** : chacun voit les lettres et le curseur des autres ; hors ligne ou en décalé, les deux versions se réunissent au lieu de s'écraser (décision 0033) ;
- **pages dans les pages** : sous-pages, arbre des pages, fil d’Ariane, brouillons, et des tableaux, Kanban ou calendriers dans le texte (décision 0036) ;
- **annuler partout** (Ctrl+Z, ou le menu sur téléphone), **corbeille**, et **sauvegarde** de toutes les alvéoles dans un .zip, à restaurer en entier ou en partie (décision 0034) ;
- **modèles** : un document (un GDD, par exemple) peut servir de modèle à d'autres ; changer le modèle change tous ceux qui le suivent, sauf ce qu'ils ont réécrit ;
- **types et propriétés personnels** : chaque alvéole crée ses types (Personnage, Quête…) et ajoute des propriétés à ceux qui existent ; toutes les vues savent s'en servir ;
- **diagrammes PlantUML** : objet Diagramme, bloc dans une page, fichiers `.puml` et Markdown de GitHub, dessinés sur l'appareil, sans serveur et sans réseau ;
- **dates et calendrier** : tout élément peut avoir une date, une heure, une durée ; vue Calendrier (mois, semaine, liste) où l'on déplace à la main ; export `.ics` ;
- **la Frise** : tout ce qui a une date sur une ligne de temps qu'on parcourt au doigt et qu'on zoome, du siècle à l'heure, une piste par alvéole et une bande par personne des arbres généalogiques (décision 0056) ;
- **rappels et notifications** : avant une réunion ou une échéance, et à la sortie d'un épisode, d'un chapitre, d'un film ou d'un jeu qu'on suit (app fermée aussi, avec un compte et le serveur à jour, voir la décision 0032) ;
- **une seule sorte d'alvéole**, dans d'autres autant qu'on veut, avec un type au choix (carnet, tâches, jeux et films, documents…) qui dit comment elle s'ouvre sans rien interdire ; toutes peuvent avoir les mêmes vues : liste, galerie, tableau, Kanban, calendrier, canvas, graphe, documents, pages de carnet, frise, bilan (décisions 0045, 0049, 0052) ;
- **un accueil qui mène partout** : toutes ses alvéoles, ce qui est prévu aujourd'hui, ce qu'on faisait en dernier ; tout se glisse vers une alvéole, et le clic droit dit ce qu'on peut faire (décision 0052) ;
- **tags et filtres** : un tag s'écrit une fois et se retrouve partout, se renomme d'un coup ; au-dessus de chaque vue, on coche ce qu'on cherche, et on en fait une vue si on y revient (décision 0053) ;
- vues réglables sur place (affichage, types, filtres, tri, regroupement, colonnes), dont Liste et Bilan (tableau de bord) ;
- alvéoles : création, réglages, membres, suppression ; tout objet se déplace de l'une à l'autre avec ce qu'il contient ; partage par lien d'invitation ; l'historique montre qui a fait quoi ;
- **notes libres** sur le canvas : double-cliquer pour écrire, cinq couleurs, taille au choix, « En faire une tâche » ;
- **carnets** (recettes, voyage, artbook) : des pages A5 qu'on compose librement (texte, images, formes, notes, listes à cocher), avec modèles et tags, à lire en plein écran où la page se tourne comme du papier, et à exporter en PDF ; une page papier s'y scanne d'une photo : elle est redressée, éclaircie, aplatie si elle est courbée, prend le nom qui y est écrit et se retrouve par la recherche (décisions 0048, 0051, 0054, 0055) ;
- **voyages sur le canvas** : des étapes gardées d’un geste ou à partir d’une carte, puis une présentation en plein écran où la caméra vole de l’une à l’autre, où l’on peut se promener et reprendre (décision 0059) ;
- **carte** : tout ce qui a un lieu, cherché par son nom, touché sur la carte ou proposé par une photo ; regroupé de loin, en miniatures de près, avec un curseur de temps, le trajet dans l’ordre des dates et les lieux des arbres ; le contour des pays suffit sans réseau (décision 0060) ;
- **dessin à la main**, au stylet ou au doigt, sur les pages de carnet, sur leurs images et sur le canvas : le stylet trace, le doigt déplace, la paume est ignorée ; le trait reste net à tout zoom et dans le PDF (décision 0058) ;
- **le menu de la semaine et la liste de courses** : les recettes des carnets se posent sur les jours, et ce qu'il faut acheter s'additionne tout seul, rangé par rayon, à cocher à deux dans le magasin (décision 0057) ;
- **fichiers** : déposés n'importe où dans l'app, gardés hors ligne puis synchronisés, joints à n'importe quel objet, avec aperçu (images, PDF, sons, vidéos, texte) ;
- **modèles 3D** (GLB, STL, 3MF, OBJ, PLY, FBX, DAE) : visionneuse avec dimensions, vignettes sur le canvas ;
- les fichiers et les images d'une alvéole peuvent être rangés dans un dépôt GitHub (100 Mo par fichier), le même pour celles qui sont dedans ou un autre, et un dépôt peut être parcouru pour y prendre ses modèles 3D ;
- **jeux, films, séries, animes, mangas et livres** cherchés dans des bases complètes, vidéos YouTube et liens ajoutés en collant ou en partageant une adresse ; tags, avancement, où regarder légalement ;
- **widget Android** : ses mangas, films, séries et jeux sur l'écran d'accueil du téléphone, « +1 chapitre », état et ajout sans ouvrir l'app (`docs/widget-android.md`) ;
- Google Agenda dans le calendrier (« Se connecter avec Google » : les agendas qu'on choisit, événements répétés compris, en lecture) ;
- comptes facultatifs : Steam (« Se connecter avec Steam » : heures, succès), MyAnimeList et TMDB dans les deux sens ;
- **Penpot intégré** : l'éditeur complet dans Alvéa, aux couleurs du thème choisi, sans compte ni serveur, même hors ligne ; un design est un objet, avec son aperçu, se présente en plein écran et se télécharge en `.penpot` ;
- **design relié** : à côté du dessin, les tâches, documents et relations ; un bouton ou une planche se relie à une tâche, se retrouve sur le canvas et dans le graphe, et s'exporte (PNG, SVG, PDF) dans les fichiers d'Alvéa ;
- **lecteur EPUB** intégré, qui reprend à la même page sur chaque appareil ;
- GitHub : relier un dépôt à une alvéole y importe ses issues et pull requests comme objets, reliés au dépôt et aux issues qu'elles ferment, mis à jour à l'ouverture de l'alvéole. Depuis le panneau d'un objet, on les ferme, les rouvre, les commente, les renomme, on choisit leurs étiquettes et les personnes assignées, ou on crée une issue à partir d'une tâche ; les commits sont reliés à leur issue et à leur pull request. On relit et on fusionne les pull requests, on ajoute ou on crée un dépôt sans passer par GitHub. On invite sur le dépôt les membres de l'alvéole, et on accepte une invitation, au même endroit. La connexion se fait une fois (« Se connecter avec GitHub ») ou avec un jeton, gardé sur l'appareil ;
- **issues depuis Alvéa** : on écrit une liste, une issue par ligne, et elles se créent sur GitHub ; glisser une carte dans « En cours » crée sa branche, dans « Fait » ouvre sa pull request (ou un bouton pour chaque étape) ; tout attend le réseau s'il manque ;
- comptes et synchronisation (Supabase + PowerSync, offres gratuites) : à la première connexion, on choisit de garder ou non les alvéoles de l'appareil ; l'icône nuage indique l'état de la synchro ;
- navigation par alvéoles et Accueil (vue sur toutes les alvéoles) ;
- vues Table et Kanban sur les mêmes objets, glisser-déposer dans le Kanban ;
- **vue Graphe** : tous les objets et leurs relations, regroupés en alvéoles hexagonales (par espace ou par type) ; survoler un objet fait ressortir ses voisins et le nom des liens ;
- **vue Canvas** : les objets en cartes, placés librement (positions enregistrées par vue), reliés par leurs relations ; tirer un lien d'une carte à une autre crée une vraie relation, la barre du bas ajoute une note, une tâche ou un fichier ;
- panneau de contexte : propriétés, relations (dans les deux sens), historique ;
- palette Ctrl+K : recherche d'objets, d'alvéoles et d'actions (sans tenir compte des accents), dont « Réinitialiser les données de cet appareil ».

Au premier lancement, l'app crée deux alvéoles (« Personnel » et « Alvéa ») avec la feuille de route de la spécification : jalons, fonctionnalités, tâches, décision et document, tous reliés.

## Apparence

Deux thèmes au choix dans la palette (Ctrl+K → « thème ») : « Ambre vivant » (par défaut) et « Miel brut ». Les règles sont dans `CLAUDE.md` et `docs/decisions/`.

## Lancer

```bash
pnpm install
pnpm penpot       # une fois : récupère l'éditeur Penpot (facultatif, 135 Mo)
pnpm dev          # http://localhost:5173
```

Node 22+ et pnpm 10 sont nécessaires.

## Vérifier

```bash
pnpm typecheck    # TypeScript, tout le monorepo
pnpm test         # tests unitaires du modèle (Vitest)
pnpm --filter @alvea/web e2e   # tests de bout en bout (Playwright)
pnpm test:backend              # schéma Supabase et droits, sur un Postgres local
```

Les tests de bout en bout ont besoin d'un navigateur : `pnpm --filter @alvea/web exec playwright install chromium` une fois, ou `CHROME_PATH=/chemin/vers/chrome` pour utiliser un Chrome déjà installé.

## Organisation

```
packages/model   modèle de données pur : types, types de base, requêtes, patchs (aucune dépendance UI ou stockage)
apps/web         l'application (React + Vite)
  src/data       base locale : schéma, conversion lignes ↔ modèle, écritures, lectures réactives, comptes et synchro (account.ts)
  src/views      moteurs de vues (Table, Kanban, canvas/, graph/)
  src/components interface partagée (rayon de miel, panneau de contexte, palette, compte, éditeurs de propriétés)
  e2e            tests Playwright
apps/android     le widget Android et sa petite app (Kotlin, Gradle)
packages/penpot  Penpot sans serveur : module de réponse, service worker, récupération de l'éditeur (MPL 2.0)
backend          schéma Supabase (tables + droits), relais (functions/alvea) et règles de synchro PowerSync
docs             décisions d'architecture, guide de mise en ligne
```

## Suite prévue

1. Recherche dans le contenu des pages.

La spécification complète est tenue à jour dans un document séparé (« Alvéa — spécification v2 »).
