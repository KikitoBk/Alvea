import { fileNameOf, type AlvObject } from '@alvea/model';
import { FileDown, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { saveFile } from '../components/saveFile';
import { useDb } from '../data/hooks';
import { inkOf } from '../data/ink';

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** The pages one sees, as a PDF to print or to give (decision 0051). */
export function ExportPdf({ pages, name }: { pages: readonly AlvObject[]; name: string }) {
  const db = useDb();
  const [done, setDone] = useState<number | null>(null);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const make = async () => {
    setDone(0);
    setSaid(null);
    try {
      const { makePdf } = await import('./pdf');
      const { blob, missing } = await makePdf(pages, { title: name, inkOf: (id) => inkOf(db, id), onPage: setDone });
      saveFile(blob, `${fileNameOf(name, 'Carnet')}.pdf`);
      if (missing > 0) setSaid({ text: `Le PDF est prêt, mais ${plural(missing, 'image manque ou y est floue : elle n’est', 'images manquent ou y sont floues : elles ne sont')} pas sur cet appareil.`, bad: false });
    } catch (e) {
      console.error('No PDF', e);
      setSaid({ text: `Le PDF n’a pas pu être fait : ${e instanceof Error ? e.message : String(e)}.`, bad: true });
    }
    setDone(null);
  };
  const what = plural(pages.length, 'page', 'pages');
  return (
    <div className="relative ml-auto shrink-0">
      <button
        type="button"
        onClick={() => void make()}
        disabled={done !== null || pages.length === 0}
        aria-label={done === null ? `Exporter en PDF, ${what}` : `PDF en cours, page ${done} sur ${pages.length}`}
        title={`Exporter en PDF (${what})`}
        className="glass-lite flex h-10 items-center gap-2 rounded-full px-3.5 font-medium text-ink-muted hover:text-ink"
      >
        {done === null ? <FileDown size={17} /> : <LoaderCircle size={17} className="animate-spin" />}
        <span className="tabular-nums">{done === null ? 'PDF' : `${done} / ${pages.length}`}</span>
      </button>
      {said && (
        <p role="status" className={`glass-strong absolute top-12 right-0 z-20 w-[min(300px,80vw)] rounded-2xl px-4 py-3 text-[13.5px] ${said.bad ? 'text-danger' : ''}`}>
          {said.text}
          <button type="button" onClick={() => setSaid(null)} className="mt-2 block font-semibold underline underline-offset-2">
            Compris
          </button>
        </p>
      )}
    </div>
  );
}
