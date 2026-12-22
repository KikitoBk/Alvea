import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * A drop-down list under its button. Drawn on the page itself, above the
 * panels, and kept inside the window. Arrows move, Escape gives the keyboard
 * back to the button.
 */
export function Menu({
  label,
  align = 'left',
  buttonClass,
  buttonTitle,
  button,
  width,
  children,
}: {
  label: string;
  align?: 'left' | 'right';
  buttonClass: string;
  buttonTitle?: string;
  button: (open: boolean) => ReactNode;
  width: number;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; width: number } | null>(null);
  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open) return setPlace(null);
    const put = () => {
      const r = trigger.current!.getBoundingClientRect();
      const w = Math.min(width, window.innerWidth - 24);
      const left = align === 'right' ? r.right - w : r.left;
      setPlace({ left: Math.max(12, Math.min(left, window.innerWidth - w - 12)), top: r.bottom + 12, width: w });
    };
    put();
    window.addEventListener('resize', put);
    return () => window.removeEventListener('resize', put);
  }, [open, align, width]);

  const items = () => [...(panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
  const placed = place !== null;
  useEffect(() => {
    if (!placed) return;
    items()[0]?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !trigger.current?.contains(t)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [placed]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
      return;
    }
    if (e.key === 'Tab') return setOpen(false);
    if ((e.target as HTMLElement).tagName === 'SELECT') return;
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = items();
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };

  return (
    <>
      <button ref={trigger} type="button" aria-label={label} title={buttonTitle ?? label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={buttonClass}>
        {button(open)}
      </button>
      {open &&
        place &&
        createPortal(
          <div
            ref={panel}
            role="menu"
            aria-label={label}
            onKeyDown={onKeyDown}
            className="glass-strong animate-pop fixed z-40 overflow-y-auto overscroll-contain rounded-[22px] p-2.5"
            style={{ left: place.left, top: place.top, width: place.width, maxHeight: `calc(100dvh - ${place.top + 16}px)` }}
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  );
}

export function MenuGroup({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={title} className={`break-inside-avoid pb-2 ${className}`}>
      <p className="px-2.5 pt-1.5 pb-1 text-[12.5px] font-semibold text-ink-faint">{title}</p>
      {children}
    </div>
  );
}

export function MenuItem({ icon, color, hint, checked, onClick, children }: { icon: ReactNode; color?: string; hint?: string; checked?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-[7px] text-left transition-colors outline-none hover:bg-ink/[0.07] focus-visible:bg-ink/[0.1]"
    >
      <span className="grid w-[18px] shrink-0 place-items-center text-ink-muted" style={color ? { color } : undefined}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">{children}</span>
      {hint && <span className="shrink-0 text-[12.5px] text-ink-faint">{hint}</span>}
    </button>
  );
}
