import React, { useMemo } from 'react';
import type { GitProject } from '../../store/types';
import type { ServiceConfig, ServiceRuntimeState } from '../services/types';
import type { EditorTabItem } from '../code-editor/useEditorTabsStore';
import {
  Server,
  Play,
  Square,
  FileCode2,
  Search,
  ChevronRight,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import { useTranslation } from '../../locales';
import { normalizeProjectPath } from '../services/useServicesStore';

interface WorkspaceUtilityRailProps {
  projects: GitProject[];
  activeProjectId: string | null;
  configsByProject: Record<string, ServiceConfig[]>;
  runtimeStates: Record<string, ServiceRuntimeState>;
  openTabs: EditorTabItem[];
  onStartService: (projectId: string, serviceId: string) => void;
  onStopService: (serviceId: string) => void;
  onFocusServiceLog: (projectId: string, serviceId: string) => void;
  onOpenServicesWorkbench: () => void;
  onOpenEditorTab: (tabId: string) => void;
  onOpenGlobalSearch: () => void;
  onOpenPortalConfig: () => void;
  onOpenPortalGuide: () => void;
}

interface AggregatedServiceItem {
  service: ServiceConfig;
  project: GitProject;
  status: ServiceRuntimeState['status'];
}

export const WorkspaceUtilityRail: React.FC<WorkspaceUtilityRailProps> = ({
  projects,
  activeProjectId,
  configsByProject,
  runtimeStates,
  openTabs,
  onStartService,
  onStopService,
  onFocusServiceLog,
  onOpenServicesWorkbench,
  onOpenEditorTab,
  onOpenGlobalSearch,
  onOpenPortalConfig,
  onOpenPortalGuide,
}) => {
  const { t } = useTranslation();

  // Aggregate launch scripts across all repos in this workspace (running first, then active repo)
  const serviceItems = useMemo<AggregatedServiceItem[]>(() => {
    const items: AggregatedServiceItem[] = [];
    const seen = new Set<string>();

    for (const proj of projects) {
      const byId = configsByProject[proj.id] || [];
      const byPath = configsByProject[normalizeProjectPath(proj.path)] || [];
      const merged = byId.length > 0 ? byId : byPath;

      for (const svc of merged) {
        if (seen.has(svc.id)) continue;
        seen.add(svc.id);
        const rt = runtimeStates[svc.id];
        items.push({
          service: svc,
          project: proj,
          status: rt?.status || 'stopped',
        });
      }
    }

    items.sort((a, b) => {
      const aRun = a.status === 'running' || a.status === 'starting' ? 0 : 1;
      const bRun = b.status === 'running' || b.status === 'starting' ? 0 : 1;
      if (aRun !== bRun) return aRun - bRun;
      const aAct = a.project.id === activeProjectId ? 0 : 1;
      const bAct = b.project.id === activeProjectId ? 0 : 1;
      if (aAct !== bAct) return aAct - bAct;
      return a.project.name.localeCompare(b.project.name);
    });

    return items.slice(0, 8);
  }, [projects, activeProjectId, configsByProject, runtimeStates]);

  const runningCount = useMemo(
    () => serviceItems.filter((i) => i.status === 'running' || i.status === 'starting').length,
    [serviceItems]
  );

  const recentTabs = useMemo(() => openTabs.slice(-8).reverse(), [openTabs]);

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {/* 1. Services & Launch Scripts Quick Control */}
      <section className="rounded-xl border border-theme-border bg-theme-card overflow-hidden">
        <div className="px-3 py-2 border-b border-theme-border-subtle flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Server className="w-3.5 h-3.5 text-theme-dim shrink-0" />
            <h2 className="text-xs font-semibold text-theme-main truncate">
              {t.dashboard.defaultHub.servicesPanelTitle}
            </h2>
            {runningCount > 0 && (
              <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                {runningCount}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenServicesWorkbench}
            className="text-[11px] text-theme-dim hover:text-theme-main transition-colors cursor-pointer inline-flex items-center gap-0.5 shrink-0"
          >
            <span>{t.dashboard.defaultHub.servicesManageAll}</span>
            <ChevronRight className="w-3 h-3" />
          </button>
        </div>

        {serviceItems.length === 0 ? (
          <div className="p-4 text-center space-y-2">
            <p className="text-[11px] text-theme-muted">{t.dashboard.defaultHub.servicesEmptyTitle}</p>
            <button
              type="button"
              onClick={onOpenServicesWorkbench}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-theme-subbar hover:bg-theme-hover text-theme-main border border-theme-border-card transition-colors cursor-pointer"
            >
              {t.dashboard.defaultHub.servicesEmptyAction}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-theme-border-subtle max-h-[260px] overflow-y-auto">
            {serviceItems.map(({ service, project, status }) => {
              const isRunning = status === 'running' || status === 'starting';
              return (
                <div
                  key={service.id}
                  onClick={() => onFocusServiceLog(project.id, service.id)}
                  className="px-3 py-2 hover:bg-theme-hover/60 transition-colors flex items-center justify-between gap-2 cursor-pointer group"
                  title={t.dashboard.defaultHub.serviceViewLogTooltip}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        status === 'running'
                          ? 'bg-emerald-500 animate-pulse'
                          : status === 'starting'
                          ? 'bg-amber-500 animate-pulse'
                          : status === 'failed'
                          ? 'bg-rose-500'
                          : 'bg-theme-dim/50'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-theme-main truncate leading-tight">
                        {service.name}
                      </div>
                      <div className="text-[10px] text-theme-dim font-mono truncate mt-0.5">
                        {project.name}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isRunning) {
                        onStopService(service.id);
                      } else {
                        onStartService(project.id, service.id);
                      }
                    }}
                    className={`p-1.5 rounded-md border transition-colors cursor-pointer shrink-0 ${
                      isRunning
                        ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/25'
                        : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                    }`}
                    title={isRunning ? t.dashboard.defaultHub.serviceStopTooltip : t.dashboard.defaultHub.serviceStartTooltip}
                  >
                    {isRunning ? (
                      <Square className="w-3 h-3 fill-current" />
                    ) : (
                      <Play className="w-3 h-3 fill-current" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Recent / Open Editor Tabs */}
      <section className="rounded-xl border border-theme-border bg-theme-card overflow-hidden">
        <div className="px-3 py-2 border-b border-theme-border-subtle flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <FileCode2 className="w-3.5 h-3.5 text-theme-dim shrink-0" />
            <h2 className="text-xs font-semibold text-theme-main truncate">
              {t.dashboard.defaultHub.recentFilesTitle}
            </h2>
            {recentTabs.length > 0 && (
              <span className="font-mono text-[10px] text-theme-dim">{recentTabs.length}</span>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenGlobalSearch}
            className="text-[11px] text-theme-dim hover:text-theme-main transition-colors cursor-pointer inline-flex items-center gap-1 shrink-0"
            title={t.dashboard.defaultHub.recentFilesSearchAction}
          >
            <Search className="w-3 h-3" />
          </button>
        </div>

        {recentTabs.length === 0 ? (
          <div className="p-4 text-center space-y-2">
            <p className="text-[11px] text-theme-muted">{t.dashboard.defaultHub.recentFilesEmpty}</p>
            <button
              type="button"
              onClick={onOpenGlobalSearch}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-theme-subbar hover:bg-theme-hover text-theme-main border border-theme-border-card transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <Search className="w-3 h-3 text-theme-dim" />
              <span>{t.dashboard.defaultHub.recentFilesSearchAction}</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-theme-border-subtle max-h-[220px] overflow-y-auto">
            {recentTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onOpenEditorTab(tab.id)}
                className="w-full px-3 py-1.5 hover:bg-theme-hover/60 transition-colors flex items-center justify-between gap-2 text-left cursor-pointer"
                title={tab.filePath}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {tab.isDirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />}
                    <span className="text-xs font-medium text-theme-main font-mono truncate">
                      {tab.fileName}
                    </span>
                  </div>
                  <div className="text-[10px] text-theme-dim font-mono truncate mt-0.5">
                    {tab.repoName} · {tab.relativePath}
                  </div>
                </div>
                <ChevronRight className="w-3 h-3 text-theme-dim shrink-0" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 3. Compact Custom Portal Micro-Bar (Zero Marketing Bloat) */}
      <div className="px-3 py-2 rounded-xl border border-theme-border-subtle bg-theme-subbar/50 flex items-center justify-between gap-2 text-[11px]">
        <button
          type="button"
          onClick={onOpenPortalConfig}
          className="inline-flex items-center gap-1.5 text-theme-muted hover:text-theme-main transition-colors cursor-pointer min-w-0 truncate"
        >
          <Sparkles className="w-3.5 h-3.5 text-theme-dim shrink-0" />
          <span className="truncate">{t.dashboard.defaultHub.portalCompactHint}</span>
        </button>
        <button
          type="button"
          onClick={onOpenPortalGuide}
          className="inline-flex items-center gap-1 text-theme-main hover:underline shrink-0 cursor-pointer font-medium"
        >
          <BookOpen className="w-3 h-3" />
          <span>{t.dashboard.defaultHub.portalGuideShort}</span>
        </button>
      </div>
    </div>
  );
};
