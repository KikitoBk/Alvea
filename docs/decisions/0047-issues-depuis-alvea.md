# 0047 — Des issues écrites en liste, qui avancent en glissant

Date : 2026-12-24. Reprend 0011 à 0013 (écrire vers GitHub) : on part maintenant d'Alvéa, sans passer par GitHub.

## Ce que ça donne

- « Issues GitHub… » (menu « Créer », « Ajouter » dans la colonne « À faire », Ctrl+K) : une issue par ligne, tirets et numéros d'une liste collée enlevés. Elles sont là tout de suite, dans « À faire », et se créent sur GitHub dans cet ordre.
- Le Kanban des issues a trois colonnes. **Déplacer une carte agit sur GitHub**, et le panneau de l'issue a un bouton pour chaque étape :

| Vers | Ce qui se passe |
| --- | --- |
| En cours | La branche `12-titre` est créée depuis la branche principale. |
| Fait | La pull request s'ouvre, avec le titre de l'issue et `Fixes #12`. Sans branche, l'issue est fermée. Une pull request en brouillon devient prête. |
| À faire | La branche est supprimée si elle n'a aucun commit ; une issue fermée est rouverte. |

- La carte montre son numéro, sa branche, puis sa pull request. Le panneau donne la commande git à copier pour travailler sur la branche.
- Fusionner la pull request ferme l'issue. Au retour sur Alvéa après un push ou une fusion, le tableau se met à jour de lui-même.
- « Choisir son nom » et « Relire d'abord » gardent les formulaires d'avant, pour un autre nom de branche ou une description.

## Règles

- **La colonne dit ce que GitHub contient, elle n'est jamais choisie à part.** `status` est calculé (`issueStatus`, pur) : fermée ou pull request ouverte, « Fait » ; une branche ou un brouillon, « En cours » ; sinon « À faire ». Une branche créée dans un terminal ou une pull request ouverte sur GitHub déplacent donc la carte aussi. Ce qui est demandé et pas encore parti compte ; ce qui est refusé ne compte pas, et la carte revient à sa place avec la raison.
- **Rien n'est jeté depuis un tableau.** Une branche qui a des commits reste. Une pull request ouverte ne se ferme pas en glissant sa carte : l'app dit pourquoi.
- **« Fait » veut dire « plus rien à faire dessus »**, donc dès que la pull request est ouverte, avant la fusion. C'est ce qui était demandé ; la carte dit si elle est fusionnée (« Fermée ») ou pas encore (« Pull request #14 »).
- Sur un tableau qui mélange tâches et issues, « En revue » ouvre la pull request s'il y a une branche. Les autres colonnes n'ont pas de sens pour une issue, et l'app le dit.
- Une pull request se crée depuis son issue, jamais vide : pas d'« Ajouter » dans leur vue.

## Comment

- **Une issue sans numéro** a un id à elle (`github:<alvéole>:<dépôt>#new-<clé>`). Quand GitHub répond, `numberIssue` lui donne son id définitif et emmène ses liens, sa page, ses places et ce qu'on a demandé entre-temps. `nowId` fait suivre ce qui était en train de s'écrire ; le panneau ou la page restent ouverts.
- **Hors ligne**, tout attend dans la file d'envoi : les issues, puis leur branche, dont le nom se décide quand le numéro est connu.
- **Pas de doublon** : un envoi est noté avant de partir. Sans réponse, on cherche d'abord l'issue sur GitHub avant de la recréer. Une branche ou une pull request déjà là est reprise, pas refusée. Alvéa ouverte dans deux onglets n'envoie que d'un seul à la fois (verrou du navigateur).
- GitHub qui demande de ralentir (une longue liste) n'est pas un refus : la suite part au moment qu'il donne.
- Une pull request ouverte depuis la branche d'une issue lui est reliée, même sans « Fixes ».

## Limites

- Les issues attendent sur l'appareil où elles sont écrites. Un autre appareil les voit, sans numéro, et peut les envoyer à sa place (« L'envoyer d'ici ») si le premier est perdu.
- Une issue créée ne s'efface pas de GitHub : annuler ne la reprend pas, on la ferme.
- Une issue dont le dépôt n'accepte pas l'écriture reste dans Alvéa avec la raison ; « Annuler » la met à la corbeille.
- « Fait » avant le premier push : GitHub refuse une pull request sans commit, et la carte revient dans « En cours ».
