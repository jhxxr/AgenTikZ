import { useShallow } from 'zustand/react/shallow';
import React, { useState } from 'react';
import {
  FileText,
  Plus,
  Copy,
  Pencil,
  Trash2,
  Check,
  X,
  Sliders,
  List,
} from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { isPaperCanvas } from '../../core/paper/existing-paper';
import { confirmDeleteDrawing } from '../../store/useStudioStore';

export const CanvasTabsBar: React.FC = () => {
  const {
    canvases,
    activeCanvasFileName,
    switchCanvasFile,
    createNewCanvasFile,
    duplicateCurrentCanvasFile,
    renameCanvasFile,
  } = useProjectStore(useShallow((s) => ({
    canvases: s.canvases,
    activeCanvasFileName: s.activeCanvasFileName,
    switchCanvasFile: s.switchCanvasFile,
    createNewCanvasFile: s.createNewCanvasFile,
    duplicateCurrentCanvasFile: s.duplicateCurrentCanvasFile,
    renameCanvasFile: s.renameCanvasFile,
  })));

  const {
    isInspectorDrawerOpen,
    toggleInspectorDrawer,
  } = useWorkspaceStore(useShallow((s) => ({
    isInspectorDrawerOpen: s.isInspectorDrawerOpen,
    toggleInspectorDrawer: s.toggleInspectorDrawer,
  })));

  const [editingFileName, setEditingFileName] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const startRename = (fileName: string, currentName: string) => {
    setEditingFileName(fileName);
    setEditingTitle(currentName);
  };

  const commitRename = async () => {
    if (!editingFileName) return;
    const targetFile = editingFileName;
    const nextName = editingTitle.trim();
    setEditingFileName(null);
    if (nextName) {
      await renameCanvasFile(targetFile, nextName);
    }
  };

  const handleCreateCanvas = async () => {
    const nextIndex = canvases.length + 1;
    const name = `Fig ${nextIndex}`;
    const created = await createNewCanvasFile(name);
    if (created) startRename(created, name);
  };

  const activeTab = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    activeTab.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activeCanvasFileName]);

  return (
    <div className="studio-drawing-tabs h-11 bg-white border-b border-slate-200 px-2 flex items-center justify-between gap-1 shrink-0 select-none z-20">
      {/* Left: Unified Figure Tabs (figures/*.tikz) */}
      {canvases.length > 1 && <label className="relative rounded p-1 text-slate-600 hover:bg-white focus-within:ring-2 focus-within:ring-indigo-400">
        <List size={15} />
        <select aria-label="切换配图" title="切换配图" className="absolute inset-0 w-full cursor-pointer text-xs opacity-0"
          value={activeCanvasFileName} onChange={(event) => void switchCanvasFile(event.target.value)}>
          {canvases.map((item) => <option key={item.fileName} value={item.fileName}>
            {isPaperCanvas(item.fileName) ? item.fileName : item.name}
          </option>)}
        </select>
      </label>}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1 py-1">
        {canvases.map((canvas) => {
          const isActive = canvas.fileName === activeCanvasFileName;
          const isEditing = editingFileName === canvas.fileName;
          const stem = canvas.fileName.replace(/\.canvas\.json$/i, '');
          const original = isPaperCanvas(canvas.fileName);

          return (
            <div
              key={canvas.fileName}
              ref={isActive ? activeTab : undefined}
              role="tab" tabIndex={isEditing ? -1 : 0} aria-selected={isActive}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); void switchCanvasFile(canvas.fileName); }
                if (event.key === 'F2' && isActive && !original) startRename(canvas.fileName, canvas.name);
              }}
              onClick={() => {
                if (!isActive && !isEditing) {
                  void switchCanvasFile(canvas.fileName);
                }
              }}
              onDoubleClick={() => !original && startRename(canvas.fileName, canvas.name)}
              title={original ? `原图源：${canvas.fileName}（修改将保存到原文件）` : `${canvas.name}\n论文配图路径: figures/${stem}.tikz\n(双击可重命名)`}
              className={`group flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer shrink-0 border ${
                isActive
                  ? 'bg-blue-50 text-blue-700 font-semibold border-blue-100'
                  : 'bg-transparent hover:bg-slate-100 text-slate-600 border-transparent'
              }`}
            >
              <FileText
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? 'text-indigo-600' : 'text-slate-400'
                }`}
              />

              {isEditing ? (
                <div
                  className="flex items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="text"
                    aria-label="配图名称"
                    onFocus={(event) => event.target.select()}
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter') void commitRename();
                      if (e.key === 'Escape') setEditingFileName(null);
                    }}
                    autoFocus
                    className="w-32 px-1.5 py-0.5 text-xs bg-indigo-50/60 border border-indigo-300 rounded text-slate-800 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void commitRename()}
                    className="p-0.5 text-emerald-600 hover:bg-emerald-50 rounded"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingFileName(null)}
                    className="p-0.5 text-slate-400 hover:bg-slate-100 rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <>
                  <span className="max-w-[150px] truncate">{canvas.name}</span>
                  {isActive && !original && (
                    <div
                      className="flex items-center gap-0.5 ml-0.5 opacity-75 group-hover:opacity-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          startRename(canvas.fileName, canvas.name)
                        }
                        className="p-0.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700"
                        title="重命名配图"
                      >
                        <Pencil className="w-2.5 h-2.5" />
                      </button>
                      {canvases.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void confirmDeleteDrawing(canvas.fileName)}
                          className="p-0.5 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600"
                          title="删除此配图"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}

      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => void handleCreateCanvas()}
          className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-slate-600 hover:text-indigo-700 hover:bg-white/80 transition-colors shrink-0 cursor-pointer"
          title="新建配图" aria-label="新建配图"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void duplicateCurrentCanvasFile()}
          className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:bg-white/80 transition-colors shrink-0 cursor-pointer"
          title="创建当前配图的副本" aria-label="创建副本"
        >
          <Copy className="w-3 h-3" />
        </button>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={toggleInspectorDrawer}
          title="展开/收起画布属性、整图 Caption 与详细参数抽屉"
          className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[10.5px] font-medium transition-colors cursor-pointer ${
            isInspectorDrawerOpen
              ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
              : 'bg-white/80 hover:bg-white text-slate-600 border-slate-200/80'
          }`}
        >
          <Sliders className="w-3 h-3" />
          <span className="hidden md:inline">
            属性
          </span>
        </button>
      </div>
    </div>
  );
};
