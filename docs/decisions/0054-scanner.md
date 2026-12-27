# 0054 — Scanner une page ou une photo papier

- Statut : proposée, sur la branche
- Date : 2026-12-27. Complète 0048.

## Contexte

Une recette de famille, un ticket, une vieille photo : pour les mettre dans un carnet, il fallait une autre application, puis l'image. Et un papier glacé photographié garde le reflet de la lampe. Tout doit se faire sur l'appareil, sans réseau, sans rien alourdir au démarrage.

## Décisions

- **Deux entrées.** « Scanner une page », en tête de « Nouvelle page » (et dans la palette) : la photo devient une page entière du carnet. « Scanner », à côté de « Depuis l'appareil », quand on choisit l'image d'une page : un cadre encore vide prend la forme de la page, pour ne rien couper. Dans les deux cas, c'est une image comme une autre (`addPicture`).
- **Une photo, un résultat, un bouton.** Quand la page est trouvée, on va droit au résultat ; on ne passe par ses coins que si l'app ne la trouve pas. L'app choisit ce qui va à la page, et quatre réglages, sous l'image, corrigent : « Coins », « Aplatir » (0055), « Papier blanc », « Tourner ». Une première version demandait de valider les coins, proposait trois aspects et un avant/après : trop pour poser une feuille.
- **Une vraie photo**, à la taille que donne le capteur (`ImageCapture.takePhoto`), jamais une image de la vidéo : elle ne sert qu'à viser, avec le contour de la page qui suit. Où le navigateur ne sait pas (iPhone, Firefox), c'est l'appareil photo du téléphone qui s'ouvre, ou une photo déjà prise.
- **Les bords se trouvent seuls, et se corrigent au doigt**, avec une loupe, ou au clavier. Si rien n'est sûr, on le dit.
- **La page a sa vraie forme** : un A4 pris de biais redevient un A4, on tient compte de la perspective et de l'objectif, pas seulement de ce qu'on voit.
- **« Papier blanc »** ou non : le papier blanc partout, l'encre gardant ses couleurs, ou seulement le contraste réglé. Le bon est choisi d'après ce qu'il y a : du papier avec des lettres, ou une image. Un papier jaune ou kraft reste de sa couleur.
- **Contre les reflets, cinq photos** (« Sans reflets », à côté du déclencheur), selon la méthode publiée par Google pour PhotoScan. On décale un peu le téléphone à chaque fois ; le reflet change de place, et chaque endroit est pris là où il n'est pas.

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
- Sur la machine d'essai : une photo en moins d'une seconde, cinq en 5 à 8 secondes. Un téléphone sera plus lent.

## Limites

- Un pli marqué, une ombre au bord net restent. Une page courbée s'aplatit (0055).
- Le reflet d'une seule photo ne s'enlève pas : sous un reflet blanc, il n'y a plus rien.
- Si le reflet couvre le même endroit sur les cinq photos, il reste.

## Suite

Les pages courbées (UVDoc) et la recherche dans le texte des images (Tesseract), évaluées ici, sont faites : voir 0055.
