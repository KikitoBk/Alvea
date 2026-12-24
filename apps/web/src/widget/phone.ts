import type { Id, PropertyValues } from '@alvea/model';
import { relayAs } from '../data/relay';

/**
 * The phone around this page: the Android widget's app (decision 0042,
 * apps/android). It holds the account and the data, and writes; the page shows
 * and asks. Its side of these exchanges is Sheet.kt.
 */
export interface PhoneItem {
  id: Id;
  type: string;
  title: string;
  properties: PropertyValues;
}

/** What a widget shows: "list:…", "space:…" or everything; one kind or all; one state or all. */
export interface Choice {
  from: string | null;
  kind: string | null;
  status: string | null;
  theme: 'ambre' | 'miel';
}

export type Screen = 'home' | 'item' | 'add' | 'choose';

export interface Opening {
  screen: Screen;
  account: 'none' | 'expired' | 'in';
  email: string | null;
  item: PhoneItem | null;
  /** The widget one comes from; null when the app was opened by its icon. */
  choice: Choice | null;
  /** The alvéoles that are in another, those with media in them first. */
  lists: Array<{ id: Id; name: string; space: Id }>;
  spaces: Array<{ id: Id; name: string }>;
  /** Changes not sent yet, and what the server refused. */
  waiting: number;
  refused: string | null;
  /** Whether this Home screen takes a widget from an app. */
  canPlace: boolean;
  url: string;
  key: string;
}

interface Asks {
  open: [Record<string, never>, Opening];
  signIn: [{ email: string; password: string }, Opening];
  signOut: [Record<string, never>, Opening];
  gitHub: [Record<string, never>, null];
  item: [{ id: Id }, PhoneItem | null];
  state: [{ id: Id; status: string }, PhoneItem | null];
  progress: [{ id: Id; at: number }, PhoneItem | null];
  add: [{ space: Id; type: string; title: string; properties: PropertyValues; lists: Id[] }, { id: Id; existed: boolean }];
  choose: [{ choice: Choice }, null];
  token: [Record<string, never>, string | null];
  place: [Record<string, never>, null];
  /** Opens the site in the browser. */
  site: [Record<string, never>, null];
  close: [Record<string, never>, null];
}

interface Channel {
  postMessage(message: string): void;
  onmessage: ((e: { data: string }) => void) | null;
}

type Answer = { n: number; ok?: unknown; error?: string } | { event: 'back' };

const channel = (window as unknown as { alveaPhone?: Channel }).alveaPhone;
const waiting = new Map<number, { done(value: unknown): void; failed(e: Error): void }>();
let asked = 0;
let back: (() => void) | null = null;

if (channel)
  channel.onmessage = (e) => {
    const answer = JSON.parse(e.data) as Answer;
    if ('event' in answer) return back?.();
    const one = waiting.get(answer.n);
    waiting.delete(answer.n);
    if (answer.error !== undefined) one?.failed(new Error(answer.error));
    else one?.done(answer.ok ?? null);
  };

/** Null when this page is not in the app: it is of no use elsewhere. */
export const inPhone = channel !== undefined;

export function ask<K extends keyof Asks>(what: K, args: Asks[K][0]): Promise<Asks[K][1]> {
  return new Promise((done, failed) => {
    const n = ++asked;
    waiting.set(n, { done: done as (value: unknown) => void, failed });
    channel!.postMessage(JSON.stringify({ ...args, n, do: what }));
  });
}

/** Called when one comes back to the app: signed in meanwhile, with GitHub, or changed something on the widget. */
export const whenBack = (then: () => void) => void (back = then);

/** The catalogues that go through the relay are asked in the name of the phone's account. */
export const relayFrom = (o: Opening) => relayAs({ url: o.url, key: o.key, signedIn: () => o.account === 'in', token: () => ask('token', {}).catch(() => null) });
