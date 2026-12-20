import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjectStore, type PaperFileItem, type ProjectAssetItem } from '../useProjectStore';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { usePaperBuildStore } from '../usePaperBuildStore';
import { guessJournal, highlightLengths, isManuscriptTarget, sourceGroups, withPaperCanvases } from '../../core/paper/existing-paper';

const dir = 'E:/Papers/bspc_tex';
const main = 'BSPC_manuscript.tex';
const alt = 'BSPC_manuscript_zh.tex';
const figure = 'figures/fig_workflow.tex';
const other = 'figures/fig1_architecture.tikz';
const pdf = figure.replace('.tex', '.pdf');
const text = String.raw`\documentclass{elsarticle}
\begin{document}
Study
\end{document}`;
const tikz = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {Figure};
\end{tikzpicture}`;
const full = `\\documentclass[tikz]{standalone}\n\\begin{document}\n${tikz}\n\\end{document}`;
const entry = (relativePath: string, category: PaperFileItem['category'], role: PaperFileItem['role']): PaperFileItem =>
  ({ relativePath, category, role, fileName: relativePath.split('/').at(-1)!, sizeBytes: 100, modifiedAt: 0 });
const asset = (relativePath: string): ProjectAssetItem => ({
  relativePath, folder: 'figures', fileName: relativePath.split('/').at(-1)!,
  sizeBytes: 300, modifiedAt: 1, ext: relativePath.split('.').at(-1)!,
});
const files = [
  entry('BSPC_highlights.tex', 'support', 'highlights'), entry(alt, 'support', 'translation'),
  entry(main, 'main', 'manuscript'), entry('sec/method.tex', 'section', 'section'),
  entry(figure, 'figure_tikz', 'figure'), entry(other, 'figure_tikz', 'figure'),
];
const assets = [asset('images/fig_workflow.pdf'), asset(figure.replace('.tex', '.png')), asset(pdf)];
const choice = { mainFile: main, journal: 'bspc' as const };
const store = useProjectStore.getState;
const workspace = useWorkspaceStore.getState;
const invoke = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {
    invoke: (cmd: string, args: Record<string, unknown>) => invoke(cmd, args),
  } });
  useProjectStore.setState(useProjectStore.getInitialState());
  invoke.mockReset().mockImplementation(async (cmd: string, args) => {
    if (cmd === 'project_open_workspace') return {
      projectName: 'bspc_tex', projectDir: dir, assets, meta: {}, canvases: [],
      importedPaper: { ...choice, mainPdf: 'BSPC_manuscript.pdf', files },
    };
    if (cmd === 'project_read_text_file') {
      if (args.relativePath === figure) return full;
      if (args.relativePath === other) return tikz;
      return text;
    }
    if (cmd === 'project_list_paper_files') return files;
    if (cmd === 'project_scan_assets') return assets;
    if (cmd === 'project_write_text_file' || cmd === 'project_check_figure_asset') return true;
    if (cmd === 'tex_compile_paper') return { ok: true, message: 'built' };
    throw new Error(`Unexpected command ${cmd}`);
  });
});

afterEach(() => {
  useProjectStore.setState(useProjectStore.getInitialState());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('existing manuscripts and linked TeX figures', () => {
  it('estimates highlight lengths including spaces but without comments or list markup', () => {
    const source = String.raw`\begin{itemize}
      % \item Draft
      \item First point % note
      \item[2] Second
        point
      \item ${'x'.repeat(86)}
    \end{itemize}`;
    expect(highlightLengths(source)).toEqual([11, 12, 86]);
  });

  it('keeps companions out of insertion targets and pairs outputs by directory and stem', () => {
    expect(files.filter(isManuscriptTarget).map((file) => file.relativePath)).toEqual([main, 'sec/method.tex']);
    expect(guessJournal(files[2])).toBe('bspc');
    expect(guessJournal({ ...files[3], documentClass: 'elsarticle' })).toBe('elsevier');
    expect(guessJournal({ ...files[3], documentClass: 'IEEEtran' })).toBe('general');
    expect(sourceGroups(files, assets)[0].graphics.map((file) => file.relativePath)).toEqual([pdf, figure.replace('.tex', '.png')]);
    const managed = { fileName: 'fig1_architecture.canvas.json', name: 'Model', updatedAt: 0, sizeBytes: 1 };
    expect(withPaperCanvases([managed], files).map((item) => item.fileName)).toEqual([managed.fileName, figure]);
  });

  it('opens the chosen entry, not the first file, without a placeholder, compilation or source write', async () => {
    expect(await store().openProjectDirectory(dir, { paperImport: choice })).toBe(true);
    expect(invoke).toHaveBeenCalledWith('project_open_workspace', { projectDir: dir, paperImport: choice });
    expect(store()).toMatchObject({ workbenchMode: 'paper', activePaperFilePath: main, activeCanvasFileName: figure });
    expect(workspace().tikzCode).toBe(full);
    await vi.advanceTimersByTimeAsync(600);
    expect(invoke.mock.calls.map(([cmd]) => cmd)).toEqual(['project_open_workspace', 'project_read_text_file', 'project_read_text_file']);
    expect(await store().deleteCanvasFile(figure)).toBe(false);
    expect(await store().renameCanvasFile(figure, 'new')).toBe(false);
    await store().openPaperFile(alt);
    await usePaperBuildStore.getState().run();
    expect(invoke).toHaveBeenCalledWith('tex_compile_paper', expect.objectContaining({ mainTexFile: main }));
  });

  it('shares the full source in both editors and never mirrors a linked .tex to a new .tikz', async () => {
    await store().openProjectDirectory(dir);
    const next = full.replace('Figure', 'New label');
    workspace().updateNodeLabelById('a', 'New label');
    expect(store().paperFileContents[figure]).toBe(next);
    expect(store().paperDirtyFiles[figure]).toBe(true);
    await store().switchCanvasFile(other);
    expect(invoke).toHaveBeenCalledWith('project_write_text_file', {
      projectDir: dir, relativePath: figure, content: next, expectedContent: full,
    });
    expect(workspace().tikzCode).toBe(tikz);
    store().updatePaperFileContent(other, tikz.replace('Figure', 'Paper edit'));
    expect(workspace().tikzCode).toContain('Paper edit');
    await store().switchCanvasFile(figure);
    expect(workspace().tikzCode).toBe(next);
    expect(store().paperFileContents[main]).toBe(text);
    expect(invoke).not.toHaveBeenCalledWith('project_save_canvas', expect.anything());
    expect(invoke.mock.calls.filter(([cmd]) => cmd === 'project_write_text_file')).toHaveLength(2);
  });

  it('keeps a conflicting figure in the active editor instead of switching past a failed write', async () => {
    await store().openProjectDirectory(dir);
    workspace().setTikzCode(`${full}\n% local edit`);
    invoke.mockRejectedValueOnce(new Error('disk conflict'));
    await store().switchCanvasFile(other);
    expect(store().saveStatus).toBe('error');
    expect(store().activeCanvasFileName).toBe(figure);
    expect(store().paperDirtyFiles[figure]).toBe(true);
    expect(workspace().tikzCode).toContain('% local edit');
  });

  it('inserts a standalone PDF into the manuscript rather than nesting its standalone document', async () => {
    await store().openProjectDirectory(dir);
    await store().openPaperFile(figure);
    const result = await store().quickInsertActiveFigureIntoPaper();
    expect(result.ok).toBe(true);
    expect(result.targetFile).toBe(main);
    expect(result.snippet).toContain(`{${pdf}}`);
    expect(store().paperFileContents[main]).not.toContain('standalone');
    expect(invoke.mock.calls.filter(([cmd]) => cmd === 'project_write_text_file').map(([, args]) => args.relativePath)).toEqual([main]);
  });

  it('locates an existing graphicspath reference instead of adding a second figure', async () => {
    await store().openProjectDirectory(dir);
    const source = String.raw`\documentclass{elsarticle}
\usepackage{graphicx}
\graphicspath{{figures/}}
\begin{document}
\includegraphics[width=\linewidth]{fig_workflow.pdf}
\end{document}`;
    store().updatePaperFileContent(main, source.replace(/\n/g, '\r\n'));
    const result = await store().quickInsertActiveFigureIntoPaper();
    expect(result).toMatchObject({ ok: true, alreadyPresent: true, targetFile: main });
    expect(store().paperFileContents[main]).toBe(source.replace(/\n/g, '\r\n'));
    expect(store().paperInsertionLocation?.offset).toBe(source.indexOf('fig_workflow.pdf'));
  });
});
