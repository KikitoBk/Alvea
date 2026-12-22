# 0027 — PlantUML

**Statut :** acceptée (22/12/2026)

## Besoin

Écrire et voir des diagrammes PlantUML dans Alvéa, gratuitement et hors ligne.

## Choix

- **Le moteur officiel, dans le navigateur** : `@plantuml/core` (licence MIT), sans serveur ni Java. Rien de ce qu'on écrit ne sort de l'appareil.
- **À part de l'interface**, dans un worker (`src/diagrams`) : un gros diagramme ne fige rien, et un diagramme sans fin est arrêté après 25 secondes. Le moteur attend une page web ; `page.ts` lui donne un petit document (`@xmldom/xmldom`) et de quoi mesurer ses textes. L'ordre des imports du worker compte.
- **Le texte est la donnée, le dessin se refait.** On ne stocke jamais d'image : le dessin suit le thème, et reste juste.
- **Montré comme une image**, jamais comme du HTML : rien de ce qu'un diagramme contient ne peut s'exécuter.
- **Quatre endroits :** un objet « Diagramme » (texte d'un côté, dessin de l'autre), un bloc dans une page, un fichier `.puml`, et les blocs `plantuml` du Markdown de GitHub.
- **Dans une page, c'est un bloc de code ordinaire** dont la langue est `plantuml` : une version plus ancienne de l'app, un modèle ou un export le lisent toujours. Le dessin est ajouté à l'affichage (`pages/diagramBlocks.ts`).
- **Aux couleurs du thème**, sauf si le texte choisit les siennes (`!theme`, `skinparam` de couleur, `<style>`, `!include`) : il est alors dessiné sur fond clair.
- **C4, ArchiMate et DomainStory sont fournis.** Les autres bibliothèques d'icônes (AWS, Azure, tupadr3…) pèsent jusqu'à 23 Mo chacune : elles ne sont pas incluses, et l'app le dit sur la ligne concernée.

## Limites

- `!include` d'un fichier ou d'une adresse n'est pas possible.
- Les formules (`<math>`, `<latex>`) restent écrites en texte.
- Environ 1,8 Mo de plus à télécharger à l'installation de l'app, en arrière-plan. Les émojis (2 Mo) ne viennent qu'au premier diagramme qui en utilise, et demandent donc le réseau cette fois-là.
- Mettre à jour `@plantuml/core` : reprendre `src/diagrams/stdlib` dans la même version, puis lancer `e2e/diagrams.spec.ts`.
