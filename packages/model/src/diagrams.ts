/**
 * PlantUML diagrams (decision 0027): text, drawn by the engine on the device.
 * Pure: what the text holds, what the engine answers, and the colours it wears.
 */

/** The names a code block or a file can give PlantUML. */
const LANGUAGES = new Set(['plantuml', 'puml', 'uml', 'pu', 'iuml', 'wsd']);
export const isPlantUml = (language: string | null | undefined): boolean => LANGUAGES.has((language ?? '').toLowerCase());

export interface DiagramText {
  source: string;
  /** Lines before it in the whole text. */
  offset: number;
}

/** The diagrams of a text: one per @start…@end, or the whole text when it has none. */
export function diagramsIn(text: string): DiagramText[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const found: DiagramText[] = [];
  let start = -1;
  lines.forEach((line, i) => {
    if (/^\s*@start[a-z]+/i.test(line)) {
      // One left open ends where the next begins.
      if (start >= 0) found.push({ source: lines.slice(start, i).join('\n'), offset: start });
      start = i;
    } else if (start >= 0 && /^\s*@end[a-z]+/i.test(line)) {
      found.push({ source: lines.slice(start, i + 1).join('\n'), offset: start });
      start = -1;
    }
  });
  if (start >= 0) found.push({ source: lines.slice(start).join('\n'), offset: start });
  if (found.length > 0) return found;
  return text.trim() ? [{ source: lines.join('\n'), offset: 0 }] : [];
}

/** A diagram as the engine wants it: between @start and @end, and how many lines that adds before it. */
export function wrapDiagram(source: string): { source: string; added: number } {
  const text = source.replace(/\r\n?/g, '\n');
  const start = text.match(/^\s*@start([a-z]+)/im);
  if (!start) return { source: `@startuml\n${text}\n@enduml`, added: 1 };
  return { source: /^\s*@end[a-z]+/im.test(text) ? text : `${text}\n@end${start[1]!.toLowerCase()}`, added: 0 };
}

/** Whether the text says how it looks: its colours are then left alone. */
export const hasOwnLook = (source: string): boolean => /^\s*!theme\b|<style>|^\s*skinparam\b[^\n]*(color|\{|monochrome)|^\s*!include\b/im.test(source);

export interface DiagramError {
  /** Line of the source, from 1; null when the engine does not say. */
  line: number | null;
  message: string;
}

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&');

/** The engine draws its errors: this reads them back. Null when the diagram is fine. */
export function diagramError(svg: string, added = 0): DiagramError | null {
  // Only its error page writes in this green.
  if (!svg.includes('#33FF02') || !/\[From [^\]<]*\(line (\d+)/.test(svg)) return null;
  const line = Number(svg.match(/\[From [^\]<]*\(line (\d+)/)![1]) - added;
  const said = [...svg.matchAll(/<text\b[^>]*fill="#FF0000"[^>]*>([^<]*)<\/text>/g)].map((m) => unescape(m[1]!).trim());
  const raw = said.filter(Boolean).join(' ').replace(/\s*\(Assumed diagram type: [^)]*\)/, '');
  const include = raw.match(/cannot include (.+)/i);
  const message = /^Syntax Error\??$/i.test(raw) || !raw ? 'cette ligne n’est pas comprise.' : /^Empty description/i.test(raw) ? 'il n’y a rien à dessiner.' : include ? `« ${include[1]} » ne peut pas être inclus.` : raw;
  return { line: line > 0 ? line : null, message };
}

/** Size of a drawing, in pixels. */
export function diagramSize(svg: string): { width: number; height: number } {
  const box = svg.match(/<svg\b[^>]*\bviewBox="0 0 ([\d.]+) ([\d.]+)"/);
  return { width: Number(box?.[1]) || 300, height: Number(box?.[2]) || 150 };
}

/** Swaps the engine's stock colours for others ("#181818" → …), and drops its background. */
export function tintDiagram(svg: string, colors: Readonly<Record<string, string>>): string {
  const { width, height } = diagramSize(svg);
  return svg
    .replace(/(<svg\b[^>]*?) style="background[^"]*"/, '$1')
    .replace(new RegExp(`<rect x="0" y="0" width="${width}" height="${height}" fill="#[0-9A-F]{6}" stroke="none"/>`, 'i'), '')
    .replace(/\b(fill|stroke)="(#[0-9A-Fa-f]{6})"/g, (all, attribute: string, color: string) => {
      const next = colors[color.toUpperCase()];
      return next ? `${attribute}="${next}"` : all;
    });
}

export interface DiagramStarter {
  key: string;
  label: string;
  source: string;
}

/** What to start from: a small example of each, in words one replaces. */
export const DIAGRAM_STARTERS: readonly DiagramStarter[] = [
  {
    key: 'state',
    label: 'États',
    source: `@startuml
[*] --> Menu
Menu --> Jeu : Jouer
Jeu --> Pause : Échap
Pause --> Jeu : Reprendre
Pause --> Menu : Quitter
Jeu --> [*] : Fin
@enduml`,
  },
  {
    key: 'class',
    label: 'Classes',
    source: `@startuml
class Joueur {
  +vie : int
  +sauter()
}
class Ennemi {
  +attaquer()
}
class Arme

Joueur "1" --> "*" Ennemi : combat
Joueur o-- Arme
@enduml`,
  },
  {
    key: 'sequence',
    label: 'Séquence',
    source: `@startuml
actor Joueur
participant Interface
participant Serveur

Joueur -> Interface : Clique sur Jouer
Interface -> Serveur : Demande une partie
Serveur --> Interface : Partie prête
Interface --> Joueur : Lance le niveau
@enduml`,
  },
  {
    key: 'activity',
    label: 'Activité',
    source: `@startuml
start
:Entrer dans la salle;
if (Clé trouvée ?) then (oui)
  :Ouvrir la porte;
else (non)
  :Chercher un indice;
endif
stop
@enduml`,
  },
  {
    key: 'usecase',
    label: 'Cas d’usage',
    source: `@startuml
left to right direction
actor Joueur
actor Admin

rectangle Jeu {
  Joueur -- (Jouer)
  Joueur -- (Voir ses scores)
  (Gérer les niveaux) -- Admin
}
@enduml`,
  },
  {
    key: 'component',
    label: 'Composants',
    source: `@startuml
component Client
component Serveur
database Base

Client --> Serveur : HTTPS
Serveur --> Base
@enduml`,
  },
  {
    key: 'mindmap',
    label: 'Carte mentale',
    source: `@startmindmap
* Jeu
** Joueur
*** Déplacement
*** Combat
** Niveaux
*** Forêt
*** Grotte
@endmindmap`,
  },
  {
    key: 'gantt',
    label: 'Planning',
    source: `@startgantt
[Prototype] requires 10 days
[Niveaux] requires 20 days
[Niveaux] starts at [Prototype]'s end
[Tests] requires 5 days
[Tests] starts at [Niveaux]'s end
@endgantt`,
  },
];
