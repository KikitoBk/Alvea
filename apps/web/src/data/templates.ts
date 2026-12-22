import { followTemplate, followingPage, type AlvObject, type Id } from '@alvea/model';
import { useQuery } from '@powersync/react';
import type { PowerSyncDatabase } from '@powersync/web';
import { useEffect, useMemo } from 'react';
import { useObjectIndex } from './hooks';
import { changeFollowing } from './repo';

/**
 * Templates (decision 0025). Pages that follow one hold their own text: this
 * brings them what changed in it, wherever the change was made, once it is on
 * this device. Doing it on two devices gives the same page.
 */
const FOLLOWERS = `SELECT f.id AS id, f.content AS content, t.content AS template FROM relations r
  JOIN objects f ON f.id = r.from_id JOIN objects t ON t.id = r.to_id
  WHERE r.type_id = 'relation.follows' AND f.deleted_at IS NULL AND t.deleted_at IS NULL`;
type Row = { id: string; content: string | null; template: string | null };

function isBehind({ content, template }: Row): boolean {
  if (!content || !template) return false;
  const page = followingPage(JSON.parse(content));
  return page !== null && followTemplate(page, JSON.parse(template)) !== page;
}

async function bringUpToDate(db: PowerSyncDatabase): Promise<void> {
  // A template can follow another: what reaches it goes on to its own followers.
  for (let round = 0; round < 6; round++) {
    const behind = (await db.getAll<Row>(FOLLOWERS)).filter(isBehind);
    if (behind.length === 0) return;
    for (const { id } of behind) await changeFollowing(db, id, followTemplate);
  }
}

/** Waits for a pause in the writing, so a sentence arrives whole. */
const PAUSE = 1200;

export function useTemplateKeeper(db: PowerSyncDatabase) {
  const { data } = useQuery<Row>(FOLLOWERS);
  useEffect(() => {
    if (data.length === 0) return;
    const timer = setTimeout(() => void bringUpToDate(db).catch((e: unknown) => console.error('templates', e)), PAUSE);
    return () => clearTimeout(timer);
  }, [db, data]);
}

export interface Template {
  object: AlvObject;
  followers: AlvObject[];
}

/** Every template one can see, with the pages that follow it. */
export function useTemplates(): Template[] {
  const index = useObjectIndex();
  const { data } = useQuery<{ from_id: Id; to_id: Id }>("SELECT from_id, to_id FROM relations WHERE type_id = 'relation.follows'");
  return useMemo(() => {
    const followers = new Map<Id, AlvObject[]>();
    for (const { from_id, to_id } of data) {
      const page = index.get(from_id);
      if (page) followers.set(to_id, [...(followers.get(to_id) ?? []), page]);
    }
    return [...index.values()]
      .filter((o) => o.properties.template === true || followers.has(o.id))
      .map((object) => ({ object, followers: (followers.get(object.id) ?? []).sort((a, b) => a.title.localeCompare(b.title, 'fr')) }))
      .sort((a, b) => a.object.title.localeCompare(b.object.title, 'fr'));
  }, [data, index]);
}
