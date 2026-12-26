import type { AriaLabelConfig } from '@xyflow/react';

/** What the canvas and the graph say to those who do not see them, and in their tooltips. */
export const FLOW_WORDS: Partial<AriaLabelConfig> = {
  'node.a11yDescription.default': 'Entrée ou Espace pour choisir, les flèches pour déplacer, Suppr pour retirer, Échap pour lâcher.',
  'node.a11yDescription.keyboardDisabled': 'Entrée ou Espace pour choisir, Suppr pour retirer, Échap pour lâcher.',
  'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }) => `Déplacé vers ${{ up: 'le haut', down: 'le bas', left: 'la gauche', right: 'la droite' }[direction] ?? direction}. Position : ${Math.round(x)}, ${Math.round(y)}`,
  'edge.a11yDescription.default': 'Entrée ou Espace pour choisir ce lien, Suppr pour l’enlever, Échap pour lâcher.',
  'controls.ariaLabel': 'Zoom',
  'controls.zoomIn.ariaLabel': 'Agrandir',
  'controls.zoomOut.ariaLabel': 'Réduire',
  'controls.fitView.ariaLabel': 'Tout afficher',
  'controls.interactive.ariaLabel': 'Verrouiller',
  'minimap.ariaLabel': 'Plan',
  'handle.ariaLabel': 'Tirer un lien',
};
