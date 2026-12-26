import type { AlvObject, ObjectType } from '@alvea/model';
import { isPlace } from '@alvea/model';
import { useUi } from '../state/ui';

/** On their own page: writing goes straight there, anything else opens beside. */
const ON_PAGE = new Set(['document', 'decision', 'diagram', 'family_tree', 'sheet', 'design']);
export const opensOnPage = (o: AlvObject, type: ObjectType | undefined): boolean => ON_PAGE.has(type?.key ?? '') || o.content != null;

/** Where one looks at it, or works on it, without leaving where one is for what is seen beside. */
export function openObject(o: AlvObject, type: ObjectType | undefined) {
  const { enter, openPage, select } = useUi.getState();
  if (isPlace(o)) enter(o);
  else if (opensOnPage(o, type)) openPage(o.id, o.spaceId);
  else select(o.id);
}
