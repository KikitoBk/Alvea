import { runQuery, type AlvObject, type ViewDef } from '@alvea/model';
import { useCallback, useMemo } from 'react';
import { PageTree } from '../components/PageTree';
import { useMembersOf, type TypeIndex } from '../data/hooks';

/** The pages of an alvéole, one in the other. The filters of the view say which; what holds them is shown too. */
export function PagesView({ view, objects, types }: { view: ViewDef; objects: AlvObject[]; types: TypeIndex }) {
  const members = useMembersOf(view.query.within ?? null);
  const chosen = useMemo(() => {
    const { typeKeys, filters, within } = view.query;
    if (!typeKeys?.length && !filters?.length && !within) return null;
    return new Set(runQuery(objects, view.query, types.byId, members).map((o) => o.id));
  }, [view.query, objects, types.byId, members]);
  const wanted = useCallback((o: AlvObject) => chosen === null || chosen.has(o.id), [chosen]);
  return (
    <div className="mx-auto h-full max-w-[820px] overflow-y-auto pb-10" data-testid="pages-view">
      <PageTree spaceId={view.spaceId} types={types} wanted={wanted} />
    </div>
  );
}
