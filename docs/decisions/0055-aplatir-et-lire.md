# 0055 — Aplatir une page courbée, lire le texte d'une image

- Statut : proposée, sur la branche
- Date : 2026-12-27. Complète 0054, 0048 et 0040.

## Contexte

Le scanner (0054) redresse un plan : la page d'un livre ouvert restait courbée. Et une recette scannée ne se retrouvait que par le titre qu'on lui avait donné, pas par ce qui y est écrit. Les deux avaient été évalués, puis demandés. Toujours sur l'appareil, chargés à la demande, jamais au démarrage.

## Décisions

- **« Aplatir »**, à côté des trois aspects, sur l'écran du résultat. Rien n'est aplati sans qu'on le demande : une feuille à plat n'y gagne rien, et l'outil pèse. Le choix reste pour la page suivante, car on scanne souvent plusieurs pages du même livre.
- **Le texte d'une page scannée se lit tout seul**, pendant qu'on continue, même si l'on ferme la page. Seulement si le scanner y a reconnu du papier écrit ; une photo ne se lit que si on le demande.
- **Un outil « Texte »** sur toute image d'un carnet : ce qui a été lu, à corriger, à copier, à relire. Rien ne s'affiche sur la page.
- **La recherche trouve la page par ce texte** sans rien savoir des images, et l'image où c'est écrit est entourée quand on ouvre la page.
- **On dit ce qui ne marche pas** : « Rien de lisible dans cette image. L'écriture à la main ne se lit pas. »

## Comment

**Aplatir.**
- UVDoc (Verhoeven, Magne et Sorkine-Hornung, 2023, licence MIT) regarde la page et répond une grille de 31 × 45 points : où est, dans la photo, chaque endroit de la page à plat. C'est ce que `straighten` savait déjà suivre (`Flow`). Coins, courbure et recalage des cinq photos sont mis bout à bout (`through`), et la photo n'est lue qu'une fois : rien n'est perdu en netteté.
- On lui montre la page redressée, avec 8 % de ce qu'il y a autour (`roomAround`) : il doit voir où s'arrête le papier. Avec la photo entière, il choisit lui-même la page, et prend les deux d'un livre quand on n'en veut qu'une.
- `apps/web/src/scan/uvdoc` : le réseau (`uvdoc.onnx`), sa licence, et `convert.py`, qui le refait depuis les poids publiés. Il n'en garde que la grille, et met les poids sur un octet : 8 Mo au lieu de 32. Écart avec l'original : 0,04 % de la page en moyenne, 0,2 % au pire. Avant cette réduction, il répond la même chose que l'original, au millionième près.
- `onnxruntime-web` (MIT), processeur seul, un seul fil : GitHub Pages ne permet pas plus.

**Lire.**
- Tesseract.js (Apache 2.0), le français seul (0,7 Mo) : sur de l'anglais imprimé, il fait presque aussi bien que les données anglaises (93 % de confiance contre 94 % sur une page nette, 70 % contre 73 % sur une photo difficile). Les deux ensemble gagnent 1 à 7 points sur l'anglais, mais mettent jusqu'à deux fois plus de temps, pour un téléchargement de plus. Tout est servi par l'app : par défaut, la bibliothèque irait chercher moteur et langue sur un autre site.
- `src/scan/reader.ts` lit, un à la fois, dans son propre worker, qui s'arrête après une minute sans rien à lire. L'encre est séparée du papier autour de chaque endroit (Sauvola), parce qu'une photo n'est jamais éclairée partout pareil.
- `packages/model/src/reading.ts` (pur) garde ce qui est sûr. Tesseract voit toujours quelque chose, même dans un dessin : une ligne mal lue ne garde que ses mots les plus sûrs, une image sans texte ne garde rien.
- Le texte est dans `reading` de l'image, avec l'empreinte de celle où il a été lu : si l'image change, il ne compte plus, et revient si l'on annule. Dans `content`, c'est le texte du bloc, comme pour les autres éléments : la recherche le lit déjà. Ce que l'app lit d'elle-même n'est pas une action : rien à annuler, pas de ligne d'historique.
- `src/data/readings.ts` dit où en est chaque lecture ; `noteReading` écrit, que la page soit à l'écran ou fermée.

**Poids.** 12 Mo à charger pour aplatir, 5 Mo pour lire, la première fois seulement ; gardés ensuite par le service worker, donc sans réseau. Jamais ouverts en ligne, c'est écrit.

## Ce qui a été essayé

- Vraies photos de livres ouverts, les coins posés sur une page ou sur les deux : les lignes redeviennent droites, imprimées ou écrites à la main. Une feuille à plat n'est pas abîmée.
- Une page de livre courbée, simulée : le texte se lit avec 76 % de confiance seulement redressé, 94 % une fois aplati.
- Sur la machine d'essai : aplatir ajoute 1,5 seconde, lire en prend 2 à 3. Un téléphone sera plus lent ; à vérifier sur un vrai.

## Limites

- Les coins comptent. Posés à cheval sur une page et la moitié de l'autre, l'image se tord : les remettre, ou ne pas aplatir. Le scanner ne trouve pas toujours seul la page d'un livre ouvert.
- Très courbé (un gros livre pris de biais), il en reste.
- L'écriture à la main ne se lit pas : 23 % de confiance sur un carnet, 1 mot sûr sur 34. Tesseract est fait pour l'imprimé.
- Une image couchée ne se lit pas : la tourner dans le scanner d'abord.
- On sait dans quelle image est un mot, pas à quel endroit.
