# 0056 — La Frise : tout ce qui a une date, du siècle à la journée

- Statut : étape 1 (la vue et le zoom), en attente d'accord. Suivent les pistes et le déplacement, puis les arbres Hestia.
- Date : 2026-12-28. Complète 0029, 0046, 0049.

## Contexte

Le calendrier montre un mois. Rien ne montrait une vie, une année de projets et l'heure d'un rendez-vous d'un même geste.

## Décisions

- **Une vue comme les autres.** « Frise » est derrière « … » dans toutes les alvéoles et à l'accueil, avec les mêmes filtres. Rien n'est copié ni stocké : ce qu'on voit se calcule à partir des objets.
- **La date d'un élément** : la sienne ; sinon sa sortie (film, livre, jeu) ; sinon sa création, écrite sans carte, plus pâle, et la première à laisser sa place. Une alvéole n'y est que si elle a une date.
- **Un tube de miel, plein jusqu'à maintenant.** Les dates sont écrites dedans. Au-dessus, les éléments. En dessous, des coulées : ce qui a été fait (modifications, commits, issues fermées), en quantité, jamais un par un. Le pointer donne les nombres.
- **De loin, on ne nomme que ce qui compte à cette distance** : un dentiste n'a pas de nom vu d'un siècle, un voyage en a un vu d'une année. Ce qui n'est pas nommé, faute de place ou d'importance, est dans une perle « +12 » : la toucher y va ; si rien ne peut séparer ces éléments, elle en donne la liste.
- **Ce qui se répète** est une ligne de gouttes de loin, et ses dates une par une de près.
- **Jamais deux titres l'un sur l'autre**, à aucune distance, et rien ne saute d'une ligne à l'autre quand on avance : la place d'un élément ne dépend que de l'échelle, pas de l'endroit où l'on est.
- **Gestes** : un doigt avance, avec son élan ; deux doigts zooment, et ce qui est entre eux y reste ; toucher ouvre ; toucher une date du tube la montre en entier. À la souris, la molette zoome. Au clavier, flèches, Page haut et bas, + et −, Début.
- **Une photo est toujours une image**, petite ou grande, jamais le nom de son fichier.

## Comment

- `packages/model/src/timeline.ts`, pur : quand est chaque élément (`momentsOf`), où il se pose (`thingsOf`, `stand`), les repères du calendrier (`UNITS`, `nameOf`), la densité (`reliefOf`), les niveaux et le vol de l'un à l'autre (`atLevel`, `flight`).
- **Le placement se fait une fois pour toutes les échelles**, par pas de √2. Entre deux pas, les éléments s'écartent seulement ; d'un pas au suivant, on garde les lignes de ceux qui étaient déjà nommés.
- `apps/web/src/views/timeline` : `hands.ts` (gestes et élan), `ground.ts` (le tube, les coulées et les grands noms, sur un canvas), `TimelineView.tsx` (les éléments, de vrais boutons). Seuls ceux qui sont en vue existent ; quand on avance, on déplace leur cadre et on ne réécrit que ce qui change.
- **Issues fermées** : l'import garde maintenant le jour de la fermeture (`closed_at`, caché). Un dépôt importé avant est relu une fois en entier ; l'historique n'en dit rien, car rien n'a été fait ce jour-là.
- Le tri des vues créait un comparateur de texte à chaque comparaison : il est partagé. Toutes les vues y gagnent.

## Mesures

Avec 5 000 éléments, sur la machine d'essai, sans carte graphique : une centaine d'éléments à l'écran ; calcul par image, environ 1 ms en glissant, 2 ms en pinçant, 6 ms en volant d'un niveau à l'autre. Tout placer prend 60 ms, trier 90 ms (1,3 s avant). Reste à l'essayer sur une vraie tablette.

## Limites

- L'endroit où l'on était est retenu tant que l'app est ouverte, pas après.
- Avec un filtre de type, les commits ne sont plus comptés : seul compte ce qu'on a choisi.
- D'une répétition, 400 dates au plus sont montrées une par une, les plus proches d'aujourd'hui.
- D'un livre dont on ne sait que l'année, la carte commence avec l'année et ne dit qu'elle.
