import { SHEET_TEMPLATES, newId, pictureSheet, sheetFrom, type Sheet, type SheetTemplate } from '@alvea/model';
import { ScanLine } from 'lucide-react';
import { Suspense, lazy, useMemo } from 'react';
import { Dialog } from '../components/Dialog';
import { sendFiles } from '../data/files';
import { useDb, type TypeIndex } from '../data/hooks';
import { createSheet } from '../data/repo';
import { addPicture } from '../data/sheets';
import { useUi, type SheetRequest } from '../state/ui';
import { Paper } from './Paper';

const Scanner = lazy(() => import('../scan/Scanner'));

/** Pages just made: they open to be written, the others to be read. */
export const justMade = new Set<string>();

function useMake({ scan: _, ...request }: SheetRequest, types: TypeIndex) {
  const db = useDb();
  return async (sheet: Sheet, toWrite: boolean) => {
    const type = types.byKey.get('sheet');
    if (!type) return;
    const id = await createSheet(db, { ...request, type, title: '', sheet });
    if (toWrite) justMade.add(id);
    else void sendFiles(db);
    const ui = useUi.getState();
    ui.setSheetDialog(null);
    ui.showMade('sheet');
    ui.openPage(id);
  };
}

/** What a new page starts from: one tap, and one is on it. Or a paper one, whole: read as it opens, for its name and for the search (decision 0055). */
export default function NewSheet({ request, types }: { request: SheetRequest; types: TypeIndex }) {
  const make = useMake(request, types);
  const close = () => useUi.getState().setSheetDialog(null);
  if (request.scan)
    return (
      <Suspense fallback={null}>
        <Scanner keep="Garder la page" onClose={close} onDone={async (file) => make(pictureSheet(newId().slice(0, 13), { ...(await addPicture(file)), unread: 'title' }), false)} />
      </Suspense>
    );
  return (
    <Dialog title="Nouvelle page" onClose={close}>
      <TemplateGrid request={request} types={types} />
    </Dialog>
  );
}

export function TemplateGrid({ request, types }: { request: SheetRequest; types: TypeIndex }) {
  const make = useMake(request, types);
  return (
    <>
      <button type="button" onClick={() => useUi.getState().setSheetDialog({ ...request, scan: true })} className="glass-lite mb-6 flex w-full items-center gap-3.5 rounded-[16px] p-3.5 text-left transition-colors hover:text-amber">
        <ScanLine size={26} className="shrink-0 text-amber" />
        <span className="min-w-0">
          <span className="block font-semibold">Scanner une page</span>
          <span className="block text-[13px] leading-snug text-ink-muted">Une photo, et la recherche la retrouve par ce qui y est écrit</span>
        </span>
      </button>
      <ul className="grid grid-cols-3 gap-x-4 gap-y-5 max-sm:grid-cols-2">
        {SHEET_TEMPLATES.map((t) => (
          <li key={t.key}>
            <button type="button" onClick={() => void make(sheetFrom(t, () => newId().slice(0, 13)), true)} aria-label={t.name} title={t.hint} className="group block w-full text-left">
              <Example template={t} />
              <span className="mt-2 block font-medium">{t.name}</span>
              <span className="block text-[13px] leading-snug text-ink-muted">{t.hint}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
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
