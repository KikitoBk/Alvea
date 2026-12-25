# 0037 : Hestia, les arbres généalogiques

**Statut :** acceptée (23/12/2026). Complète les 0002, 0006, 0016, 0034 et 0035.

## Besoin

Hestia (arbres généalogiques sur un tableau infini) est née dans son propre dépôt, et doit y rester. Ses arbres n'étaient gardés que sur l'appareil : Alvéa a déjà le compte, la synchro, les fichiers, le partage et les sauvegardes.

## Choix

- **Un sous-module git**, `modules/hestia`, au commit avec lequel Alvéa a été testée. `pnpm hestia` la construit avec ses propres paquets et la pose dans `public/hestia`, comme Penpot. Elle est hors de l'espace de travail pnpm : aucune des deux n'a à suivre les versions de l'autre.
- **Un cadre plein écran**, pas des composants importés : ses styles, ses raccourcis (Ctrl+Z, Ctrl+K, Ctrl+V) et son historique ne se mêlent pas à ceux d'Alvéa. Le dialogue passe par un objet, `HestiaHost`, posé sur la fenêtre avant d'ouvrir le cadre (même site, donc sans messages).
- **Un arbre est un objet** (type `family_tree`) : corbeille, alvéole, recherche, mentions, partage marchent sans rien de plus.
- **Ce qui le compose est dans `view_items`**, une ligne par personne, union, filiation ou note : `view_id` et `object_id` sont l'arbre, `layout` porte l'enregistrement. Corriger une date n'envoie que cette ligne, et deux appareils qui changent deux personnes ne se gênent pas. Une table à part aurait été plus nette, mais aurait demandé de mettre à jour Supabase **et** PowerSync, et bloqué toute la file d'envoi d'ici là. En faire des objets aurait mis des milliers de lignes dans toutes les vues.
- **Les photos et documents sont des fichiers** comme les autres (empreinte, vignette), listés dans `media` sur l'objet. Toujours dans le stockage du compte, jamais dans un dépôt GitHub : il peut être public.
- **Annuler** reste l'affaire de Hestia, comme dans Penpot : ses étapes ne sont pas des actions d'Alvéa.
- **Reprendre un arbre de Hestia seule** : les deux sites ont la même origine, Hestia retrouve donc dans Alvéa ce que cet appareil gardait. Le lien `?arbre=<id>` fait l'arbre et le remplit ; suivi deux fois, il ouvre le même (`origin`).

- **Arbres réunis** (décision 0004 de Hestia, 24/12/2026) : une réunion est un arbre comme un autre, dont les lignes disent seulement quels arbres elle montre, qui est la même personne et où sont les cartes. Le contrat passe en version 2 : `trees`, `loadTree`, `follow`, `create` et `open`. Passer d'un arbre à l'autre est ouvrir une autre page : le « Retour » ramène à la réunion. Un nouvel arbre se range à côté de celui d'où il vient.
- **Lire les archives** (décision 0005 de Hestia, 25/12/2026) : l'application Hestia (Windows, Android) ouvre Alvéa et y ajoute un navigateur, par `window.hestiaShell` ou `hestiaPort` dans le cadre de Hestia. Alvéa n'a rien à faire pour ça : registres, pages et recherches sont des lignes de plus dans l'arbre. L'application Android est construite et signée ici (« Widget Android »), où est la clé.

## Limites

- Une réunion partagée ne montre à chacun que les arbres auxquels il a accès, et le dit.
- La même personne changée en même temps sur deux appareils garde les réglages du dernier.
- Une photo retirée d'un arbre reste en ligne tant que l'arbre existe, pour que « Annuler » et les autres appareils la retrouvent.
- Le thème « Miel brut » ne s'applique pas à Hestia.
- Carte et parcours (décision 0002 de Hestia) : rien à prévoir ici, ce sont des lignes de plus dans l'arbre. Dans Alvéa, les parties de carte déjà vues ne sont pas gardées pour le hors ligne ; le contour des pays et les lieux trouvés restent affichés.
