import React, { useState, useMemo } from 'react';
import type { GitProject } from '../../store/types';
import {
  GitBranch,
  GitCommit,
  Files,
  Terminal,
  FolderOpen,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowDownToLine,
  CheckCircle2,
  AlertCircle,
  Search,
  X,
  LayoutGrid,
  List,
  Copy,
  Check,
  FolderGit2,
  Loader2,
} from 'lucide-react';
import { useTranslation } from '../../locales';

export type RepoMatrixFilter = 'all' | 'attention' | 'dirty' | 'outgoing' | 'clean';
type ViewMode = 'grid' | 'list';

interface WorkspaceRepoMatrixProps {
  projects: GitProject[];
  activeProjectId: string | null;
  activeProjectLiveChanges: number;
  isActiveRepoLoading: boolean;
  runningServicesByProject: Record<string, number>;
  pullingRepoId: string | null;
  filter: RepoMatrixFilter;
  onFilterChange: (next: RepoMatrixFilter) => void;
  onOpenRepoCommit: (repoId: string) => void;
  onOpenRepoExplorer: (repoId: string) => void;
  onOpenRepoTerminal: (repo: GitProject) => void;
  onOpenRepoFolder: (repoPath: string) => void;
  onPullRepo: (repo: GitProject) => void;
}

export const WorkspaceRepoMatrix: React.FC<WorkspaceRepoMatrixProps> = ({
  projects,
  activeProjectId,
  activeProjectLiveChanges,
  isActiveRepoLoading,
  runningServicesByProject,
  pullingRepoId,
  filter,
  onFilterChange,
  onOpenRepoCommit,
  onOpenRepoExplorer,
  onOpenRepoTerminal,
  onOpenRepoFolder,
  onPullRepo,
}) => {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem('omnigit_dashboard_repo_view');
      return saved === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleSetViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('omnigit_dashboard_repo_view', mode);
    } catch {}
  };

  const enrichedProjects = useMemo(() => {
    return projects.map((p) => {
      const uncommitted =
        p.id === activeProjectId && !isActiveRepoLoading
          ? activeProjectLiveChanges
          : p.uncommittedCount || 0;
      const incoming = p.incoming || 0;
      const outgoing = p.outgoing || 0;
      const needsAttention = uncommitted > 0 || incoming > 0 || outgoing > 0;
      return {
        ...p,
        effectiveUncommitted: uncommitted,
        needsAttention,
        runningServices: runningServicesByProject[p.id] || 0,
      };
    });
  }, [projects, activeProjectId, activeProjectLiveChanges, isActiveRepoLoading, runningServicesByProject]);

  const counts = useMemo(() => {
    let attention = 0;
    let dirty = 0;
    let outgoing = 0;
    let clean = 0;
    for (const p of enrichedProjects) {
      if (p.needsAttention) attention++;
      if (p.effectiveUncommitted > 0) dirty++;
      if (p.outgoing > 0 || p.incoming > 0) outgoing++;
      if (!p.needsAttention) clean++;
    }
    return { all: enrichedProjects.length, attention, dirty, outgoing, clean };
  }, [enrichedProjects]);

  const filteredProjects = useMemo(() => {
    let list = enrichedProjects;
    if (filter === 'attention') {
      list = list.filter((p) => p.needsAttention);
    } else if (filter === 'dirty') {
      list = list.filter((p) => p.effectiveUncommitted > 0);
    } else if (filter === 'outgoing') {
      list = list.filter((p) => p.outgoing > 0 || p.incoming > 0);
    } else if (filter === 'clean') {
      list = list.filter((p) => !p.needsAttention);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.path.toLowerCase().includes(q) ||
          (p.currentBranch && p.currentBranch.toLowerCase().includes(q))
      );
    }
    return list;
  }, [enrichedProjects, filter, searchQuery]);

  const handleCopyPath = async (repoId: string, repoPath: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(repoPath);
      setCopiedId(repoId);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {}
  };

  const filterTabs: Array<{ id: RepoMatrixFilter; label: string; count: number; dot?: string }> = [
    { id: 'all', label: t.dashboard.defaultHub.filterAll, count: counts.all },
    {
      id: 'attention',
      label: t.dashboard.defaultHub.filterAttention,
      count: counts.attention,
      dot: counts.attention > 0 ? 'bg-blue-500' : undefined,
    },
    {
      id: 'dirty',
      label: t.dashboard.defaultHub.filterDirty,
      count: counts.dirty,
      dot: counts.dirty > 0 ? 'bg-amber-500' : undefined,
    },
    { id: 'outgoing', label: t.dashboard.defaultHub.filterOutgoing, count: counts.outgoing },
    { id: 'clean', label: t.dashboard.defaultHub.filterClean, count: counts.clean },
  ];

  return (
    <div className="space-y-2.5 min-w-0">
      {/* Toolbar: Smart Filters + Search + View Mode */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-theme-subbar border border-theme-border-subtle overflow-x-auto max-w-full">
          {filterTabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterChange(tab.id)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  active
                    ? 'bg-theme-card text-theme-main font-semibold border border-theme-border-card'
                    : 'text-theme-muted hover:text-theme-main border border-transparent'
                }`}
              >
                {tab.dot && <span className={`w-1.5 h-1.5 rounded-full ${tab.dot}`} />}
                <span>{tab.label}</span>
                <span className="font-mono text-[10px] text-theme-dim">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative flex items-center flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-theme-dim absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.dashboard.defaultHub.searchPlaceholder}
              className="w-full bg-theme-input text-theme-main text-xs pl-8 pr-7 py-1 rounded-lg border border-theme-border-card focus:border-theme-accent focus:outline-none transition-colors placeholder:text-theme-dim"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 p-0.5 text-theme-dim hover:text-theme-main cursor-pointer"
                title={t.dashboard.defaultHub.clearFilter}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center p-0.5 rounded-lg bg-theme-subbar border border-theme-border-subtle shrink-0">
            <button
              type="button"
              onClick={() => handleSetViewMode('grid')}
              className={`p-1 rounded-md transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-theme-card text-theme-main border border-theme-border-card'
                  : 'text-theme-muted hover:text-theme-main border border-transparent'
              }`}
              title={t.dashboard.defaultHub.viewGrid}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('list')}
              className={`p-1 rounded-md transition-colors cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-theme-card text-theme-main border border-theme-border-card'
                  : 'text-theme-muted hover:text-theme-main border border-transparent'
              }`}
              title={t.dashboard.defaultHub.viewList}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filteredProjects.length === 0 && (
        <div className="py-10 px-4 rounded-xl border border-dashed border-theme-border bg-theme-subbar/40 text-center">
          <FolderGit2 className="w-7 h-7 text-theme-dim/50 mx-auto mb-2" />
          <p className="text-xs text-theme-muted font-medium">
            {t.dashboard.defaultHub.noMatchingRepos}
          </p>
          {(searchQuery || filter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                onFilterChange('all');
              }}
              className="mt-2.5 px-3 py-1 rounded-lg text-xs font-medium text-theme-accent hover:bg-blue-500/10 border border-blue-500/25 transition-colors cursor-pointer"
            >
              {t.dashboard.defaultHub.clearFilter}
            </button>
          )}
        </div>
      )}

      {/* Compact Actionable Grid View */}
      {viewMode === 'grid' && filteredProjects.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filteredProjects.map((repo) => {
            const isActive = repo.id === activeProjectId;
            const isDirty = repo.effectiveUncommitted > 0;
            const isPulling = pullingRepoId === repo.id;

            return (
              <div
                key={repo.id}
                onClick={() => onOpenRepoCommit(repo.id)}
                className={`p-3 rounded-xl border transition-colors flex flex-col gap-2 cursor-pointer group ${
                  isActive
                    ? 'bg-theme-card border-theme-border-active'
                    : 'bg-theme-card/80 hover:bg-theme-card border-theme-border-subtle hover:border-theme-border'
                }`}
              >
                {/* Row 1: Repo Name + Active/Running Indicators + Compact Status */}
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <FolderGit2
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-theme-main' : 'text-theme-dim group-hover:text-theme-muted'
                      }`}
                    />
                    <span
                      className="text-xs font-semibold text-theme-main truncate"
                      title={repo.name}
                    >
                      {repo.name}
                    </span>
                    {isActive && (
                      <span className="px-1.5 py-0.2 rounded text-[9.5px] font-medium bg-theme-active text-theme-active-text shrink-0">
                        {t.dashboard.defaultHub.activeRepoBadge}
                      </span>
                    )}
                    {repo.runningServices > 0 && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9.5px] font-mono bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0"
                        title={t.dashboard.defaultHub.quickActionServicesSubtitle(repo.runningServices)}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        {repo.runningServices}
                      </span>
                    )}
                  </div>

                  {/* Actionable Git Status Badges */}
                  <div className="flex items-center gap-1 shrink-0 font-mono text-[10.5px]">
                    {repo.incoming > 0 && (
                      <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-sky-500/12 text-sky-600 dark:text-sky-400 border border-sky-500/25 font-semibold">
                        <ArrowDownLeft className="w-2.5 h-2.5" />
                        {repo.incoming}
                      </span>
                    )}
                    {repo.outgoing > 0 && (
                      <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 font-semibold">
                        <ArrowUpRight className="w-2.5 h-2.5" />
                        {repo.outgoing}
                      </span>
                    )}
                    {isDirty ? (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-500/12 text-amber-600 dark:text-amber-400 border border-amber-500/25 font-semibold">
                        <AlertCircle className="w-2.5 h-2.5" />
                        {repo.effectiveUncommitted}
                      </span>
                    ) : (
                      repo.incoming === 0 &&
                      repo.outgoing === 0 && (
                        <CheckCircle2
                          className="w-3.5 h-3.5 text-emerald-500/80"
                          aria-label={t.dashboard.defaultHub.cleanState}
                        />
                      )
                    )}
                  </div>
                </div>

                {/* Row 2: Branch Pill + Shortened Path */}
                <div className="flex items-center gap-2 min-w-0 text-[11px]">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-theme-subbar text-theme-muted font-mono shrink-0 max-w-[140px]">
                    <GitBranch className="w-3 h-3 text-theme-dim shrink-0" />
                    <span className="truncate">{repo.currentBranch || 'HEAD'}</span>
                  </span>

                  <span
                    className="text-[10.5px] text-theme-dim font-mono truncate flex-1"
                    title={repo.path}
                  >
                    {repo.path}
                  </span>

                  <button
                    type="button"
                    onClick={(e) => handleCopyPath(repo.id, repo.path, e)}
                    className="p-1 rounded text-theme-dim hover:text-theme-main hover:bg-theme-hover transition-colors shrink-0 opacity-0 group-hover:opacity-100 cursor-pointer"
                    title={copiedId === repo.id ? t.dashboard.defaultHub.copiedPathToast : t.dashboard.defaultHub.copyPathTooltip}
                  >
                    {copiedId === repo.id ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-2.5 h-2.5" />
                    )}
                  </button>
                </div>

                {/* Row 3: Direct Action Bar */}
                <div
                  className="pt-2 border-t border-theme-border-subtle flex items-center justify-between gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isPulling}
                      onClick={() => onPullRepo(repo)}
                      className="p-1.5 rounded-md text-theme-muted hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-theme-hover transition-colors cursor-pointer disabled:opacity-50"
                      title={t.dashboard.defaultHub.pullRepoTooltip}
                    >
                      {isPulling ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-theme-accent" />
                      ) : (
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenRepoTerminal(repo)}
                      className="p-1.5 rounded-md text-theme-muted hover:text-theme-main hover:bg-theme-hover transition-colors cursor-pointer"
                      title={t.dashboard.defaultHub.openInTerminalTooltip}
                    >
                      <Terminal className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenRepoFolder(repo.path)}
                      className="p-1.5 rounded-md text-theme-muted hover:text-theme-main hover:bg-theme-hover transition-colors cursor-pointer"
                      title={t.dashboard.defaultHub.openFolderTooltip}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenRepoExplorer(repo.id)}
                      className="px-2 py-1 rounded-md text-[11px] font-medium text-theme-muted hover:text-theme-main hover:bg-theme-hover transition-colors cursor-pointer inline-flex items-center gap-1"
                    >
                      <Files className="w-3 h-3" />
                      <span>{t.dashboard.defaultHub.openInExplorer}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenRepoCommit(repo.id)}
                      className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-theme-active hover:bg-theme-cta hover:text-theme-cta-text text-theme-active-text transition-colors cursor-pointer inline-flex items-center gap-1"
                    >
                      <GitCommit className="w-3 h-3" />
                      <span>{t.dashboard.defaultHub.jumpToGit}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Dense Engineering List View */}
      {viewMode === 'list' && filteredProjects.length > 0 && (
        <div className="rounded-xl border border-theme-border bg-theme-card overflow-hidden divide-y divide-theme-border-subtle">
          {filteredProjects.map((repo) => {
            const isActive = repo.id === activeProjectId;
            const isDirty = repo.effectiveUncommitted > 0;
            const isPulling = pullingRepoId === repo.id;

            return (
              <div
                key={repo.id}
                onClick={() => onOpenRepoCommit(repo.id)}
                className={`px-3 py-2 hover:bg-theme-hover/60 transition-colors flex items-center justify-between gap-2 cursor-pointer group ${
                  isActive ? 'bg-theme-active/40' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <FolderGit2
                    className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-theme-accent' : 'text-theme-dim'}`}
                  />
                  <span
                    className={`text-xs truncate max-w-[160px] sm:max-w-[200px] ${
                      isActive ? 'font-semibold text-theme-active-text' : 'font-medium text-theme-main'
                    }`}
                    title={repo.name}
                  >
                    {repo.name}
                  </span>

                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-theme-subbar text-theme-muted text-[10.5px] font-mono shrink-0 max-w-[120px]">
                    <GitBranch className="w-2.5 h-2.5 text-theme-dim shrink-0" />
                    <span className="truncate">{repo.currentBranch || 'HEAD'}</span>
                  </span>

                  <div className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                    {repo.incoming > 0 && (
                      <span className="px-1 py-0.2 rounded bg-sky-500/12 text-sky-600 dark:text-sky-400">
                        ↙{repo.incoming}
                      </span>
                    )}
                    {repo.outgoing > 0 && (
                      <span className="px-1 py-0.2 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                        ↗{repo.outgoing}
                      </span>
                    )}
                    {isDirty && (
                      <span className="px-1 py-0.2 rounded bg-amber-500/12 text-amber-600 dark:text-amber-400">
                        ✎{repo.effectiveUncommitted}
                      </span>
                    )}
                    {repo.runningServices > 0 && (
                      <span className="inline-flex items-center gap-1 px-1 py-0.2 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        {repo.runningServices}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="flex items-center gap-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={isPulling}
                    onClick={() => onPullRepo(repo)}
                    className="p-1 rounded text-theme-muted hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-theme-hover transition-colors cursor-pointer"
                    title={t.dashboard.defaultHub.pullRepoTooltip}
                  >
                    {isPulling ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-theme-accent" />
                    ) : (
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenRepoTerminal(repo)}
                    className="p-1 rounded text-theme-muted hover:text-theme-main hover:bg-theme-hover transition-colors cursor-pointer"
                    title={t.dashboard.defaultHub.openInTerminalTooltip}
                  >
                    <Terminal className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenRepoFolder(repo.path)}
                    className="p-1 rounded text-theme-muted hover:text-theme-main hover:bg-theme-hover transition-colors cursor-pointer"
                    title={t.dashboard.defaultHub.openFolderTooltip}
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenRepoExplorer(repo.id)}
                    className="px-2 py-0.5 rounded text-[11px] font-medium text-theme-muted hover:text-theme-main hover:bg-theme-hover transition-colors cursor-pointer"
                  >
                    {t.dashboard.defaultHub.openInExplorer}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenRepoCommit(repo.id)}
                    className="px-2 py-0.5 rounded text-[11px] font-medium bg-theme-active hover:bg-theme-cta hover:text-theme-cta-text text-theme-active-text transition-colors cursor-pointer"
                  >
                    {t.dashboard.defaultHub.jumpToGit}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
