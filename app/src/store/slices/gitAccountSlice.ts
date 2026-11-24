import type { GitAuthorItem, WorkspaceGitAccount } from '../types';
import { safeLocalStorageSetItem } from '../storeHelpers';
import { getLocale } from '../../locales';

export const createGitAccountSlice = (set: any, get: any) => ({
  loadWorkspaceAccounts: async () => {
    const state = get();
    const currentProject = state.projects.find((p: any) => p.id === state.activeProjectId);
    const paths = state.workspaceProjectPaths.length > 0
      ? state.workspaceProjectPaths
      : state.projects.map((p: any) => p.path);

    try {
      const res = await fetch('/api/git/workspace-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectPaths: paths,
          activePath: currentProject?.path || '',
        }),
      });
      let accounts: WorkspaceGitAccount[] = await res.json();
      if (!Array.isArray(accounts)) accounts = [];

      // Maintain a persistent pool of all known accounts in this workspace so accounts never disappear on switch
      const poolKey = 'omnigit_workspace_known_accounts_pool';
      let pool: WorkspaceGitAccount[] = [];
      try {
        const rawPool = typeof window !== 'undefined' ? localStorage.getItem(poolKey) : null;
        if (rawPool) pool = JSON.parse(rawPool);
      } catch {}

      // Merge newly fetched accounts into pool
      for (const acc of accounts) {
        const key = (acc.email || acc.username || acc.name).toLowerCase().trim();
        const existingIdx = pool.findIndex(
          (p) => (p.email || p.username || p.name).toLowerCase().trim() === key
        );
        if (existingIdx >= 0) {
          pool[existingIdx] = { ...pool[existingIdx], ...acc };
        } else {
          pool.push(acc);
        }
      }

      // Also merge any user-defined custom accounts
      try {
        const rawCustom = typeof window !== 'undefined' ? localStorage.getItem('omnigit_custom_git_accounts') : null;
        if (rawCustom) {
          const customAccounts: WorkspaceGitAccount[] = JSON.parse(rawCustom);
          for (const ca of customAccounts) {
            const key = (ca.email || ca.username || ca.name).toLowerCase().trim();
            if (!pool.some((p) => (p.email || p.username || p.name).toLowerCase().trim() === key)) {
              pool.push(ca);
            }
          }
        }
      } catch {}

      // Re-hydrate any pooled accounts that were not in the scan into accounts list (as available accounts)
      for (const pooled of pool) {
        const key = (pooled.email || pooled.username || pooled.name).toLowerCase().trim();
        if (!accounts.some((a) => (a.email || a.username || a.name).toLowerCase().trim() === key)) {
          accounts.push({
            ...pooled,
            isCurrent: false,
            projectPaths: [],
            projectNames: [],
          });
        }
      }

      // Save updated pool
      try {
        if (typeof window !== 'undefined') {
          safeLocalStorageSetItem(poolKey, JSON.stringify(pool));
        }
      } catch {}

      // Determine which account is currently active for the selected project
      if (currentProject) {
        const normCurrent = currentProject.path.replace(/\\/g, '/').toLowerCase();
        // Priority 1: Match by live gitUser for this repo
        const liveUser = get().gitUser;
        let matched: WorkspaceGitAccount | undefined;
        if (liveUser?.name) {
          matched = accounts.find(
            (a) =>
              a.name.toLowerCase() === liveUser.name.toLowerCase() ||
              (a.email && liveUser.email && a.email.toLowerCase() === liveUser.email.toLowerCase())
          );
        }
        // Priority 2: Match by projectPaths
        if (!matched) {
          matched = accounts.find((a) =>
            a.projectPaths.some((p) => p.replace(/\\/g, '/').toLowerCase() === normCurrent)
          );
        }
        if (matched) {
          accounts.forEach((a) => {
            a.isCurrent = a.id === matched!.id;
          });
        }
      }

      // Map to gitAuthors for backwards compatibility with LogFilterBar if repo committers haven't loaded yet
      const fallbackAuthors: GitAuthorItem[] = accounts.map((a) => ({
        name: a.name,
        email: a.email,
        commitCount: a.projectNames.length,
        isCurrent: a.isCurrent,
      }));

      const currentAcc = accounts.find((a) => a.isCurrent) || accounts[0];

      set((s: any) => {
        let selected = s.selectedAuthorNames;
        if (selected.length === 0 && accounts.length > 0 && currentAcc) {
          selected = [currentAcc.name];
        }
        return {
          workspaceAccounts: accounts,
          gitAuthors: s.gitAuthors.length > 0 ? s.gitAuthors : fallbackAuthors,
          selectedAuthorNames: selected,
          gitUser: currentAcc ? { name: currentAcc.name, email: currentAcc.email } : s.gitUser,
        };
      });
    } catch (e) {
      console.error('Failed to load workspace accounts:', e);
    }
  },

  toggleAuthorFilter: (authorName: string) =>
    set((state: any) => {
      const exists = state.selectedAuthorNames.includes(authorName);
      let updated: string[];
      if (exists) {
        updated = state.selectedAuthorNames.filter((n: string) => n !== authorName);
      } else {
        updated = [...state.selectedAuthorNames, authorName];
      }
      return { selectedAuthorNames: updated };
    }),

  setPrimaryAuthor: (authorName: string) =>
    set(() => ({
      selectedAuthorNames: [authorName],
    })),

  selectAllAuthors: () =>
    set((state: any) => ({
      selectedAuthorNames: state.workspaceAccounts.map((a: any) => a.name),
    })),

  clearAuthorFilter: () =>
    set(() => ({
      selectedAuthorNames: [],
    })),

  switchActiveGitUser: async (
    name: string,
    email: string,
    isGlobal = false,
    applyToAllWorkspace = false
  ) => {
    const state = get();
    const currentProject = state.projects.find((p: any) => p.id === state.activeProjectId);
    const workspacePaths = state.workspaceProjectPaths.length > 0
      ? state.workspaceProjectPaths
      : state.projects.map((p: any) => p.path);

    try {
      const res = await fetch('/api/git/switch-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: currentProject?.path || '',
          name,
          email,
          isGlobal,
          applyToAllWorkspace,
          workspacePaths,
        }),
      });
      const data = await res.json();
      if (data.success && data.user) {
        const t = getLocale(get().language);
        const isZh = get().language === 'zh-CN';
        set((s: any) => ({
          gitUser: data.user,
          selectedAuthorNames: [
            data.user.name,
            ...s.selectedAuthorNames.filter((n: string) => n !== data.user.name),
          ],
          notification: {
            id: Date.now(),
            title: t.notifications.switchedIdentity(data.user.name),
            detail: `${data.user.name} <${data.user.email}>${
              applyToAllWorkspace
                ? (isZh ? ' (已同步至工作空间所有项目)' : ' (Applied to all workspace projects)')
                : isGlobal
                ? (isZh ? ' (已设为全局配置)' : ' (Configured globally)')
                : (isZh ? ` (当前项目: ${currentProject?.name})` : ` (Project: ${currentProject?.name})`)
            }`,
            type: 'success',
          },
        }));
        await get().loadWorkspaceAccounts();
      }
    } catch (e: any) {
      alert(`Failed to switch user: ${e.message}`);
    }
  },

  addCustomGitAccount: async (data: {
    name: string;
    email: string;
    username?: string;
    password?: string;
    scope: 'project' | 'workspace' | 'global';
  }) => {
    const isGlobal = data.scope === 'global';
    const applyToAllWorkspace = data.scope === 'workspace';

    // Save to localStorage so it persists across reloads
    try {
      let customAccounts: WorkspaceGitAccount[] = [];
      const raw = typeof window !== 'undefined' ? localStorage.getItem('omnigit_custom_git_accounts') : null;
      if (raw) customAccounts = JSON.parse(raw);
      const dedupeKey = (data.email || data.username || data.name).toLowerCase().trim();
      customAccounts = customAccounts.filter(
        (a) => (a.email || a.username || a.name).toLowerCase().trim() !== dedupeKey
      );
      customAccounts.push({
        id: dedupeKey,
        name: data.name,
        email: data.email,
        username: data.username || data.name,
        projectPaths: [],
        projectNames: [],
        isCurrent: true,
        hasPassword: !!data.password,
        source: 'custom',
      });
      if (typeof window !== 'undefined') {
        safeLocalStorageSetItem('omnigit_custom_git_accounts', JSON.stringify(customAccounts));
      }
    } catch {}

    await get().switchActiveGitUser(data.name, data.email, isGlobal, applyToAllWorkspace);
  },
});
