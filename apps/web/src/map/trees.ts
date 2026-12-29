import { treePlaces, type TreePlace } from '@alvea/model/atlas';
import { useQuery } from '@powersync/react';
import { useMemo } from 'react';

/** Where things happened in the family trees (decision 0060). Read only: a tree is Hestia's. */
export function useTreePlaces(): TreePlace[] {
  const { data } = useQuery<{ id: string; view_id: string; layout: string | null }>("SELECT id, view_id, layout FROM view_items WHERE view_id = object_id AND id NOT LIKE '%.ink.%' AND layout LIKE '%\"place\"%'");
  return useMemo(() => treePlaces(data.map((r) => ({ tree: r.view_id, id: r.id.slice(r.view_id.length + 1), text: r.layout }))), [data]);
}
