import { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates, type Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { supabase } from './account';
import { fromB64, toB64 } from './bytes';

/**
 * Writing together, at once (decision 0033): the people who have the same page
 * open tell each other what they write and where they are, through Supabase
 * Realtime. Nothing is kept there: the page is saved and synced as ever, and
 * that alone is enough to put everything together, only less quickly. Without
 * network, account, or the rights in `schema.sql`, that is what is left.
 */

/** What comes from the others, for whoever listens to the document. */
export const LIVE = Symbol('live');

/** Letters wait this long for the next ones: ten messages a second at most. */
const PAUSE = 110;
/** What was lost on the way is asked for again. */
const CHECK = 20_000;
/** Supabase takes 256 KB. A longer piece goes by the ordinary way. */
const MOST = 180_000;

interface Message {
  t: 'hello' | 'here' | 'up';
  from: number;
  to?: number;
  /** What the sender has. */
  v?: string;
  u?: string;
  /** Who and where. */
  a?: string;
}

const leaving = new Map<string, Promise<unknown>>();

/** `apply` brings an update to the document. Returns what stops it all. */
export function joinPage(pageId: string, doc: Y.Doc, awareness: Awareness, apply: (update: Uint8Array) => void): () => void {
  let stop = () => {};
  let left = false;
  void open().catch((e: unknown) => console.warn('Not live', e));

  async function open() {
    const api = await supabase();
    if (!(await api.auth.getSession()).data.session) return;
    const topic = `page:${pageId}`;
    await leaving.get(topic);
    if (left) return;
    const channel = api.channel(topic, { config: { private: true, broadcast: { self: false, ack: false } } });
    const me = doc.clientID;
    let on = false;
    let updates: Uint8Array[] = [];
    let moved = new Set<number>();
    let timer = 0;

    const send = (m: Omit<Message, 'from'>) => {
      if (!on) return;
      const text = { ...m, from: me };
      if (JSON.stringify(text).length > MOST) delete text.u;
      void channel.send({ type: 'broadcast', event: 'page', payload: text });
    };
    const others = () => awareness.getStates().size > (awareness.getLocalState() ? 1 : 0);
    const whoAndWhere = (ids: number[]) => toB64(encodeAwarenessUpdate(awareness, ids));
    const flush = () => {
      timer = 0;
      const u = updates.length > 0 ? toB64(Y.mergeUpdates(updates)) : undefined;
      const a = moved.size > 0 ? whoAndWhere([...moved]) : undefined;
      updates = [];
      moved = new Set();
      // Alone, there is nobody to tell: who comes asks for all of it.
      if (others() && (u || a)) send({ t: 'up', u, a });
    };
    const soon = () => (timer ||= window.setTimeout(flush, PAUSE));
    const onUpdate = (u: Uint8Array, origin: unknown) => {
      if (origin === LIVE) return;
      updates.push(u);
      soon();
    };
    const onMove = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === LIVE) return;
      for (const id of [...added, ...updated, ...removed]) if (id === me) moved.add(id);
      if (moved.size > 0) soon();
    };
    const hello = () => send({ t: 'hello', v: toB64(Y.encodeStateVector(doc)), a: awareness.getLocalState() ? whoAndWhere([me]) : undefined });

    channel.on('broadcast', { event: 'page' }, ({ payload }: { payload: Message }) => {
      const m = payload;
      if (m.from === me || (m.to !== undefined && m.to !== me)) return;
      try {
        if (m.a) applyAwarenessUpdate(awareness, fromB64(m.a), LIVE);
        if (m.u) apply(fromB64(m.u));
        if (m.t === 'hello' && m.v) send({ t: 'here', to: m.from, u: toB64(Y.encodeStateAsUpdate(doc, fromB64(m.v))), v: toB64(Y.encodeStateVector(doc)), a: awareness.getLocalState() ? whoAndWhere([me]) : undefined });
        else if (m.t === 'here' && m.v) {
          const theirs = Y.decodeStateVector(fromB64(m.v));
          // Only if something is missing there.
          if ([...Y.decodeStateVector(Y.encodeStateVector(doc))].some(([id, clock]) => (theirs.get(id) ?? 0) < clock)) send({ t: 'up', u: toB64(Y.encodeStateAsUpdate(doc, fromB64(m.v))) });
        }
      } catch (e: unknown) {
        console.warn('A live message could not be read', e);
      }
    });

    doc.on('update', onUpdate);
    awareness.on('update', onMove);
    const check = window.setInterval(() => others() && hello(), CHECK);
    channel.subscribe((status, error) => {
      on = status === 'SUBSCRIBED';
      if (on) return hello();
      // Not allowed (an older schema.sql, or no longer a member): asking again would not help.
      if (status === 'CHANNEL_ERROR' && /unauthor|permission|policy/i.test(String(error?.message ?? ''))) stop();
    });

    let stopped = false;
    stop = () => {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(check);
      doc.off('update', onUpdate);
      awareness.off('update', onMove);
      if (others()) {
        const u = updates.length > 0 ? toB64(Y.mergeUpdates(updates)) : undefined;
        awareness.setLocalState(null);
        send({ t: 'up', u, a: whoAndWhere([me]) });
      }
      removeAwarenessStates(awareness, [...awareness.getStates().keys()].filter((id) => id !== me), LIVE);
      const gone = api.removeChannel(channel).catch(() => undefined);
      leaving.set(topic, gone);
      void gone.then(() => leaving.get(topic) === gone && leaving.delete(topic));
    };
  }

  return () => {
    left = true;
    stop();
  };
}
