import { newId } from './ids';
import type { PageBlock } from './templates';

/** A game design document to start from: sections, and what each one answers. Everything in it can be changed. */
const SECTIONS: Array<[title: string, questions: string[]]> = [
  ['En bref', ['Le jeu en une phrase.', 'Genre, plateformes, nombre de joueurs, durée d’une partie.', 'À qui il s’adresse, et à quels jeux il ressemble.']],
  ['Piliers', ['Les trois ou quatre idées auxquelles on ne renonce pas. Elles servent à trancher quand on hésite.']],
  ['Boucle de jeu', ['Ce que le joueur fait minute après minute.', 'Ce qui lui donne envie de continuer, puis de revenir.']],
  ['Mécaniques', ['Une sous-partie par mécanique : ses règles, ses limites, ce qu’elle apporte aux piliers.']],
  ['Commandes et caméra', ['Les actions possibles et leurs touches, au clavier, à la manette ou au doigt.', 'Ce que la caméra montre.']],
  ['Progression et équilibrage', ['Comment la difficulté monte.', 'Ce que le joueur gagne, débloque ou perd.']],
  ['Univers et histoire', ['Le monde, les personnages, ce qui s’y passe.']],
  ['Niveaux', ['La liste des niveaux ou des zones, et ce que chacun apprend au joueur.']],
  ['Interface', ['Les écrans, ce qui est affiché en jeu, l’accessibilité.']],
  ['Direction artistique', ['Références, palette, style des personnages et des décors.']],
  ['Son et musique', ['Ambiance, musiques, bruitages importants.']],
  ['Technique', ['Moteur, contraintes de performance, outils à créer.']],
  ['Production', ['Les étapes, ce que contient le prototype, ce qui peut être coupé.']],
  ['Questions ouvertes', ['Ce qui n’est pas encore décidé.']],
];

export function gddBlocks(): PageBlock[] {
  return SECTIONS.flatMap(([title, questions]) => [
    { id: newId(), type: 'heading', props: { level: 2 }, content: [{ type: 'text', text: title, styles: {} }], children: [] },
    ...questions.map((q) => ({ id: newId(), type: 'paragraph', props: {}, content: [{ type: 'text', text: q, styles: { italic: true } }], children: [] })),
  ]);
}
