import { useEffect, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { buildFigureIndex } from '../../core/paper/figure-links';
import { isManuscriptTarget } from '../../core/paper/existing-paper';
import { getPaperWorkspaceVersion, useProjectStore } from '../../store/useProjectStore';

const empty = { links: [], pending: [] };

export function useFigureLinks() {
  const imported = useProjectStore((s) => s.importedPaper);
  const files = useProjectStore((s) => s.paperFiles);
  const assets = useProjectStore((s) => s.assets);
  const paths = useMemo(() => imported ? files.filter(isManuscriptTarget).map((file) => file.relativePath) : [], [files, imported]);
  // Ignore unrelated buffers, especially the per-frame edits of a dragged drawing.
  const contents = useProjectStore(useShallow((s) => paths.map((path) => s.paperFileContents[path])));
  const index = useMemo(() => imported ? buildFigureIndex(files, assets,
    Object.fromEntries(paths.map((path, i) => [path, contents[i]])), imported.mainFile) : empty,
  [imported, files, assets, paths, contents]);
  const attempted = useRef(new Set<string>());
  useEffect(() => { attempted.current.clear(); }, [files, imported]);
  useEffect(() => {
    if (!index.pending.length) return;
    const version = getPaperWorkspaceVersion();
    const project = useProjectStore.getState();
    const seen = attempted.current;
    let cancelled = false;
    const load = async () => {
      // Only follow the main file's explicitly included, indexed sections.
      for (const path of index.pending) {
        if (cancelled || version !== getPaperWorkspaceVersion() || seen.size >= 100) break;
        if (seen.has(path)) continue;
        seen.add(path);
        try { await project.readPaperFile(path); }
        catch { /* The sidebar reports incomplete indexing; never navigate or replace an edit. */ }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [index]);
  return index;
}
