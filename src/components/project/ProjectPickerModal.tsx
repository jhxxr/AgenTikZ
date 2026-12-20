import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AlertCircle, ArrowRight, Clock, FileText, FolderInput, FolderOpen, Loader2, PenTool, Plus, ScanSearch, Star, Trash2, X } from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';
import { guessJournal, type PaperChoice, type PaperScan } from '../../core/paper/existing-paper';
import { PaperTemplatePicker } from './PaperTemplatePicker';
import { ExistingPaperReview } from './ExistingPaperReview';
import './ProjectPickerModal.css';

export const ProjectPickerModal: React.FC = () => {
  const {
    isPickerOpen, pickerTab, setPickerOpen, projectDir, projectName, lastProjectDir,
    autoOpenLastProject, setAutoOpenLastProject, recentProjects, pickAndOpenDirectory,
    openProjectDirectory, initPaperWorkspace, togglePinRecentProject, removeRecentProject, errorMessage,
  } = useProjectStore(useShallow((s) => ({
    isPickerOpen: s.isPickerOpen, pickerTab: s.pickerTab, setPickerOpen: s.setPickerOpen,
    projectDir: s.projectDir, projectName: s.projectName, lastProjectDir: s.lastProjectDir,
    autoOpenLastProject: s.autoOpenLastProject, setAutoOpenLastProject: s.setAutoOpenLastProject,
    recentProjects: s.recentProjects, pickAndOpenDirectory: s.pickAndOpenDirectory,
    openProjectDirectory: s.openProjectDirectory, initPaperWorkspace: s.initPaperWorkspace,
    togglePinRecentProject: s.togglePinRecentProject, removeRecentProject: s.removeRecentProject,
    errorMessage: s.errorMessage,
  })));
  const [manualPath, setManualPath] = useState('');
  const panel = useRef<HTMLElement>(null);
  const [paperTitle, setPaperTitle] = useState('');
  const [folderName, setFolderName] = useState('');
  const [templateId, setTemplateId] = useState('blank');
  const [isOpening, setIsOpening] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [scan, setScan] = useState<PaperScan | null>(null);
  const [choice, setChoice] = useState<PaperChoice>({ mainFile: '', journal: 'general' });
  const busy = isOpening || templateBusy;
  const creating = pickerTab === 'create_template';
  const importing = pickerTab === 'import_paper';
  const desktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  useEffect(() => {
    if (!isPickerOpen) return;
    setScan(null);
    setManualPath(creating ? '' : projectDir || lastProjectDir || '');
  }, [isPickerOpen, creating, projectDir, lastProjectDir]);

  useEffect(() => {
    if (!isPickerOpen) return;
    const before = document.activeElement;
    panel.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true }); };
  }, [isPickerOpen]);

  useEffect(() => {
    if (!isPickerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape' && !busy) { event.preventDefault(); setPickerOpen(false); }
      if (event.key === 'Tab') {
        const controls = [...(panel.current?.querySelectorAll<HTMLElement>('button:enabled, input:enabled, select:enabled, textarea:enabled') ?? [])]
          .filter((item) => item.getClientRects().length > 0);
        const first = controls[0], last = controls.at(-1);
        if (!first) { event.preventDefault(); return; }
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if ((!event.shiftKey && document.activeElement === last) || !panel.current?.contains(document.activeElement)) {
          event.preventDefault(); first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isPickerOpen, busy, setPickerOpen]);

  if (!isPickerOpen) return null;

  const openRecent = async (path: string) => {
    setIsOpening(true);
    try { await openProjectDirectory(path); } finally { setIsOpening(false); }
  };
  const inspect = async (path: string) => {
    setScan(null);
    useProjectStore.setState({ errorMessage: null });
    const { invoke } = await import('@tauri-apps/api/core');
    const result = await invoke<PaperScan>('project_inspect_paper', { projectDir: path.trim() });
    setScan(result);
    setChoice({
      mainFile: result.mainFile,
      journal: result.journal ?? guessJournal(result.files.find((file) => file.relativePath === result.mainFile)),
    });
  };
  const browse = async () => {
    if (!creating && !importing) {
      setIsOpening(true);
      try { await pickAndOpenDirectory(); } finally { setIsOpening(false); }
      return;
    }
    if (desktop) {
      setIsOpening(true);
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const path = await invoke<string | null>('project_pick_directory', { initialDir: projectDir || lastProjectDir || null });
        if (path) {
          setManualPath(path);
          if (importing) await inspect(path);
        }
      } catch (error) { useProjectStore.setState({ errorMessage: String(error) }); }
      finally { setIsOpening(false); }
    } else {
      const path = window.prompt('输入存放论文的父文件夹路径（浏览器预览）', manualPath || 'E:/Papers');
      if (path) setManualPath(path);
    }
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !manualPath.trim()) return;
    setIsOpening(true);
    try {
      if (importing) {
        if (!desktop) return;
        if (!scan) await inspect(manualPath);
        else if (choice.mainFile) await openProjectDirectory(manualPath.trim(), { paperImport: choice, workbenchMode: 'paper' });
      } else if (creating) {
        const name = folderName.trim();
        if (!name || /[\\/:*?"<>|]/.test(name) || name === '.' || name === '..' || /[. ]$/.test(name)) {
          useProjectStore.setState({ errorMessage: '请输入有效的项目文件夹名称，不包含路径分隔符或特殊字符。' });
          return;
        }
        const target = `${manualPath.trim().replace(/[\\/]+$/, '')}/${name}`;
        await initPaperWorkspace(target, templateId, paperTitle.trim() || name);
      } else await openProjectDirectory(manualPath.trim());
    } catch (error) { useProjectStore.setState({ errorMessage: String(error) }); }
    finally { setIsOpening(false); }
  };
  const recents = [...recentProjects].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.lastOpenedAt - a.lastOpenedAt);

  return (
    <div className="project-picker-overlay" onClick={() => !busy && setPickerOpen(false)}>
      <section ref={panel} className="project-picker" role="dialog" aria-modal="true" aria-labelledby="project-picker-title" onClick={(e) => e.stopPropagation()}>
        <header className="project-picker-heading">
          <img className="project-picker-heading-icon" src="/icon.svg" alt="" />
          <div><h1 id="project-picker-title">{creating ? '新建论文' : importing ? '导入已有论文' : 'AgenTikZ 工作台'}</h1><p>{creating ? '选择模板，创建独立的论文项目。' : importing ? '选主稿所在的文件夹，无需改名或移动文件。' : '继续最近的项目，或从本地论文与配图开始。'}</p></div>
          <button type="button" className="project-picker-icon" disabled={busy} aria-label="关闭项目窗口" title="关闭 (Esc)" onClick={() => setPickerOpen(false)}><X size={17} /></button>
        </header>
        <nav className="project-picker-tabs" aria-label="项目操作">
          <button type="button" disabled={busy} aria-label="打开项目" aria-pressed={pickerTab === 'open'} onClick={() => setPickerOpen(true, 'open')}><FolderOpen /><span>打开项目<small>已有工作区或文件夹</small></span></button>
          <button type="button" disabled={busy} aria-label="导入已有论文" aria-pressed={importing} onClick={() => setPickerOpen(true, 'import_paper')}><FolderInput /><span>导入已有论文<small>识别主稿、文献和配图</small></span></button>
          <button type="button" disabled={busy} aria-label="新建论文" aria-pressed={creating} onClick={() => setPickerOpen(true, 'create_template')}><Plus /><span>新建论文<small>空白文档或作者模板</small></span></button>
        </nav>
        <div className="project-picker-body">
          {errorMessage && <p className="project-picker-error" role="alert"><AlertCircle size={15} />{errorMessage}</p>}
          <form id="project-picker-form" onSubmit={submit}>
            {creating && <>
              <div className="project-picker-fields">
                <label>项目名称<input autoFocus required value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="my-research-paper" disabled={busy} /></label>
                <label>论文标题<input value={paperTitle} onChange={(e) => setPaperTitle(e.target.value)} placeholder="空白论文使用此标题；官方模板请在主文件中修改" disabled={busy} /></label>
              </div>
              <PaperTemplatePicker value={templateId} onChange={setTemplateId} disabled={isOpening} onBusyChange={setTemplateBusy} />
            </>}
            <label className="project-picker-path-label" htmlFor="project-path">{creating ? '存放位置（父文件夹）' : importing ? '论文根目录' : '本地项目文件夹'}</label>
            <div className="project-picker-path">
              <input id="project-path" required value={manualPath} onChange={(e) => { setManualPath(e.target.value); setScan(null); }}
                placeholder={importing ? '例如 E:/Papers/my-article（包含主稿 .tex 和 figures/）' : '例如 E:/Papers'} disabled={busy || (importing && !desktop)} />
              <button type="button" onClick={() => void browse()} disabled={busy || (importing && !desktop)}><FolderOpen size={14} />{importing ? '选择文件夹' : '浏览'}</button>
            </div>
            {creating && <p className="project-picker-location">新项目：{manualPath.replace(/[\\/]+$/, '') || '所选文件夹'}/{folderName || '项目名称'}</p>}
            {importing && <fieldset disabled={busy}>
              {scan ? <ExistingPaperReview scan={scan} choice={choice} onChange={setChoice} /> :
                <div className="paper-import-empty">
                  <ScanSearch size={24} />
                  <strong>{desktop ? '先扫描，确认后再打开' : '请在 AgenTikZ 桌面版导入本地论文'}</strong>
                  <p>{desktop ? '识别主稿、译稿、Highlights、参考文献和 TikZ 图源。扫描只读，不运行 TeX。' : '浏览器预览不能通过本地路径读取或保存你的项目。'}</p>
                </div>}
            </fieldset>}
          </form>
          {pickerTab === 'open' && <div className="project-picker-recents">
            <h2><Clock size={13} />最近项目<span>{recents.length}</span></h2>
            {recents.length === 0 ? <p className="project-picker-no-recents">打开过的项目会保存在这里，方便下次继续。</p> : recents.map((project) => <div className="project-picker-recent" key={project.path}>
              <button type="button" disabled={busy} onClick={() => void openRecent(project.path)}><FileText size={17} /><span><strong>{project.name}</strong><small>{project.path}</small></span>{project.path === projectDir && <em>当前</em>}<ArrowRight size={13} /></button>
              <button type="button" className="project-picker-icon" disabled={busy} title={project.pinned ? '取消置顶' : '置顶项目'} onClick={() => togglePinRecentProject(project.path)}><Star size={13} fill={project.pinned ? 'currentColor' : 'none'} /></button>
              <button type="button" className="project-picker-icon" disabled={busy} title="从最近记录中移除" onClick={() => removeRecentProject(project.path)}><Trash2 size={13} /></button>
            </div>)}
          </div>}
          {!importing && <label className="project-picker-startup"><input type="checkbox" checked={autoOpenLastProject} onChange={(e) => setAutoOpenLastProject(e.target.checked)} />启动时恢复上次项目</label>}
        </div>
        <footer className="project-picker-footer">
          {pickerTab === 'open' && !projectDir ? <button type="button" className="project-draw-now" disabled={busy}
            title="直接进入临时画布，稍后可导出" onClick={() => { setPickerOpen(false); useProjectStore.getState().setWorkbenchMode('figure'); }}>
            <PenTool size={15} />直接绘图<ArrowRight size={13} />
          </button> : <span>{importing ? '在原目录打开 · 编辑会自动保存到原文件' : projectDir ? `当前：${projectName}` : '文件保存在你选择的本地目录'}</span>}
          <button type="button" className="project-picker-cancel" disabled={busy} onClick={() => setPickerOpen(false)}>取消</button>
          <button type="submit" form="project-picker-form" disabled={busy || !manualPath.trim() || (creating && !folderName.trim()) || (importing && (!desktop || (!!scan && !choice.mainFile)))} className="project-picker-submit">
            {isOpening ? <Loader2 size={13} className="animate-spin" /> : creating ? <Plus size={13} /> : importing && !scan ? <ScanSearch size={14} /> : <FolderOpen size={13} />}
            {isOpening ? '请稍候' : creating ? '创建论文' : importing ? scan ? '确认并打开论文' : '扫描目录' : '打开项目'}
          </button>
        </footer>
      </section>
    </div>
  );
};
