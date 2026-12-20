import { useShallow } from 'zustand/react/shallow';
import React, { useState, useEffect, useRef } from 'react';
import {
  CanvasTool,
  useWorkspaceStore,
} from '../../store/useWorkspaceStore';
import { StudioHeader } from './StudioHeader';
import { notify } from '../../store/useStudioStore';
import { useProjectStore } from '../../store/useProjectStore';
import { JOURNAL_THEMES } from '../../core/themes/journal-presets';
import { JournalThemeId } from '../../types/theme';
import {
  buildPaperFigureEnvironment,
  buildStandaloneLatexDocument,
} from '../../core/tex/document';
import { compileWorkspaceTexPreview } from '../../core/tex/preview';
import { resolveFigureSvgForExport } from '../../core/export/figure-svg';
import { CompileMenu, type CompileMenuAction } from '../tex/CompileMenu';
import { hasDrawableFigure } from '../../core/paper/figure-insertion';
import {
  exportCleanCanvasSvg,
  exportSvgStringPng,
} from '../../core/export/svg-exporter';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  ArrowUpRight,
  BarChart3,
  BookOpenText,
  Box,
  ChevronDown,
  CirclePlus,
  CornerDownRight,
  Download,
  Eye,
  FileCode2,
  FileText,
  Group,
  Image as ImageIcon,
  MousePointer,
  Palette,
  Play,
  Redo2,
  Sigma,
  Sparkles,
  Square,
  Undo2,
} from 'lucide-react';

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

const FigureTopToolbar: React.FC = () => {
  const {
    tikzCode, parsedDoc, activeTool, activeThemeId, selectedIds,
    previewMode, undoStack, redoStack, isCompilingTex,
    setActiveTool, setActiveTheme, setPreviewMode,
    undo, redo, alignSelectedNodes,
  } = useWorkspaceStore(useShallow((s) => ({
    tikzCode: s.tikzCode,
    parsedDoc: s.parsedDoc,
    activeTool: s.activeTool,
    activeThemeId: s.activeThemeId,
    selectedIds: s.selectedIds,
    previewMode: s.previewMode,
    undoStack: s.undoStack,
    redoStack: s.redoStack,
    isCompilingTex: s.isCompilingTex,
    setActiveTool: s.setActiveTool,
    setActiveTheme: s.setActiveTheme,
    setPreviewMode: s.setPreviewMode,
    undo: s.undo,
    redo: s.redo,
    alignSelectedNodes: s.alignSelectedNodes,
  })));
  const {
    projectDir,
    activeCanvasFileName,
    setInsertFigureModalOpen,
    quickInsertActiveFigureIntoPaper,
    isInsertingFigure,
    paperFiles,
    exportFileToProject,
  } = useProjectStore(useShallow((s) => ({
    projectDir: s.projectDir,
    activeCanvasFileName: s.activeCanvasFileName,
    setInsertFigureModalOpen: s.setInsertFigureModalOpen,
    quickInsertActiveFigureIntoPaper: s.quickInsertActiveFigureIntoPaper,
    isInsertingFigure: s.isInsertingFigure,
    paperFiles: s.paperFiles,
    exportFileToProject: s.exportFileToProject,
  })));

  const stem = activeCanvasFileName.split('/').pop()?.replace(/\.(canvas\.json|tex|tikz)$/i, '') || 'figure';
  const linkedTex = /\.tex$/i.test(activeCanvasFileName);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showExportMenu) return;
    const handler = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowExportMenu(false);
        exportMenuRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', handler);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', handler);
      document.removeEventListener('keydown', escape);
    };
  }, [showExportMenu]);

  const toolGroups: Array<{
    label: string;
    tools: Array<{ id: CanvasTool; label: string; icon: React.ReactNode; tip: string }>;
  }> = [
    {
      label: '基础',
      tools: [
        { id: 'select', label: '选择', icon: <MousePointer className="w-3.5 h-3.5" />, tip: '选择与拖拽 · V / Shift 多选' },
        { id: 'edge', label: '连线', icon: <ArrowUpRight className="w-3.5 h-3.5" />, tip: '依次点击两个节点创建箭头 · E' },
        { id: 'residual', label: '残差', icon: <CornerDownRight className="w-3.5 h-3.5" />, tip: '正交残差旁路跳线' },
      ],
    },
    {
      label: '模块',
      tools: [
        { id: 'node', label: '网络层', icon: <Square className="w-3.5 h-3.5" />, tip: '添加神经网络层 · N' },
        { id: 'mha', label: '注意力', icon: <Sparkles className="w-3.5 h-3.5" />, tip: 'Multi-Head Attention' },
        { id: 'cuboid', label: '3D', icon: <Box className="w-3.5 h-3.5" />, tip: '3D 特征图 (C×H×W)' },
        { id: 'op_circle', label: '算子', icon: <CirclePlus className="w-3.5 h-3.5" />, tip: '算子圆节点' },
        { id: 'container', label: '分组', icon: <Group className="w-3.5 h-3.5" />, tip: '虚线分组框' },
      ],
    },
    {
      label: '标注',
      tools: [
        { id: 'math', label: '公式', icon: <Sigma className="w-3.5 h-3.5" />, tip: 'LaTeX 公式' },
        { id: 'caption', label: '图注', icon: <BookOpenText className="w-3.5 h-3.5" />, tip: '子图图注' },
        { id: 'chart', label: '图表', icon: <BarChart3 className="w-3.5 h-3.5" />, tip: 'PGFPlots 数据图表' },
      ],
    },
  ];

  const handleCompileTex = async () => {
    if (previewMode !== 'interactive') {
      setPreviewMode('interactive');
      return;
    }
    setPreviewMode('tex_split');
    if (useWorkspaceStore.getState().isCompilingTex) return;
    await compileWorkspaceTexPreview();
  };

  const handleCompileMenu = async (action: CompileMenuAction) => {
    const workspace = useWorkspaceStore.getState();
    if (workspace.isCompilingTex) return;
    if (action === 'clean_only') {
      workspace.setCompiledSvg(null, null);
      setPreviewMode('interactive');
      notify('已清空配图预览缓存');
      return;
    }
    setPreviewMode('tex_split');
    await compileWorkspaceTexPreview();
  };

  const getFigureSvg = () => resolveFigureSvgForExport(() => {
    const svgEl = document.getElementById('agentikz-canvas-svg') as SVGSVGElement | null;
    return svgEl ? exportCleanCanvasSvg(svgEl) : null;
  });

  const handleExportSvg = async () => {
    const svg = await getFigureSvg();
    if (!svg) { setShowExportMenu(false); notify('未能生成图像，请检查 TeX 对照或图源。', true); return; }
    triggerFileDownload(`${stem}.svg`, svg, 'image/svg+xml;charset=utf-8');
    setShowExportMenu(false);
  };

  const handleExportPng = async () => {
    const svg = await getFigureSvg();
    if (!svg) { setShowExportMenu(false); notify('未能生成图像，请检查 TeX 对照或图源。', true); return; }
    setShowExportMenu(false);
    try {
      const pngBlob = await exportSvgStringPng(svg, 3);
      const url = URL.createObjectURL(pngBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${stem}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      notify('PNG 导出失败：' + String(err), true);
    }
  };

  const handleProjectExportTikz = async () => {
    setShowExportMenu(false);
    await exportFileToProject(`${stem}.tikz`, tikzCode, false);
  };

  const handleProjectExportSvg = async () => {
    const svg = await getFigureSvg();
    if (!svg) { setShowExportMenu(false); notify('未能生成图像，请检查 TeX 对照或图源。', true); return; }
    setShowExportMenu(false);
    await exportFileToProject(`${stem}.svg`, svg, false);
  };

  const handleProjectExportPng = async () => {
    const svg = await getFigureSvg();
    if (!svg) { setShowExportMenu(false); notify('未能生成图像，请检查 TeX 对照或图源。', true); return; }
    setShowExportMenu(false);
    try {
      const pngBlob = await exportSvgStringPng(svg, 3);
      const base64Data = await blobToBase64(pngBlob);
      await exportFileToProject(`${stem}.png`, base64Data, true);
    } catch (err) {
      notify('PNG 导出失败：' + String(err), true);
    }
  };

  return (
    <div className="drawing-toolbar no-print" role="toolbar" aria-label="绘图工具">
      <div className="drawing-history">
        <button onClick={undo} disabled={!undoStack.length} title="撤销 (Ctrl+Z)" aria-label="撤销"><Undo2 /></button>
        <button onClick={redo} disabled={!redoStack.length} title="重做 (Ctrl+Shift+Z)" aria-label="重做"><Redo2 /></button>
      </div>
      <div className="drawing-tools">
          {toolGroups.map((group, gi) => (
            <React.Fragment key={group.label}>
              {gi > 0 && <div className="w-px h-5 bg-slate-200/60 mx-0.5" />}
              {group.tools.map((t) => {
                const active = activeTool === t.id;
                return (
                  <button type="button" key={t.id} aria-pressed={active} aria-label={t.label} title={t.tip}
                    onClick={() => {
                      setActiveTool(active ? 'select' : t.id);
                      document.querySelector<HTMLElement>('[data-canvas-workbench]')?.focus({ preventScroll: true });
                    }}>
                    {t.icon}<span>{t.label}</span>
                  </button>
                );
              })}
            </React.Fragment>
          ))}

          {selectedIds.length >= 2 && (
            <>
              <div className="w-px h-5 bg-slate-200/60 mx-0.5" />
              <button onClick={() => alignSelectedNodes('align_x')} className="p-1.5 rounded-lg text-blue-600 bg-blue-50 hover:bg-blue-100 transition-colors" title="水平对齐">
                <AlignCenterHorizontal className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => alignSelectedNodes('align_y')} className="p-1.5 rounded-lg text-blue-600 bg-blue-50 hover:bg-blue-100 transition-colors" title="垂直对齐">
                <AlignCenterVertical className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      <div className="drawing-actions">
        {/* 1-Click Split-Button: Direct Insert at Cursor + Advanced Dropdown */}
        <div className="drawing-insert">
          <button
            type="button"
            onClick={() => linkedTex ? setInsertFigureModalOpen(true) : void quickInsertActiveFigureIntoPaper()}
            disabled={isInsertingFigure || !projectDir || !paperFiles.some((file) => /\.tex$/i.test(file.relativePath)) || !hasDrawableFigure(tikzCode)}
            title={!projectDir || !paperFiles.some((file) => /\.tex$/i.test(file.relativePath)) ? '请先打开或新建论文；右侧箭头可打开插图设置'
              : !hasDrawableFigure(tikzCode) ? '当前画布为空，请先绘图或通过右侧箭头选择已有图片'
              : linkedTex ? '选择对应的 PDF 或 PNG 插入论文，不嵌套完整的 TeX 文档'
              : '保存当前配图后插入目标章节的安全位置；重复点击只定位已有配图'}
            className="flex items-center gap-1 pl-2.5 pr-2 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer disabled:opacity-40"
          >
            <BookOpenText className="w-3.5 h-3.5 text-indigo-600" />
            <span>{isInsertingFigure ? '插入中…' : linkedTex ? '插入配图…' : '插入论文'}</span>
          </button>
          <button
            type="button"
            onClick={() => setInsertFigureModalOpen(true)}
            disabled={isInsertingFigure}
            title="展开高级插图设置（切换单双栏、\includegraphics 外部图模式、自定义 Caption）"
            className="px-1.5 py-1.5 border-l border-indigo-200/80 text-indigo-600 hover:bg-indigo-100 transition-colors cursor-pointer"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
        </div>

        <div className="drawing-theme" title="绘图配色方案">
          <Palette className="w-3.5 h-3.5 text-slate-400" />
          <select aria-label="绘图配色方案" value={activeThemeId} onChange={(e) => setActiveTheme(e.target.value as JournalThemeId)}
            className="text-[11px] font-medium text-slate-700 bg-transparent focus:outline-none cursor-pointer pr-1">
            {Object.values(JOURNAL_THEMES).map((th) => (
              <option key={th.id} value={th.id}>{th.venueBadge}</option>
            ))}
          </select>
        </div>

        <div className="flex items-stretch">
          <button onClick={handleCompileTex} title="打开或关闭 TeX 精确对照，不影响画布编辑"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-l-lg text-[11px] font-medium border transition-all cursor-pointer ${
              previewMode !== 'interactive'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 shadow-sm'
                : 'bg-white/70 text-slate-600 border-slate-200/70 hover:bg-white shadow-sm'
            }`}>
            {previewMode !== 'interactive' ? <Eye className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{previewMode !== 'interactive' ? '收起对照' : isCompilingTex ? '编译中…' : 'TeX 对照'}</span>
          </button>
          <CompileMenu figure disabled={isCompilingTex} onAction={(action) => void handleCompileMenu(action)}
            buttonClassName="flex h-full items-center px-1.5 rounded-r-lg border border-l-0 border-slate-200/70 bg-white/70 text-slate-600 hover:bg-white shadow-sm cursor-pointer" />
        </div>

        <div className="relative" ref={exportMenuRef}>
          <button type="button" aria-expanded={showExportMenu} onClick={() => setShowExportMenu(!showExportMenu)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-all cursor-pointer">
            <Download className="w-3.5 h-3.5" />
            <span>导出</span>
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>

          {showExportMenu && (
            <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200/80 rounded-xl shadow-xl py-2 z-40 text-xs overflow-y-auto max-h-[calc(100vh-128px)]">
              {projectDir && (
                <>
                  <div className="px-3.5 py-1.5 text-[10px] font-semibold text-blue-600 uppercase tracking-wider bg-blue-50/50">
                    一键导出至项目目录 (agentikzfile/export/)
                  </div>
                  {[
                    {
                      icon: <FileCode2 className="w-4 h-4 text-blue-600" />,
                      title: `${stem}.tikz (TikZ 源码)`,
                      desc: '直接保存到 agentikzfile/export/ 供论文 \\input',
                      action: () => void handleProjectExportTikz(),
                    },
                    {
                      icon: <ImageIcon className="w-4 h-4 text-amber-500" />,
                      title: `${stem}.svg (无背景纯矢量图)`,
                      desc: '直接保存纯矢量 SVG 到项目导出目录',
                      action: () => void handleProjectExportSvg(),
                    },
                    {
                      icon: <ImageIcon className="w-4 h-4 text-rose-500" />,
                      title: `${stem}.png (300DPI 高清位图)`,
                      desc: '直接保存高清透明 PNG 到项目导出目录',
                      action: () => void handleProjectExportPng(),
                    },
                  ].map((item, i) => (
                    <button
                      key={`proj-${i}`}
                      onClick={item.action}
                      className="w-full text-left px-3.5 py-2 hover:bg-blue-50/60 flex items-center gap-2.5 text-slate-700 transition-colors cursor-pointer"
                    >
                      {item.icon}
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 truncate">{item.title}</div>
                        <div className="text-[10px] text-slate-400 truncate">{item.desc}</div>
                      </div>
                    </button>
                  ))}
                  <div className="my-1.5 border-t border-slate-100" />
                </>
              )}

              <div className="px-3.5 py-1.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                另存为下载文件
              </div>
              {[
                { icon: <FileCode2 className="w-4 h-4 text-blue-500" />, title: 'TikZ 代码 (.tikz)', desc: '可直接 \\input 嵌入论文',
                  action: () => { triggerFileDownload(`${stem}.tikz`, tikzCode, 'text/plain;charset=utf-8'); setShowExportMenu(false); } },
                { icon: <BookOpenText className="w-4 h-4 text-indigo-500" />, title: 'Figure 环境 (.tex)', desc: '含 \\caption + \\label',
                  action: () => { triggerFileDownload(`${stem}-env.tex`, buildPaperFigureEnvironment(tikzCode, parsedDoc.figureCaption, parsedDoc.figureLabel), 'text/plain;charset=utf-8'); setShowExportMenu(false); } },
                { icon: <FileText className="w-4 h-4 text-emerald-500" />, title: 'Standalone 文档 (.tex)', desc: '含导言区与色彩宏',
                  action: () => { triggerFileDownload(`${stem}-standalone.tex`, buildStandaloneLatexDocument(tikzCode, activeThemeId), 'text/plain;charset=utf-8'); setShowExportMenu(false); } },
                { icon: <ImageIcon className="w-4 h-4 text-amber-500" />, title: '矢量图 (.svg)', desc: '无网格透明背景 · 纯矢量公式',
                  action: handleExportSvg },
                { icon: <ImageIcon className="w-4 h-4 text-rose-500" />, title: '高清位图 (.png)', desc: '300DPI 透明背景 · PPT/文档即插即用',
                  action: handleExportPng },
                { icon: <Download className="w-4 h-4 text-purple-500" />, title: '打印 PDF (.pdf)', desc: '高清论文插图',
                  action: () => { setShowExportMenu(false); window.print(); } },
              ].map((item, i) => (
                <button key={i} onClick={item.action}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 transition-colors cursor-pointer">
                  {item.icon}
                  <div>
                    <div className="font-medium text-slate-800">{item.title}</div>
                    <div className="text-[10px] text-slate-400">{item.desc}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
};

export const TopToolbar: React.FC = () => {
  const mode = useProjectStore((s) => s.workbenchMode);
  return <><StudioHeader />{mode === 'figure' && <FigureTopToolbar />}</>;
};
