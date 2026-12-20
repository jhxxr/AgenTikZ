import { useShallow } from 'zustand/react/shallow';
import React, { useEffect } from 'react';
import { TopToolbar } from './components/toolbar/TopToolbar';
import { LeftTabbedSidebar } from './components/sidebar/LeftTabbedSidebar';
import { InteractiveCanvas } from './components/canvas/InteractiveCanvas';
import {
  FloatingSelectionBar,
  PropertyPanel,
} from './components/inspector/PropertyPanel';
import { RightAgentPanel } from './components/agent/RightAgentPanel';
import { SettingsModal } from './components/settings/SettingsModal';
import { CanvasTabsBar } from './components/project/CanvasTabsBar';
import { LinkedFigureBar } from './components/project/LinkedFigureBar';
import { ProjectPickerModal } from './components/project/ProjectPickerModal';
import { PaperWorkspaceView } from './components/paper/PaperWorkspaceView';
import { InsertFigureModal } from './components/paper/InsertFigureModal';
import { useSettingsStore } from './store/useSettingsStore';
import { useProjectStore } from './store/useProjectStore';
import { useMcpStore } from './store/useMcpStore';
import { compileManuscript, saveWorkspace, toggleFocus, useStudioStore } from './store/useStudioStore';
import { QuickOpen } from './components/toolbar/QuickOpen';
import { StudioFeedback } from './components/toolbar/StudioHeader';
import './studio.css';

export const App: React.FC = () => {
  const { isOpen, openSettings, closeSettings } = useSettingsStore(useShallow((s) => ({
    isOpen: s.isOpen,
    openSettings: s.openSettings,
    closeSettings: s.closeSettings,
  })));
  const workbenchMode = useProjectStore((s) => s.workbenchMode);
  const focused = useStudioStore((s) => s.focused);
  const quickOpen = useStudioStore((s) => s.quickOpen);

  useEffect(() => {
    void useProjectStore.getState().initOnStartup();
    if ('__TAURI_INTERNALS__' in window) {
      void import('./core/mcp/runtime').then(({ ensureMcpRuntime }) => ensureMcpRuntime())
        .catch((error) => useMcpStore.setState({ error: String(error) }));
      void useMcpStore.getState().load();
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      const key = e.key.toLowerCase();
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      if (mod && key === ',' && isOpen) {
        e.preventDefault();
        closeSettings();
        return;
      }
      const project = useProjectStore.getState();
      if (isOpen || project.isPickerOpen || project.isInsertFigureModalOpen ||
          document.querySelector('[aria-modal="true"], dialog[open]')) {
        if (mod && ['s', 'o', 'k'].includes(key)) e.preventDefault();
        return;
      }
      if (mod && key === 'enter') {
        if (project.workbenchMode !== 'paper' || (e.target instanceof Element &&
            e.target.closest('aside, input, textarea, button, select, [role="menu"]'))) return;
        if (!e.repeat) void compileManuscript();
      } else if (mod && key === ',') openSettings('general');
      else if (mod && key === 's') { if (!e.repeat) void saveWorkspace(); }
      else if (mod && key === 'o') project.setPickerOpen(true);
      else if (mod && key === 'k') useStudioStore.setState({ quickOpen: true });
      else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (key === '1' || key === '2')) {
        project.setWorkbenchMode(key === '1' ? 'paper' : 'figure');
      } else if (key === 'f8' && !e.repeat) toggleFocus();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const exitFocus = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[aria-modal="true"], dialog[open], [role="menu"]')) {
        useStudioStore.setState({ focused: false });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keydown', exitFocus);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keydown', exitFocus);
    };
  }, [isOpen, openSettings, closeSettings]);

  return (
    <div className={`studio flex flex-col w-screen h-screen bg-slate-50 text-slate-900 overflow-hidden ${focused ? 'is-focused' : ''}`}>
      <TopToolbar />

      <div className="studio-body flex flex-1 min-h-0 w-full overflow-hidden">
        {workbenchMode === 'figure' && <LeftTabbedSidebar />}

        <main className="relative flex-1 h-full min-w-0 bg-slate-200/70 flex flex-row overflow-hidden shadow-sm">
          {workbenchMode === 'paper' ? (
            <PaperWorkspaceView />
          ) : (
            <div className="relative flex-1 h-full min-w-0 flex flex-col overflow-hidden">
              <CanvasTabsBar />
              <LinkedFigureBar />
              <div className="relative flex-1 min-h-0 w-full overflow-hidden flex flex-col">
                <FloatingSelectionBar />
                <InteractiveCanvas />
                <PropertyPanel />
              </div>
            </div>
          )}
        </main>

        <RightAgentPanel />
      </div>

      <SettingsModal />
      <ProjectPickerModal />
      <InsertFigureModal />
      {quickOpen && <QuickOpen />}
      <StudioFeedback />
    </div>
  );
};

export default App;

