import { coverOf, hasPicture, LINES, type Moment } from '@alvea/model';
import { memo } from 'react';
import { Cover } from '../../components/Cover';
import { typeColor } from '../../components/ui';
import { useUi } from '../../state/ui';

/** A touch opens it; someone of a tree, in their tree. */
export function openMoment(m: Moment) {
  if (m.said === 'life') useUi.getState().openPage(m.object.id, m.object.spaceId);
  else useUi.getState().select(m.object.id);
}

/** A thing on its line: its name over how long it lasts, or all of it where there is room. */
export const Standing = memo(function Standing({ i, moment: m, bottom, rows, line, as }: { i: number; moment: Moment; /** From the line of time. */ bottom: number; rows: number; line: number; /** What has just left, or is in the hand: seen, and nothing more. */ as?: 'leaving' | 'held' }) {
  const selected = useUi((s) => m.said !== 'life' && s.selectedId === m.object.id);
  const title = m.title ?? (m.object.title || 'Sans titre');
  const cover = rows === LINES.picture && coverOf(m.object) !== null;
  const photo = hasPicture(m.object) && coverOf(m.object) === null;
  return (
    <button
      type="button"
      tabIndex={as ? -1 : undefined}
      aria-hidden={as ? true : undefined}
      data-i={i}
      data-rows={rows}
      data-object={as || m.said === 'life' ? undefined : m.object.id}
      data-testid={as ? `timeline-${as}` : 'timeline-item'}
      data-said={m.said}
      data-large={rows > LINES.band ? '' : undefined}
      data-every={m.every ? '' : undefined}
      data-soft={m.soft ? (m.every ? 'end' : '') : undefined}
      data-fades={m.fades ? '' : undefined}
      data-leaving={as === 'leaving' ? '' : undefined}
      aria-label={`${title}, ${m.when}`}
      title={rows > 0 && !photo ? undefined : `${title}, ${m.when}`}
      onClick={() => openMoment(m)}
      onDoubleClick={() => useUi.getState().openPage(m.object.id)}
      className={`timeline-item ${selected ? 'is-selected' : ''} ${m.done ? 'is-done' : ''} ${photo ? 'is-photo' : cover ? 'has-cover' : ''}`}
      style={{ '--chip': typeColor(m.type), top: as === 'held' ? 0 : undefined, bottom: as === 'held' ? undefined : bottom, height: (rows || 1) * line - 4 } as React.CSSProperties}
    >
      <span aria-hidden className="timeline-lasts" />
      {photo ? (
        <span className="absolute inset-0 rounded-[inherit]">
          <Cover object={m.object} type={m.type} named className="size-full rounded-[inherit]" />
        </span>
      ) : (
        <span className="timeline-name">
          {cover && <Cover object={m.object} type={m.type} named className="h-full shrink-0 rounded-[8px]" />}
          {rows > LINES.band ? (
            <span className="flex min-w-0 flex-col justify-center gap-0.5 text-left">
              <span className={`text-[14px] leading-[1.2] font-semibold ${cover ? 'line-clamp-3 whitespace-normal' : 'truncate'}`}>{title}</span>
              <span className="truncate text-[12.5px] font-normal text-ink-muted">{m.when}</span>
            </span>
          ) : (
            <>
              <span className="truncate">{title}</span>
              {rows === LINES.band && <span className="ml-2.5 text-[12.5px] font-normal text-ink-muted">{m.when}</span>}
            </>
          )}
        </span>
      )}
    </button>
  );
});
