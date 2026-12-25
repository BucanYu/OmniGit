import React, { useState, useEffect, useMemo } from 'react';
import { useAppStore } from '../../store/useAppStore';
import type { GitProject } from '../../store/types';
import { useWorkbenchStore } from '../../store/useWorkbenchStore';
import { useTerminalStore } from '../terminal/useTerminalStore';
import { useDashboardStore } from './useDashboardStore';
import { useServicesStore, normalizeProjectPath } from '../services/useServicesStore';
import { getWorkspaceRunningServiceIds } from '../services/serviceWindowScope';
import { useEditorTabsStore } from '../code-editor/useEditorTabsStore';
import { useGlobalSearchStore } from '../global-search/useGlobalSearchStore';
import { useTranslation } from '../../locales';
import { WorkspaceHeroHeader, type DashboardMetricClickTarget } from './WorkspaceHeroHeader';
import { WorkspaceRepoMatrix, type RepoMatrixFilter } from './WorkspaceRepoMatrix';
import { WorkspaceUtilityRail } from './WorkspaceUtilityRail';

export function DefaultDashboardView() {
  const { t } = useTranslation();
  const {
    workspaceId,
    savedWorkspaces,
    projects,
    activeProjectId,
    isRepoLoading,
    files,
    setActiveProject,
    loadRepoData,
    pollWorkspaceSyncStatus,
    openProjectFolder,
    setIsAddRepoModalOpen,
    setNotification,
  } = useAppStore();

  const { workbenchMode, setWorkbenchMode } = useWorkbenchStore();
  const { createSession } = useTerminalStore();
  const { openConfigModal, openGuideModal } = useDashboardStore();
  const { openSearchModal } = useGlobalSearchStore();

  const configsByProject = useServicesStore((s) => s.configsByProject);
  const runtimeStates = useServicesStore((s) => s.runtimeStates);
  const loadProjectServices = useServicesStore((s) => s.loadProjectServices);
  const startService = useServicesStore((s) => s.startService);
  const stopService = useServicesStore((s) => s.stopService);
  const setServicesSelectedProjectId = useServicesStore((s) => s.setServicesSelectedProjectId);
  const setActiveServiceId = useServicesStore((s) => s.setActiveServiceId);

  const runningServicesCount = useServicesStore(
    (state) => getWorkspaceRunningServiceIds(state, projects).length
  );

  const openTabs = useEditorTabsStore((s) => s.tabs);
  const setActiveTabId = useEditorTabsStore((s) => s.setActiveTabId);

  const [batchAction, setBatchAction] = useState<'sync' | 'pull' | 'checkout' | null>(null);
  const [pullingRepoId, setPullingRepoId] = useState<string | null>(null);
  const [repoFilter, setRepoFilter] = useState<RepoMatrixFilter>('all');

  // Pre-load & refresh configured launch scripts whenever workspace projects change or user returns to Homepage
  useEffect(() => {
    if (workbenchMode !== 'dashboard') return;
    for (const p of projects) {
      loadProjectServices(p.id, p.path);
    }
  }, [projects, workbenchMode, loadProjectServices]);

  const currentWs = savedWorkspaces.find((w) => w.id === workspaceId);
  const workspaceName = currentWs?.name || 'Workspace';
  const rootPath = currentWs?.rootPath || '';

  const runningServicesByProject = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of projects) {
      const list =
        configsByProject[p.id] ||
        configsByProject[normalizeProjectPath(p.path)] ||
        [];
      let count = 0;
      for (const svc of list) {
        const st = runtimeStates[svc.id]?.status;
        if (st === 'running' || st === 'starting') count++;
      }
      if (count > 0) map[p.id] = count;
    }
    return map;
  }, [projects, configsByProject, runtimeStates]);

  const totalRepos = projects.length;
  const totalUncommitted = projects.reduce((acc, p) => {
    const c =
      p.id === activeProjectId && !isRepoLoading
        ? files.length
        : p.uncommittedCount || 0;
    return acc + c;
  }, 0);
  const totalIncoming = projects.reduce((acc, p) => acc + (p.incoming || 0), 0);
  const totalOutgoing = projects.reduce((acc, p) => acc + (p.outgoing || 0), 0);

  const runBatchAction = async (type: 'sync' | 'pull' | 'checkout', branchName?: string) => {
    if (projects.length === 0 || batchAction !== null) return;
    setBatchAction(type);
    try {
      const paths = projects.map((p) => p.path);
      const endpoint =
        type === 'pull'
          ? '/api/git/batch-pull'
          : type === 'checkout'
          ? '/api/git/batch-checkout'
          : '/api/git/batch-fetch';

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths, branch: branchName }),
      });

      if (res.ok) {
        const results: Array<{
          path: string;
          success: boolean;
          branch?: string;
          incoming?: number;
          outgoing?: number;
        }> = await res.json();
        const okCount = results.filter((r) => r.success).length;
        const byPath = new Map(results.map((r) => [r.path.replace(/\\/g, '/').toLowerCase(), r]));

        useAppStore.setState((s) => ({
          projects: s.projects.map((p) => {
            const m = byPath.get(p.path.replace(/\\/g, '/').toLowerCase());
            if (!m) return p;
            return {
              ...p,
              currentBranch: m.branch || p.currentBranch,
              incoming: m.incoming ?? p.incoming,
              outgoing: m.outgoing ?? p.outgoing,
            };
          }),
        }));

        const active = projects.find((p) => p.id === activeProjectId);
        if (active) {
          await loadRepoData(active.path, true);
        }
        await pollWorkspaceSyncStatus?.();

        const title =
          type === 'pull'
            ? t.sidebar.batchPullDoneTitle
            : type === 'checkout'
            ? t.sidebar.batchCheckoutDoneTitle
            : t.sidebar.batchFetchDoneTitle;

        setNotification({
          id: Date.now(),
          title,
          detail: t.sidebar.batchSummaryDetail(okCount, results.length),
          type: okCount === results.length ? 'success' : 'info',
        });
      }
    } catch {
      // ignore network error
    } finally {
      setBatchAction(null);
    }
  };

  const handlePullSingleRepo = async (repo: GitProject) => {
    if (pullingRepoId) return;
    setPullingRepoId(repo.id);
    try {
      const res = await fetch('/api/git/batch-pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: [repo.path] }),
      });
      if (res.ok) {
        const results: Array<{ path: string; success: boolean; branch?: string; incoming?: number; outgoing?: number }> =
          await res.json();
        const item = results[0];
        if (item?.success) {
          useAppStore.setState((s) => ({
            projects: s.projects.map((p) =>
              p.id === repo.id
                ? {
                    ...p,
                    currentBranch: item.branch || p.currentBranch,
                    incoming: item.incoming ?? p.incoming,
                    outgoing: item.outgoing ?? p.outgoing,
                  }
                : p
            ),
          }));
          if (repo.id === activeProjectId) {
            await loadRepoData(repo.path, true);
          }
          await pollWorkspaceSyncStatus?.();
          setNotification({
            id: Date.now(),
            title: t.dashboard.defaultHub.pullRepoDone(repo.name),
            type: 'success',
          });
        } else {
          setNotification({
            id: Date.now(),
            title: t.dashboard.defaultHub.pullRepoFailed(repo.name),
            type: 'warning',
          });
        }
      }
    } catch {
      setNotification({
        id: Date.now(),
        title: t.dashboard.defaultHub.pullRepoFailed(repo.name),
        type: 'warning',
      });
    } finally {
      setPullingRepoId(null);
    }
  };

  const handleOpenRepoCommit = (repoId: string) => {
    setActiveProject(repoId);
    setWorkbenchMode('git');
  };

  const handleOpenRepoExplorer = (repoId: string) => {
    setActiveProject(repoId);
    setWorkbenchMode('explorer');
  };

  const handleOpenRepoTerminal = async (repo: GitProject) => {
    setActiveProject(repo.id);
    await createSession({
      cwd: repo.path,
      projectId: repo.id,
      projectName: repo.name,
    });
  };

  const handleMetricClick = (target: DashboardMetricClickTarget) => {
    if (target === 'services') {
      setWorkbenchMode('services');
      return;
    }
    setRepoFilter(target);
  };

  const handleStartService = (projectId: string, serviceId: string) => {
    setServicesSelectedProjectId(projectId);
    setActiveServiceId(serviceId);
    void startService(projectId, serviceId);
  };

  const handleFocusServiceLog = (projectId: string, serviceId: string) => {
    setServicesSelectedProjectId(projectId);
    setActiveServiceId(serviceId);
    setWorkbenchMode('services');
  };

  const handleOpenEditorTab = (tabId: string) => {
    setActiveTabId(tabId);
    setWorkbenchMode('explorer');
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-theme-app overflow-y-auto select-none p-4 sm:p-5 space-y-4">
      {/* 1. Compact Single-Row Workspace Command Bar */}
      <WorkspaceHeroHeader
        workspaceName={workspaceName}
        rootPath={rootPath}
        totalRepos={totalRepos}
        totalUncommitted={totalUncommitted}
        totalIncoming={totalIncoming}
        totalOutgoing={totalOutgoing}
        runningServicesCount={runningServicesCount}
        batchAction={batchAction}
        onSyncAll={() => runBatchAction('sync')}
        onBatchPull={() => runBatchAction('pull')}
        onBatchCheckout={(branch) => runBatchAction('checkout', branch)}
        onAddRepo={() => setIsAddRepoModalOpen(true)}
        onOpenConfig={openConfigModal}
        onMetricClick={handleMetricClick}
      />

      {/* 2. Practical 2-Column Workbench Body: Actionable Repo Matrix + Live Utility Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_316px] gap-4 items-start">
        <WorkspaceRepoMatrix
          projects={projects}
          activeProjectId={activeProjectId}
          activeProjectLiveChanges={files.length}
          isActiveRepoLoading={isRepoLoading}
          runningServicesByProject={runningServicesByProject}
          pullingRepoId={pullingRepoId}
          filter={repoFilter}
          onFilterChange={setRepoFilter}
          onOpenRepoCommit={handleOpenRepoCommit}
          onOpenRepoExplorer={handleOpenRepoExplorer}
          onOpenRepoTerminal={handleOpenRepoTerminal}
          onOpenRepoFolder={(repoPath) => openProjectFolder(repoPath)}
          onPullRepo={handlePullSingleRepo}
        />

        <WorkspaceUtilityRail
          projects={projects}
          activeProjectId={activeProjectId}
          configsByProject={configsByProject}
          runtimeStates={runtimeStates}
          openTabs={openTabs}
          onStartService={handleStartService}
          onStopService={(serviceId) => void stopService(serviceId)}
          onFocusServiceLog={handleFocusServiceLog}
          onOpenServicesWorkbench={() => setWorkbenchMode('services')}
          onOpenEditorTab={handleOpenEditorTab}
          onOpenGlobalSearch={openSearchModal}
          onOpenPortalConfig={openConfigModal}
          onOpenPortalGuide={openGuideModal}
        />
      </div>
    </div>
  );
}
