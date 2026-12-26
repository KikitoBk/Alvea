import { SHEET_TEMPLATES, newId, sheetFrom, type SheetTemplate } from '@alvea/model';
import { useMemo } from 'react';
import { Dialog } from '../components/Dialog';
import { useDb, type TypeIndex } from '../data/hooks';
import { createSheet } from '../data/repo';
import { useUi, type SheetRequest } from '../state/ui';
import { Paper } from './Paper';

/** Pages just made: they open to be written, the others to be read. */
export const justMade = new Set<string>();

/** What a new page starts from: one tap, and one is on it. */
export default function NewSheet({ request, types }: { request: SheetRequest; types: TypeIndex }) {
  return (
    <Dialog title="Nouvelle page" onClose={() => useUi.getState().setSheetDialog(null)}>
      <TemplateGrid request={request} types={types} />
    </Dialog>
  );
}

export function TemplateGrid({ request, types }: { request: SheetRequest; types: TypeIndex }) {
  const db = useDb();
  const make = async (template: SheetTemplate) => {
    const type = types.byKey.get('sheet');
    if (!type) return;
    const id = await createSheet(db, { ...request, type, title: '', sheet: sheetFrom(template, () => newId().slice(0, 13)) });
    justMade.add(id);
    const ui = useUi.getState();
    ui.setSheetDialog(null);
    ui.showMade('sheet');
    ui.openPage(id);
  };
  return (
    <ul className="grid grid-cols-3 gap-x-4 gap-y-5 max-sm:grid-cols-2">
      {SHEET_TEMPLATES.map((t) => (
        <li key={t.key}>
          <button type="button" onClick={() => void make(t)} aria-label={t.name} title={t.hint} className="group block w-full text-left">
            <Example template={t} />
            <span className="mt-2 block font-medium">{t.name}</span>
            <span className="block text-[13px] leading-snug text-ink-muted">{t.hint}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Example({ template }: { template: SheetTemplate }) {
  const sheet = useMemo(() => {
    let n = 0;
    return sheetFrom(template, () => `${template.key}${n++}`);
  }, [template]);
  const width = window.matchMedia('(max-width: 639px)').matches ? 148 : 158;
  return (
    <span className="sheet-lying block w-fit transition-transform duration-200 group-hover:-translate-y-0.5 group-active:scale-[0.98]" inert>
      <Paper sheet={sheet} title="" spaceId="" width={width} small />
    </span>
  );
}
