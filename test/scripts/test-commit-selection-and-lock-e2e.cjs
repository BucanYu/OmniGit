/**
 * test-commit-selection-and-lock-e2e.cjs
 * Regression E2E test for:
 * 1. Selective commit staging (unselected pre-staged files are NOT committed).
 * 2. Per-repo backend write lock serializing slow pre-commit hooks + concurrent git pull / double commit.
 * 3. Frontend checkbox preservation across silent syncs, forced refreshes, and repo switches.
 * 4. Frontend Commit button + Ctrl+Enter double-click guard & spinner state while committing.
 */

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = Number(process.env.CDP_PORT || 9591);
const TARGET_PORT = Number(process.env.OMNIGIT_PORT || 5345);
const APP_URL = `http://127.0.0.1:${TARGET_PORT}/?ws=e2e_commit_lock_regression`;
const API_BASE = `http://127.0.0.1:${TARGET_PORT}`;
const TEMP_ROOT = path.join(os.tmpdir(), `omnigit_commit_lock_e2e_${Date.now()}`);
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

function installSlowPreCommitHook(repoDir, seconds = 2) {
  const hookPath = path.join(repoDir, '.git', 'hooks', 'pre-commit');
  const logPath = path.join(repoDir, '.git', 'hook-runs.log').replace(/\\/g, '/');
  fs.writeFileSync(
    hookPath,
    `#!/bin/sh\necho "ran" >> "${logPath}"\necho "[hook] sleeping ${seconds}s..."\nsleep ${seconds}\nexit 0\n`,
    { encoding: 'utf8', mode: 0o755 }
  );
}

function setupTempGitRepos() {
  fs.mkdirSync(TEMP_ROOT, { recursive: true });

  // 1. Bare origin + peer clone + local repo for concurrent commit vs pull lock test
  const bareDir = path.join(TEMP_ROOT, 'origin.git');
  fs.mkdirSync(bareDir, { recursive: true });
  git(bareDir, ['init', '--bare', '-b', 'main']);

  const repoLockDir = path.join(TEMP_ROOT, 'repo-lock');
  fs.mkdirSync(repoLockDir, { recursive: true });
  git(repoLockDir, ['init', '-b', 'main']);
  git(repoLockDir, ['config', 'user.name', 'Test User']);
  git(repoLockDir, ['config', 'user.email', 'test@example.com']);
  fs.writeFileSync(path.join(repoLockDir, 'a.vue'), '<template>v1</template>\n', 'utf8');
  fs.writeFileSync(path.join(repoLockDir, 'b.ts'), 'export const b = 1;\n', 'utf8');
  fs.writeFileSync(path.join(repoLockDir, 'Dockerfile'), 'FROM nginx:stable\n', 'utf8');
  fs.writeFileSync(path.join(repoLockDir, 'c1.txt'), 'init c1\n', 'utf8');
  fs.writeFileSync(path.join(repoLockDir, 'c2.txt'), 'init c2\n', 'utf8');
  git(repoLockDir, ['add', '.']);
  git(repoLockDir, ['commit', '-m', 'chore: initial']);
  git(repoLockDir, ['remote', 'add', 'origin', bareDir]);
  git(repoLockDir, ['push', '-u', 'origin', 'main']);

  // Peer adds a non-conflicting remote commit for concurrent pull
  const peerDir = path.join(TEMP_ROOT, 'peer');
  git(TEMP_ROOT, ['clone', bareDir, peerDir]);
  git(peerDir, ['config', 'user.name', 'Peer User']);
  git(peerDir, ['config', 'user.email', 'peer@example.com']);
  fs.writeFileSync(path.join(peerDir, 'remote-update.txt'), 'from remote peer\n', 'utf8');
  git(peerDir, ['add', '.']);
  git(peerDir, ['commit', '-m', 'feat: peer update']);
  git(peerDir, ['push', 'origin', 'main']);

  // Modify 3 files in repo-lock, and pre-stage Dockerfile to verify selective unstage
  fs.writeFileSync(path.join(repoLockDir, 'a.vue'), '<template>v2</template>\n', 'utf8');
  fs.writeFileSync(path.join(repoLockDir, 'b.ts'), 'export const b = 2;\n', 'utf8');
  fs.writeFileSync(path.join(repoLockDir, 'Dockerfile'), 'FROM nginx:alpine\n', 'utf8');
  git(repoLockDir, ['add', 'Dockerfile']);

  // 2. UI E2E repos (repo-ui-1: frontend with package.json + slow hook; repo-ui-2: java with pom.xml)
  const repoUi1 = path.join(TEMP_ROOT, 'repo-ui-1');
  fs.mkdirSync(repoUi1, { recursive: true });
  git(repoUi1, ['init', '-b', 'main']);
  git(repoUi1, ['config', 'user.name', 'Test User']);
  git(repoUi1, ['config', 'user.email', 'test@example.com']);
  fs.writeFileSync(
    path.join(repoUi1, 'package.json'),
    JSON.stringify({ name: 'ui1', devDependencies: { 'lint-staged': '^11.0.0', eslint: '^8.0.0' } }),
    'utf8'
  );
  fs.writeFileSync(path.join(repoUi1, 'f1.ts'), 'export const f1 = 1;\n', 'utf8');
  fs.writeFileSync(path.join(repoUi1, 'f2.ts'), 'export const f2 = 1;\n', 'utf8');
  fs.writeFileSync(path.join(repoUi1, 'f3.ts'), 'export const f3 = 1;\n', 'utf8');
  git(repoUi1, ['add', '.']);
  git(repoUi1, ['commit', '-m', 'chore: init ui1']);
  fs.writeFileSync(path.join(repoUi1, 'f1.ts'), 'export const f1 = 2;\n', 'utf8');
  fs.writeFileSync(path.join(repoUi1, 'f2.ts'), 'export const f2 = 2;\n', 'utf8');
  fs.writeFileSync(path.join(repoUi1, 'f3.ts'), 'export const f3 = 2;\n', 'utf8');
  installSlowPreCommitHook(repoUi1, 2);

  const repoUi2 = path.join(TEMP_ROOT, 'repo-ui-2');
  fs.mkdirSync(repoUi2, { recursive: true });
  git(repoUi2, ['init', '-b', 'main']);
  git(repoUi2, ['config', 'user.name', 'Test User']);
  git(repoUi2, ['config', 'user.email', 'test@example.com']);
  fs.writeFileSync(path.join(repoUi2, 'pom.xml'), '<project></project>\n', 'utf8');
  fs.writeFileSync(path.join(repoUi2, 'README.md'), '# ui2\n', 'utf8');
  git(repoUi2, ['add', '.']);
  git(repoUi2, ['commit', '-m', 'chore: init ui2']);

  return { repoLockDir, repoUi1, repoUi2 };
}

async function postJson(endpoint, body) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function verifyBackendApi(repoLockDir) {
  // 1. Selective commit must commit ONLY a.vue and unstage pre-staged Dockerfile
  const selectiveRes = await postJson('/api/git/commit', {
    path: repoLockDir,
    files: ['a.vue'],
    message: 'feat: commit only a.vue',
    isAmend: false,
  });
  const headFiles = git(repoLockDir, ['show', '--name-only', '--pretty=', 'HEAD'])
    .split(/\r?\n/)
    .filter(Boolean);
  const stagedAfterSelective = git(repoLockDir, ['diff', '--cached', '--name-only'])
    .split(/\r?\n/)
    .filter(Boolean);
  const statusAfterSelective = git(repoLockDir, ['status', '--porcelain']);
  report(
    'API: Selective commit excludes pre-staged unselected files',
    selectiveRes.success === true &&
      headFiles.length === 1 &&
      headFiles[0] === 'a.vue' &&
      stagedAfterSelective.length === 0 &&
      statusAfterSelective.includes('b.ts') &&
      statusAfterSelective.includes('Dockerfile'),
    { selectiveRes, headFiles, stagedAfterSelective, statusAfterSelective }
  );

  // 2. Concurrent slow pre-commit hook commit + pull + second commit must serialize without HEAD lock errors
  installSlowPreCommitHook(repoLockDir, 2);
  fs.writeFileSync(path.join(repoLockDir, 'c1.txt'), 'updated c1\n', 'utf8');
  fs.writeFileSync(path.join(repoLockDir, 'c2.txt'), 'updated c2\n', 'utf8');

  const [commit1Res, pullRes, commit2Res] = await Promise.all([
    postJson('/api/git/commit', {
      path: repoLockDir,
      files: ['c1.txt'],
      message: 'feat: slow hook commit c1',
      isAmend: false,
    }),
    postJson('/api/git/pull', { path: repoLockDir }),
    postJson('/api/git/commit', {
      path: repoLockDir,
      files: ['c2.txt'],
      message: 'feat: queued commit c2',
      isAmend: false,
    }),
  ]);

  const combinedMsgs = [commit1Res.message, pullRes.message, commit2Res.message].join('\n');
  const recentLog = git(repoLockDir, ['log', '-n', '5', '--oneline']);
  report(
    'API: Concurrent commit + pull + commit serialize without HEAD lock error',
    commit1Res.success === true &&
      pullRes.success === true &&
      commit2Res.success === true &&
      !combinedMsgs.includes("cannot lock ref 'HEAD'") &&
      fs.existsSync(path.join(repoLockDir, 'remote-update.txt')),
    { commit1Res, pullRes, commit2Res, recentLog }
  );
}

async function main() {
  const { repoLockDir, repoUi1, repoUi2 } = setupTempGitRepos();
  let chromeProcess = null;
  let ws = null;

  try {
    await verifyBackendApi(repoLockDir);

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
    if (!wsUrl) throw new Error('Failed to get Chrome WebSocket debugger URL');

    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });

    let curId = 1;
    const pendingRequests = new Map();
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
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

    let storeReady = false;
    for (let i = 0; i < 40; i++) {
      await sleep(400);
      storeReady = await evaluate('Boolean(window.__appStore && window.__appStore.getState)');
      if (storeReady) break;
    }
    if (!storeReady) throw new Error('Timed out waiting for window.__appStore to mount');

    const setupState = await evaluate(`(async () => {
      const s = window.__appStore;
      await s.getState().setWorkspaceProjects(${JSON.stringify([repoUi1, repoUi2])});
      const p1 = s.getState().projects.find(p => p.name === 'repo-ui-1');
      await s.getState().setActiveProject(p1.id);
      await s.getState().loadRepoData(p1.path, true);
      return s.getState().files.map(f => ({ path: f.path, checked: f.checked }));
    })()`);
    report(
      'UI: Initial 3 modified files loaded checked by default',
      Array.isArray(setupState) && setupState.length === 3 && setupState.every((f) => f.checked === true),
      setupState
    );

    // Uncheck f2.ts and f3.ts, then trigger silent sync, force refresh, and repo switch
    const afterSyncChecks = await evaluate(`(async () => {
      const s = window.__appStore;
      const p1 = s.getState().projects.find(p => p.name === 'repo-ui-1');
      const p2 = s.getState().projects.find(p => p.name === 'repo-ui-2');

      s.getState().toggleFileCheck('f2.ts');
      s.getState().toggleFileCheck('f3.ts');

      await s.getState().syncRepoStatusSilently(p1.path);
      const afterSilent = s.getState().files.map(f => ({ path: f.path, checked: f.checked }));

      await s.getState().loadRepoData(p1.path, true);
      const afterRefresh = s.getState().files.map(f => ({ path: f.path, checked: f.checked }));

      await s.getState().setActiveProject(p2.id);
      await new Promise(r => setTimeout(r, 150));
      await s.getState().setActiveProject(p1.id);
      await s.getState().loadRepoData(p1.path, true);
      const afterSwitchBack = s.getState().files.map(f => ({ path: f.path, checked: f.checked }));

      return { afterSilent, afterRefresh, afterSwitchBack };
    })()`);

    const isExpectedChecked = (arr) =>
      Array.isArray(arr) &&
      arr.length === 3 &&
      arr.find((f) => f.path === 'f1.ts')?.checked === true &&
      arr.find((f) => f.path === 'f2.ts')?.checked === false &&
      arr.find((f) => f.path === 'f3.ts')?.checked === false;

    report(
      'UI: User unchecked files preserved across syncRepoStatusSilently, loadRepoData, and project switch',
      isExpectedChecked(afterSyncChecks.afterSilent) &&
        isExpectedChecked(afterSyncChecks.afterRefresh) &&
        isExpectedChecked(afterSyncChecks.afterSwitchBack),
      afterSyncChecks
    );

    // 1. Default runGitHooks === false skips hooks by default across languages;
    //    checking run-hooks-toolbar-checkbox enables hooks per repo & streams live progress.
    const commitUiResult = await evaluate(`(async () => {
      const s = window.__appStore;
      const defaultHookInfo = s.getState().commitHookInfo;
      const defaultRunHooks = s.getState().runGitHooks;
      const runHooksToolbar = document.querySelector('[data-testid="run-hooks-toolbar-checkbox"]');
      const btn = document.querySelector('[data-testid="commit-submit-btn"]');
      const pushBtn = document.querySelector('[data-testid="commit-and-push-btn"]');
      if (!btn || !pushBtn || !runHooksToolbar) return { missingBtn: true };

      // Commit #1: default unchecked runGitHooks === false -> skips pre-commit hook cleanly
      s.getState().setCommitMessage('feat: default fast commit f1 skipping hooks');
      await new Promise(r => setTimeout(r, 60));
      btn.click();
      let sawDefaultCommitting = false;
      for (let i = 0; i < 120; i++) {
        if (s.getState().isCommitting) sawDefaultCommitting = true;
        if (sawDefaultCommitting && !s.getState().isCommitting) break;
        await new Promise(r => setTimeout(r, 100));
      }
      for (let i = 0; i < 60; i++) {
        if (!s.getState().isRepoLoading && !s.getState().commitLogsLoading) break;
        await new Promise(r => setTimeout(r, 100));
      }
      const afterDefaultCommitFiles = s.getState().files.map(f => ({ path: f.path, checked: f.checked }));

      // Check run-hooks-toolbar-checkbox on repo-ui-1, verify per-repo isolation vs java repo-ui-2
      if (!runHooksToolbar.checked) {
        runHooksToolbar.click();
      }
      await new Promise(r => setTimeout(r, 50));
      const p1 = s.getState().projects.find(p => p.name === 'repo-ui-1');
      const p2 = s.getState().projects.find(p => p.name === 'repo-ui-2');
      await s.getState().setActiveProject(p2.id);
      await s.getState().loadRepoData(p2.path, true);
      const repo2HookInfo = s.getState().commitHookInfo;
      const repo2RunHooks = s.getState().runGitHooks;

      await s.getState().setActiveProject(p1.id);
      await s.getState().loadRepoData(p1.path, true);
      const repo1RunHooksRestored = s.getState().runGitHooks;

      // Commit #2: check f2.ts with runGitHooks === true -> executes slow hook & streams live progress
      s.getState().toggleFileCheck('f2.ts');
      s.getState().setCommitMessage('feat: commit f2 with hooks enabled');
      await new Promise(r => setTimeout(r, 60));

      btn.click();
      await new Promise(r => setTimeout(r, 350));

      const midCommitState = {
        isCommitting: s.getState().isCommitting,
        btnDisabled: btn.disabled,
        pushBtnDisabled: pushBtn.disabled,
        btnText: (btn.textContent || '').trim(),
        hasProgressBanner: Boolean(document.querySelector('[data-testid="commit-progress-banner"]')),
      };

      // Attempt duplicate click, Ctrl+Enter, and duplicate store commit() call while hook is running
      btn.click();
      const textarea = document.querySelector('textarea');
      if (textarea) {
        textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
      }
      await s.getState().commit(false);

      let observedHookProgress = '';
      for (let i = 0; i < 120; i++) {
        const bannerText = document.querySelector('[data-testid="commit-progress-banner"]')?.textContent || '';
        const storeProgress = s.getState().commitProgressText || '';
        if (storeProgress.includes('[hook]') || bannerText.includes('[hook]')) {
          observedHookProgress = storeProgress || bannerText;
        }
        if (!s.getState().isCommitting) break;
        await new Promise(r => setTimeout(r, 150));
      }

      for (let i = 0; i < 60; i++) {
        if (!s.getState().isRepoLoading && !s.getState().commitLogsLoading) break;
        await new Promise(r => setTimeout(r, 100));
      }

      // Verify branchOperationLoading (e.g., pulling upstream updates) also disables Commit buttons
      s.getState().setCommitMessage('feat: test branch busy lock');
      s.setState({ branchOperationLoading: { operating: true, type: 'update', branchName: 'main', message: 'Pulling...' } });
      await new Promise(r => setTimeout(r, 60));
      const busyPullDisabled = {
        btnDisabled: btn.disabled,
        pushBtnDisabled: pushBtn.disabled,
      };
      s.setState({ branchOperationLoading: null });
      s.getState().setCommitMessage('');

      return {
        defaultHookInfo,
        defaultRunHooks,
        sawDefaultCommitting,
        afterDefaultCommitFiles,
        repo2HookInfo,
        repo2RunHooks,
        repo1RunHooksRestored,
        midCommitState,
        observedHookProgress,
        busyPullDisabled,
        finalIsCommitting: s.getState().isCommitting,
        runHooksPersistedAfterCommit: s.getState().runGitHooks === true,
        endFiles: s.getState().files.map(f => ({ path: f.path, checked: f.checked })),
      };
    })()`);

    const uiHeadFiles = git(repoUi1, ['show', '--name-only', '--pretty=', 'HEAD'])
      .split(/\r?\n/)
      .filter(Boolean);
    const uiPrevHeadFiles = git(repoUi1, ['show', '--name-only', '--pretty=', 'HEAD~1'])
      .split(/\r?\n/)
      .filter(Boolean);
    const hookRunsLog = path.join(repoUi1, '.git', 'hook-runs.log');
    const hookRunCount = fs.existsSync(hookRunsLog)
      ? fs.readFileSync(hookRunsLog, 'utf8').trim().split(/\r?\n/).filter(Boolean).length
      : 0;
    report(
      'UI: Language-aware hook detection, default ignore hooks (--no-verify), per-repo toggle persistence, and live hook streaming',
      !commitUiResult.missingBtn &&
        commitUiResult.defaultHookInfo?.stack === 'frontend' &&
        commitUiResult.defaultHookInfo?.hasHooks === true &&
        commitUiResult.defaultRunHooks === false &&
        commitUiResult.sawDefaultCommitting === true &&
        commitUiResult.afterDefaultCommitFiles.length === 2 &&
        commitUiResult.afterDefaultCommitFiles.every((f) => f.checked === false) &&
        commitUiResult.repo2HookInfo?.stack === 'java' &&
        commitUiResult.repo2RunHooks === false &&
        commitUiResult.repo1RunHooksRestored === true &&
        commitUiResult.midCommitState?.isCommitting === true &&
        commitUiResult.midCommitState?.hasProgressBanner === true &&
        commitUiResult.midCommitState?.btnDisabled === true &&
        commitUiResult.midCommitState?.pushBtnDisabled === true &&
        commitUiResult.observedHookProgress.includes('[hook]') &&
        commitUiResult.busyPullDisabled?.btnDisabled === true &&
        commitUiResult.busyPullDisabled?.pushBtnDisabled === true &&
        commitUiResult.finalIsCommitting === false &&
        commitUiResult.runHooksPersistedAfterCommit === true &&
        commitUiResult.endFiles.length === 1 &&
        commitUiResult.endFiles[0].path === 'f3.ts' &&
        commitUiResult.endFiles[0].checked === false &&
        hookRunCount === 1 &&
        uiPrevHeadFiles.length === 1 &&
        uiPrevHeadFiles[0] === 'f1.ts' &&
        uiHeadFiles.length === 1 &&
        uiHeadFiles[0] === 'f2.ts',
      { commitUiResult, hookRunCount, uiPrevHeadFiles, uiHeadFiles }
    );
  } finally {
    try { ws?.close(); } catch {}
    try { chromeProcess?.kill(); } catch {}
    try { fs.rmSync(TEMP_ROOT, { recursive: true, force: true }); } catch {}
  }

  if (failures > 0) {
    console.error(`\nTotal failures: ${failures}`);
    process.exit(1);
  }
  console.log('\nAll commit selection & lock E2E checks passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
