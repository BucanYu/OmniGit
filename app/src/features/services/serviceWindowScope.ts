import type { ServiceConfig, ServiceRuntimeState } from './types';
import { normalizePath } from '../../store/storeHelpers';

const WINDOW_INSTANCE_STORAGE_KEY = 'omnigit_window_instance_id';
let fallbackWindowInstanceId = '';

/**
 * Returns a stable identifier unique to the current Electron BrowserWindow or browser tab.
 * Stored in `sessionStorage` so reloads keep window ownership while separate windows isolate cleanly.
 */
export function getWindowInstanceId(): string {
  if (typeof window !== 'undefined') {
    try {
      let id = sessionStorage.getItem(WINDOW_INSTANCE_STORAGE_KEY);
      if (!id) {
        id = `win_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        sessionStorage.setItem(WINDOW_INSTANCE_STORAGE_KEY, id);
      }
      return id;
    } catch {}
  }
  if (!fallbackWindowInstanceId) {
    fallbackWindowInstanceId = `win_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }
  return fallbackWindowInstanceId;
}

export interface WorkspaceProjectRef {
  id: string;
  path: string;
}

export function normalizeServiceScopePath(p: string): string {
  return p ? normalizePath(p) : '';
}

/**
 * Returns running/starting service IDs belonging to the given window's workspace projects.
 * When `ownedByCurrentWindowOnly` is true, excludes processes launched by another open window
 * so closing an idle (or secondary) window never prompts for or terminates another window's tasks.
 */
export function getWorkspaceRunningServiceIds(
  state: {
    configsByProject: Record<string, ServiceConfig[]>;
    runtimeStates: Record<string, ServiceRuntimeState>;
  },
  projects: WorkspaceProjectRef[],
  ownedByCurrentWindowOnly = false
): string[] {
  if (!Array.isArray(projects) || projects.length === 0) return [];

  const projectIds = new Set<string>();
  const projectPaths = new Set<string>();
  const workspaceServiceIds = new Set<string>();

  for (const p of projects) {
    if (!p) continue;
    if (p.id) projectIds.add(p.id);
    const norm = normalizeServiceScopePath(p.path);
    if (norm) projectPaths.add(norm);

    const listByPath = norm ? state.configsByProject[norm] : undefined;
    const listById = p.id ? state.configsByProject[p.id] : undefined;
    for (const cfg of listByPath || listById || []) {
      if (cfg?.id) workspaceServiceIds.add(cfg.id);
    }
  }

  const currentWindowId = getWindowInstanceId();
  const matchedIds: string[] = [];

  for (const [id, runtime] of Object.entries(state.runtimeStates)) {
    if (!runtime || (runtime.status !== 'running' && runtime.status !== 'starting')) {
      continue;
    }

    const runtimeNormPath = runtime.projectPath ? normalizeServiceScopePath(runtime.projectPath) : '';
    const runtimeProjectIdNorm = runtime.projectId ? normalizeServiceScopePath(runtime.projectId) : '';
    const belongsToWorkspace =
      workspaceServiceIds.has(id) ||
      (runtimeNormPath !== '' && projectPaths.has(runtimeNormPath)) ||
      (runtime.projectId !== undefined &&
        (projectIds.has(runtime.projectId) || (runtimeProjectIdNorm !== '' && projectPaths.has(runtimeProjectIdNorm))));

    if (!belongsToWorkspace) continue;

    if (ownedByCurrentWindowOnly && runtime.ownerWindowId && runtime.ownerWindowId !== currentWindowId) {
      continue;
    }

    matchedIds.push(id);
  }

  return matchedIds;
}
