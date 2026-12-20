import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { searchEntries, type SearchEntry } from '../../core/paper/quick-search';
import { libraryPosition } from '../../core/canvas/viewport';
import { useProjectStore } from '../useProjectStore';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { usePaperBuildStore } from '../usePaperBuildStore';
import { toggleFocus, useStudioStore } from '../useStudioStore';

describe('workbench navigation', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectDir: 'E:/A' });
    useStudioStore.setState(useStudioStore.getInitialState());
  });
  afterEach(() => {
    useProjectStore.setState(useProjectStore.getInitialState());
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState());
  });

  it('searches paths, words and actions, with a separate canvas filter', () => {
    const items: SearchEntry[] = [
      { kind: 'action', label: '编译论文 PDF', detail: '生成主稿' },
      { kind: 'file', label: 'fig_model_v2.tex', detail: 'figures/fig_model_v2.tex' },
      { kind: 'drawing', label: 'fig_model_v2.tex', detail: 'figures/fig_model_v2.tex', keywords: '画布' },
      { kind: 'file', label: 'model.tex', detail: 'parts/model.tex' },
    ];
    expect(searchEntries(items, 'MODEL', 'all')[0]).toBe(items[3]);
    expect(searchEntries(items, 'figures\\fig model', 'drawing')).toEqual([items[2]]);
    expect(searchEntries(items, 'PDF 主稿', 'all')).toEqual([items[0]]);
    expect(searchEntries(items, 'v2', 'file')).toEqual([items[1]]);
    expect(searchEntries(items, '画布', 'file')).toEqual([]);
  });

  it('retains paper positions when switching workbenches, never when switching projects', () => {
    const position = { anchor: 31, head: 31, scrollTop: 460 };
    useStudioStore.getState().positions.set('main.tex', position);
    useStudioStore.setState({ paperView: 'source', tabs: ['main.tex', 'refs.bib'], sourceWidth: 47 });
    useProjectStore.setState({ workbenchMode: 'paper' });
    useProjectStore.setState({ workbenchMode: 'figure' });
    useProjectStore.setState({ workbenchMode: 'paper' });
    expect(useStudioStore.getState().positions.get('main.tex')).toEqual(position);
    expect(useStudioStore.getState().tabs).toHaveLength(2);
    useProjectStore.setState({ projectDir: 'E:/B' });
    expect(useStudioStore.getState().positions.size).toBe(0);
    expect(useStudioStore.getState().tabs).toEqual([]);
    expect(useStudioStore.getState().paperView).toBe('both');
  });

  it('only keeps the previous PDF for the same workspace, not as a successful build', () => {
    usePaperBuildStore.setState({
      projectId: 'E:/A', result: { ok: true, pdfPath: 'main.pdf', buildId: 1, message: 'OK' },
    });
    usePaperBuildStore.setState({ result: { ok: false, buildId: 2, message: 'error' }, status: 'failed' });
    expect(useStudioStore.getState().previousPdf).toEqual({ path: 'main.pdf', buildId: 1 });
    expect(usePaperBuildStore.getState().result?.pdfPath).toBeUndefined();
    useProjectStore.setState({ projectDir: 'E:/B' });
    expect(useStudioStore.getState().previousPdf).toBeNull();
  });

  it('does not overwrite a manual panel preference when entering or leaving focus', () => {
    useWorkspaceStore.setState({ isAgentPanelCollapsed: true, isLeftSidebarCollapsed: false });
    toggleFocus();
    expect(useStudioStore.getState().focused).toBe(true);
    toggleFocus();
    expect(useWorkspaceStore.getState()).toMatchObject({ isAgentPanelCollapsed: true, isLeftSidebarCollapsed: false });
  });

  it('places library clicks inside the current view and avoids an occupied center', () => {
    const store = useWorkspaceStore.getState();
    const view = { pan: { x: 260, y: 260 }, zoom: 1 };
    const size = { width: 520, height: 520 };
    expect(libraryPosition(store.parsedDoc, view, size, 'prim_ffn')).toEqual({ x: 0, y: 0 });
    store.addPrimitiveToCanvas('prim_ffn', 0, 0);
    const second = libraryPosition(useWorkspaceStore.getState().parsedDoc, view, size, 'prim_mha');
    expect(second).not.toEqual({ x: 0, y: 0 });
    expect(Math.abs(second.y)).toBeLessThan(5);
  });
});
