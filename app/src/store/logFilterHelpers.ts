import type { BranchItem, GitAuthorItem, LogFilterOptions } from './types';
import { normalizePath } from './storeHelpers';

export const DEFAULT_LOG_FILTERS: LogFilterOptions = {
  query: '',
  branch: 'all',
  author: 'all',
  dateRange: 'all',
};

const MAX_PROJECT_LOG_FILTER_CACHE = 20;
const projectLogFiltersCache = new Map<string, LogFilterOptions>();

export function cloneDefaultLogFilters(): LogFilterOptions {
  return { ...DEFAULT_LOG_FILTERS };
}

export function hasActiveLogFilters(filters?: LogFilterOptions | null): boolean {
  if (!filters) return false;
  return Boolean(
    (filters.query && filters.query.trim()) ||
      (filters.branch && filters.branch !== 'all') ||
      (filters.author && filters.author !== 'all') ||
      (filters.dateRange && filters.dateRange !== 'all')
  );
}

export function saveProjectLogFilters(repoPath: string, filters: LogFilterOptions): void {
  const norm = normalizePath(repoPath);
  if (!norm || !filters) return;
  if (projectLogFiltersCache.has(norm)) {
    projectLogFiltersCache.delete(norm);
  } else if (projectLogFiltersCache.size >= MAX_PROJECT_LOG_FILTER_CACHE) {
    const oldestKey = projectLogFiltersCache.keys().next().value;
    if (oldestKey) {
      projectLogFiltersCache.delete(oldestKey);
    }
  }
  projectLogFiltersCache.set(norm, { ...filters });
}

export function clearProjectLogFilters(repoPath: string): void {
  const norm = normalizePath(repoPath);
  if (norm) {
    projectLogFiltersCache.delete(norm);
  }
}

export function sanitizeLogFiltersForRepo(
  filters: LogFilterOptions,
  branches?: BranchItem[],
  authors?: GitAuthorItem[],
  gitUserName?: string
): LogFilterOptions {
  const next: LogFilterOptions = { ...filters };

  if (
    next.branch &&
    next.branch !== 'all' &&
    next.branch !== 'current' &&
    next.branch !== 'HEAD' &&
    Array.isArray(branches) &&
    branches.length > 0
  ) {
    const branchExists = branches.some((b) => b && b.name === next.branch);
    if (!branchExists) {
      next.branch = 'all';
    }
  }

  if (
    next.author &&
    next.author !== 'all' &&
    Array.isArray(authors) &&
    authors.length > 0
  ) {
    const authorExists =
      authors.some((a) => a && a.name === next.author) ||
      Boolean(gitUserName && gitUserName === next.author);
    if (!authorExists) {
      next.author = 'all';
    }
  }

  return next;
}

export function resolveProjectLogFilters(
  repoPath: string,
  branches?: BranchItem[],
  authors?: GitAuthorItem[],
  gitUserName?: string
): LogFilterOptions {
  const norm = normalizePath(repoPath);
  const cached = norm ? projectLogFiltersCache.get(norm) : undefined;
  const base = cached ? { ...cached } : cloneDefaultLogFilters();
  return sanitizeLogFiltersForRepo(base, branches, authors, gitUserName);
}

// Monotonic request token + AbortController for commit log fetches across project switches
let activeCommitLogRequestId = 0;
let activeCommitLogAbortController: AbortController | null = null;

export function abortActiveCommitLogRequest(): void {
  activeCommitLogRequestId++;
  if (activeCommitLogAbortController) {
    try {
      activeCommitLogAbortController.abort();
    } catch {}
    activeCommitLogAbortController = null;
  }
}

export function beginCommitLogRequest(): { requestId: number; signal: AbortSignal } {
  abortActiveCommitLogRequest();
  const requestId = activeCommitLogRequestId;
  const controller = new AbortController();
  activeCommitLogAbortController = controller;
  return { requestId, signal: controller.signal };
}

export function isCurrentCommitLogRequest(requestId: number): boolean {
  return requestId === activeCommitLogRequestId;
}

export function clearCommitLogControllerIfCurrent(requestId: number): void {
  if (requestId === activeCommitLogRequestId) {
    activeCommitLogAbortController = null;
  }
}
