# 0020 — Steam, MyAnimeList et TMDB

- Statut : adoptée
- Date : 2026-12-22

## Décisions

- **Facultatifs**, reliés chacun à une alvéole. Ce qui les relie (jeton, session) reste sur l'appareil ; ce qu'ils contiennent devient des objets synchronisés.
- **Steam est lu**, jamais écrit : jeux, temps de jeu, succès. Le profil suffit, sans mot de passe. Le statut n'est deviné qu'à l'arrivée d'un jeu ; ensuite il appartient à la personne.
- **MyAnimeList et TMDB vont dans les deux sens** : statut, avancement et note ; liste à voir et note. L'objet garde le dernier état commun (`agreed`). Champ par champ, ce qui a changé ici part, ce qui a changé là-bas arrive ; changé des deux côtés, le choix fait dans Alvéa l'emporte. À la première connexion, le compte est la référence, sauf l'avancement, où le plus loin gagne.
- **Seul ce qui change est envoyé** : une note de 7/10 donnée sur MyAnimeList n'est pas arrondie par nos cinq étoiles.
- **Rien n'est supprimé**, d'aucun côté. Un titre mis à la corbeille dans Alvéa n'est pas ramené par le compte.
- **Mihon passe par MyAnimeList** : son suivi intégré met MyAnimeList à jour à chaque chapitre lu, Alvéa le reprend.

## Limites

- Steam ne montre les jeux que si « Détails des jeux » est public dans le profil.
- TMDB ne connaît pas l'avancement dans une série.
