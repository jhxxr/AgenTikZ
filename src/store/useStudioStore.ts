import { create } from 'zustand';
import { getPaperWorkspaceVersion, useProjectStore } from './useProjectStore';
import { useWorkspaceStore } from './useWorkspaceStore';
import { usePaperBuildStore } from './usePaperBuildStore';
import type { TexBuildMode } from './useSettingsStore';
import { drawingPath } from '../core/paper/existing-paper';
import type { FigureLink } from '../core/paper/figure-links';

type PaperView = 'source' | 'preview' | 'both';
type PaperTab = 'files' | 'outline' | 'figures';
export type EditorPosition = { anchor: number; head: number; scrollTop: number };

// Keep view state, never document contents, across unmounting the two workspaces.
function newDesk() {
  return {
    paperTab: 'files' as PaperTab,
    reviewOnly: false,
    paperView: 'both' as PaperView,
    navigationOpen: true,
    sourceWidth: 54,
    tabs: [] as string[],
    positions: new Map<string, EditorPosition>(),
    pdf: { page: 1, zoom: 1, progress: 0 },
    previousPdf: null as { path: string; buildId: number } | null,
    referenceOrigin: null as FigureLink | null,
  };
}

export const useStudioStore = create(() => ({
  ...newDesk(),
  focused: false,
  quickOpen: false,
  notice: null as { message: string; error: boolean } | null,
}));

export function notify(message: string, error = false) {
  const notice = { message, error };
  useStudioStore.setState({ notice });
  setTimeout(() => {
    if (useStudioStore.getState().notice === notice) useStudioStore.setState({ notice: null });
  }, error ? 6500 : 2500);
}

export function toggleFocus() {
  useStudioStore.setState((s) => ({ focused: !s.focused }));
}

export function openSource(path: string) {
  const project = useProjectStore.getState();
  if (!project.paperFiles.some((file) => file.relativePath === path)) return;
  useStudioStore.setState((s) => ({ paperView: s.paperView === 'preview' ? 'both' : s.paperView }));
  void project.openPaperFile(path);
  project.setWorkbenchMode('paper');
}

export function locateReference(link: FigureLink) {
  const project = useProjectStore.getState();
  if (!project.projectDir || !project.paperFiles.some((file) => file.relativePath === link.path)) return;
  openSource(link.path);
  useProjectStore.setState({ paperInsertionLocation: {
    projectId: project.projectDir, path: link.path, offset: link.from, id: crypto.randomUUID(),
  } });
}

export async function editFigure(path: string, origin?: FigureLink) {
  const project = useProjectStore.getState();
  const canvas = project.canvases.find((item) => drawingPath(item.fileName) === path);
  if (!canvas) { notify('未找到对应画布，请刷新配图列表。', true); return; }
  await openDrawing(canvas.fileName, origin);
}

export async function openDrawing(fileName: string, origin?: FigureLink) {
  const version = getPaperWorkspaceVersion();
  const project = useProjectStore.getState();
  if (!project.canvases.some((canvas) => canvas.fileName === fileName)) return;
  await project.switchCanvasFile(fileName);
  if (getPaperWorkspaceVersion() !== version) return;
  const current = useProjectStore.getState();
  if (current.activeCanvasFileName === fileName) {
    useStudioStore.setState({ referenceOrigin: origin ?? null });
    current.setWorkbenchMode('figure');
  }
  else if (current.errorMessage) notify(current.errorMessage, true);
}

export async function confirmDeleteDrawing(fileName: string) {
  const project = useProjectStore.getState();
  const canvas = project.canvases.find((item) => item.fileName === fileName);
  if (!canvas || !fileName.endsWith('.canvas.json') || project.canvases.length < 2) return;
  const target = project.projectDir ? '\n同名的 .tikz 图源也会删除，论文中的引用不会自动移除。' : '';
  if (!window.confirm(`确定删除「${canvas.name}」吗？此操作无法撤销。${target}`)) return;
  if (!await project.deleteCanvasFile(fileName)) notify(useProjectStore.getState().errorMessage || '删除失败', true);
}

export function compileManuscript(mode: TexBuildMode = 'normal') {
  if (usePaperBuildStore.getState().status === 'running') return;
  const project = useProjectStore.getState();
  if (!project.projectDir || !project.paperFiles.some((file) => /\.tex$/i.test(file.relativePath))) return;
  project.setWorkbenchMode('paper');
  useStudioStore.setState((s) => ({ paperView: s.paperView === 'source' ? 'both' : s.paperView }));
  return usePaperBuildStore.getState().run(mode);
}

export async function saveWorkspace() {
  const project = useProjectStore.getState();
  const version = getPaperWorkspaceVersion();
  const paper = project.workbenchMode === 'paper';
  if (!project.projectDir) {
    if (!paper) await project.saveActiveCanvasNow();
    notify('当前为临时工作区，请先关联本地项目或导出文件。');
    return;
  }
  const ok = paper ? await project.saveAllDirtyPaperFiles() : await project.saveActiveCanvasNow();
  if (version !== getPaperWorkspaceVersion()) return;
  const latest = useProjectStore.getState();
  if (!ok) notify(latest.errorMessage || '保存失败，修改仍保留在编辑器中。', true);
  else if (paper ? !Object.values(latest.paperDirtyFiles).some(Boolean) : latest.saveStatus === 'saved') {
    notify(paper ? '论文修改已保存' : '当前配图已保存');
  }
}

useProjectStore.subscribe((state, prev) => {
  if (state.projectDir !== prev.projectDir || state.importedPaper !== prev.importedPaper) {
    useStudioStore.setState({ ...newDesk(), quickOpen: false, focused: false, notice: null });
  } else if (state.activeCanvasFileName !== prev.activeCanvasFileName || state.workbenchMode === 'paper' && prev.workbenchMode !== 'paper') {
    useStudioStore.setState({ referenceOrigin: null });
  }
  if (state.paperInsertionLocation && state.paperInsertionLocation !== prev.paperInsertionLocation &&
      useStudioStore.getState().paperView === 'preview') {
    useStudioStore.setState({ paperView: 'both' });
  }
});

usePaperBuildStore.subscribe((build, prev) => {
  const { result } = build;
  if (result !== prev.result && result?.ok && result.pdfPath && build.projectId === useProjectStore.getState().projectDir) {
    useStudioStore.setState({ previousPdf: { path: result.pdfPath, buildId: result.buildId } });
  }
});

useWorkspaceStore.subscribe((state, prev) => {
  if (state.isAgentPanelCollapsed !== prev.isAgentPanelCollapsed) {
    try { localStorage.setItem('agentikz.assistantCollapsed', String(state.isAgentPanelCollapsed)); } catch { /* optional */ }
  }
  if (state.leftTab !== prev.leftTab || (prev.isLeftSidebarCollapsed && !state.isLeftSidebarCollapsed)) {
    useStudioStore.setState({ focused: false });
  }
});
