import {
  Box,
  Bug,
  Clapperboard,
  Component,
  File,
  FileText,
  Flag,
  FolderKanban,
  GitBranch,
  Image,
  Library,
  PenTool,
  Scale,
  Sparkles,
  SquareCheck,
  type LucideIcon,
} from 'lucide-react';
import type { OptionTone } from '@alvea/model';
import { useId, type ReactNode } from 'react';

const TYPE_ICONS: Record<string, LucideIcon> = {
  box: Box,
  bug: Bug,
  clapperboard: Clapperboard,
  component: Component,
  file: File,
  'file-text': FileText,
  flag: Flag,
  'folder-kanban': FolderKanban,
  'git-branch': GitBranch,
  image: Image,
  library: Library,
  'pen-tool': PenTool,
  scale: Scale,
  sparkles: Sparkles,
  'square-check': SquareCheck,
};

export function TypeIcon({ name, size = 14, className }: { name: string; size?: number; className?: string }) {
  const Icon = TYPE_ICONS[name] ?? Box;
  return <Icon size={size} strokeWidth={1.75} className={className} aria-hidden />;
}

const TONES: Record<OptionTone, string> = {
  neutral: 'bg-white/[0.06] text-ink-muted ring-white/10',
  accent: 'bg-amber/15 text-amber-strong ring-amber/30',
  info: 'bg-info/12 text-info ring-info/25',
  success: 'bg-success/12 text-success ring-success/25',
  warning: 'bg-warning/12 text-warning ring-warning/25',
  danger: 'bg-danger/12 text-danger ring-danger/25',
};

const DOTS: Record<OptionTone, string> = {
  neutral: 'bg-ink-faint',
  accent: 'bg-amber shadow-[0_0_6px_var(--color-amber)]',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

/** A tinted glass chip for select values. */
export function Badge({ tone = 'neutral', children }: { tone?: OptionTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex h-[22px] items-center gap-1.5 rounded-full px-2 text-[12px] leading-none font-medium whitespace-nowrap ring-1 ring-inset ${TONES[tone]}`}
    >
      <span className={`size-1.5 rounded-full ${DOTS[tone]}`} />
      {children}
    </span>
  );
}

/**
 * Pointy-top hexagon: the alvéole, cast in amber resin. Used for spaces and
 * main navigation only, never around ordinary buttons.
 */
export function Hexagon({
  size = 28,
  active = false,
  accent = false,
  children,
}: {
  size?: number;
  active?: boolean;
  accent?: boolean;
  children?: ReactNode;
}) {
  // useId output contains characters that SVG url(#…) references don't accept.
  const id = `hex${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const lit = active || accent;
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size, filter: lit ? 'drop-shadow(0 0 8px rgb(255 170 55 / 0.45))' : undefined }}
    >
      <svg viewBox="0 0 32 32" className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0.4" y2="1">
            {accent ? (
              <>
                <stop offset="0" stopColor="#ffd590" />
                <stop offset="0.55" stopColor="#f59e2b" />
                <stop offset="1" stopColor="#b85a1c" />
              </>
            ) : active ? (
              <>
                <stop offset="0" stopColor="rgb(255 200 120 / 0.42)" />
                <stop offset="1" stopColor="rgb(200 100 42 / 0.22)" />
              </>
            ) : (
              <>
                <stop offset="0" stopColor="rgb(255 226 186 / 0.14)" />
                <stop offset="1" stopColor="rgb(255 226 186 / 0.03)" />
              </>
            )}
          </linearGradient>
          <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={lit ? '#ffe2b0' : 'rgb(255 236 210 / 0.45)'} />
            <stop offset="1" stopColor={lit ? '#f59e2b' : 'rgb(255 222 178 / 0.08)'} />
          </linearGradient>
        </defs>
        <polygon
          points="16,1.5 28.6,8.75 28.6,23.25 16,30.5 3.4,23.25 3.4,8.75"
          fill={`url(#${id}-fill)`}
          stroke={`url(#${id}-edge)`}
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
      </svg>
      <span
        className={`relative text-[11px] font-semibold ${accent ? 'text-[#2b1605]' : active ? 'text-wax' : 'text-ink-muted'}`}
      >
        {children}
      </span>
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md bg-white/[0.07] px-1.5 text-[11px] leading-[18px] font-medium text-ink-muted ring-1 ring-white/10 ring-inset">
      {children}
    </kbd>
  );
}

/** Small section heading inside panels: sentence case, quiet. */
export function SectionTitle({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <h3 className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-muted">
      <span className="text-amber/80">{icon}</span>
      {children}
    </h3>
  );
}
