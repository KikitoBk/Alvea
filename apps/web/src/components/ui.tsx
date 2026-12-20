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
  neutral: 'bg-ink/[0.07] text-ink-muted ring-ink/12',
  accent: 'bg-ink text-wax ring-ink',
  info: 'bg-info/12 text-info ring-info/25',
  success: 'bg-success/12 text-success ring-success/25',
  warning: 'bg-warning/12 text-warning ring-warning/25',
  danger: 'bg-danger/12 text-danger ring-danger/25',
};

const DOTS: Record<OptionTone, string> = {
  neutral: 'bg-ink-faint',
  accent: 'bg-wax',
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
      style={{ width: size, height: size, filter: lit ? 'drop-shadow(0 4px 6px rgb(90 30 0 / 0.35))' : undefined }}
    >
      <svg viewBox="0 0 32 32" className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0.4" y2="1">
            {accent ? (
              <>
                <stop offset="0" stopColor="#3a1d07" />
                <stop offset="1" stopColor="#140a03" />
              </>
            ) : active ? (
              <>
                <stop offset="0" stopColor="#2e1706" />
                <stop offset="1" stopColor="#140a03" />
              </>
            ) : (
              <>
                <stop offset="0" stopColor="rgb(255 255 255 / 0.7)" />
                <stop offset="1" stopColor="rgb(255 240 210 / 0.35)" />
              </>
            )}
          </linearGradient>
          <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={lit ? 'rgb(255 210 120 / 0.6)' : '#ffffff'} />
            <stop offset="1" stopColor={lit ? 'rgb(255 210 120 / 0.1)' : 'rgb(150 60 0 / 0.25)'} />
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
        className={`relative text-[11px] font-semibold ${accent ? 'text-wax' : active ? 'text-wax' : 'text-ink-muted'}`}
      >
        {children}
      </span>
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md bg-ink/[0.07] px-1.5 text-[11px] leading-[18px] font-medium text-ink-muted ring-1 ring-ink/12 ring-inset">
      {children}
    </kbd>
  );
}

/** Small section heading inside panels: sentence case, quiet. */
export function SectionTitle({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <h3 className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-muted">
      <span className="text-ink">{icon}</span>
      {children}
    </h3>
  );
}
