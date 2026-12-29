# 0059 — Un voyage sur le canvas : des étapes, et la caméra vole de l'une à l'autre

- Statut : terminée sur sa branche, en attente d'accord pour la mise en ligne.
- Date : 2026-12-29. Complète 0015, 0045, 0058.

## Contexte

Un canvas bien rempli se comprend mal d'un seul regard, et se raconte encore plus mal. On veut le parcourir dans un ordre, devant quelqu'un ou pour soi, sans refaire un diaporama à côté.

## Décisions

### Préparer

- Le bouton « Voyage » du canvas ouvre une bande en bas : les étapes en miniatures, dans l'ordre. Rien à nommer d'abord, la première étape crée le voyage.
- **« Ajouter une étape »** garde ce qu'on voit, entre la barre du haut et la bande. Toucher des cartes les choisit : l'étape se fait alors autour d'elles.
- Une miniature se touche pour y aller et se tire pour changer de place. Son menu la nomme, la recadre, la supprime, et reçoit **une note pour soi seul**.
- Plusieurs voyages par canvas. Tout s'annule.

### Présenter

- Plein écran, interface cachée, écran qui reste allumé. Si l'appareil refuse le plein écran ou l'écran allumé, on présente sans.
- Toucher, balayer, flèches, espace. La lecture automatique s'arrête à la dernière étape.
- La caméra **recule, traverse, puis plonge** : plus c'est loin, plus elle prend de hauteur, et ce qu'on voit défile toujours au même rythme. Entre 0,45 et 2,4 secondes. Si l'appareil demande moins d'animations, un simple fondu.
- Ce qui n'est pas dans l'étape s'estompe, et ne s'ouvre pas : le toucher fait avancer.
- **Se promener** : glisser ou pincer suffit. « Reprendre », ou un toucher, ramène à l'étape où l'on était. Toucher une carte l'ouvre, la fermer ramène à l'étape. Une page ouverte depuis une étape y ramène aussi.

### Sur tout écran

Sur un écran de même forme, l'étape est exactement comme on l'a cadrée. Sur un autre, son contenu passe d'abord : il remplit l'écran tant qu'il est vu en entier, au lieu de laisser les deux tiers d'un téléphone vides.

### Une étape et sa carte

Faite autour d'une seule carte, l'étape la suit quand on la déplace. Carte à la corbeille ou effacée, l'étape garde son cadrage là où la carte était en dernier. Recadrée ailleurs que sur sa carte, elle ne la suit plus.

## Où c'est stocké

Dans `view_items`, une ligne par voyage, par étape et par note, comme les gestes de la liste de courses (décision 0057). Deux personnes qui préparent en même temps n'écrivent pas sur la même ligne.

Pourquoi pas ailleurs :

- **Dans la configuration de la vue** : une seule ligne pour tout, le dernier qui écrit effacerait l'autre.
- **En objets** : une étape apparaîtrait dans les listes, la recherche et l'historique, alors qu'elle n'est qu'une façon de regarder.

La note pour soi est une ligne à soi (`owner_id`, sans alvéole). Le serveur ne la donne donc à personne d'autre, avec les règles qu'il a déjà : rien n'est à y changer.

## Le vol, avec beaucoup de cartes

Redessiner le canvas à chaque image ne tient pas : avec 300 cartes, une image prenait de 0,1 à 0,5 seconde. Le vol est donc confié au navigateur, qui déplace une image du canvas sans rien redessiner.

Une seule image pour tout le vol serait énorme (de près et de loin à la fois), et le départ attendait deux secondes. Le vol est coupé en tronçons : chaque image ne sert que jusqu'à deux fois plus près, ou trois fois plus loin. Pour la même raison, au-delà de quarante cartes, la lumière change d'un coup au lieu de fondre.

Mesuré avec 304 cartes, sans carte graphique : 60 images par seconde, départ en 0,3 seconde, un seul arrêt de 0,1 seconde quand la caméra recule beaucoup.

## Limites

- Une étape faite autour de plusieurs cartes ne les suit pas : laquelle suivre ?
- Les miniatures montrent la place des cartes, pas leur texte ni leurs images.
- Sur iPhone, Safari ne donne pas le plein écran à une page : installée, l'app l'occupe déjà presque tout.
