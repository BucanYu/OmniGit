import type {
  GitProject,
  GitCommitItem,
  GitCommitDetails,
  LogFilterOptions,
  GitAuthorItem,
} from '../types';
import {
  normalizePath,
  getLocalSnapshot,
  saveLocalSnapshot,
  setL1SnapshotCache,
  repoSnapshotCache,
} from '../storeHelpers';
import {
  beginCommitLogRequest,
  clearCommitLogControllerIfCurrent,
  cloneDefaultLogFilters,
  DEFAULT_LOG_FILTERS,
  hasActiveLogFilters,
  isCurrentCommitLogRequest,
  sanitizeLogFiltersForRepo,
  saveProjectLogFilters,
} from '../logFilterHelpers';
import { getLocale } from '../../locales';
import { createGitAccountSlice } from './gitAccountSlice';

export const createGitLogSlice = (set: any, get: any) => ({
  ...createGitAccountSlice(set, get),

  activeTab: 'commit' as 'commit' | 'shelf' | 'log',

  setActiveTab: (tab: 'commit' | 'shelf' | 'log') => {
    set({ activeTab: tab });
    if (tab === 'log') {
      const state = get();
      if ((state.commitLogs.length === 0 || state.commitLogsError) && !state.commitLogsLoading) {
        state.fetchCommitLogs(true);
      }
    }
  },

  commitLogs: [],

  commitLogsLoading: false,

  commitLogsError: null as string | null,

  commitLogsSkip: 0,

  hasMoreCommits: true,

  selectedCommitHash: null,

  selectedCommitDetails: null,

  commitDetailsLoading: false,

  selectedHistoricalFilePath: null,

  historicalDiff: null,

  logFilters: { ...DEFAULT_LOG_FILTERS },

  loadRepoAuthors: async (repoPath?: string) => {
    const currentProject = get().projects.find((p: GitProject) => p.id === get().activeProjectId);
    const targetPath = repoPath || currentProject?.path;
    if (!targetPath) return;
    const normTarget = normalizePath(targetPath);
    try {
      const res = await fetch(`/api/git/authors?path=${encodeURIComponent(targetPath)}`);
      if (!res.ok) return;
      const authors: GitAuthorItem[] = await res.json();
      const nowActive = get().projects.find((p: GitProject) => p.id === get().activeProjectId);
      if (!nowActive || normalizePath(nowActive.path) !== normTarget) {
        return;
      }
      if (Array.isArray(authors)) {
        const curFilters: LogFilterOptions = get().logFilters;
        const sanitized = sanitizeLogFiltersForRepo(
          curFilters,
          get().branches,
          authors,
          get().gitUser?.name
        );
        const authorChanged = sanitized.author !== curFilters.author;
        if (authorChanged) {
          saveProjectLogFilters(targetPath, sanitized);
        }
        set({
          gitAuthors: authors,
          ...(authorChanged ? { logFilters: sanitized } : {}),
        });
      }
    } catch (e) {
      console.error('Failed to load repo authors:', e);
    }
  },

  setLogFilters: (filters: Partial<LogFilterOptions>) => {
    const state = get();
    const currentProject = state.projects.find((p: GitProject) => p.id === state.activeProjectId);
    const updatedFilters: LogFilterOptions = { ...state.logFilters, ...filters };
    if (currentProject) {
      saveProjectLogFilters(currentProject.path, updatedFilters);
    }
    set({
      logFilters: updatedFilters,
      commitLogsError: null,
    });
    get().fetchCommitLogs(true);
  },

  resetLogFilters: () => {
    const state = get();
    const currentProject = state.projects.find((p: GitProject) => p.id === state.activeProjectId);
    const nextFilters = cloneDefaultLogFilters();
    if (currentProject) {
      saveProjectLogFilters(currentProject.path, nextFilters);
    }
    set({
      logFilters: nextFilters,
      commitLogsError: null,
    });
    get().fetchCommitLogs(true);
  },

  fetchCommitLogs: async (reset = false) => {
    const state = get();
    const currentProject = state.projects.find((p: GitProject) => p.id === state.activeProjectId);
    if (!currentProject) return;

    const targetProjectId = currentProject.id;
    const targetPath = currentProject.path;
    const normPath = normalizePath(targetPath);

    // Ensure stale cross-repo branch or author filters cannot silently poison this repository's query
    const usedFilters = sanitizeLogFiltersForRepo(
      state.logFilters,
      state.branches,
      state.gitAuthors,
      state.gitUser?.name
    );
    if (
      usedFilters.branch !== state.logFilters.branch ||
      usedFilters.author !== state.logFilters.author
    ) {
      saveProjectLogFilters(targetPath, usedFilters);
      set({ logFilters: usedFilters });
    }

    const skip = reset ? 0 : state.commitLogsSkip;
    const limit = 50;
    const { requestId, signal } = beginCommitLogRequest();

    set({ commitLogsLoading: true, commitLogsError: null });

    try {
      const { query, branch, author, dateRange } = usedFilters;
      const params = new URLSearchParams({
        path: targetPath,
        limit: String(limit),
        skip: String(skip),
      });
      if (branch) params.set('branch', branch);
      if (author) params.set('author', author);
      if (query) params.set('query', query);
      if (dateRange) params.set('since', dateRange);

      const res = await fetch(`/api/git/commits?${params.toString()}`, { signal });
      const rawList = await res.json().catch(() => null);

      if (!isCurrentCommitLogRequest(requestId)) return;
      const latestState = get();
      if (latestState.activeProjectId !== targetProjectId) return;

      if (!res.ok || !Array.isArray(rawList)) {
        const errMsg =
          (rawList && typeof rawList === 'object' && rawList.error) ||
          `HTTP ${res.status || 500}: Failed to query commit logs`;
        set({
          commitLogsLoading: false,
          commitLogsError: String(errMsg),
        });
        return;
      }

      const list: GitCommitItem[] = rawList;
      const currentLogs: GitCommitItem[] = Array.isArray(latestState.commitLogs)
        ? latestState.commitLogs
        : [];
      let newLogs: GitCommitItem[];
      if (reset) {
        newLogs = list;
      } else {
        const seen = new Set(currentLogs.map((c) => c.hash));
        newLogs = [...currentLogs, ...list.filter((c) => !seen.has(c.hash))];
      }

      set({
        commitLogs: newLogs,
        commitLogsSkip: skip + list.length,
        hasMoreCommits: list.length === limit,
        commitLogsLoading: false,
        commitLogsError: null,
      });

      // Only persist unfiltered default commit logs into L1/L2/L3 snapshot cache
      if (!hasActiveLogFilters(usedFilters)) {
        const cached = repoSnapshotCache.get(normPath) || getLocalSnapshot(normPath);
        if (cached) {
          cached.commitLogs = newLogs.slice(0, 100);
          setL1SnapshotCache(normPath, cached);
          saveLocalSnapshot(normPath, cached);
        }
      }

      // Auto select first commit if none selected or on reset
      if (
        reset &&
        newLogs.length > 0 &&
        !get().selectedCommitHash &&
        isCurrentCommitLogRequest(requestId) &&
        get().activeProjectId === targetProjectId
      ) {
        await get().selectCommit(newLogs[0].hash);
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || !isCurrentCommitLogRequest(requestId)) {
        return;
      }
      if (get().activeProjectId === targetProjectId) {
        console.error('Failed to fetch commit logs:', e);
        set({
          commitLogsLoading: false,
          commitLogsError: e?.message || 'Failed to fetch commit logs',
        });
      }
    } finally {
      clearCommitLogControllerIfCurrent(requestId);
    }
  },

  selectCommit: async (hash: string | null) => {
    set({ selectedCommitHash: hash, selectedHistoricalFilePath: null });
    if (!hash) {
      set({ selectedCommitDetails: null, historicalDiff: null });
      return;
    }

    const state = get();
    const currentProject = state.projects.find((p: GitProject) => p.id === state.activeProjectId);
    if (!currentProject) return;
    const targetProjectId = currentProject.id;

    set({ commitDetailsLoading: true });
    try {
      const res = await fetch(
        `/api/git/commit-details?path=${encodeURIComponent(currentProject.path)}&hash=${encodeURIComponent(hash)}`
      );
      const details: GitCommitDetails = await res.json();
      if (get().activeProjectId !== targetProjectId || get().selectedCommitHash !== hash) {
        return;
      }
      set({ selectedCommitDetails: details, commitDetailsLoading: false });

      // Automatically select first changed file and display diff in Monaco Diff Editor
      if (details && details.files && details.files.length > 0) {
        await get().selectHistoricalFileDiff(hash, details.files[0].path);
      } else {
        set({ historicalDiff: null });
      }
    } catch (e: any) {
      console.error('Failed to load commit details:', e);
      if (get().activeProjectId === targetProjectId) {
        set({ commitDetailsLoading: false });
      }
    }
  },

  selectHistoricalFileDiff: async (hash: string, filePath: string) => {
    const state = get();
    const currentProject = state.projects.find((p: GitProject) => p.id === state.activeProjectId);
    if (!currentProject) return;
    const targetProjectId = currentProject.id;

    set({ selectedHistoricalFilePath: filePath });
    try {
      const res = await fetch(
        `/api/git/commit-file-diff?path=${encodeURIComponent(currentProject.path)}&hash=${encodeURIComponent(hash)}&file=${encodeURIComponent(filePath)}`
      );
      const diffData = await res.json();
      if (
        get().activeProjectId !== targetProjectId ||
        get().selectedCommitHash !== hash ||
        get().selectedHistoricalFilePath !== filePath
      ) {
        return;
      }
      set({
        isRightPanelOpen: true,
        historicalDiff: {
          original: diffData.original || '',
          modified: diffData.modified || '',
          filePath: diffData.filePath || filePath,
          oldLabel: diffData.oldLabel || `Parent (${hash.slice(0, 7)}^)` ,
          newLabel: diffData.newLabel || `Commit (${hash.slice(0, 7)})`,
          commitHash: hash,
        },
      });
    } catch (e: any) {
      console.error('Failed to load historical file diff:', e);
    }
  },

  clearHistoricalDiff: () => {
    set({ historicalDiff: null, selectedHistoricalFilePath: null });
  },

  resetToCommit: async (hash: string, mode: 'soft' | 'mixed' | 'hard') => {
    const state = get();
    const currentProject = state.projects.find((p) => p.id === state.activeProjectId);
    if (!currentProject) return { success: false, message: 'No active project' };

    try {
      const res = await fetch('/api/git/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: currentProject.path, hash, mode }),
      });
      const data = await res.json();
      if (data.success) {
        set({
          notification: {
            id: Date.now(),
            title: `Reset (${mode.toUpperCase()}) Succeeded`,
            detail: `HEAD moved to ${hash.slice(0, 7)}`,
            type: 'success',
          },
        });
        await get().loadRepoData(currentProject.path, true);
        await get().fetchCommitLogs(true);
        get().pollWorkspaceSyncStatus();
      } else {
        set({
          notification: {
            id: Date.now(),
            title: 'Reset Failed',
            detail: data.message,
            type: 'warning',
          },
        });
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message };
    }
  },

  revertCommit: async (hash: string) => {
    const state = get();
    const currentProject = state.projects.find((p) => p.id === state.activeProjectId);
    if (!currentProject) return { success: false, message: 'No active project' };

    try {
      const res = await fetch('/api/git/revert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: currentProject.path, hash }),
      });
      const data = await res.json();
      if (data.success) {
        set({
          notification: {
            id: Date.now(),
            title: 'Revert Succeeded',
            detail: `Created revert commit for ${hash.slice(0, 7)}`,
            type: 'success',
          },
        });
        await get().loadRepoData(currentProject.path, true);
        await get().fetchCommitLogs(true);
        get().pollWorkspaceSyncStatus();
      } else {
        set({
          notification: {
            id: Date.now(),
            title: 'Revert Failed',
            detail: data.message,
            type: 'warning',
          },
        });
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message };
    }
  },

  checkoutRevision: async (hash: string) => {
    const state = get();
    const currentProject = state.projects.find((p) => p.id === state.activeProjectId);
    if (!currentProject) return { success: false, message: 'No active project' };

    try {
      const res = await fetch('/api/git/checkout-revision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: currentProject.path, hash }),
      });
      const data = await res.json();
      if (data.success) {
        set({
          notification: {
            id: Date.now(),
            title: 'Checkout Revision Succeeded',
            detail: `HEAD is now at ${hash.slice(0, 7)} (detached)`,
            type: 'info',
          },
        });
        await get().loadRepoData(currentProject.path, true);
        await get().fetchCommitLogs(true);
        get().pollWorkspaceSyncStatus();
      } else {
        set({
          notification: {
            id: Date.now(),
            title: 'Checkout Revision Failed',
            detail: data.message,
            type: 'warning',
          },
        });
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message };
    }
  },

  createBranchAtCommit: async (branchName: string, hash: string) => {
    const state = get();
    const currentProject = state.projects.find((p) => p.id === state.activeProjectId);
    if (!currentProject) return { success: false, message: 'No active project' };

    try {
      const res = await fetch('/api/git/create-branch-at', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: currentProject.path, branchName, hash }),
      });
      const data = await res.json();
      if (data.success) {
        // Optimistically append new branch to state
        set((curr) => ({
          branches: [
            ...curr.branches,
            {
              name: branchName,
              isCurrent: false,
              isFavorite: false,
              isRemote: false,
              isTag: false,
              incoming: 0,
              outgoing: 0,
            },
          ],
          notification: {
            id: Date.now(),
            title: 'Branch Created',
            detail: `Branch '${branchName}' created at ${hash.slice(0, 7)}`,
            type: 'success',
          },
        }));
        await get().loadRepoData(currentProject.path, true);
        await get().fetchCommitLogs(true);
        get().pollWorkspaceSyncStatus();
      } else {
        set({
          notification: {
            id: Date.now(),
            title: 'Failed to Create Branch',
            detail: data.message,
            type: 'warning',
          },
        });
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message };
    }
  },

  createTagAtCommit: async (tagName: string, hash: string, message?: string) => {
    const state = get();
    const currentProject = state.projects.find((p) => p.id === state.activeProjectId);
    if (!currentProject) return { success: false, message: 'No active project' };

    try {
      const res = await fetch('/api/git/create-tag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: currentProject.path, tagName, hash, message }),
      });
      const data = await res.json();
      if (data.success) {
        set({
          notification: {
            id: Date.now(),
            title: 'Tag Created',
            detail: `Tag '${tagName}' created at ${hash.slice(0, 7)}`,
            type: 'success',
          },
        });
        await get().loadRepoData(currentProject.path, true);
        await get().fetchCommitLogs(true);
      } else {
        set({
          notification: {
            id: Date.now(),
            title: 'Failed to Create Tag',
            detail: data.message,
            type: 'warning',
          },
        });
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message };
    }
  },

  cherryPickCommit: async (hash: string) => {
    const state = get();
    const currentProject = state.projects.find((p) => p.id === state.activeProjectId);
    if (!currentProject) return { success: false, message: 'No active project' };

    const t = getLocale(state.language);

    try {
      const res = await fetch('/api/git/cherry-pick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: currentProject.path, hash }),
      });
      const data = await res.json();

      if (data.success) {
        set({
          notification: {
            id: Date.now(),
            title: t.notifications.cherryPickSuccess,
            detail: t.notifications.cherryPickSuccessDetail(hash.slice(0, 7)),
            type: 'success',
          },
        });
        await get().loadRepoData(currentProject.path, true);
        await get().fetchCommitLogs(true);
        get().pollWorkspaceSyncStatus();
      } else {
        // Always refresh repo data so conflict status is detected in state
        await get().loadRepoData(currentProject.path, true);

        const hasConflicts = Boolean(data.isConflict) || get().files.some((f) => f.status === 'conflict') || get().isMerging;

        if (hasConflicts) {
          set({
            conflictsDialogOpen: true,
            conflictsDialogMinimized: false,
            activeTab: 'commit',
            notification: {
              id: Date.now(),
              title: t.notifications.cherryPickConflict,
              detail: t.notifications.cherryPickConflictDetail(hash.slice(0, 7)),
              type: 'warning',
            },
          });
        } else {
          set({
            notification: {
              id: Date.now(),
              title: t.notifications.cherryPickFailed,
              detail: data.message,
              type: 'warning',
            },
          });
        }
      }
      return data;
    } catch (e: any) {
      const errorMsg = e.message || t.notifications.cherryPickError;
      set({
        notification: {
          id: Date.now(),
          title: t.notifications.cherryPickError,
          detail: errorMsg,
          type: 'warning',
        },
      });
      return { success: false, message: errorMsg };
    }
  }
});
