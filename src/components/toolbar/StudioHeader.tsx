import React from 'react';
import {
  AlertCircle, Check, ChevronDown, FileText, Focus, FolderOpen, Loader2, PenTool,
  Search, Settings, Sparkles, X,
} from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { saveWorkspace, toggleFocus, useStudioStore } from '../../store/useStudioStore';
import { useAgentStore } from '../../store/useAgentStore';

const SaveIndicator: React.FC = () => {
  const paper = useProjectStore((s) => s.workbenchMode === 'paper');
  const dirty = useProjectStore((s) => paper ? Object.values(s.paperDirtyFiles).some(Boolean)
    : s.saveStatus === 'saving' || s.saveStatus === 'dirty');
  const error = useProjectStore((s) => paper ? Object.values(s.paperSaveErrors)[0]
    : s.saveStatus === 'error' ? s.errorMessage || '保存失败' : null);
  return <button type="button" className={`studio-save ${error ? 'has-error' : dirty ? 'is-saving' : ''}`}
    title={error || '点击立即保存 · Ctrl+S'} onClick={() => void saveWorkspace()}>
    {error ? <AlertCircle /> : dirty ? <Loader2 className="animate-spin" /> : <Check />}
    {error ? '保存失败 · 重试' : dirty ? '保存中' : '已保存'}
  </button>;
};

export const StudioHeader: React.FC = () => {
  const mode = useProjectStore((s) => s.workbenchMode);
  const dir = useProjectStore((s) => s.projectDir);
  const name = useProjectStore((s) => s.projectName);
  const focused = useStudioStore((s) => s.focused);
  const collapsed = useWorkspaceStore((s) => s.isAgentPanelCollapsed);
  const streaming = useAgentStore((s) => s.isStreaming);
  return <header className="studio-header">
    <div className="studio-project">
      <div className="studio-brand"><img src="/icon.svg" alt="" />AgenTikZ</div>
      <button type="button" className="studio-project-button" title={dir ? `${dir} · 切换项目 (Ctrl+O)` : '打开项目 (Ctrl+O)'}
        onClick={() => useProjectStore.getState().setPickerOpen(true)}>
        <FolderOpen /><span>{dir ? name : '打开项目'}</span><ChevronDown size={13} />
      </button>
      {dir ? <SaveIndicator /> : mode === 'figure' && <span className="studio-temporary">临时画布</span>}
    </div>
    <nav aria-label="工作区" className="studio-modes">
      {([
        { id: 'paper', label: '论文', Icon: FileText },
        { id: 'figure', label: '绘图', Icon: PenTool },
      ] as const).map(({ id, label, Icon }, index) => <button type="button" key={id}
        aria-pressed={mode === id} title={`${label}工作区 · Alt+${index + 1}`}
        onClick={() => useProjectStore.getState().setWorkbenchMode(id)}>
        <Icon />{label}
      </button>)}
    </nav>
    <div className="studio-utilities">
      <button type="button" className="studio-find" title="查找文件、配图和操作 (Ctrl+K)" aria-label="快速查找"
        onClick={() => useStudioStore.setState({ quickOpen: true })}>
        <Search /><span>快速查找</span><kbd>Ctrl K</kbd>
      </button>
      <button type="button" aria-pressed={focused} title="隐藏两侧面板，保留工作位置 (F8)" onClick={toggleFocus}>
        <Focus /><span>{focused ? '退出专注' : '专注'}</span>
      </button>
      <button type="button" title="项目助手 · Ctrl+L 聚焦输入框" aria-pressed={!focused && !collapsed} onClick={() => {
        useStudioStore.setState({ focused: false });
        useWorkspaceStore.getState().setAgentPanelCollapsed(!focused && !collapsed);
      }}>
        {streaming ? <Loader2 className="animate-spin" /> : <Sparkles />}<span>助手</span>
      </button>
      <button type="button" title="设置 (Ctrl+,)" aria-label="设置" onClick={() => useSettingsStore.getState().openSettings('general')}>
        <Settings />
      </button>
    </div>
  </header>;
};

export const StudioFeedback: React.FC = () => {
  const notice = useStudioStore((s) => s.notice);
  const error = useProjectStore((s) => s.figureInsertionError);
  const exported = useProjectStore((s) => s.lastExportedNotice);
  const message = notice?.message || error || exported;
  if (!message) return null;
  const failed = notice ? notice.error : !!error;
  return <div role={failed ? 'alert' : 'status'} className={`studio-feedback no-print ${failed ? 'is-error' : ''}`}>
    {failed ? <AlertCircle size={16} /> : <Check size={16} />}
    <span>{message}</span>
    <button type="button" aria-label="关闭提示" onClick={() => {
      if (notice) useStudioStore.setState({ notice: null });
      else useProjectStore.setState({ figureInsertionError: null, lastExportedNotice: null });
    }}><X size={14} /></button>
  </div>;
};
