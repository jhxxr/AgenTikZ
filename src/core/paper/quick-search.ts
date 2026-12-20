export type SearchKind = 'file' | 'drawing' | 'action';
export interface SearchEntry {
  kind: SearchKind;
  label: string;
  detail: string;
  keywords?: string;
}

const normal = (value: string) => value.toLowerCase().replace(/\\/g, '/').replace(/[_-]/g, ' ');

/** Rank exact names and prefixes first; multi-word searches may match any part of the path. */
export function searchEntries<T extends SearchEntry>(entries: T[], query: string, scope: SearchKind | 'all') {
  const q = normal(query).trim();
  const tokens = q.split(/\s+/);
  const matches: { entry: T; rank: number }[] = [];
  for (const entry of entries) {
    if (scope !== 'all' && scope !== entry.kind) continue;
    const name = normal(entry.label);
    const text = `${name} ${normal(entry.detail)} ${normal(entry.keywords || '')}`;
    if (!tokens.every((word) => text.includes(word))) continue;
    matches.push({ entry, rank: !q ? 0 : name === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : 3 });
  }
  return matches.sort((a, b) => a.rank - b.rank).map(({ entry }) => entry);
}
