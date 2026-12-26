# 0048 — Les carnets : des pages A5 qu'on compose librement

Date : 2026-12-26. **Proposée, à valider.** Rien n'est sur `main`. Suit 0045 : un carnet est une alvéole, pas un genre de lieu.

## Ce que ça donne

- Toute alvéole a une vue de plus, « Carnet » : ses pages en miniature, dans l'ordre qu'on leur donne en les glissant. Des tags n'en gardent que certaines. Elle ne montre que des pages de carnet ; le reste de l'alvéole se voit dans les autres vues, où les pages apparaissent aussi.
- Une page s'ouvre en lecture, sur tout l'écran : la page se tourne comme du papier et suit le doigt, avec les flèches ou les boutons aussi (sans mouvement si l'appareil en demande moins), l'écran reste allumé, les cases se cochent. Sur téléphone, un double appui sur les ingrédients les amène à la largeur de l'écran.
- « Modifier » montre les outils sur la même page, au même endroit. Une seule barre, en bas : sans rien de choisi elle ajoute (texte, image, forme, note, liste, papier) ; avec un élément choisi, elle le règle.
- Une nouvelle page part d'un modèle : Page blanche, Recette, Journée, Planche, Pleine image, À cocher.

## Le stockage

Aucune table, aucune colonne : rien à relancer dans Supabase.

| Quoi | Où |
| --- | --- |
| La page | Un objet de type `sheet`, avec son titre et ses `tags`. |
| Ses carnets | Des relations « appartient à ». Une page dans deux carnets reste une seule page. |
| Son ordre | Une ligne de `view_items` par page et par carnet (`layout.rank`) : la même page peut être première ici et dernière là. Déplacer une page n'écrit que son rang. |
| Ce qu'il y a dessus | `objects.content`, un bloc par élément, en millimètres sur 148 × 210. |
| Les images | L'empreinte sur l'élément, les octets comme tout fichier (0016). |

- **La recherche** (0040) lit déjà `content` bloc par bloc : chaque texte, chaque ligne à cocher se trouve sans rien y ajouter.
- **À deux sur une page** : comme pour les pages écrites (0033), l'état Yjs est sur le premier bloc. Il va élément par élément : position, taille et rotation ensemble, texte lettre par lettre, chaque ligne à cocher à part. L'un déplace la photo, l'autre corrige une étape : les deux restent. Au même instant sur la même position, la dernière gagne.
- **Annuler** : dans l'éditeur, seulement ses propres gestes. Créer, supprimer et ranger une page s'annulent comme le reste (0034).
- **Le titre** posé sur la page est celui de l'objet, jamais une copie.
- **Un modèle** donne une copie : changer le modèle ne touche pas aux pages déjà faites.

## Le dessin

- La page est toujours mise en place à sa vraie taille, puis agrandie ou réduite d'un bloc : les lignes se coupent au même mot sur tous les écrans, et donc dans le PDF.
- Les couleurs de la page sont les siennes, les mêmes dans les deux thèmes et à l'impression. Seul ce qui l'entoure suit le thème (`--sheet-*`).
- Quatre écritures (Simple, Titre, Livre, À la main), servies par l'app, donc hors ligne.
- Les poignées se voient petites et se prennent larges. Les repères : bords, milieux, marges, et les autres éléments. Alt les ignore.

## Le PDF

Fait sur l'appareil, sans service : `@cantoo/pdf-lib` et `fontkit` (libres, MIT), chargés à la demande. Un essai à part a produit un PDF A5 dont le texte se sélectionne et se cherche, accents et polices compris. Il reste à le brancher.

## Ce que la branche fait déjà, et pas encore

Fait : la vue, l'ordre, les tags, l'éditeur, la lecture et la page qui se tourne, les modèles, la réunion de deux versions, la recherche, l'envoi des images et leur place dans la sauvegarde.

Pas encore :

- l'export PDF ;
- enregistrer sa propre page comme modèle ;
- choisir plusieurs éléments à la fois ;
- voir en direct ce que fait l'autre (les changements arrivent avec la synchro) ;
- ouvrir un résultat de recherche sur l'élément trouvé, et pas seulement sur sa page ;
- suivre un fichier de l'alvéole posé sur une page quand on le remplace ;
- essais sur une vraie tablette et avec un stylet.

## À valider

1. **L'onglet « Carnet » dans toutes les alvéoles.** C'est la règle de 0045. Cela fait onze vues : sur une tablette tenue droite, la barre glisse un peu quand le nom de l'alvéole est long.
2. **Les photos réduites** à ce qu'une page A5 montre à l'impression (300 points par pouce), quand on les met directement sur une page. L'original reste sur l'appareil d'où il vient. Une image déjà dans l'alvéole n'est pas touchée.
3. **Un modèle est une copie**, pas un lien comme pour les pages écrites (0025).

## Limites

- Sur iPhone, le vrai plein écran n'existe que pour l'app installée ; ailleurs la page couvre la fenêtre.
- Garder l'écran allumé dépend du navigateur ; le mode économie d'énergie peut le refuser.
- Sur téléphone, une page A5 entière est petite : le double appui est là pour ça.
- Pas de dessin à main levée : ce n'est pas demandé.
