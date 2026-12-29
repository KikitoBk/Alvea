/** The tags there are, to keep to what has all those one picks. */
export function TagChips({ tags, chosen, onChange }: { tags: readonly { tag: string; count: number }[]; chosen: readonly string[]; onChange(chosen: string[]): void }) {
  if (tags.length === 0) return null;
  return (
    <div role="group" aria-label="Tags" className="flex min-w-0 gap-1.5 overflow-x-auto py-1 [scrollbar-width:none]">
      <Chip on={chosen.length === 0} onClick={() => onChange([])}>
        Tout
      </Chip>
      {tags.map(({ tag, count }) => (
        <Chip key={tag} on={chosen.includes(tag)} count={count} onClick={() => onChange(chosen.includes(tag) ? chosen.filter((t) => t !== tag) : [...chosen, tag])}>
          {tag}
        </Chip>
      ))}
    </div>
  );
}

function Chip({ on, count, onClick, children }: { on: boolean; count?: number; onClick(): void; children: string }) {
  return (
    <button type="button" aria-pressed={on} aria-label={children} onClick={onClick} className={`glass-lite shrink-0 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-colors ${on ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
      {children}
      {count !== undefined && <span className="ml-1.5 tabular-nums opacity-60">{count}</span>}
    </button>
  );
}
