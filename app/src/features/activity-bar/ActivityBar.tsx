import React from 'react';
import { useWorkbenchStore } from '../../store/useWorkbenchStore';
import { useTerminalStore } from '../terminal/useTerminalStore';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../locales';
import { useGlobalSearchStore } from '../global-search/useGlobalSearchStore';
import { useServicesStore } from '../services/useServicesStore';
import { getWorkspaceRunningServiceIds } from '../services/serviceWindowScope';
import {
  LayoutDashboard,
  GitCommit,
  Files,
  Terminal,
  Settings,
  Search,
  Server,
  Braces,
} from 'lucide-react';

export function ActivityBar() {
  const { workbenchMode, setWorkbenchMode } = useWorkbenchStore();
  const { isTerminalOpen, toggleTerminal } = useTerminalStore();
  const setIsSettingsModalOpen = useAppStore((state) => state.setIsSettingsModalOpen);
  const projects = useAppStore((state) => state.projects);
  // Pure workspace-scoped count selector: isolates badge from services running in other windows
  const runningServicesCount = useServicesStore(
    (state) => getWorkspaceRunningServiceIds(state, projects).length
  );
  const { t } = useTranslation();

  return (
    <div className="w-[42px] bg-theme-sidebar border-r border-theme-border flex flex-col items-center justify-between py-2 shrink-0 select-none z-20">
      {/* Top Modes */}
      <div className="flex flex-col items-center gap-1.5 w-full">
        {/* 0. Workspace Dashboard Mode */}
        <button
          onClick={() => setWorkbenchMode('dashboard')}
          className={`relative p-2 rounded-lg transition-colors cursor-pointer group ${
            workbenchMode === 'dashboard'
              ? 'text-theme-active-text bg-theme-active'
              : 'text-theme-dim hover:text-theme-main hover:bg-theme-hover'
          }`}
          title={t.activityBar.dashboard}
        >
          <LayoutDashboard className="w-[18px] h-[18px] stroke-[1.7]" />
        </button>

        {/* 1. Git Workbench Mode */}
        <button
          onClick={() => setWorkbenchMode('git')}
          className={`relative p-2 rounded-lg transition-colors cursor-pointer group ${
            workbenchMode === 'git'
              ? 'text-theme-active-text bg-theme-active'
              : 'text-theme-dim hover:text-theme-main hover:bg-theme-hover'
          }`}
          title={t.activityBar.gitWorkbench}
        >
          <GitCommit className="w-[18px] h-[18px] stroke-[1.7]" />
        </button>

        {/* 2. Workspace Explorer Mode */}
        <button
          onClick={() => setWorkbenchMode('explorer')}
          className={`relative p-2 rounded-lg transition-colors cursor-pointer group ${
            workbenchMode === 'explorer'
              ? 'text-theme-active-text bg-theme-active'
              : 'text-theme-dim hover:text-theme-main hover:bg-theme-hover'
          }`}
          title={t.activityBar.workspaceExplorer}
        >
          <Files className="w-[18px] h-[18px] stroke-[1.7]" />
        </button>

        {/* 3. Services / Launch Scripts Mode */}
        <button
          onClick={() => setWorkbenchMode('services')}
          data-testid="activity-bar-services-btn"
          className={`relative p-2 rounded-lg transition-colors cursor-pointer group ${
            workbenchMode === 'services'
              ? 'text-theme-active-text bg-theme-active'
              : 'text-theme-dim hover:text-theme-main hover:bg-theme-hover'
          }`}
          title={t.activityBar.services}
        >
          <Server className="w-[18px] h-[18px] stroke-[1.7]" />
          {runningServicesCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500 ring-2 ring-theme-sidebar animate-pulse" />
          )}
        </button>

        {/* 4. Data Formatter & Structure Inspector Mode (Alt + 4) */}
        <button
          onClick={() => setWorkbenchMode('data-tools')}
          data-testid="activity-bar-data-tools-btn"
          className={`relative p-2 rounded-lg transition-colors cursor-pointer group ${
            workbenchMode === 'data-tools'
              ? 'text-theme-active-text bg-theme-active'
              : 'text-theme-dim hover:text-theme-main hover:bg-theme-hover'
          }`}
          title={t.activityBar.dataTools || '数据格式化与结构透视 (Alt + 4)'}
        >
          <Braces className="w-[18px] h-[18px] stroke-[1.7]" />
        </button>

        {/* 5. Global Code Search (Find in Files) */}
        <button
          onClick={() => useGlobalSearchStore.getState().openSearchModal()}
          className="relative p-2 rounded-lg transition-colors cursor-pointer group text-theme-dim hover:text-theme-main hover:bg-theme-hover"
          title={t.activityBar.search}
        >
          <Search className="w-[18px] h-[18px] stroke-[1.7]" />
        </button>
      </div>

      {/* Bottom Tools */}
      <div className="flex flex-col items-center gap-1.5 w-full">
        {/* Terminal Toggle */}
        <button
          onClick={toggleTerminal}
          className={`relative p-2 rounded-lg transition-colors cursor-pointer ${
            isTerminalOpen
              ? 'text-theme-active-text bg-theme-active'
              : 'text-theme-dim hover:text-theme-main hover:bg-theme-hover'
          }`}
          title={t.activityBar.terminal}
        >
          <Terminal className="w-[18px] h-[18px] stroke-[1.7]" />
        </button>

        {/* Settings */}
        <button
          onClick={() => setIsSettingsModalOpen(true)}
          className="p-2 rounded-lg text-theme-dim hover:text-theme-main hover:bg-theme-hover transition-colors cursor-pointer"
          title={t.activityBar.settings}
        >
          <Settings className="w-[18px] h-[18px] stroke-[1.7]" />
        </button>
      </div>
    </div>
  );
}
