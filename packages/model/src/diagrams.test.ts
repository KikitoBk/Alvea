import { describe, expect, it } from 'vitest';
import { DIAGRAM_STARTERS, diagramError, diagramsIn, diagramSize, fileOf, hasOwnLook, isPlantUml, tintDiagram, wrapDiagram } from './index';

describe('PlantUML texts', () => {
  it('finds each diagram and where it starts', () => {
    expect(diagramsIn('A -> B')).toEqual([{ source: 'A -> B', offset: 0 }]);
    expect(diagramsIn('  \n ')).toEqual([]);
    expect(diagramsIn("' note\r\n@startuml\r\nA->B\r\n@enduml\r\n\r\n@startmindmap\r\n* x\r\n@endmindmap")).toEqual([
      { source: '@startuml\nA->B\n@enduml', offset: 1 },
      { source: '@startmindmap\n* x\n@endmindmap', offset: 5 },
    ]);
    // One left open, while typing.
    expect(diagramsIn('@startuml\nA->B\n@startuml\nC->D').map((d) => d.offset)).toEqual([0, 2]);
  });

  it('closes what is left open', () => {
    expect(wrapDiagram('A -> B')).toEqual({ source: '@startuml\nA -> B\n@enduml', added: 1 });
    expect(wrapDiagram('@startmindmap\n* x')).toEqual({ source: '@startmindmap\n* x\n@endmindmap', added: 0 });
  });

  it('leaves alone a diagram that chose its colours', () => {
    expect(hasOwnLook('@startuml\n!theme cerulean\n@enduml')).toBe(true);
    expect(hasOwnLook('skinparam backgroundColor red')).toBe(true);
    expect(hasOwnLook('skinparam linetype ortho')).toBe(false);
    expect(DIAGRAM_STARTERS.some((s) => hasOwnLook(s.source))).toBe(false);
  });

  it('knows the names it goes by', () => {
    expect(['plantuml', 'PUML', 'uml'].every(isPlantUml)).toBe(true);
    expect(isPlantUml('mermaid')).toBe(false);
    expect(fileOf({ title: 'jeu.puml', properties: { hash: 'a'.repeat(64), format: 'PUML' } })).toMatchObject({ kind: 'diagram' });
  });
});

describe('what the engine answers', () => {
  const page = (line: number, said: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 413 117"><g><text fill="#33FF02">PlantUML version</text><text fill="#000000">[From textarea (line ${line}) ]</text><text x="5" fill="#33FF02">class {{{</text><text x="5" fill="#FF0000" font-size="14"> ${said} (Assumed diagram type: sequence)</text></g></svg>`;

  it('reads its errors, on the lines one wrote', () => {
    expect(diagramError(page(2, 'Syntax Error?'))).toEqual({ line: 2, message: 'cette ligne n’est pas comprise.' });
    expect(diagramError(page(2, 'Syntax Error?'), 1)!.line).toBe(1);
    expect(diagramError(page(2, 'cannot include a&amp;b.puml'))!.message).toBe('« a&b.puml » ne peut pas être inclus.');
    expect(diagramError('<svg viewBox="0 0 1 1"><text fill="#000000">[From x (line 2) ]</text></svg>')).toBeNull();
  });

  it('dresses a drawing in other colours, without its background', () => {
    const svg = '<svg version="1.1" style="background-color:#1B1B1B;" viewBox="0 0 101 221" width="101" height="221"><rect x="0" y="0" width="101" height="221" fill="#1B1B1B" stroke="none"/><rect fill="#313139" stroke="#E7E7E7"/><text fill="#ABCDEF">#313139</text></svg>';
    expect(diagramSize(svg)).toEqual({ width: 101, height: 221 });
    expect(tintDiagram(svg, { '#313139': '#111111', '#E7E7E7': '#222222' })).toBe('<svg version="1.1" viewBox="0 0 101 221" width="101" height="221"><rect fill="#111111" stroke="#222222"/><text fill="#ABCDEF">#313139</text></svg>');
  });
});
