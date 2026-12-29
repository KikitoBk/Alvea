import { Book, Bookmark, Box, Bug, CalendarDays, Camera, Car, Castle, CircleDot, Clapperboard, Clock, Code, Coins, Component, Cpu, Crown, Database, Dices, DoorOpen, Dumbbell, File, FileText, Flag, Flame, FlaskConical, Gamepad2, Gem, Ghost, GitBranch, GitCommitHorizontal, GitPullRequest, Globe, Hammer, Heart, Hexagon as HexIcon, House, Image, KeyRound, Layers, Leaf, Lightbulb, Link, Mail, Map as MapIcon, MapPin, MessageCircle, Mic, Moon, Mountain, Music, NotebookText, Orbit, Package, PawPrint, PenLine, PenTool, Plane, Play, Puzzle, Rocket, Satellite, Scale, Shield, ShoppingCart, Skull, Sparkles, SquareCheck, Star, StickyNote, Swords, Tag, Target, Trees, Trophy, User, UserRound, Users, UsersRound, Utensils, Wallet, WandSparkles, TreeDeciduous, Workflow, Wrench, Zap, type LucideIcon } from 'lucide-react';
import type { OptionTone } from '@alvea/model';
import type { Step } from '../data/places';
import { useId, type ReactNode } from 'react';

/** Icons to choose from for a type of one's own. */
const OWN_ICONS: Record<string, LucideIcon> = {
  user: User,
  users: Users,
  ghost: Ghost,
  skull: Skull,
  crown: Crown,
  swords: Swords,
  shield: Shield,
  wand: WandSparkles,
  heart: Heart,
  star: Star,
  trophy: Trophy,
  gem: Gem,
  coins: Coins,
  key: KeyRound,
  puzzle: Puzzle,
  dices: Dices,
  gamepad: Gamepad2,
  target: Target,
  map: MapIcon,
  'map-pin': MapPin,
  mountain: Mountain,
  trees: Trees,
  castle: Castle,
  house: House,
  door: DoorOpen,
  globe: Globe,
  rocket: Rocket,
  orbit: Orbit,
  satellite: Satellite,
  moon: Moon,
  flame: Flame,
  zap: Zap,
  music: Music,
  mic: Mic,
  camera: Camera,
  book: Book,
  bookmark: Bookmark,
  lightbulb: Lightbulb,
  calendar: CalendarDays,
  clock: Clock,
  cart: ShoppingCart,
  wallet: Wallet,
  utensils: Utensils,
  car: Car,
  plane: Plane,
  dumbbell: Dumbbell,
  paw: PawPrint,
  leaf: Leaf,
  wrench: Wrench,
  hammer: Hammer,
  cpu: Cpu,
  code: Code,
  database: Database,
  flask: FlaskConical,
  message: MessageCircle,
  mail: Mail,
  tag: Tag,
  package: Package,
  layers: Layers,
  box: Box,
};
export const ICON_CHOICES = Object.keys(OWN_ICONS);

const TYPE_ICONS: Record<string, LucideIcon> = {
  ...OWN_ICONS,
  box: Box,
  bug: Bug,
  clapperboard: Clapperboard,
  component: Component,
  file: File,
  'file-text': FileText,
  flag: Flag,
  'git-branch': GitBranch,
  'git-commit': GitCommitHorizontal,
  'git-pull-request': GitPullRequest,
  'circle-dot': CircleDot,
  hexagon: HexIcon,
  image: Image,
  link: Link,
  'pen-tool': PenTool,
  play: Play,
  scale: Scale,
  sparkles: Sparkles,
  'square-check': SquareCheck,
  'sticky-note': StickyNote,
  'pen-line': PenLine,
  user: UserRound,
  workflow: Workflow,
  tree: TreeDeciduous,
  notebook: NotebookText,
};

/** The colour of a type: the one chosen for it, or the theme's for a built-in one. */
export const typeColor = (type: { key: string; color?: string } | undefined): string => (type?.color ? `var(--type-${type.color})` : `var(--color-type-${type?.key ?? 'file'})`);

export function TypeIcon({ name, size = 14, className }: { name: string; size?: number; className?: string }) {
  const Icon = TYPE_ICONS[name] ?? Box;
  return <Icon size={size} strokeWidth={1.75} className={className} aria-hidden />;
}

const TONES: Record<OptionTone, string> = {
  neutral: 'bg-ink/[0.07] text-ink-muted ring-ink/12',
  accent: 'tone-accent',
  info: 'bg-info/12 text-info ring-info/25',
  success: 'bg-success/12 text-success ring-success/25',
  warning: 'bg-warning/12 text-warning ring-warning/25',
  danger: 'bg-danger/12 text-danger ring-danger/25',
};

const DOTS: Record<OptionTone, string> = {
  neutral: 'bg-ink-faint',
  accent: 'dot-accent',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

/** The colours a choice can take, in words: the themes give them their shade. */
export const TONE_LABELS: Record<OptionTone, string> = { accent: 'Ambre', info: 'Bleu', success: 'Vert', warning: 'Orange', danger: 'Rouge', neutral: 'Neutre' };
export const ToneDot = ({ tone = 'neutral' }: { tone?: OptionTone }) => <span className={`size-3 rounded-full ${DOTS[tone]}`} aria-hidden />;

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
      style={{ width: size, height: size, filter: lit ? 'var(--hex-lit-filter)' : undefined }}
    >
      <svg viewBox="0 0 32 32" className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0.4" y2="1">
            {accent ? (
              <>
                <stop offset="0" style={{ stopColor: 'var(--hex-accent-0)' }} />
                <stop offset="0.55" style={{ stopColor: 'var(--hex-accent-1)' }} />
                <stop offset="1" style={{ stopColor: 'var(--hex-accent-2)' }} />
              </>
            ) : active ? (
              <>
                <stop offset="0" style={{ stopColor: 'var(--hex-active-0)' }} />
                <stop offset="1" style={{ stopColor: 'var(--hex-active-1)' }} />
              </>
            ) : (
              <>
                <stop offset="0" style={{ stopColor: 'var(--hex-idle-0)' }} />
                <stop offset="1" style={{ stopColor: 'var(--hex-idle-1)' }} />
              </>
            )}
          </linearGradient>
          <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: lit ? 'var(--hex-lit-edge-0)' : 'var(--hex-edge-0)' }} />
            <stop offset="1" style={{ stopColor: lit ? 'var(--hex-lit-edge-1)' : 'var(--hex-edge-1)' }} />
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
        className={`relative text-[11px] font-semibold ${accent ? 'text-on-amber' : active ? 'text-(--hex-active-text)' : 'text-ink-muted'}`}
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
      <span className="text-amber/80">{icon}</span>
      {children}
    </h3>
  );
}

/** What an alvéole goes by, in its cell: its letter, or a drawing. */
export function Glyph({ of, size }: { of: Step['glyph']; size: number }) {
  if ('letter' in of) return <span className="font-display leading-none font-bold" style={{ fontSize: size }}>{of.letter}</span>;
  if ('icon' in of) return <TypeIcon name={of.icon} size={size} />;
  const Icon = of.door === 'personal' ? UserRound : UsersRound;
  return <Icon size={size} />;
}
