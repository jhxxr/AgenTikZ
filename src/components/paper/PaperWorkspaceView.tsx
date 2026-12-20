import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import CodeMirror from '@uiw/react-codemirror';
import { EditorView } from '@codemirror/view';
import {
  ArrowLeft, ArrowRight, BookOpen, ChevronDown, ChevronRight, FileCode2, FilePlus2, FileText, Folder, FolderInput, FolderOpen, ImagePlus, ListTree, Loader2, PanelLeftClose, PanelLeftOpen, PenTool, Play, Plus, RefreshCw, Settings, X, Search, Columns2, FileOutput, ExternalLink, CodeXml,
} from 'lucide-react';
import { useProjectStore, type PaperFileItem } from '../../store/useProjectStore';
import { TEX_ENGINES, useSettingsStore, type TexBuildMode } from '../../store/useSettingsStore';
import { usePaperBuildStore } from '../../store/usePaperBuildStore';
import { CompileMenu, type CompileMenuAction } from '../tex/CompileMenu';
import { syncTexBackward, syncTexForward, type PdfPoint, type SourceLocation } from '../../core/paper/synctex';
import { highlightLengths, journalGuides, roleNames, sourceGroups } from '../../core/paper/existing-paper';
import { JournalNote } from '../project/ExistingPaperReview';
import { latexColors } from '../editor/latexColors';
import { figureLinkField, setFigureLinks } from '../editor/figureLinks';
import { compileManuscript, editFigure, openSource, useStudioStore } from '../../store/useStudioStore';
import { FigureShelf } from './FigureShelf';
import { useFigureLinks } from './useFigureLinks';
import { reviewFigures } from '../../core/paper/figure-links';
import type { PaperPdfPreviewHandle } from './PaperPdfPreview';
import './PaperWorkspaceView.css';

const PaperPdfPreview = lazy(() => import('./PaperPdfPreview').then((module) => ({ default: module.PaperPdfPreview })));

interface Heading { title: string; level: string; offset: number; line: number }

function findHeadings(source: string): Heading[] {
  let offset = 0;
  const headings: Heading[] = [];
  source.split('\n').forEach((line, index) => {
    const uncommented = line.replace(/(?<!\\)%.*/, '');
    const match = /\\(section|subsection|subsubsection)\*?\{([^}]+)\}/.exec(uncommented);
    if (match) headings.push({ title: match[2], level: match[1], offset, line: index + 1 });
    offset += line.length + 1;
  });
  return headings;
}

interface FileNode { name: string; path: string; file?: PaperFileItem; children: FileNode[] }
function fileTree(files: PaperFileItem[]): FileNode[] {
  const root: FileNode = { name: '', path: '', children: [] };
  for (const file of files) {
    const parts = file.relativePath.split('/');
    let parent = root;
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join('/');
      let node = parent.children.find((child) => child.path === path);
      if (!node) { node = { name, path, children: [] }; parent.children.push(node); }
      if (i === parts.length - 1) node.file = file;
      parent = node;
    });
  }
  const sort = (nodes: FileNode[]): FileNode[] => nodes.sort((a, b) => {
    if (a.file?.category === 'main') return -1;
    if (b.file?.category === 'main') return 1;
    if (!!a.file !== !!b.file) return a.file ? 1 : -1;
    return a.name.localeCompare(b.name);
  }).map((node) => ({ ...node, children: sort(node.children) }));
  return sort(root.children);
}

const FileBranch: React.FC<{
  node: FileNode; active: string; dirty: Record<string, boolean>;
  onOpen: (path: string) => void; depth?: number;
}> = ({ node, active, dirty, onOpen, depth = 0 }) => {
  const [expanded, setExpanded] = useState(true);
  const isFile = Boolean(node.file);
  const Icon = isFile ? (node.file?.category === 'bib' ? BookOpen : FileCode2) : expanded ? FolderOpen : Folder;
  return (
    <li>
      <button type="button" className={`paper-file-row ${active === node.path ? 'is-active' : ''}`}
        style={{ paddingLeft: 12 + depth * 14 }} title={node.path}
        aria-current={active === node.path ? 'page' : undefined}
        aria-expanded={isFile ? undefined : expanded}
        onClick={() => isFile ? onOpen(node.path) : setExpanded(!expanded)}>
        {!isFile ? (expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : <span className="paper-tree-spacer" />}
        <Icon size={14} className={isFile ? '' : 'paper-folder-icon'} />
        <span className="paper-truncate">{node.name}</span>
        {node.file?.category === 'main' ? <span className="paper-main-label">主文件</span> :
          node.file?.role && node.file.role !== 'section' && <span className="paper-main-label">{roleNames[node.file.role]}</span>}
        {dirty[node.path] && <span className="paper-dirty-dot" aria-label="未保存" />}
      </button>
      {!isFile && expanded && <ul>{node.children.map((child) => (
        <FileBranch key={child.path} node={child} active={active} dirty={dirty} onOpen={onOpen} depth={depth + 1} />
      ))}</ul>}
    </li>
  );
};

const editorExtensions = [latexColors, figureLinkField, EditorView.lineWrapping, EditorView.theme({
  '&': { height: '100%', fontSize: '14px', backgroundColor: '#ffffff', color: '#263954' },
  '.cm-scroller': { overflow: 'auto', fontFamily: 'Consolas, "SFMono-Regular", monospace', lineHeight: '1.76' },
  '.cm-content': { padding: '20px 0' },
  '.cm-line': { padding: '0 20px 0 12px' },
  '.cm-gutters': { backgroundColor: '#fff', color: '#a1a8b5', border: 'none', minWidth: '44px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#f1f6ff' },
  '&.cm-focused': { outline: 'none' },
})];

export const PaperWorkspaceView: React.FC = () => {
  const {
    projectDir, paperFiles, activePaperFilePath, paperFileContents, paperDirtyFiles, paperEditRevision,
    errorMessage, setPickerOpen, setInsertFigureModalOpen, setLastPaperCursorOffset,
    refreshPaperFiles, openPaperFile, updatePaperFileContent, createNewPaperFile,
  } = useProjectStore(useShallow((s) => ({
    projectDir: s.projectDir, paperFiles: s.paperFiles, activePaperFilePath: s.activePaperFilePath,
    paperFileContents: s.paperFileContents, paperDirtyFiles: s.paperDirtyFiles, paperEditRevision: s.paperEditRevision, errorMessage: s.errorMessage,
    setPickerOpen: s.setPickerOpen, setInsertFigureModalOpen: s.setInsertFigureModalOpen,
    setLastPaperCursorOffset: s.setLastPaperCursorOffset, refreshPaperFiles: s.refreshPaperFiles,
    openPaperFile: s.openPaperFile, updatePaperFileContent: s.updatePaperFileContent,
    createNewPaperFile: s.createNewPaperFile,
  })));
  const imported = useProjectStore((s) => s.importedPaper);
  const assets = useProjectStore((s) => s.assets);
  const figures = useMemo(() => sourceGroups(paperFiles, assets), [paperFiles, assets]);
  const figureIndex = useFigureLinks();
  const reviewed = useMemo(() => reviewFigures(figures, figureIndex, paperDirtyFiles), [figures, figureIndex, paperDirtyFiles]);
  const issues = reviewed.filter((item) => item.warnings.length > 0);
  const references = useMemo(() => figureIndex.links.filter((link) => link.path === activePaperFilePath),
    [figureIndex, activePaperFilePath]);
  const { texEngine, openSettings } = useSettingsStore(useShallow((s) => ({
    texEngine: s.texEngine, openSettings: s.openSettings,
  })));
  const editorRef = useRef<EditorView | null>(null);
  const splitRef = useRef<HTMLDivElement | null>(null);
  const navigationId = useRef(0);
  const pdfRef = useRef<PaperPdfPreviewHandle | null>(null);
  const editorPath = useRef('');
  const [pdfReady, setPdfReady] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ error: boolean; message: string } | null>(null);
  const [sourceTarget, setSourceTarget] = useState<SourceLocation | null>(null);
  const { sidebarOpen, sidebarTab, viewMode, sourceWidth, openTabs, positions, pdf, previousPdf } = useStudioStore(useShallow((s) => ({
    sidebarOpen: s.navigationOpen, sidebarTab: s.paperTab, viewMode: s.paperView, sourceWidth: s.sourceWidth,
    openTabs: s.tabs, positions: s.positions, pdf: s.pdf, previousPdf: s.previousPdf,
  })));
  const setViewMode = (paperView: typeof viewMode) => useStudioStore.setState({ paperView });
  const setSourceWidth = (width: number) => useStudioStore.setState({ sourceWidth: Math.min(75, Math.max(30, width)) });
  const [filter, setFilter] = useState('');
  const activeTab = useRef<HTMLDivElement>(null);
  const [resizing, setResizing] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [showNewFile, setShowNewFile] = useState(false);
  const [fileError, setFileError] = useState('');
  const [showLogs, setShowLogs] = useState(false);
  const [cleanNotice, setCleanNotice] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const { compileResult, compiledRevision, isCompiling, cleanBuild } = usePaperBuildStore(useShallow((s) => ({
    compileResult: s.projectId === projectDir ? s.result : null,
    compiledRevision: s.projectId === projectDir ? s.compiledRevision : -1,
    isCompiling: s.projectId === projectDir && s.status === 'running',
    cleanBuild: s.clean,
  })));

  const source = paperFileContents[activePaperFilePath] ?? '';
  // CodeMirror normalizes Windows line endings. Source ranges must refer to
  // that text, not the byte offsets in the .tex on disk.
  const editorText = useMemo(() => source.replace(/\r\n?/g, '\n'), [source]);
  const activeReference = useMemo(() => {
    const sameLine = references.filter((link) => link.line === cursor.line);
    if (sameLine.length === 1) return sameLine[0];
    const offset = positions.get(activePaperFilePath)?.head ?? 0;
    return sameLine.find((link) => link.from <= offset && offset <= link.to);
  }, [cursor, references, activePaperFilePath, positions]);
  useEffect(() => {
    if (!references.length && !imported) return;
    const frame = requestAnimationFrame(() => {
      const view = editorRef.current;
      if (!view || editorPath.current !== activePaperFilePath || view.state.doc.toString() !== editorText) return;
      view.dispatch({ effects: setFigureLinks.of(references) });
    });
    return () => cancelAnimationFrame(frame);
  }, [references, activePaperFilePath, editorText, imported]);
  const insertion = useProjectStore((s) => s.paperInsertionLocation);
  useEffect(() => {
    if (!insertion || insertion.projectId !== projectDir) return;
    if (insertion.path !== activePaperFilePath) {
      useProjectStore.getState().clearPaperInsertionLocation();
      return;
    }
    const frame = requestAnimationFrame(() => {
      const view = editorRef.current;
      if (!view || editorPath.current !== insertion.path || view.state.doc.toString() !== editorText) return;
      const offset = Math.min(insertion.offset, view.state.doc.length);
      view.dispatch({ selection: { anchor: offset }, effects: EditorView.scrollIntoView(offset, { y: 'center' }) });
      view.focus();
      useProjectStore.getState().clearPaperInsertionLocation();
    });
    return () => cancelAnimationFrame(frame);
  }, [insertion, projectDir, activePaperFilePath, editorText]);
  const files = useMemo(() => paperFiles.filter((file) =>
    !file.relativePath.startsWith('agentikzfile/') && /\.(tex|bib|bbl|bst|sty|cls|tikz)$/i.test(file.relativePath)
  ), [paperFiles]);
  const query = filter.trim().toLowerCase();
  const tree = useMemo(() => fileTree(files.filter((file) =>
    `${file.relativePath} ${file.role ? roleNames[file.role] : ''} ${file.category === 'main' ? '主稿 主文件' : ''}`.toLowerCase().includes(query),
  )), [files, query]);
  const headings = useMemo(() => findHeadings(source), [source]);
  const tabs = openTabs.filter((path) => files.some((file) => file.relativePath === path));
  const hasPaper = files.some((file) => /\.tex$/i.test(file.relativePath));
  const saveErrors = useProjectStore((s) => s.paperSaveErrors);
  const failedPath = Object.keys(saveErrors)[0];
  const activeFile = files.find((file) => file.relativePath === activePaperFilePath);
  const highlights = useMemo(() => activeFile?.role === 'highlights' &&
    (imported?.journal === 'bspc' || imported?.journal === 'elsevier') ? highlightLengths(source) : null,
  [activeFile, imported, source]);
  const readOnly = /\.(bbl|bst)$/i.test(activePaperFilePath) || activeFile?.role === 'unreadable' ||
    !Object.hasOwn(paperFileContents, activePaperFilePath);
  const savedPdf = imported?.mainPdf;
  const pdfPath = compileResult?.ok ? compileResult.pdfPath : previousPdf?.path || savedPdf;
  const pdfBuild = compileResult?.ok ? compileResult.buildId : previousPdf?.buildId;
  const mainFile = files.find((file) => file.category === 'main')?.relativePath;

  useEffect(() => {
    setShowLogs(false);
    setFilter('');
    setFileError('');
    setShowNewFile(false);
    setPdfReady(false); setSyncNotice(null); setSourceTarget(null);
    navigationId.current += 1; setSyncBusy(false);
    return () => { navigationId.current += 1; };
  }, [projectDir, imported]);

  useEffect(() => {
    setPdfReady(false);
    setShowLogs(Boolean(compileResult && !compileResult.ok));
    navigationId.current += 1; setSyncBusy(false); setSyncNotice(null);
  }, [compileResult]);

  useEffect(() => {
    if (!activeFile) return;
    useStudioStore.setState((s) => s.tabs.includes(activePaperFilePath) ? s : { tabs: [...s.tabs, activePaperFilePath] });
    setLastPaperCursorOffset(positions.get(activePaperFilePath)?.head ?? null);
    const frame = requestAnimationFrame(() => activeTab.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [activePaperFilePath, !!activeFile, positions, setLastPaperCursorOffset]);

  // Keep a per-file cursor and scroll offset, not a second copy of the TeX.
  // Navigation requests from SyncTeX and figure insertion take priority.
  useEffect(() => {
    if (readOnly && !Object.hasOwn(paperFileContents, activePaperFilePath)) return;
    const saved = positions.get(activePaperFilePath);
    if (!saved) setCursor({ line: 1, column: 1 });
    if (!saved || sourceTarget || insertion) return;
    const frame = requestAnimationFrame(() => {
      const view = editorRef.current;
      if (!view || editorPath.current !== activePaperFilePath) return;
      const length = view.state.doc.length;
      view.dispatch({ selection: { anchor: Math.min(saved.anchor, length), head: Math.min(saved.head, length) } });
      view.scrollDOM.scrollTop = saved.scrollTop;
    });
    return () => cancelAnimationFrame(frame);
  }, [activePaperFilePath, positions, readOnly]);

  useEffect(() => {
    if (!sourceTarget || activePaperFilePath !== sourceTarget.relativePath) return;
    const frame = requestAnimationFrame(() => {
      const view = editorRef.current;
      if (!view || editorPath.current !== sourceTarget.relativePath || view.state.doc.toString() !== editorText) return;
      const line = view.state.doc.line(Math.min(sourceTarget.line, view.state.doc.lines));
      const offset = Math.min(line.to, line.from + sourceTarget.column - 1);
      view.dispatch({ selection: { anchor: offset }, effects: EditorView.scrollIntoView(offset, { y: 'center' }) });
      view.focus();
      setSourceTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [sourceTarget, activePaperFilePath, editorText]);

  useEffect(() => {
    if (!syncNotice) return;
    const timer = setTimeout(() => setSyncNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [syncNotice]);

  const engineLabel = TEX_ENGINES.find((engine) => engine.id === texEngine)?.label ?? 'XeLaTeX';
  const pdfStale = compiledRevision !== paperEditRevision;
  const canSync = Boolean(projectDir && compileResult?.ok && compileResult.pdfPath && pdfReady && !isCompiling && !pdfStale);
  const syncUnavailable = isCompiling ? '正在编译，请稍候'
    : !compileResult?.pdfPath ? '请先编译论文，生成 PDF 与 SyncTeX 映射'
    : pdfStale ? '源码已更新，请重新编译后定位'
    : !pdfReady ? 'PDF 尚未就绪' : '';

  const locatePdf = async () => {
    const view = editorRef.current;
    if (!canSync || !projectDir || !compileResult?.pdfPath || !view || syncBusy) return;
    if (!/\.tex$/i.test(activePaperFilePath)) {
      setSyncNotice({ error: true, message: '请先选择需要定位的 .tex 论文源码' }); return;
    }
    const request = ++navigationId.current;
    const file = activePaperFilePath;
    const revision = paperEditRevision;
    const offset = view.state.selection.main.head;
    const line = view.state.doc.lineAt(offset);
    setSyncBusy(true);
    try {
      const target = await syncTexForward({
        projectDir, pdfPath: compileResult.pdfPath, sourceFile: file,
        line: line.number, column: offset - line.from + 1,
      });
      const current = useProjectStore.getState();
      if (request !== navigationId.current || current.activePaperFilePath !== file || current.paperEditRevision !== revision) return;
      pdfRef.current?.navigate(target);
      setSyncNotice({ error: false, message: `已在 PDF 第 ${target.page} 页定位当前源码` });
    } catch (error) {
      if (request === navigationId.current) setSyncNotice({ error: true, message: String(error) });
    } finally {
      if (request === navigationId.current) setSyncBusy(false);
    }
  };

  const locateSource = async (point?: PdfPoint) => {
    if (!canSync || !projectDir || !compileResult?.pdfPath || syncBusy) return;
    const position = point || pdfRef.current?.currentPoint();
    if (!position) { setSyncNotice({ error: true, message: '请先在 PDF 正文中点击一个位置' }); return; }
    const request = ++navigationId.current;
    const revision = paperEditRevision;
    const file = activePaperFilePath;
    setSyncBusy(true);
    try {
      const target = await syncTexBackward({
        projectDir, pdfPath: compileResult.pdfPath, page: position.page, x: position.x, y: position.y,
      });
      const current = useProjectStore.getState();
      if (request !== navigationId.current || current.paperEditRevision !== revision || current.activePaperFilePath !== file) return;
      const content = await openPaperFile(target.relativePath);
      if (request !== navigationId.current || useProjectStore.getState().paperEditRevision !== revision) return;
      if (!content && useProjectStore.getState().paperFileContents[target.relativePath] === undefined) throw new Error('无法读取定位到的源码文件');
      setViewMode('both');
      setSourceTarget(target);
      setSyncNotice({ error: false, message: `已定位到 ${target.relativePath} 第 ${target.line} 行` });
    } catch (error) {
      if (request === navigationId.current) setSyncNotice({ error: true, message: String(error) });
    } finally {
      if (request === navigationId.current) setSyncBusy(false);
    }
  };

  const jumpToHeading = (heading: Heading) => {
    if (viewMode === 'preview') setViewMode('both');
    requestAnimationFrame(() => {
      const view = editorRef.current;
      if (!view) return;
      const position = Math.min(heading.offset, view.state.doc.length);
      view.dispatch({ selection: { anchor: position }, effects: EditorView.scrollIntoView(position, { y: 'center' }) });
      view.focus();
    });
  };

  const createFile = async (event: React.FormEvent) => {
    event.preventDefault();
    const input = newFilePath.trim().replace(/\\/g, '/');
    if (!input) return;
    const path = input.includes('.') ? input : `sections/${input}.tex`;
    if (path.startsWith('/') || path.includes(':') || path.split('/').some((part) => !part || part === '..' || part === '.')) {
      setFileError('请输入项目内的相对路径'); return;
    }
    if (paperFiles.some((file) => file.relativePath.toLowerCase() === path.toLowerCase())) {
      setFileError('文件已存在，请换一个名称'); return;
    }
    if (await createNewPaperFile(path, '')) {
      setShowNewFile(false); setNewFilePath(''); setFileError('');
    } else setFileError(useProjectStore.getState().errorMessage || '文件创建失败');
  };

  const compilePaper = async (mode: TexBuildMode = 'normal') => {
    if (isCompiling) return;
    navigationId.current += 1; setSyncBusy(false); setSyncNotice(null);
    await compileManuscript(mode);
  };

  const handleCompileMenu = async (action: CompileMenuAction) => {
    if (action !== 'clean_only') return compilePaper(action);
    try {
      setCleanNotice(await cleanBuild());
    } catch (error) {
      setCleanNotice(error instanceof Error ? error.message : String(error));
    }
  };

  const switchTab = (paperTab: typeof sidebarTab) => {
    setFilter('');
    useStudioStore.setState({ paperTab, reviewOnly: false });
  };
  const visibleHeadings = headings.filter((item) => item.title.toLowerCase().includes(query));

  return (
    <section className="paper-workspace" aria-label="论文编辑工作区">
      {sidebarOpen && (
        <aside className="paper-navigation" aria-label="论文导航">
          <div className="paper-nav-heading">
            <span>论文项目</span>
            <div className="flex gap-0.5">
              <button type="button" className="paper-icon-button" title="新建论文" aria-label="新建论文" onClick={() => setPickerOpen(true, 'create_template')}><Plus size={16} /></button>
              <button type="button" className="paper-icon-button" title="导入已有论文" aria-label="导入论文" onClick={() => setPickerOpen(true, 'import_paper')}><FolderInput size={16} /></button>
              <button type="button" className="paper-icon-button" title="收起论文导航" aria-label="收起论文导航" onClick={() => useStudioStore.setState({ navigationOpen: false })}><PanelLeftClose size={16} /></button>
            </div>
          </div>
          <div className="paper-navigation-tabs" role="tablist" aria-label="论文导航内容">
            <button type="button" role="tab" aria-selected={sidebarTab === 'files'} onClick={() => switchTab('files')}><Folder size={14} />文件</button>
            <button type="button" role="tab" aria-selected={sidebarTab === 'outline'} onClick={() => switchTab('outline')}><ListTree size={14} />大纲</button>
            {imported && <button type="button" role="tab" aria-selected={sidebarTab === 'figures'} onClick={() => switchTab('figures')}><PenTool size={14} />配图 {figures.length}</button>}
          </div>
          {hasPaper && <label className="paper-filter">
            <Search size={14} />
            <input type="search" aria-label="筛选论文导航" value={filter} onChange={(e) => setFilter(e.target.value)}
              placeholder={sidebarTab === 'files' ? '筛选文件名或路径' : sidebarTab === 'figures' ? '搜索图名、标签或格式' : '查找章节标题'} />
          </label>}
          <div className="paper-nav-content">
            {sidebarTab === 'files' ? (
              <>
                <div className="paper-section-heading"><span>项目文件</span><div>
                  <button type="button" className="paper-icon-button" title="新建文件" onClick={() => setShowNewFile(!showNewFile)} disabled={!hasPaper}><FilePlus2 size={14} /></button>
                  <button type="button" className="paper-icon-button" title="刷新文件" onClick={() => void refreshPaperFiles()}><RefreshCw size={13} /></button>
                </div></div>
                {showNewFile && <form className="paper-new-file" onSubmit={createFile}>
                  <label htmlFor="paper-new-file">文件路径</label>
                  <input id="paper-new-file" autoFocus value={newFilePath} onChange={(e) => setNewFilePath(e.target.value)} placeholder="sections/method.tex" />
                  {fileError && <p role="alert">{fileError}</p>}
                  <div><button type="submit">创建</button><button type="button" onClick={() => setShowNewFile(false)}>取消</button></div>
                </form>}
                <ul className="paper-tree" key={query ? 'filtered' : 'all'}>{tree.map((node) => <FileBranch key={node.path} node={node} active={activePaperFilePath} dirty={paperDirtyFiles} onOpen={openSource} />)}</ul>
                {!tree.length && <p className="paper-nav-empty">{query ? '没有匹配的文件。' : '打开或新建论文后，文件将显示在这里。'}</p>}
              </>
            ) : sidebarTab === 'figures' ? (
              <FigureShelf key={projectDir} items={reviewed} pending={figureIndex.pending.length} query={query} />
            ) : (
              <><div className="paper-section-heading"><span>当前文件大纲</span><span>{headings.length}</span></div>
                {visibleHeadings.length === 0 ? <p className="paper-nav-empty">{query ? '没有匹配的章节。' : '当前文件中还没有章节标题。'}</p> : <ul className="paper-outline">{visibleHeadings.map((heading) => (
                  <li key={heading.offset}><button type="button" onClick={() => jumpToHeading(heading)} title={`第 ${heading.line} 行`}
                    style={{ paddingLeft: heading.level === 'section' ? 16 : heading.level === 'subsection' ? 28 : 40 }}>
                    <span className="paper-truncate">{heading.title}</span><span>{heading.line}</span>
                  </button></li>
                ))}</ul>}
              </>
            )}
          </div>
          {imported && <details className="paper-guide">
            <summary title={imported.mainFile}>主稿与投稿 · {(journalGuides[imported.journal] ?? journalGuides.general).name.split(' · ')[0]}</summary>
            <button type="button" className="paper-guide-main" onClick={() => openSource(imported.mainFile)}>{imported.mainFile}</button>
            <JournalNote key={imported.journal} journal={imported.journal} />
            <button type="button" className="paper-guide-change" onClick={() => setPickerOpen(true, 'import_paper')}>更换主文件或期刊</button>
          </details>}
          <button type="button" className="paper-nav-footer" title={projectDir || '打开项目'} onClick={() => {
            if (projectDir && '__TAURI_INTERNALS__' in window) void useProjectStore.getState().revealInFileManager(projectDir);
            else setPickerOpen(true);
          }}><FolderOpen size={14} /><span className="paper-truncate">{projectDir ? '打开项目目录' : '打开项目'}</span><ExternalLink size={12} /></button>
        </aside>
      )}
      <div className="paper-main">
        <div className="paper-command-bar">
          {!sidebarOpen && <button type="button" className="paper-icon-button" title="展开论文导航" onClick={() => useStudioStore.setState({ navigationOpen: true, focused: false })}><PanelLeftOpen size={16} /></button>}
          {mainFile && <button type="button" className="paper-breadcrumb" title={`返回编译主稿：${mainFile}`} onClick={() => openSource(mainFile)}>
            <FileText size={15} /><span>主稿</span><span className="paper-truncate">{mainFile}</span>
          </button>}
          <div className="paper-command-spacer" />
          <div className="paper-view-switch" role="group" aria-label="论文视图">
            {([{ id: 'source', label: '源码', Icon: CodeXml }, { id: 'both', label: '分屏', Icon: Columns2 }, { id: 'preview', label: 'PDF', Icon: FileOutput }] as const).map((view) => (
              <button key={view.id} type="button" title={view.label} aria-label={view.label} aria-pressed={viewMode === view.id} onClick={() => setViewMode(view.id)}><view.Icon size={14} /><span>{view.label}</span></button>
            ))}
          </div>
          <button type="button" className="paper-secondary-button paper-insert-button" disabled={!hasPaper} onClick={() => setInsertFigureModalOpen(true)} title="选择配图并插入论文，不打开绘图画布"><ImagePlus size={14} />插入配图</button>
          <div className="paper-compile-group">
            <button type="button" className="paper-compile-button" disabled={isCompiling || !hasPaper} onClick={() => void compilePaper()}
              title={`使用内置 ${engineLabel} 引擎编译 ${mainFile || '论文主文件'} · Ctrl+Enter`}>
              {isCompiling ? <Loader2 size={13} className="animate-spin" /> : <Play size={12} fill="currentColor" />}{isCompiling ? '编译中' : '编译 PDF'}
            </button>
            <CompileMenu buttonClassName="paper-compile-button paper-compile-caret" disabled={isCompiling || !hasPaper}
              onAction={(action) => void handleCompileMenu(action)} />
          </div>
        </div>
        {activeFile?.role === 'figure' && <div className="paper-figure-context">
          <span className="paper-truncate">TikZ 图源 · 编译论文仍使用 {imported?.mainFile}</span>
          <button type="button" onClick={() => void editFigure(activePaperFilePath)}><PenTool size={12} />在画布编辑</button>
        </div>}
        {highlights && <div className="paper-figure-context flex-wrap" title="统计 LaTeX 列表项，连续空白按一个空格计算，不展开宏。请按最终提交的纯文本复核。">
          <span className={highlights.length < 3 || highlights.length > 5 ? 'text-amber-800' : ''}>
            Highlights · {highlights.length ? `${highlights.length} 条（目标 3–5 条）` : '未识别到 \\item，请手动核对 3–5 条'}
          </span>
          {highlights.length > 0 && <span>字符估算（含空格） {highlights.slice(0, 8).map((count, i) =>
            <span key={i} className={count > 85 || !count ? 'text-rose-700 font-semibold' : ''}> {i + 1}. {count}/85　</span>)}</span>}
        </div>}
        {(failedPath || errorMessage) && <div className="paper-error" role="alert">
          {failedPath ? <><span>{failedPath} 未保存：{saveErrors[failedPath]}</span>
            <button type="button" onClick={() => openSource(failedPath)}>查看文件</button>
            <button type="button" onClick={() => void useProjectStore.getState().savePaperFileNow(failedPath)}>重试保存</button></> :
            <><span>{errorMessage}</span><button type="button" aria-label="关闭错误提示" onClick={() => useProjectStore.setState({ errorMessage: null })}><X size={14} /></button></>}
        </div>}
        {syncNotice && <div className={`paper-sync-notice ${syncNotice.error ? 'is-error' : ''}`} role={syncNotice.error ? 'alert' : 'status'}>{syncNotice.message}</div>}
        {!hasPaper ? (
          <div className="paper-empty-workspace">
            <div className="paper-empty-icon"><FileText size={27} strokeWidth={1.4} /></div>
            <h1>专注写好你的论文</h1>
            <p>从论文模板开始，或打开已有 LaTeX 项目。<br />源码与 PDF 在这里并排呈现。</p>
            <div><button type="button" className="paper-compile-button" onClick={() => setPickerOpen(true, 'create_template')}><Plus size={14} />新建论文</button>
              <button type="button" className="paper-secondary-button" onClick={() => setPickerOpen(true, 'import_paper')}><FolderInput size={14} />导入已有论文</button></div>
          </div>
        ) : (
          <div className={`paper-desk ${resizing ? 'is-resizing' : ''}`} ref={splitRef}>
            <div className="paper-source" style={{ display: viewMode === 'preview' ? 'none' : undefined, flexBasis: viewMode === 'both' ? `${sourceWidth}%` : '100%' }}>
              <div className="paper-file-tabs" role="tablist" aria-label="已打开文件">
                {tabs.map((path, index) => <div key={path} ref={path === activePaperFilePath ? activeTab : undefined} className={`paper-tab ${path === activePaperFilePath ? 'is-active' : ''}`}>
                  <button type="button" role="tab" aria-selected={path === activePaperFilePath} title={path} onClick={() => void openPaperFile(path)}><FileCode2 size={13} /><span>{path.split('/').pop()}</span>{paperDirtyFiles[path] && <span className="paper-dirty-dot" />}</button>
                  {tabs.length > 1 && <button type="button" className="paper-tab-close" title={`关闭 ${path}`} onClick={() => {
                    useStudioStore.setState({ tabs: tabs.filter((p) => p !== path) });
                    if (path === activePaperFilePath) void openPaperFile(tabs[index + 1] ?? tabs[index - 1]);
                  }}><X size={11} /></button>}
                </div>)}
              </div>
              <div className="paper-editor-host" onMouseDownCapture={(event) => {
                if (event.button !== 0 || !(event.ctrlKey || event.metaKey) || !(event.target instanceof Element)) return;
                const element = event.target.closest<HTMLElement>('[data-figure-start]');
                if (!element) return;
                const link = references.find((item) => item.from === Number(element.dataset.figureStart));
                const view = editorRef.current;
                if (!link || !view || view.state.doc.toString() !== editorText) return;
                event.preventDefault();
                event.stopPropagation();
                view.dispatch({ selection: { anchor: link.from } });
                void editFigure(link.source, link);
              }} onScrollCapture={(event) => {
                const view = editorRef.current;
                if (!view || event.target !== view.scrollDOM || editorPath.current !== activePaperFilePath || !view.scrollDOM.clientHeight) return;
                const { anchor, head } = view.state.selection.main;
                positions.set(activePaperFilePath, { anchor, head, scrollTop: view.scrollDOM.scrollTop });
              }}>
                <CodeMirror key={`${projectDir}:${activePaperFilePath}`} value={source} height="100%" extensions={editorExtensions} readOnly={readOnly}
                  aria-label={`论文源码 ${activePaperFilePath}`} placeholder="在这里编写 LaTeX…"
                  basicSetup={{ foldGutter: false, highlightActiveLine: true, lineNumbers: true }}
                  onCreateEditor={(view) => { editorRef.current = view; editorPath.current = activePaperFilePath; }}
                  onUpdate={(update) => {
                    if (!update.selectionSet && !update.docChanged) return;
                    const offset = update.state.selection.main.head;
                    const line = update.state.doc.lineAt(offset);
                    positions.set(activePaperFilePath, {
                      head: offset, anchor: update.state.selection.main.anchor, scrollTop: update.view.scrollDOM.scrollTop,
                    });
                    setLastPaperCursorOffset(offset); setCursor({ line: line.number, column: offset - line.from + 1 });
                  }}
                  onChange={(value) => { if (!readOnly) updatePaperFileContent(activePaperFilePath, value); }} />
              </div>
              <div className="paper-source-status">
                {activeReference ? <button type="button" className="figure-edit-at-cursor" title={`画布编辑 ${activeReference.source}`}
                  onClick={() => void editFigure(activeReference.source, activeReference)}>
                  <PenTool size={12} />编辑此图 · {activeReference.format}
                </button> : <><span>LaTeX</span><span>{readOnly ? '只读' : 'UTF-8'}</span></>}
                <span className="paper-command-spacer" /><span>行 {cursor.line}，列 {cursor.column}</span>
              </div>
            </div>
            {viewMode === 'both' && <div className="paper-resize-handle" role="separator" aria-label="调整源码与 PDF 的宽度" title="拖动调整分屏，双击恢复默认宽度" onDoubleClick={() => setSourceWidth(54)} aria-orientation="vertical" tabIndex={0}
              aria-valuemin={30} aria-valuemax={75} aria-valuenow={Math.round(sourceWidth)}
              onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setSourceWidth(sourceWidth + (e.key === 'ArrowLeft' ? -2 : 2)); } }}
              onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setResizing(true); }}
              onPointerMove={(e) => { if (!resizing || !splitRef.current) return; const rect = splitRef.current.getBoundingClientRect(); setSourceWidth(Math.min(75, Math.max(30, (e.clientX - rect.left) / rect.width * 100))); }}
              onPointerUp={(e) => { setResizing(false); if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
              onLostPointerCapture={() => setResizing(false)} />}
            {viewMode === 'both' && <div className="paper-synctex-controls" style={{ left: `${sourceWidth}%` }} role="group" aria-label="源码与 PDF 双向定位">
              <button type="button" aria-label="在 PDF 中定位当前源码位置"
                title={syncUnavailable || '在 PDF 中定位当前源码位置'} disabled={!canSync || syncBusy || !/\.tex$/i.test(activePaperFilePath)}
                onMouseDown={(e) => e.preventDefault()} onClick={() => void locatePdf()}>
                {syncBusy ? <Loader2 size={14} className="animate-spin" /> : <ArrowRight size={14} />}
              </button>
              <button type="button" aria-label="在源码中定位当前 PDF 位置"
                title={syncUnavailable || '在源码中定位当前 PDF 位置（也可 Ctrl/⌘ + 点击 PDF）'} disabled={!canSync || syncBusy}
                onClick={() => void locateSource()}><ArrowLeft size={14} /></button>
            </div>}
            <div className="paper-preview" style={{ display: viewMode === 'source' ? 'none' : undefined }}>
              <div className="paper-preview-header">
                <FileText size={14} /><span className="paper-truncate">PDF 预览</span><span className="paper-command-spacer" />
                {issues.length > 0 && <button type="button" className="figure-issue-filter"
                  title={issues.slice(0, 6).map(({ group, warnings }) => `${group.source.fileName}：${warnings.join('、')}`).join('\n')}
                  onClick={() => {
                    setFilter('');
                    useStudioStore.setState({ focused: false, navigationOpen: true, paperTab: 'figures', reviewOnly: true });
                  }}>{issues.length} 张图待核对</button>}
                <button type="button" className="paper-icon-button" title="内置 TeX 引擎" onClick={() => openSettings('editor')}><Settings size={14} /></button>
              </div>
              <div className="paper-preview-content">
                {pdfPath && projectDir ? <Suspense fallback={<div className="paper-preview-empty">正在加载 PDF…</div>}>
                  <PaperPdfPreview key={`${projectDir}:${pdfPath}:${pdfBuild ?? 'existing'}`} ref={pdfRef} projectDir={projectDir} pdfPath={pdfPath} position={pdf}
                    onReadyChange={setPdfReady} onReverseSync={(point) => void locateSource(point)} />
                </Suspense> : <div className="paper-preview-empty">
                  <div className="paper-preview-page"><FileText size={30} strokeWidth={1.2} /><span /><span /><span /></div>
                  <h2>{isCompiling ? '正在编译论文' : compileResult ? '未能生成 PDF' : '预览论文排版'}</h2>
                  <p>{isCompiling ? '正在调用内置 TeX 引擎，请稍候。' : compileResult ? '检查下方编译日志后重试。' : '自动保存修改后，编译主稿。'}</p>
                  {!isCompiling && <button type="button" className="paper-build-shortcut" onClick={() => void compilePaper()}>
                    <Play size={13} />{compileResult ? '重新编译' : '编译主稿'}<kbd>Ctrl ↵</kbd>
                  </button>}
                </div>}
              </div>
              {compileResult && <div className={`paper-build-result ${compileResult.ok ? 'is-success' : 'is-error'}`} role="status">{compileResult.message}</div>}
              {cleanNotice && !isCompiling && <div className="paper-build-result is-success" role="status">{cleanNotice}</div>}
              {showLogs && compileResult?.logExcerpt && <pre className="paper-build-log">{compileResult.logExcerpt}</pre>}
              <div className="paper-preview-status"><span className={isCompiling ? 'paper-dirty-dot' : 'paper-status-dot'} /><span>{isCompiling ? (pdfPath ? '编译中 · 显示旧版' : '正在编译') : compileResult ? (compileResult.ok ? (pdfStale ? '源码已更改 · 请重新编译' : '编译完成') : pdfPath ? '编译失败 · 显示旧版' : '未生成 PDF') : savedPdf ? '已有 PDF · 未核对源码' : '等待编译'}</span><span className="paper-command-spacer" />
                <button type="button" disabled={!compileResult?.logExcerpt} onClick={() => setShowLogs(!showLogs)}>{showLogs ? '收起日志' : '编译日志'}</button><span>{engineLabel}</span></div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
