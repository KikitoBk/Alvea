import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** A list of actions, on the page itself, above the panels. Arrows move, Escape gives the keyboard back. */
function MenuPanel({ label, place, trigger, onClose, children }: { label: string; place: React.CSSProperties; trigger?: React.RefObject<HTMLElement | null>; onClose(): void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const items = () => [...(panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    items()[0]?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !trigger?.current?.contains(t)) close.current();
    };
    // Under a finger, or after a click elsewhere, the keyboard may not be in it.
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || panel.current?.contains(e.target as Node)) return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onEscape, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onEscape, true);
    };
  }, [trigger]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      trigger?.current?.focus();
      return;
    }
    if (e.key === 'Tab') return onClose();
    if ((e.target as HTMLElement).tagName === 'SELECT') return;
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = items();
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };
  return createPortal(
    <div ref={panel} role="menu" aria-label={label} onKeyDown={onKeyDown} className="glass-strong animate-pop fixed z-40 overflow-y-auto overscroll-contain rounded-[22px] p-2.5" style={place}>
      {children}
    </div>,
    document.body,
  );
}

/** The same, where one asked for it: under the pointer, or under the finger that waited. */
export function MenuAt({ label, x, y, width, onClose, children }: { label: string; x: number; y: number; width: number; onClose(): void; children: ReactNode }) {
  const w = Math.min(width, window.innerWidth - 24);
  const left = Math.max(12, Math.min(x, window.innerWidth - w - 12));
  // Above the point when there is little room under it.
  const up = y > window.innerHeight * 0.62;
  return (
    <MenuPanel label={label} place={{ left, width: w, ...(up ? { bottom: window.innerHeight - y, maxHeight: y - 16 } : { top: y, maxHeight: window.innerHeight - y - 16 }) }} onClose={onClose}>
      {children}
    </MenuPanel>
  );
}

/** A drop-down list under its button, kept inside the window; beside it for one of the comb at the side. */
export function Menu({
  label,
  align = 'left',
  side = 'below',
  buttonClass,
  buttonTitle,
  button,
  width,
  onOpen,
  children,
}: {
  label: string;
  align?: 'left' | 'right';
  side?: 'below' | 'beside' | 'above';
  buttonClass: string;
  buttonTitle?: string;
  button: (open: boolean) => ReactNode;
  width: number;
  onOpen?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<React.CSSProperties | null>(null);
  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open) return setPlace(null);
    const put = () => {
      const r = trigger.current!.getBoundingClientRect();
      const w = Math.min(width, window.innerWidth - 24);
      const left = side === 'beside' ? r.right + 14 : align === 'right' ? r.right - w : r.left;
      const bottom = side === 'beside' ? Math.max(16, window.innerHeight - r.bottom) : window.innerHeight - r.top + 12;
      setPlace({ left: Math.max(12, Math.min(left, window.innerWidth - w - 12)), width: w, ...(side === 'below' ? { top: r.bottom + 12, maxHeight: `calc(100dvh - ${r.bottom + 28}px)` } : { bottom, maxHeight: window.innerHeight - bottom - 16 }) });
    };
    put();
    window.addEventListener('resize', put);
    return () => window.removeEventListener('resize', put);
  }, [open, align, side, width]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={buttonTitle ?? label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen((o) => !o);
        }}
        className={buttonClass}
      >
        {button(open)}
      </button>
      {open && place && (
        <MenuPanel label={label} place={place} trigger={trigger} onClose={close}>
          {children(close)}
        </MenuPanel>
      )}
    </>
  );
}

/**
 * A small panel under its button, for what is more than a list: a date, the
 * notifications. Above it when there is no room below.
 */
export function Popover({
  label,
  buttonLabel,
  buttonTitle,
  buttonClass,
  button,
  width,
  align = 'left',
  startOpen = false,
  onOpen,
  children,
}: {
  label: string;
  buttonLabel?: string;
  buttonTitle?: string;
  buttonClass: string;
  button: ReactNode;
  width: number;
  align?: 'left' | 'right';
  /** Just made: there is something to choose at once. */
  startOpen?: boolean;
  onOpen?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<React.CSSProperties | null>(null);
  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open) return setPlace(null);
    const put = () => {
      const r = trigger.current!.getBoundingClientRect();
      const w = Math.min(width, window.innerWidth - 24);
      const left = Math.max(12, Math.min(align === 'right' ? r.right - w : r.left, window.innerWidth - w - 12));
      const below = window.innerHeight - r.bottom;
      setPlace(below > 400 || below > r.top ? { left, width: w, top: r.bottom + 8, maxHeight: below - 20 } : { left, width: w, bottom: window.innerHeight - r.top + 8, maxHeight: r.top - 20 });
    };
    put();
    window.addEventListener('resize', put);
    // What it changes can move its button: chips that go to the next line, a list that scrolls.
    const moved = new ResizeObserver(put);
    if (trigger.current?.parentElement) moved.observe(trigger.current.parentElement);
    return () => {
      window.removeEventListener('resize', put);
      moved.disconnect();
    };
  }, [open, align, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !trigger.current?.contains(t)) setOpen(false);
    };
    // First, and alone: what is behind has its own Escape.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={buttonLabel ?? label}
        title={buttonTitle}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        className={buttonClass}
      >
        {button}
      </button>
      {open &&
        place &&
        createPortal(
          <div ref={panel} role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} className="glass-strong animate-pop fixed z-[60] overflow-y-auto overscroll-contain rounded-[22px]" style={place}>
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
