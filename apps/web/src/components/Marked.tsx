import { parseGitHubObjectId, splitList, tagsOf, type AlvObject } from '@alvea/model';
import { colorsOf } from './GitHubLists';
import { TagChip } from './Tags';

/** The tags of an object and, from GitHub, its labels in their colours: the same on a card, a row or the canvas (decision 0053). */
export function Marked({ object, max = 3 }: { object: AlvObject; max?: number }) {
  const labels = splitList(object.properties.labels);
  const colors = labels.length > 0 ? colorsOf(parseGitHubObjectId(object.id)?.repo ?? null) : null;
  const all = [
    ...labels.map((label) => ({ key: `l ${label}`, text: label, color: colors!.get(label) ?? 'var(--color-ink-faint)' })),
    ...tagsOf(object).map((tag) => ({ key: `t ${tag}`, text: tag, color: undefined })),
  ];
  if (all.length === 0) return null;
  // One more takes no more room than « +1 ».
  const shown = all.length > max + 1 ? all.slice(0, max) : all;
  return (
    <>
      {shown.map(({ key, text, color }) => (
        <TagChip key={key} color={color}>
          {text}
        </TagChip>
      ))}
      {shown.length < all.length && <span className="text-[12px] text-ink-faint">+{all.length - shown.length}</span>}
    </>
  );
}

/** Whether there is anything to say so. */
export const isMarked = (object: AlvObject) => tagsOf(object).length > 0 || splitList(object.properties.labels).length > 0;
