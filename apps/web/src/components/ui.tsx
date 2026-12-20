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
import type { ReactNode } from 'react';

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
  neutral: 'bg-surface-3 text-ink-muted',
  accent: 'bg-amber-soft text-amber-strong',
  info: 'bg-info/15 text-info',
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-danger/15 text-danger',
};

const DOTS: Record<OptionTone, string> = {
  neutral: 'bg-ink-faint',
  accent: 'bg-amber',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

export function Badge({ tone = 'neutral', children }: { tone?: OptionTone; children: ReactNode }) {
  return (
    <span className={`inline-flex h-5 items-center gap-1.5 rounded px-1.5 text-[12px] leading-none whitespace-nowrap ${TONES[tone]}`}>
      <span className={`size-1.5 rounded-full ${DOTS[tone]}`} />
      {children}
    </span>
  );
}

/**
 * Pointy-top hexagon: the alvéole. Used for spaces and main navigation only,
 * never around ordinary buttons.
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
  const stroke = active || accent ? 'var(--color-amber)' : 'var(--color-line-strong)';
  const fill = accent ? 'var(--color-amber)' : active ? 'var(--color-amber-soft)' : 'var(--color-surface-2)';
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 32 32" className="absolute inset-0 size-full" aria-hidden>
        <polygon
          points="16,1.5 28.6,8.75 28.6,23.25 16,30.5 3.4,23.25 3.4,8.75"
          fill={fill}
          stroke={stroke}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      </svg>
      <span
        className={`relative text-[11px] font-semibold ${accent ? 'text-bg' : active ? 'text-amber-strong' : 'text-ink-muted'}`}
      >
        {children}
      </span>
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-line-strong bg-surface-2 px-1 font-mono text-[10.5px] leading-4 text-ink-muted">
      {children}
    </kbd>
  );
}
