/**
 * test-commit-log-multiproject-e2e.cjs
 * Regression E2E test for multi-project commit/merge switching & Commit Log query stability:
 * 1. Verifies backend /api/git/commits handles conflict repos, regex meta-char queries, and invalid refs.
 * 2. Verifies per-repo log filter isolation (stale branch/query/author never poisons project 3/4).
 * 3. Verifies rapid multi-project switching and concurrent loadRepoData never wipe commitLogs with [].
 * 4. Verifies filtered empty results never pollute L1/L2/L3 snapshot cache.
 */

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = Number(process.env.CDP_PORT || 9589);
const TARGET_PORT = Number(process.env.OMNIGIT_PORT || 5345);
const APP_URL = `http://127.0.0.1:${TARGET_PORT}/?ws=e2e_commit_log_regression`;
const API_BASE = `http://127.0.0.1:${TARGET_PORT}`;
const REPORTS_DIR = path.resolve(__dirname, '..', 'reports');
const TEMP_ROOT = path.join(os.tmpdir(), `omnigit_log_e2e_${Date.now()}`);
const TEMP_USER_DATA = path.join(TEMP_ROOT, 'chrome_profile');

let failures = 0;
function report(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''}`);
  if (!ok) failures++;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function setupTempGitRepos() {
  fs.mkdirSync(TEMP_ROOT, { recursive: true });
  const specs = [
    { dirName: 'repo1-be', branch: 'dev-v2.2', subject1: 'feat: initial backend setup', subject2: 'fix(api): [fix] handle sso(auth) token' },
    { dirName: 'repo2-conflict', branch: 'dev-province', subject1: 'chore: base config', subject2: 'feat: province portal route' },
    { dirName: 'repo3-h5', branch: 'dev', subject1: 'feat: h5 scaffold', subject2: 'fix: sample scan page' },
    { dirName: 'repo4-service', branch: 'dev-dataassets', subject1: 'feat: service init', subject2: 'refactor: asset pipeline' },
  ];

  const paths = {};
  for (const spec of specs) {
    const repoDir = path.join(TEMP_ROOT, spec.dirName);
    fs.mkdirSync(repoDir, { recursive: true });
    git(repoDir, ['init', '-b', spec.branch]);
    git(repoDir, ['config', 'user.name', 'Test User']);
    git(repoDir, ['config', 'user.email', 'test@example.com']);

    fs.writeFileSync(path.join(repoDir, 'README.md'), `# ${spec.dirName}\nline1\n`, 'utf8');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', spec.subject1]);

    fs.writeFileSync(path.join(repoDir, 'app.txt'), `${spec.dirName} v2\n`, 'utf8');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', spec.subject2]);

    if (spec.dirName === 'repo2-conflict') {
      // Create an active merge conflict on repo2-conflict
      git(repoDir, ['checkout', '-b', 'feature-incoming']);
      fs.writeFileSync(path.join(repoDir, 'conflict.ts'), 'export const mode = "incoming";\n', 'utf8');
      git(repoDir, ['add', '.']);
      git(repoDir, ['commit', '-m', 'feat: incoming change']);

      git(repoDir, ['checkout', spec.branch]);
      fs.writeFileSync(path.join(repoDir, 'conflict.ts'), 'export const mode = "local";\n', 'utf8');
      git(repoDir, ['add', '.']);
      git(repoDir, ['commit', '-m', 'feat: local change']);

      try {
        git(repoDir, ['merge', 'feature-incoming']);
      } catch {
        // Expected merge conflict
      }
    }

    paths[spec.dirName] = repoDir;
  }

  return paths;
}

async function verifyBackendApi(repoPaths) {
  // 1. Conflicted repository still returns commit logs
  const resConflict = await fetch(
    `${API_BASE}/api/git/commits?path=${encodeURIComponent(repoPaths['repo2-conflict'])}&branch=all&limit=50&skip=0`
  );
  const conflictCommits = await resConflict.json();
  report(
    'API: Conflicted repo returns commit logs',
    resConflict.status === 200 && Array.isArray(conflictCommits) && conflictCommits.length >= 3,
    { status: resConflict.status, count: Array.isArray(conflictCommits) ? conflictCommits.length : conflictCommits }
  );

  // 2. Fixed-strings query with regex metacharacters [fix] / sso(auth) succeeds
  const resMeta = await fetch(
    `${API_BASE}/api/git/commits?path=${encodeURIComponent(repoPaths['repo1-be'])}&branch=all&query=${encodeURIComponent('[fix] handle sso(auth)')}`
  );
  const metaCommits = await resMeta.json();
  report(
    'API: Regex metacharacter query matches commit cleanly',
    resMeta.status === 200 && Array.isArray(metaCommits) && metaCommits.length === 1,
    { status: resMeta.status, count: Array.isArray(metaCommits) ? metaCommits.length : metaCommits }
  );

  // 3. Invalid/missing branch returns explicit error instead of silent 200 []
  const resMissingBranch = await fetch(
    `${API_BASE}/api/git/commits?path=${encodeURIComponent(repoPaths['repo3-h5'])}&branch=${encodeURIComponent('dev-v2.2')}`
  );
  const missingBody = await resMissingBranch.json();
  report(
    'API: Missing branch returns explicit error status',
    !resMissingBranch.ok && Boolean(missingBody && missingBody.error),
    { status: resMissingBranch.status, error: missingBody?.error }
  );
}

async function main() {
  if (!fs.existsSync(REPORTS_DIR)) fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const repoPaths = setupTempGitRepos();
  let chromeProcess = null;
  let ws = null;

  try {
    await verifyBackendApi(repoPaths);

    console.log('>>> [E2E] Launching Headless Chrome on port', DEBUG_PORT);
    chromeProcess = spawn(CHROME_PATH, [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--disable-extensions',
      `--user-data-dir=${TEMP_USER_DATA}`,
      '--disable-gpu',
      '--window-size=1440,900',
      'about:blank',
    ]);

    let wsUrl = null;
    for (let i = 0; i < 30; i++) {
      await sleep(350);
      try {
        const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
        const list = await res.json();
        const page = list.find((t) => t.type === 'page');
        if (page && page.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {}
    }

    if (!wsUrl) {
      throw new Error('Failed to get Chrome WebSocket debugger URL');
    }
    console.log('>>> [E2E] Connected to Chrome CDP, navigating to', APP_URL);

    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });

    let curId = 1;
    const pendingRequests = new Map();
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.method === 'Runtime.consoleAPICalled') {
        const args = (data.params.args || []).map((a) => a.value ?? a.description).join(' ');
        console.log(`[Browser ${data.params.type}]`, args);
      }
      if (data.method === 'Runtime.exceptionThrown') {
        console.log('[Browser Exception]', JSON.stringify(data.params.exceptionDetails));
      }
      if (data.id && pendingRequests.has(data.id)) {
        const { resolve, reject } = pendingRequests.get(data.id);
        pendingRequests.delete(data.id);
        if (data.error) reject(data.error);
        else resolve(data.result);
      }
    };

    const sendCommand = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = curId++;
        pendingRequests.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    const evaluate = async (expression) => {
      const res = await sendCommand('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (res.exceptionDetails) {
        throw new Error(JSON.stringify(res.exceptionDetails));
      }
      return res.result ? res.result.value : undefined;
    };

    await sendCommand('Page.enable');
    await sendCommand('Runtime.enable');
    await sendCommand('Page.navigate', { url: APP_URL });

    // Poll until React + Zustand store mount on Vite dev server
    let storeReady = false;
    for (let i = 0; i < 40; i++) {
      await sleep(400);
      storeReady = await evaluate('Boolean(window.__appStore && window.__appStore.getState)');
      if (storeReady) break;
    }
    if (!storeReady) {
      throw new Error('Timed out waiting for window.__appStore to mount');
    }
    console.log('>>> [E2E] Page & store ready, setting workspace projects...');

    const allRepoPaths = [
      repoPaths['repo1-be'],
      repoPaths['repo2-conflict'],
      repoPaths['repo3-h5'],
      repoPaths['repo4-service'],
    ];

    // Load the 4 temp repos into the isolated test workspace
    const wsSetupRes = await evaluate(`(async () => {
      const store = window.__appStore.getState();
      console.log('Calling setWorkspaceProjects...');
      await store.setWorkspaceProjects(${JSON.stringify(allRepoPaths)});
      console.log('setWorkspaceProjects resolved, count =', window.__appStore.getState().projects.length);
      return window.__appStore.getState().projects.map(p => ({ id: p.id, name: p.name }));
    })()`);
    console.log('>>> [E2E] Workspace projects set:', JSON.stringify(wsSetupRes));
    await sleep(800);

    // 1. In repo1-be, switch to Commit Log tab and set repo1-only branch filter + query
    const repo1Result = await evaluate(`(async () => {
      const waitIdle = async () => {
        for (let i = 0; i < 60; i++) {
          if (!window.__appStore.getState().commitLogsLoading) break;
          await new Promise(r => setTimeout(r, 150));
        }
      };
      const s = window.__appStore;
      const p1 = s.getState().projects.find(p => p.name === 'repo1-be');
      await s.getState().setActiveProject(p1.id);
      s.getState().setActiveTab('log');
      await new Promise(r => setTimeout(r, 200));
      await waitIdle();
      s.getState().setLogFilters({ branch: 'dev-v2.2', query: '[fix]' });
      await new Promise(r => setTimeout(r, 100));
      await waitIdle();
      const st = s.getState();
      return {
        activeName: st.projects.find(p => p.id === st.activeProjectId)?.name,
        count: st.commitLogs.length,
        branch: st.logFilters.branch,
        query: st.logFilters.query,
        err: st.commitLogsError,
      };
    })()`);
    report(
      'UI: repo1-be filters by branch dev-v2.2 and [fix] query cleanly',
      repo1Result.activeName === 'repo1-be' && repo1Result.count === 1 && !repo1Result.err,
      repo1Result
    );

    // 2. Switch to repo2-conflict (which has merge conflict) and load log
    const repo2Result = await evaluate(`(async () => {
      const s = window.__appStore;
      const p2 = s.getState().projects.find(p => p.name === 'repo2-conflict');
      await s.getState().setActiveProject(p2.id);
      for (let i = 0; i < 60; i++) {
        if (!s.getState().commitLogsLoading && s.getState().commitLogs.length >= 3) break;
        await new Promise(r => setTimeout(r, 150));
      }
      const st = s.getState();
      return {
        activeName: st.projects.find(p => p.id === st.activeProjectId)?.name,
        isMerging: st.isMerging,
        conflictedCount: st.conflictedCount,
        count: st.commitLogs.length,
        branchFilter: st.logFilters.branch,
        queryFilter: st.logFilters.query,
        loading: st.commitLogsLoading,
        err: st.commitLogsError,
      };
    })()`);
    report(
      'UI: Switching to conflicted repo2 resets/isolates filters & loads logs',
      repo2Result.activeName === 'repo2-conflict' &&
        repo2Result.isMerging === true &&
        repo2Result.branchFilter === 'all' &&
        repo2Result.queryFilter === '' &&
        repo2Result.count >= 3 &&
        repo2Result.loading === false &&
        !repo2Result.err,
      repo2Result
    );

    // 3. Rapidly switch repo2 -> repo3 -> repo4 (simulating rapid multi-project workflow)
    const rapidSwitchResult = await evaluate(`(async () => {
      const waitIdle = async () => {
        for (let i = 0; i < 60; i++) {
          if (!window.__appStore.getState().commitLogsLoading) break;
          await new Promise(r => setTimeout(r, 150));
        }
      };
      const s = window.__appStore;
      const p3 = s.getState().projects.find(p => p.name === 'repo3-h5');
      const p4 = s.getState().projects.find(p => p.name === 'repo4-service');
      const p1 = s.getState().projects.find(p => p.name === 'repo1-be');

      // Fire switches without awaiting p3 fully before hitting p4
      const switch3 = s.getState().setActiveProject(p3.id);
      await new Promise(r => setTimeout(r, 20));
      await s.getState().setActiveProject(p4.id);
      await switch3;
      await new Promise(r => setTimeout(r, 150));
      await waitIdle();
      const st4 = s.getState();

      // Also visit p3 cleanly afterwards
      await s.getState().setActiveProject(p3.id);
      await new Promise(r => setTimeout(r, 150));
      await waitIdle();
      const st3 = s.getState();

      // Verify returning to repo1 preserves repo1's isolated filters
      await s.getState().setActiveProject(p1.id);
      await new Promise(r => setTimeout(r, 150));
      await waitIdle();
      const st1Back = s.getState();

      return {
        p4Name: st4.projects.find(p => p.id === st4.activeProjectId)?.name,
        p4Logs: st4.commitLogs.length,
        p4Loading: st4.commitLogsLoading,
        p4Err: st4.commitLogsError,
        p4FirstMsg: st4.commitLogs[0]?.message,
        p3Name: st3.projects.find(p => p.id === st3.activeProjectId)?.name,
        p3Logs: st3.commitLogs.length,
        p3Loading: st3.commitLogsLoading,
        p3Err: st3.commitLogsError,
        p3FirstMsg: st3.commitLogs[0]?.message,
        p1FilterPreserved: st1Back.logFilters.branch === 'dev-v2.2' && st1Back.logFilters.query === '[fix]',
      };
    })()`);
    report(
      'UI: Rapid switch repo3 -> repo4 loads non-empty logs for both without stale overwrite',
      rapidSwitchResult.p4Name === 'repo4-service' &&
        rapidSwitchResult.p4Logs >= 2 &&
        rapidSwitchResult.p4Loading === false &&
        !rapidSwitchResult.p4Err &&
        String(rapidSwitchResult.p4FirstMsg || '').includes('asset pipeline') &&
        rapidSwitchResult.p3Name === 'repo3-h5' &&
        rapidSwitchResult.p3Logs >= 2 &&
        rapidSwitchResult.p3Loading === false &&
        !rapidSwitchResult.p3Err &&
        String(rapidSwitchResult.p3FirstMsg || '').includes('sample scan page') &&
        rapidSwitchResult.p1FilterPreserved === true,
      rapidSwitchResult
    );

    // 4. Filtered empty query + loadRepoData non-force must NOT poison cache or wipe logs
    const cacheGuardResult = await evaluate(`(async () => {
      const waitIdle = async () => {
        for (let i = 0; i < 60; i++) {
          if (!window.__appStore.getState().commitLogsLoading) break;
          await new Promise(r => setTimeout(r, 150));
        }
      };
      const s = window.__appStore;
      const p3 = s.getState().projects.find(p => p.name === 'repo3-h5');
      await s.getState().setActiveProject(p3.id);
      await waitIdle();
      const initialCount = s.getState().commitLogs.length;

      // Apply non-matching query -> 0 logs
      s.getState().setLogFilters({ query: 'non_existent_query_xyz_999' });
      await new Promise(r => setTimeout(r, 100));
      await waitIdle();
      const emptyCount = s.getState().commitLogs.length;

      // Reset filters and run non-force loadRepoData (hits 15s TTL path)
      s.getState().resetLogFilters();
      await new Promise(r => setTimeout(r, 100));
      await waitIdle();
      const restoredCount = s.getState().commitLogs.length;
      await s.getState().loadRepoData(p3.path, false);
      const afterLoadRepoDataCount = s.getState().commitLogs.length;

      return { initialCount, emptyCount, restoredCount, afterLoadRepoDataCount };
    })()`);
    report(
      'UI: Filtered empty query & 15s TTL loadRepoData never wipe snapshot or live commitLogs',
      cacheGuardResult.initialCount >= 2 &&
        cacheGuardResult.emptyCount === 0 &&
        cacheGuardResult.restoredCount >= 2 &&
        cacheGuardResult.afterLoadRepoDataCount >= 2,
      cacheGuardResult
    );

    // Clean up test workspace state inside browser
    await evaluate(`(() => {
      const s = window.__appStore.getState();
      if (s.removeSavedWorkspace) {
        s.removeSavedWorkspace('e2e_commit_log_regression');
      }
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.includes('e2e_commit_log_regression') || k.includes('omnigit_log_e2e_'))) {
          localStorage.removeItem(k);
        }
      }
    })()`);
  } finally {
    if (ws) {
      try { ws.close(); } catch {}
    }
    if (chromeProcess) {
      try { chromeProcess.kill(); } catch {}
    }
    try {
      fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
    } catch {}
  }

  console.log(`\nSummary: ${failures === 0 ? 'ALL PASSED' : `${failures} FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Unhandled E2E error:', err);
  try {
    fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
  } catch {}
  process.exit(1);
});
