import { summarize, type AlvObject, type Count, type Space, type ViewDef } from '@alvea/model';
import { AlertTriangle } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { TypeIcon } from '../components/ui';
import type { TypeIndex } from '../data/hooks';
import { useUi } from '../state/ui';
import { useViewObjects, viewTypes } from './viewModel';

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const formatDay = (day: unknown) => (typeof day === 'string' && day ? dateFormat.format(new Date(`${day.slice(0, 10)}T12:00:00`)) : '');

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * A summary of what the view's query selects: a few counts, where things
 * stand, what is late and what is coming. Same filters as any other view.
 */
export function DashboardView({ view, objects, types, spaces }: { view: ViewDef; objects: AlvObject[]; types: TypeIndex; spaces: Map<string, Space> }) {
  const rows = useViewObjects(view, objects, types);
  const groupKey = view.config.groupBy ?? 'status';
  const groupDef = viewTypes(view, types)
    .flatMap((t) => t.properties)
    .find((d) => d.key === groupKey);
  const s = useMemo(() => summarize(rows, types.byId, groupDef ? groupKey : undefined, localToday()), [rows, types.byId, groupDef, groupKey]);
  const share = s.total ? Math.round((s.done / s.total) * 100) : 0;
  // Over one type, every option keeps its row (a stable shape); over several,
  // only those in use, or the statuses of every type would pile up.
  const singleType = viewTypes(view, types).length === 1;
  const groups = singleType ? s.byGroup : s.byGroup.filter((c) => c.count > 0);

  return (
    <div className="mx-auto h-full max-w-[1180px] overflow-x-hidden overflow-y-auto pb-10" data-testid="dashboard-view">
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Objets dans cette vue" value={s.total} />
        <Tile label={`Terminés, ${share} %`} value={s.done} />
        <Tile
          label="En retard"
          value={s.overdue.length}
          status={
            s.overdue.length > 0 ? (
              <span className="flex items-center gap-1 text-danger">
                <AlertTriangle size={14} aria-hidden /> à traiter
              </span>
            ) : undefined
          }
        />
        <Tile label="À rendre sous 14 jours" value={s.upcoming.length} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {groupDef && groups.length > 0 && (
          <Card title={`Par ${groupDef.label.toLowerCase()}`}>
            <Bars total={s.total} rows={groups.map((c) => ({ key: c.item?.value ?? 'none', label: c.item?.label ?? `Sans ${groupDef.label.toLowerCase()}`, count: c.count }))} />
          </Card>
        )}
        {s.byType.length > 1 && (
          <Card title="Par type">
            <Bars
              total={s.total}
              rows={s.byType.map((c: Count<(typeof types.list)[number]>) => ({
                key: c.item.key,
                label: c.item.pluralName,
                count: c.count,
                icon: (
                  <span style={{ color: `var(--color-type-${c.item.key})` }}>
                    <TypeIcon name={c.item.icon} size={14} />
                  </span>
                ),
              }))}
            />
          </Card>
        )}
        <Card title="En retard">
          <Objects items={s.overdue} types={types} spaces={spaces} empty="Rien en retard." date={(o) => formatDay(o.properties.due)} late />
        </Card>
        <Card title="À rendre sous 14 jours">
          <Objects items={s.upcoming} types={types} spaces={spaces} empty="Aucune échéance proche." date={(o) => formatDay(o.properties.due)} />
        </Card>
        <Card title="Modifiés récemment" wide>
          <Objects items={s.recent} types={types} spaces={spaces} empty="Rien pour l’instant." date={(o) => formatDay(o.updatedAt)} />
        </Card>
      </div>
    </div>
  );
}

function Tile({ label, value, status }: { label: string; value: number; status?: ReactNode }) {
  return (
    <div className="glass-lite rounded-2xl px-5 py-4">
      <p className="font-display text-[40px] leading-none font-bold tabular-nums">{value}</p>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-muted">
        {label} {status}
      </p>
    </div>
  );
}

function Card({ title, wide, children }: { title: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`glass-lite min-w-0 rounded-[22px] p-5 ${wide ? 'lg:col-span-2' : ''}`}>
      <h2 className="font-display mb-3 text-[18px] font-bold">{title}</h2>
      {children}
    </section>
  );
}

/**
 * Horizontal bars, one hue: the length carries the count, the label the
 * identity. Values are written out, so nothing depends on colour or hover.
 */
function Bars({ rows, total }: { rows: Array<{ key: string; label: string; count: number; icon?: ReactNode }>; total: number }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <table className="w-full table-fixed border-separate border-spacing-y-1 text-[13.5px]">
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="group" title={`${r.label} : ${r.count}${total ? ` (${Math.round((r.count / total) * 100)} %)` : ''}`}>
            <th scope="row" className="w-[38%] truncate py-1 pr-3 text-left font-normal text-ink-muted group-hover:text-ink">
              <span className="flex items-center gap-2">
                {r.icon}
                <span className="truncate">{r.label}</span>
              </span>
            </th>
            <td className="py-1">
              <div className="h-2.5 w-full rounded-full bg-ink/[0.06]">
                <div
                  className="h-full rounded-r-[4px] rounded-l-[2px] bg-amber transition-[width] duration-300 group-hover:brightness-110"
                  style={{ width: `${(r.count / max) * 100}%`, minWidth: r.count > 0 ? 4 : 0 }}
                />
              </div>
            </td>
            <td className="w-10 py-1 pl-3 text-right font-medium tabular-nums">{r.count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Objects({
  items,
  types,
  spaces,
  empty,
  date,
  late,
}: {
  items: AlvObject[];
  types: TypeIndex;
  spaces: Map<string, Space>;
  empty: string;
  date: (o: AlvObject) => string;
  late?: boolean;
}) {
  const select = useUi((s) => s.select);
  if (items.length === 0) return <p className="text-ink-faint">{empty}</p>;
  return (
    <ul className="flex flex-col">
      {items.map((o) => {
        const type = types.byId.get(o.typeId);
        return (
          <li key={o.id}>
            <button type="button" onClick={() => select(o.id)} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-ink/[0.06]">
              <span className="shrink-0" style={{ color: `var(--color-type-${type?.key ?? 'file'})` }}>
                <TypeIcon name={type?.icon ?? 'box'} size={15} />
              </span>
              <span className="min-w-0 flex-1 truncate">{o.title || 'Sans titre'}</span>
              <span className="shrink-0 text-[12px] text-ink-faint">{spaces.get(o.spaceId)?.name}</span>
              <span className={`w-16 shrink-0 text-right text-[12.5px] tabular-nums ${late ? 'text-danger' : 'text-ink-muted'}`}>{date(o)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
