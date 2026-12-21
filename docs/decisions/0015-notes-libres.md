# 0015 — Notes libres sur le canvas

- Statut : adoptée
- Date : 2026-12-22

## Contexte

Le canvas ne montrait que des objets déjà structurés. Il fallait pouvoir y écrire une idée sans décider d'abord si c'est une tâche, un document ou autre chose.

## Décisions

- **Une note est un objet**, de type `note`. Elle se relie, se cherche et apparaît dans le graphe comme le reste. Sa première ligne est son titre, la suite sa propriété `body` : aucune vue n'a besoin d'un cas particulier.
- **On écrit là où l'on double-clique**, ou par la barre du bas (Note, Tâche, Fichier). Échap, Ctrl+Entrée ou un clic ailleurs enregistre. Une note laissée vide disparaît. Le double-clic créait une tâche ; c'est maintenant un bouton de la barre.
- **Couleur** : propriété `color` (miel, rose, sauge, ciel, cire). On peut donc filtrer dessus. **Taille** : dans `view_items`, avec la position, car elle est propre au canvas.
- **« En faire une tâche »** change le type du même objet (`changeObjectType`) : il garde ses liens et sa place, et son texte devient la page de la tâche.

## Conséquences

- Aucun changement côté serveur.
- Un simple clic sur une note n'ouvre pas le panneau, pour pouvoir la travailler sur place : il s'ouvre par sa barre.
