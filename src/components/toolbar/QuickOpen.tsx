import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, FileText, PenTool, Search, Zap } from 'lucide-react';
import { roleNames } from '../../core/paper/existing-paper';
import { searchEntries, type SearchEntry, type SearchKind } from '../../core/paper/quick-search';
import { useProjectStore } from '../../store/useProjectStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { compileManuscript, openDrawing, openSource, saveWorkspace, toggleFocus, useStudioStore } from '../../store/useStudioStore';

interface Item extends SearchEntry { run: () => void; shortcut?: string }
const icons = { file: FileText, drawing: PenTool, action: Zap };
const scopes = { all: '全部', file: '论文文件', drawing: '绘图画布', action: '操作' };

export const QuickOpen: React.FC = () => {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [scope, setScope] = useState<SearchKind | 'all'>('all');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const files = useProjectStore((s) => s.paperFiles);
  const canvases = useProjectStore((s) => s.canvases);
  const mode = useProjectStore((s) => s.workbenchMode);
  const focused = useStudioStore((s) => s.focused);

  const items = useMemo(() => {
    const project = useProjectStore.getState();
    const actions: Item[] = [
      { kind: 'action', label: '导入已有论文', detail: '扫描本地 LaTeX 项目', run: () => project.setPickerOpen(true, 'import_paper') },
      { kind: 'action', label: '打开项目', detail: '最近项目和本地文件夹', shortcut: 'Ctrl O', run: () => project.setPickerOpen(true) },
      { kind: 'action', label: '新建论文', detail: '空白文档或模板', run: () => project.setPickerOpen(true, 'create_template') },
      { kind: 'action', label: focused ? '退出专注' : '专注模式', detail: '切换两侧面板', shortcut: 'F8', run: toggleFocus },
      { kind: 'action', label: '保存', detail: mode === 'paper' ? '保存全部已修改文件' : '保存当前配图', shortcut: 'Ctrl S', run: saveWorkspace },
      { kind: 'action', label: '设置', detail: '编辑器、TeX 与 Agent', shortcut: 'Ctrl ,', run: () => useSettingsStore.getState().openSettings('general') },
    ];
    if (files.some((file) => file.category === 'main' || file.category === 'section')) {
      actions.unshift(
        { kind: 'action', label: '编译论文 PDF', detail: '保存后编译主稿', shortcut: mode === 'paper' ? 'Ctrl ↵' : '', run: () => void compileManuscript() },
        { kind: 'action', label: '插入配图', detail: '选择图片和目标章节', run: () => project.setInsertFigureModalOpen(true) },
      );
    }
    if (mode === 'figure') {
      actions.unshift({ kind: 'action', label: '查看全部图元', detail: '适应画布大小', keywords: 'fit 缩放',
        run: () => useWorkspaceStore.getState().fitCanvasToContent(0.5) });
    }
    const sources: Item[] = files.filter((file) => file.role !== 'unreadable').map((file) => ({
      kind: 'file', label: file.fileName, detail: file.relativePath,
      keywords: file.category === 'main' ? '主稿 主文件' : file.role ? roleNames[file.role] : file.category,
      run: () => openSource(file.relativePath),
    }));
    const drawings: Item[] = canvases.map((canvas) => ({
      kind: 'drawing', label: canvas.name, detail: canvas.fileName, keywords: '画布 配图 TikZ',
      run: () => void openDrawing(canvas.fileName),
    }));
    const mainPath = files.find((f) => f.category === 'main')?.relativePath;
    const main = sources.find((file) => file.detail === mainPath);
    const rest = sources.filter((file) => file !== main);
    return [...(main ? [main] : []), ...drawings, ...actions, ...rest];
  }, [canvases, files, mode, focused]);
  const results = useMemo(() => searchEntries(items, query, scope).slice(0, 100), [items, query, scope]);
  const index = Math.max(0, Math.min(active, results.length - 1));
  const close = () => {
    dialog.current?.close();
    useStudioStore.setState({ quickOpen: false });
  };
  const run = (item: Item) => { close(); item.run(); };
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    input.current?.focus();
    return () => node.close();
  }, []);
  useEffect(() => {
    dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, results]);

  return <dialog ref={dialog} className="studio-quick-open" aria-label="快速查找" aria-modal="true"
    onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div>
      <div className="studio-quick-search">
        <Search size={19} />
        <input ref={input} aria-label="搜索文件、画布或操作" placeholder="搜索文件、配图或操作…" value={query}
          role="combobox" aria-controls="studio-results" aria-expanded aria-autocomplete="list"
          aria-activedescendant={results.length ? `studio-result-${index}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229 || !results.length) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              setActive((index + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
            } else if (e.key === 'Enter') run(results[index]);
            else return;
            e.preventDefault();
          }} />
        <button type="button" onClick={close} aria-label="关闭快速查找"><kbd>Esc</kbd></button>
      </div>
      <nav aria-label="搜索范围">{(Object.keys(scopes) as (keyof typeof scopes)[]).map((key) => (
        <button type="button" key={key} aria-pressed={scope === key}
          onClick={() => { setScope(key); setActive(0); input.current?.focus(); }}>{scopes[key]}</button>
      ))}</nav>
      <div className="studio-results" id="studio-results" role="listbox" aria-label="查找结果">
        {!results.length && <p>没有匹配项，试试更短的文件名或切换范围。</p>}
        {results.map((item, i) => {
          const Icon = icons[item.kind];
          return <button key={`${item.kind}:${item.detail}:${item.label}`} id={`studio-result-${i}`} type="button"
            role="option" aria-selected={i === index} tabIndex={-1} onClick={() => run(item)}>
            <Icon size={16} /><span>{item.label}<small>{item.detail}</small></span>
            {item.shortcut ? <kbd>{item.shortcut}</kbd> : scopes[item.kind]}<ChevronRight size={13} />
          </button>;
        })}
      </div>
      <footer><span>↑ ↓ 选择</span><span>Enter 打开</span><span>Esc 关闭</span></footer>
    </div>
  </dialog>;
};
