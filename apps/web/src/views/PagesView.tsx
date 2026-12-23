import { runQuery, type AlvObject, type ViewDef } from '@alvea/model';
import { useCallback, useMemo } from 'react';
import { PageTree } from '../components/PageTree';
import { useHere } from '../data/places';
import { useMembersOf, type TypeIndex } from '../data/hooks';

/** The pages of an alvéole, one in the other. The filters of the view say which; what holds them is shown too. */
export function PagesView({ view, objects, types }: { view: ViewDef; objects: AlvObject[]; types: TypeIndex }) {
  const members = useMembersOf(view.query.within ?? null);
  const chosen = useMemo(() => {
    const { typeKeys, filters, within } = view.query;
    if (!typeKeys?.length && !filters?.length && !within) return null;
    return new Set(runQuery(objects, view.query, types.byId, members).map((o) => o.id));
  }, [view.query, objects, types.byId, members]);
  // Those of where one is: an alvéole, one of its projects, or what is shared.
  const here = useMemo(() => new Set(objects.map((o) => o.id)), [objects]);
  const wanted = useCallback((o: AlvObject) => here.has(o.id) && (chosen === null || chosen.has(o.id)), [here, chosen]);
  const { inside } = useHere();
  return (
    <div className="mx-auto h-full max-w-[820px] overflow-y-auto pb-10" data-testid="pages-view">
      <PageTree spaceId={view.spaceId} root={inside?.id ?? null} types={types} wanted={wanted} />
    </div>
  );
}
