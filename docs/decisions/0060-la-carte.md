# 0060 — La carte : tout ce qui a un lieu

- Statut : terminée sur sa branche, en attente d'accord pour la mise en ligne.
- Date : 2026-12-29. Complète 0029, 0045, 0046, 0050. Reprend les choix de la carte d'Hestia (sa décision 0002).

## Contexte

Un voyage, des photos, des rendez-vous, des endroits à voir : tout cela a une place dans le monde, et Alvéa n'en montrait rien. La carte est une vue comme les autres, pas un module à part.

## Un lieu, c'est un texte

Tout élément peut avoir un lieu, facultatif, comme il a une date : la propriété `place`, de sorte « Lieu ». Sa valeur est un seul texte :

    Poitiers, Vienne geo:46.58023,0.34037

Le nom d'abord, puis l'endroit s'il est connu. Pourquoi pas deux propriétés, ou un objet « lieu » :

- Le nom et l'endroit ne se séparent jamais : ni à la copie, ni à la synchro, ni quand deux personnes écrivent en même temps.
- Un texte se cherche, se trie, s'exporte et se lit sans rien apprendre au reste de l'app. Une adresse sans coordonnées est déjà un lieu valable.
- Un objet « lieu » obligerait à créer un élément pour dire « à Poitiers ».

Aucune migration : ni table, ni colonne, ni règle nouvelle sur le serveur.

**Un lieu cherché une fois n'est pas recherché de nouveau** : ceux qu'on a déjà donnés sont proposés d'abord, avec le nom qu'on leur a donné.

## Donner un lieu

- Chercher un nom, toucher la carte, ou « Ici ». La position n'est demandée qu'à ce toucher, et n'est gardée que si l'on garde le lieu.
- Le nom est à soi : on peut appeler « Chez Inês » une adresse trouvée.
- Un point sans nom prend celui de la ville écrite autour, sans interroger personne.
- Depuis la carte, « Ajouter ici » puis toucher l'endroit ; « Créer » fait de même quand la carte est ouverte.
- Dans une alvéole partagée, la fenêtre dit combien de personnes verront ce lieu.

## La vue

- Les filtres, les tags et l'alvéole s'appliquent comme ailleurs. Elle a son onglet dès que quelque chose, ici, a un endroit.
- De loin, les points se regroupent ; de près, chacun a sa miniature. Toucher ouvre l'élément. Ceux du même endroit exact s'ouvrent en liste.
- Un point se prend et se dépose sur une alvéole, comme depuis les autres vues.
- **Le temps** : un curseur qui avance de jour en jour, seul si l'on veut. Il dit combien d'éléments sans date ne sont pas montrés.
- **Le trajet** relie les lieux dans l'ordre des dates : plein jusqu'au jour atteint, en pointillés ensuite. Des lignes droites, pas des routes : on ne sait pas par où l'on est passé.
- **Les lieux des arbres** d'Hestia sont un calque à part, éteint par défaut, à lire seulement.

Où l'on regarde n'est pas enregistré : seulement retenu tant que l'app est ouverte. Le trajet et les arbres sont des réglages de la vue.

## Le fond de carte

Comme Hestia : MapLibre, OpenFreeMap, recherche IGN et Open-Meteo. Gratuit, sans clé.

- **Rien ne sort avant un oui**, donné une fois par appareil et modifiable dans les réglages de la carte. Ces services reçoivent les mots cherchés et la zone regardée, jamais les éléments.
- Sans accord ou sans réseau, le contour des pays suffit : il est dans l'app. Les zones déjà vues restent consultables hors ligne (90 jours, 1 500 morceaux).
- Les couleurs viennent du thème (`--map-…`). Les noms des villes sont dessinés sur l'appareil, dans notre police : aucune police n'est demandée ailleurs.

## Photos

Une photo qui sait où elle a été prise le propose dans sa fiche, et la carte rassemble celles qui attendent sous « À placer », groupées par endroit. **Rien n'est jamais écrit sans un geste.** La position est relue dans le fichier, sur l'appareil.

### Ce qu'Android transmet vraiment

D'après ce que rapportent des développeurs, et non une documentation officielle :

- quand une page ne demande que des images, Chrome sur Android ouvre le sélecteur de photos du système, qui **retire la position** ([Chromium 428397711](https://issues.chromium.org/issues/428397711)) ;
- quand elle accepte tous les fichiers, le sélecteur ordinaire peut donner le fichier d'origine.

Alvéa accepte déjà tous les fichiers. Reste à le vérifier sur la tablette : si une photo n'est pas proposée, la choisir par « Fichiers » plutôt que par la galerie.

## Événements de Google

Leur adresse reste celle de Google, sans aucune modification. L'endroit est noté à côté, dans `spot`, avec l'adresse pour laquelle il a été trouvé : si elle change chez Google, il ne vaut plus et l'événement revient dans « À placer ». Un lien de visioconférence n'est pas un lieu.

## Beaucoup de points

Seuls les points en vue existent dans la page. Avec 3 000 éléments, elle en dessine moins de 260 (une cinquantaine, le plus souvent) et se déplace aussi vite qu'une carte presque vide.

## Poids

Environ 650 Ko compressés, chargés à la première carte ouverte et gardés pour le hors ligne. Le démarrage ne change presque pas (5 Ko de plus avant compression).

## Limites

- Les services n'ont pas pu être interrogés depuis l'environnement de développement : les tests utilisent des réponses imitées, de la même forme que celles de la carte d'Hestia.
- La recherche connaît les adresses de France, et les villes du monde entier ; pas les adresses à l'étranger. Toucher la carte reste possible partout.
- Dans une alvéole partagée, le fichier d'origine d'une photo contient déjà sa position, que l'on garde le lieu ou non.
- La carte a besoin de tout l'écran : elle ne s'insère pas dans une page.
