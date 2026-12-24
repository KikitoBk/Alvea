# 0046 — Google Agenda dans le calendrier

Date : 2026-12-24. Reprend ce que 0029 (dates et calendrier) avait écarté : Google Agenda et les événements qui se répètent. Complète 0019 (relais) et 0020 (comptes extérieurs).

## Ce que ça donne

- « Se connecter avec Google » (menu du calendrier, « Comptes reliés », Ctrl+K), puis on coche les agendas à montrer et on dit dans quelle alvéole va chacun. Une alvéole partagée est annoncée comme telle avant le choix : ses membres verront ces événements.
- Un événement de Google devient un événement d'Alvéa : dans le calendrier, dans la recherche, avec sa page, ses liens, ses rappels. Titre, date, lieu, personnes et détails viennent de Google et **se changent dans Google Agenda** : Alvéa ne demande que le droit de lire.
- **Un événement qui se répète reste un seul événement**, montré à chacune de ses dates.
- Mise à jour à l'ouverture de l'app, à son retour au premier plan, puis toutes les cinq minutes.
- Des centaines d'événements n'enterrent pas le reste : ils sont dans le calendrier, dans la recherche, et dans une vue où l'on choisit « Événements », pas au milieu des tâches et des pages. L'écran d'une alvéole en montre les cinq prochains, sous « À venir ». Celui où l'on a ajouté quelque chose (page, tag, rappel) redevient un objet comme un autre.

## Comment

- **Répétitions** : l'objet garde `date` (la première fois) et `repeat`, une liste de textes à la façon du standard iCalendar (`RRULE`, `EXDATE`, `TZID`…), avec ses exceptions (`MOVED`). Les dates sont calculées au moment de dessiner (`repeat.ts`, pur), jamais stockées. Le calcul suit l'heure de la ville de l'événement, changements d'heure compris ; il a été comparé à celui de python-dateutil sur 7 500 règles au hasard.
- **Lecture** : `agenda.ts` du modèle compare ce que Google répond à ce qui est là et dit quoi créer, changer, enlever ; `data/agenda.ts` interroge ; `applyAgendaPlan` écrit, sans historique ni annulation : ce n'est pas une action de la personne. La première fois, les trois derniers mois et tout ce qui vient ; ensuite, seulement ce qui a changé (`syncToken`).
- **Pas de doublons** : l'id est tiré de l'alvéole, de l'agenda et de l'événement (`google:<alvéole>:<agenda>-<événement>`). Deux appareils, ou deux membres qui montrent le même agenda, écrivent le même objet. À l'envoi, une création ne remplace jamais ce que le serveur a déjà.
- **Ce qui est coché, c'est ce qui est là** : rien d'autre n'est synchronisé. Un appareil qui voit arriver les événements d'un agenda le suit à son tour ; s'ils ont tous disparu, il ne le suit plus. Cocher, déplacer ou décocher vaut donc sur tous les appareils reliés à Google.
- **Ce qui part** : un événement supprimé chez Google, ou dont on décoche l'agenda, est effacé, puisque Google peut le redonner. Si on y avait ajouté quelque chose, il attend dans la corbeille (`google_gone`) et revient avec son agenda. Un événement qu'on a mis soi-même à la corbeille y reste.
- **Connexion** : OAuth avec PKCE. Le relais ne sert qu'à échanger et renouveler le jeton, parce que Google exige un secret ; les agendas vont directement de Google à l'appareil. Les jetons restent dans ce navigateur : chaque appareil se connecte une fois, les autres affichent quand même les événements, qui arrivent par la synchro.

## Limites

- Lecture seule. Écrire vers Google demanderait un droit de plus, et de dire quoi faire quand les deux ont changé.
- On ne peut pas encore répéter un événement créé dans Alvéa : le calcul est prêt, il manque l'éditeur.
- Une règle qu'Alvéa ne sait pas lire (par numéro de semaine, par heure) montre la première date et « Se répète ».
- Un lieu ou des détails changés pour une seule date d'une série ne sont pas repris ; l'heure et le titre le sont.
- Tant que Google n'a pas vérifié l'app : un écran d'avertissement à passer à la connexion, et 100 personnes au plus. Laissée « en test » chez Google, elle déconnecte tout le monde au bout de 7 jours : il faut la publier.
- App fermée, rien n'est relu ; les rappels déjà connus sonnent quand même (0032).
