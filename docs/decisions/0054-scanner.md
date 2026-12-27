# 0054 — Scanner une page ou une photo papier

- Statut : proposée, sur la branche
- Date : 2026-12-27. Complète 0048.

## Contexte

Une recette de famille, un ticket, une vieille photo : pour les mettre dans un carnet, il fallait une autre application, puis l'image. Et un papier glacé photographié garde le reflet de la lampe. Tout doit se faire sur l'appareil, sans réseau, sans rien alourdir au démarrage.

## Décisions

- **Un bouton « Scanner »**, à côté de « Depuis l'appareil », quand on choisit l'image d'une page de carnet. Trois écrans : la photo, ses coins, le résultat. Ce qu'on pose est une image comme une autre (`addPicture`) ; un cadre encore vide prend la forme de la page, pour ne rien couper.
- **Une vraie photo**, à la taille que donne le capteur (`ImageCapture.takePhoto`), jamais une image de la vidéo : elle ne sert qu'à viser, avec le contour de la page qui suit. Où le navigateur ne sait pas (iPhone, Firefox), c'est l'appareil photo du téléphone qui s'ouvre, ou une photo déjà prise.
- **Les bords se trouvent seuls, et se corrigent au doigt**, avec une loupe, ou au clavier. Si rien n'est sûr, on le dit.
- **La page a sa vraie forme** : un A4 pris de biais redevient un A4, on tient compte de la perspective et de l'objectif, pas seulement de ce qu'on voit.
- **Trois aspects** : « Page » (papier blanc partout, l'encre garde ses couleurs), « Photo » (contraste réglé, rien d'autre), « Telle quelle ». Le bon est choisi d'après ce qu'il y a : du papier avec des lettres, ou une image. Un papier jaune ou kraft reste de sa couleur.
- **Contre les reflets, cinq photos**, au choix, selon la méthode publiée par Google pour PhotoScan. On décale un peu le téléphone à chaque fois ; le reflet change de place, et chaque endroit est pris là où il n'est pas.

## Comment

- Tout le calcul propre à Alvéa est pur et testé : `packages/model/src/scan.ts` (coins, forme, redressement, lumière) et `glare.ts` (plusieurs photos). Ils ont leur propre entrée (`@alvea/model/scan`, `/glare`), pour ne pas entrer dans le démarrage.
- `apps/web/src/scan` : l'écran (`Scanner.tsx`), la caméra (`useCamera.ts`), et le worker (`scan.worker.ts`) où tout se passe. La caméra est rendue dès qu'on quitte la visée.
- **Les bords** : Scanic 2 (MIT) a deux façons de chercher. Son petit réseau (1,7 Mo, servi par l'app, jamais par un site tiers) est nettement meilleur sur les livres et le papier glacé ; l'autre, qui suit les contours, ne l'emporte que si la page trouvée est aussi grande, sur des bords bien plus francs. Puis chaque côté est amené sur le bord, au pixel (`settle`).
- **Cinq photos**, comme dans l'article : points ORB et homographie vers la première (OpenCV), puis un flot optique sur une grille, qui rattrape un papier pas tout à fait plat, puis un minimum pondéré, où compte moins ce qui est près du bord d'une photo. Deux ajouts : sous un reflet, la première photo ne dit rien, alors les photos sont suivies une seconde fois sur ce qu'elles donnent ensemble ; et une photo qui ne se pose pas bien est laissée de côté, en le disant.
- **OpenCV** (`@techstark/opencv-js` 4.12, Apache 2.0) fait 3,5 Mo à charger : seulement pour ce mode, gardé ensuite. La version 5 n'a plus ce qu'il faut. Il a un `then` qui se rend lui-même : ne jamais l'attendre, passer par `src/scan/opencv.ts`.
- **Hors ligne** : une photo, dès que l'app est installée. Cinq photos, une fois qu'on a ouvert ce mode en ligne ; sinon c'est écrit.

## Ce qui a été essayé

- 24 vraies photos (papier mat, papier glacé, livres ouverts, un tirage). Sans rien toucher : 16 justes, 4 où un côté est à tirer, 4 où l'app dit qu'elle ne trouve pas la page et laisse poser les coins. Les ratés sont surtout des livres et du papier de la couleur de la table.
- Trois séries de cinq photos **simulées** à partir de vraies images (papier qui gondole, lampe et fenêtre qui bougent, exposition qui change, bruit) : le reflet disparaît, le texte reste net. Il reste à le vérifier avec un vrai téléphone.
- Sur la machine d'essai : une photo en moins d'une seconde, cinq en 5 secondes environ. Un téléphone sera plus lent.

## Limites

- Une page courbée le reste : on redresse un plan. Un pli marqué, une ombre au bord net aussi.
- Le reflet d'une seule photo ne s'enlève pas : sous un reflet blanc, il n'y a plus rien.
- Si le reflet couvre le même endroit sur les cinq photos, il reste.

## Évalué, pas fait

**UVDoc, pour les pages courbées.** Faisable, et ça entrerait bien : le réseau rend une grille de déplacements, exactement ce que `straighten` sait déjà suivre. Licence MIT. Le prix est le poids : environ 31 Mo pour le modèle, et 3,8 Mo compressés (15 Mo dépliés) pour `onnxruntime-web`. Le modèle voit la page en 488 × 712 : il redresse les lignes, il n'ajoute pas de finesse. Pas mesuré : sa vitesse sur un téléphone, et sa tenue sur un livre pris de haut. Avis : utile si l'on scanne souvent des livres, à charger à part comme OpenCV, après un essai sur de vraies pages.

**Tesseract.js, pour chercher dans le texte.** Mesuré sur nos pages scannées : 1,5 à 2,5 s par page, environ 4 Mo de moteur et 0,7 Mo pour le français. Une page imprimée et propre se lit à 94 % de confiance ; la même page avec son reflet à 73 %, sans à 89 %. Un formulaire rempli à la main tombe à 27 % : **l'écriture manuscrite ne se lit pas**, et la documentation dit qu'aucun réglage n'y changera rien. Avis : bon pour l'imprimé (recettes découpées, tickets, livres), à ne pas promettre pour le manuscrit. Le texte irait dans la page à côté de l'image, sans s'afficher, et la recherche le trouverait d'elle-même.
