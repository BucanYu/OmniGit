import { create } from 'zustand';

export interface FileTreeNodeItem {
  name: string;
  path: string;
  relativePath: string;
  isDirectory: boolean;
  size?: number;
  extension?: string;
  isIgnored?: boolean;
}

interface WorkspaceExplorerState {
  expandedDirs: Set<string>;
  dirChildren: Record<string, FileTreeNodeItem[]>;
  loadingDirs: Set<string>;
  selectedNodePath: string | null;
  locateHighlightTimestamp: number;
  isLocating: boolean;
  isRefreshing: boolean;
  showIgnoredFiles: boolean;

  toggleExpandDir: (repoPath: string, subDir?: string, autoExpandDepth?: number) => Promise<void>;
  ensureDirExpanded: (repoPath: string, subDir?: string) => Promise<void>;
  locateFile: (repoPath: string, relativePath: string, fullPath: string) => Promise<void>;
  selectNode: (nodePath: string) => void;
  refreshDir: (repoPath: string, subDir?: string) => Promise<void>;
  refreshRepoDirsBatch: (repoPath: string, subDirs: string[]) => Promise<void>;
  refreshExpandedDirsForRepo: (repoPath: string, includeRootIfUnexpanded?: boolean) => Promise<void>;
  refreshAllExpandedDirs: (repoPaths: string[], includeUnexpandedRoots?: boolean) => Promise<void>;
  toggleShowIgnoredFiles: () => void;
  collapseAllDirs: () => void;
}

export function normalizePath(p: string): string {
  if (!p) return '';
  return p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

export function buildDirKey(repoPath: string, subDir: string = ''): string {
  const normRepo = normalizePath(repoPath);
  const cleanSub = subDir ? subDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : '';
  return cleanSub ? `${normRepo}/${cleanSub}` : normRepo;
}

function extractSubDirFromKey(repoPath: string, dirKey: string): string | null {
  const normRepo = normalizePath(repoPath);
  const lowerRepo = normRepo.toLowerCase();
  const lowerKey = dirKey.toLowerCase();
  if (lowerKey === lowerRepo) return '';
  if (lowerKey.startsWith(lowerRepo + '/')) {
    return dirKey.slice(normRepo.length + 1);
  }
  return null;
}

function pruneMissingSubdirCaches(
  expandedDirs: Set<string>,
  dirChildren: Record<string, FileTreeNodeItem[]>,
  repoPath: string,
  parentSubDir: string,
  newItems: FileTreeNodeItem[]
): { nextExpanded: Set<string>; nextChildren: Record<string, FileTreeNodeItem[]>; mutated: boolean } {
  const parentKey = buildDirKey(repoPath, parentSubDir).toLowerCase();
  const validDirKeys = new Set(
    newItems
      .filter((item) => item.isDirectory)
      .map((item) => buildDirKey(repoPath, item.relativePath).toLowerCase())
  );

  // Identify direct child directory keys that existed in cache/expandedDirs but disappeared from disk
  const vanishedPrefixes: string[] = [];
  for (const key of Object.keys(dirChildren)) {
    const lowerKey = key.toLowerCase();
    if (!lowerKey.startsWith(parentKey + '/')) continue;
    const remainder = lowerKey.slice(parentKey.length + 1);
    if (!remainder.includes('/') && !validDirKeys.has(lowerKey)) {
      vanishedPrefixes.push(lowerKey);
    }
  }
  for (const key of expandedDirs) {
    const lowerKey = key.toLowerCase();
    if (!lowerKey.startsWith(parentKey + '/')) continue;
    const remainder = lowerKey.slice(parentKey.length + 1);
    if (!remainder.includes('/') && !validDirKeys.has(lowerKey)) {
      vanishedPrefixes.push(lowerKey);
    }
  }

  if (vanishedPrefixes.length === 0) {
    return { nextExpanded: expandedDirs, nextChildren: dirChildren, mutated: false };
  }

  const isVanished = (k: string) => {
    const lower = k.toLowerCase();
    return vanishedPrefixes.some((p) => lower === p || lower.startsWith(p + '/'));
  };

  const nextExpanded = new Set(expandedDirs);
  for (const k of expandedDirs) {
    if (isVanished(k)) nextExpanded.delete(k);
  }

  const nextChildren = { ...dirChildren };
  for (const k of Object.keys(nextChildren)) {
    if (isVanished(k)) delete nextChildren[k];
  }

  return { nextExpanded, nextChildren, mutated: true };
}

const inFlightDirFetches = new Map<string, Promise<FileTreeNodeItem[] | null>>();

function fetchDirItemsDeduped(repoPath: string, cleanSub: string): Promise<FileTreeNodeItem[] | null> {
  const fullKey = buildDirKey(repoPath, cleanSub);
  const existing = inFlightDirFetches.get(fullKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const query = new URLSearchParams({ repoPath, dir: cleanSub });
      const res = await fetch(`/api/fs/tree?${query.toString()}`);
      if (!res.ok) return null;
      const items = await res.json();
      return Array.isArray(items) ? (items as FileTreeNodeItem[]) : null;
    } catch {
      return null;
    } finally {
      inFlightDirFetches.delete(fullKey);
    }
  })();

  inFlightDirFetches.set(fullKey, promise);
  return promise;
}

export const useWorkspaceExplorerStore = create<WorkspaceExplorerState>((set, get) => ({
  expandedDirs: new Set<string>(),
  dirChildren: {},
  loadingDirs: new Set<string>(),
  selectedNodePath: null,
  locateHighlightTimestamp: 0,
  isLocating: false,
  isRefreshing: false,
  showIgnoredFiles:
    typeof window !== 'undefined'
      ? localStorage.getItem('omnigit_explorer_show_ignored') !== 'false'
      : true,

  toggleShowIgnoredFiles: () => {
    const nextVal = !get().showIgnoredFiles;
    if (typeof window !== 'undefined') {
      localStorage.setItem('omnigit_explorer_show_ignored', String(nextVal));
    }
    set({ showIgnoredFiles: nextVal });
  },

  collapseAllDirs: () => {
    set({ expandedDirs: new Set<string>() });
  },

  toggleExpandDir: async (repoPath: string, subDir: string = '', autoExpandDepth: number = 0) => {
    const fullKey = buildDirKey(repoPath, subDir);
    const cleanSub = subDir ? subDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : '';
    const { expandedDirs, dirChildren, loadingDirs } = get();

    if (expandedDirs.has(fullKey) && autoExpandDepth === 0) {
      // Collapse
      const nextExpanded = new Set(expandedDirs);
      nextExpanded.delete(fullKey);
      set({ expandedDirs: nextExpanded });
      return;
    }

    // Expand
    const nextExpanded = new Set(expandedDirs);
    nextExpanded.add(fullKey);
    set({ expandedDirs: nextExpanded });

    // Fetch if not already cached; otherwise re-validate in background (SWR) so split/added files appear immediately
    let items = dirChildren[fullKey];
    if (!items && !loadingDirs.has(fullKey)) {
      const nextLoading = new Set(loadingDirs);
      nextLoading.add(fullKey);
      set({ loadingDirs: nextLoading });

      try {
        const fetched = await fetchDirItemsDeduped(repoPath, cleanSub);
        if (fetched) {
          items = fetched;
          set((state) => ({
            dirChildren: {
              ...state.dirChildren,
              [fullKey]: fetched,
            },
            loadingDirs: new Set([...state.loadingDirs].filter((k) => k !== fullKey)),
          }));
        } else {
          set((state) => ({
            loadingDirs: new Set([...state.loadingDirs].filter((k) => k !== fullKey)),
          }));
        }
      } catch (err) {
        console.error('[Explorer] Failed to load directory children:', err);
        set((state) => ({
          loadingDirs: new Set([...state.loadingDirs].filter((k) => k !== fullKey)),
        }));
      }
    } else if (items) {
      // Stale-While-Revalidate: refresh expanded directory in background without blocking 0ms UI expand
      void get().refreshDir(repoPath, cleanSub);
    }

    // Auto-expand single-child folder chains (e.g. src/main/java/com/adas/...)
    if (items && items.length === 1 && items[0].isDirectory && autoExpandDepth < 8) {
      get().toggleExpandDir(repoPath, items[0].relativePath, autoExpandDepth + 1);
    }
  },

  ensureDirExpanded: async (repoPath: string, subDir: string = '') => {
    const fullKey = buildDirKey(repoPath, subDir);
    const cleanSub = subDir ? subDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : '';
    const { expandedDirs, dirChildren } = get();

    if (!expandedDirs.has(fullKey)) {
      const nextExpanded = new Set(expandedDirs);
      nextExpanded.add(fullKey);
      set({ expandedDirs: nextExpanded });
    }

    if (dirChildren[fullKey]) {
      return;
    }

    const nextLoading = new Set(get().loadingDirs);
    nextLoading.add(fullKey);
    set({ loadingDirs: nextLoading });

    try {
      const items = await fetchDirItemsDeduped(repoPath, cleanSub);
      set((state) => ({
        dirChildren: items
          ? { ...state.dirChildren, [fullKey]: items }
          : state.dirChildren,
        loadingDirs: new Set([...state.loadingDirs].filter((k) => k !== fullKey)),
      }));
    } catch (err) {
      console.error('[Explorer] Failed to load directory children:', err);
      set((state) => ({
        loadingDirs: new Set([...state.loadingDirs].filter((k) => k !== fullKey)),
      }));
    }
  },

  locateFile: async (repoPath: string, relativePath: string, fullPath: string) => {
    set({ isLocating: true });

    // 1. Extract intermediate ancestor directories
    const cleanRel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    const segments = cleanRel.split('/').filter(Boolean);
    segments.pop(); // Remove target file/folder name itself

    const ancestors: string[] = [''];
    let currentSubDir = '';
    for (const seg of segments) {
      currentSubDir = currentSubDir ? `${currentSubDir}/${seg}` : seg;
      ancestors.push(currentSubDir);
    }

    // Fast path 0: Expand & highlight cached directories in 0ms, then revalidate ancestors in background (SWR)
    const { dirChildren, expandedDirs } = get();
    const missingDirs = ancestors.filter((dir) => !dirChildren[buildDirKey(repoPath, dir)]);
    if (missingDirs.length === 0) {
      const nextExpanded = new Set(expandedDirs);
      for (const dir of ancestors) {
        nextExpanded.add(buildDirKey(repoPath, dir));
      }
      set({
        expandedDirs: nextExpanded,
        selectedNodePath: fullPath,
        locateHighlightTimestamp: Date.now(),
        isLocating: false,
      });
      void get().refreshRepoDirsBatch(repoPath, ancestors);
      return;
    }

    try {
      // 🚀 High-speed fast path: Fetch all ancestor trees in a SINGLE batch API call!
      // This eliminates the N-roundtrip sequential waterfall and multiple React re-renders.
      const query = new URLSearchParams({
        repoPath,
        relativePath: cleanRel,
      });
      const res = await fetch(`/api/fs/locate-ancestors?${query.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          ancestors: string[];
          trees: Record<string, FileTreeNodeItem[]>;
        };

        const { expandedDirs, dirChildren } = get();
        const nextExpanded = new Set(expandedDirs);
        const nextChildren = { ...dirChildren };

        for (const dir of data.ancestors || ancestors) {
          nextExpanded.add(buildDirKey(repoPath, dir));
        }

        for (const [dir, items] of Object.entries(data.trees || {})) {
          const fullKey = buildDirKey(repoPath, dir);
          nextChildren[fullKey] = items;
        }

        // Single atomic state update - 0 intermediate re-renders!
        set({
          expandedDirs: nextExpanded,
          dirChildren: nextChildren,
          selectedNodePath: fullPath,
          locateHighlightTimestamp: Date.now(),
          isLocating: false,
        });
        return;
      }
    } catch (err) {
      console.warn('[WorkspaceExplorer] Fast locate-ancestors request failed, falling back:', err);
    }

    // Fallback path: Parallel Promise.all across any missing ancestor directories
    try {
      const missingDirs = ancestors.filter((dir) => {
        const fullKey = buildDirKey(repoPath, dir);
        return !get().dirChildren[fullKey];
      });

      const nextExpanded = new Set(get().expandedDirs);
      for (const dir of ancestors) {
        nextExpanded.add(buildDirKey(repoPath, dir));
      }
      set({ expandedDirs: nextExpanded });

      if (missingDirs.length > 0) {
        await Promise.all(missingDirs.map((dir) => get().ensureDirExpanded(repoPath, dir)));
      }

      set({
        selectedNodePath: fullPath,
        locateHighlightTimestamp: Date.now(),
        isLocating: false,
      });
    } catch {
      set({ isLocating: false });
    }
  },

  selectNode: (nodePath: string) => set({ selectedNodePath: nodePath }),

  refreshDir: async (repoPath: string, subDir: string = '') => {
    const fullKey = buildDirKey(repoPath, subDir);
    const cleanSub = subDir ? subDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : '';
    const items = await fetchDirItemsDeduped(repoPath, cleanSub);
    if (!items) return;

    set((state) => {
      const updatedChildren = {
        ...state.dirChildren,
        [fullKey]: items,
      };
      const pruned = pruneMissingSubdirCaches(
        state.expandedDirs,
        updatedChildren,
        repoPath,
        cleanSub,
        items
      );
      return {
        expandedDirs: pruned.mutated ? pruned.nextExpanded : state.expandedDirs,
        dirChildren: pruned.nextChildren,
      };
    });
  },

  refreshRepoDirsBatch: async (repoPath: string, subDirs: string[]) => {
    if (!repoPath || !Array.isArray(subDirs) || subDirs.length === 0) return;
    const uniqueDirs = Array.from(
      new Set(subDirs.map((d) => (d ? d.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : '')))
    );
    try {
      const res = await fetch('/api/fs/tree-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoPath, dirs: uniqueDirs }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { trees?: Record<string, FileTreeNodeItem[]> };
      if (!data || !data.trees || typeof data.trees !== 'object') return;

      set((state) => {
        let nextExpanded = state.expandedDirs;
        let nextChildren = { ...state.dirChildren };
        let expandedMutated = false;

        // Sort shallow-to-deep so parent pruning clears disappeared subtrees cleanly
        const entries = Object.entries(data.trees!).sort(([a], [b]) => a.length - b.length);
        for (const [subDir, items] of entries) {
          if (!Array.isArray(items)) continue;
          const fullKey = buildDirKey(repoPath, subDir);
          nextChildren[fullKey] = items;
          const pruned = pruneMissingSubdirCaches(
            nextExpanded,
            nextChildren,
            repoPath,
            subDir,
            items
          );
          if (pruned.mutated) {
            nextExpanded = pruned.nextExpanded;
            nextChildren = pruned.nextChildren;
            expandedMutated = true;
          }
        }

        return {
          ...(expandedMutated ? { expandedDirs: nextExpanded } : {}),
          dirChildren: nextChildren,
        };
      });
    } catch (err) {
      console.warn('[Explorer] Batch directory refresh failed:', repoPath, err);
    }
  },

  refreshExpandedDirsForRepo: async (repoPath: string, includeRootIfUnexpanded = false) => {
    if (!repoPath) return;
    const { expandedDirs } = get();
    const subDirs: string[] = [];
    for (const key of expandedDirs) {
      const sub = extractSubDirFromKey(repoPath, key);
      if (sub !== null) {
        subDirs.push(sub);
      }
    }
    if (includeRootIfUnexpanded && !subDirs.includes('')) {
      subDirs.push('');
    }
    if (subDirs.length === 0) return;
    await get().refreshRepoDirsBatch(repoPath, subDirs);
  },

  refreshAllExpandedDirs: async (repoPaths: string[], includeUnexpandedRoots = false) => {
    if (!Array.isArray(repoPaths) || repoPaths.length === 0) return;
    set({ isRefreshing: true });
    try {
      await Promise.all(
        repoPaths.map((p) => get().refreshExpandedDirsForRepo(p, includeUnexpandedRoots))
      );
    } finally {
      set({ isRefreshing: false });
    }
  },
}));
