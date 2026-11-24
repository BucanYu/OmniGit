/**
 * test-explorer-external-split-e2e.cjs
 * E2E Regression test for Workspace Explorer + Code Editor external file split/add/delete sync:
 * 1. Creates two temp Git repos (repo-primary with docs/doc-part1.md, repo-secondary with docs/guide.md).
 * 2. Switches to Explorer mode, expands repo-primary & docs/, opens doc-part1.md in Code Editor.
 * 3. Externally modifies doc-part1.md and splits/creates doc-part2.md -> clicks Refresh All button -> verifies BOTH files appear in docs/ immediately.
 * 4. Externally adds doc-part3.md -> collapses & re-expands docs/ (SWR) -> verifies doc-part3.md appears automatically.
 * 5. Externally adds doc-part4.md in non-active repo-secondary/docs -> switches away from Explorer to Git and back to Explorer -> verifies doc-part4.md appears automatically without manual refresh.
 * 6. Verifies opened doc-part1.md tab hot-reloads updated content and marks readError when deleted from disk.
 */

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = Number(process.env.CDP_PORT || 9591);
const TARGET_PORT = Number(process.env.OMNIGIT_PORT || 5345);
const APP_URL = `http://127.0.0.1:${TARGET_PORT}/?ws=e2e_explorer_split_sync`;
const TEMP_ROOT = path.join(os.tmpdir(), `omnigit_explorer_split_e2e_${Date.now()}`);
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

function setupTempRepos() {
  fs.mkdirSync(TEMP_ROOT, { recursive: true });

  const repo1 = path.join(TEMP_ROOT, 'SoilSurveyDataApplyBE');
  const repo2 = path.join(TEMP_ROOT, 'ssda-v2');
  for (const [dir, docName, body] of [
    [repo1, '开放单点登录(SSO)第三方接入规范.md', '# SSO Spec v1\nInitial single document.\n'],
    [repo2, 'guide.md', '# Secondary Repo Doc\nInitial.\n'],
  ]) {
    fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
    git(dir, ['init', '-b', 'dev']);
    git(dir, ['config', 'user.name', 'Test User']);
    git(dir, ['config', 'user.email', 'test@example.com']);
    fs.writeFileSync(path.join(dir, 'README.md'), `# ${path.basename(dir)}\n`, 'utf8');
    fs.writeFileSync(path.join(dir, 'docs', docName), body, 'utf8');
    git(dir, ['add', '.']);
    git(dir, ['commit', '-m', 'init docs']);
  }

  return { repo1, repo2 };
}

async function main() {
  const { repo1, repo2 } = setupTempRepos();
  let chromeProcess = null;
  let ws = null;

  try {
    console.log('>>> [Explorer Split E2E] Launching Headless Chrome on port', DEBUG_PORT);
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
      storeReady = await evaluate('Boolean(window.__appStore && window.__workspaceExplorerStore && window.__editorTabsStore && window.__workbenchStore)');
      if (storeReady) break;
    }
    if (!storeReady) {
      throw new Error('Timed out waiting for OmniGit stores to mount');
    }

    // Load 2 temp repos into isolated workspace & switch to Explorer mode
    await evaluate(`(async () => {
      await window.__appStore.getState().setWorkspaceProjects(${JSON.stringify([repo1, repo2])});
      window.__workbenchStore.getState().setWorkbenchMode('explorer');
      await new Promise(r => setTimeout(r, 200));
      const exp = window.__workspaceExplorerStore.getState();
      await exp.ensureDirExpanded(${JSON.stringify(repo1)}, '');
      await exp.ensureDirExpanded(${JSON.stringify(repo1)}, 'docs');
      await exp.ensureDirExpanded(${JSON.stringify(repo2)}, '');
      await exp.ensureDirExpanded(${JSON.stringify(repo2)}, 'docs');
      const part1Path = ${JSON.stringify(path.join(repo1, 'docs', '开放单点登录(SSO)第三方接入规范.md'))};
      await window.__editorTabsStore.getState().openFileTab({
        filePath: part1Path,
        repoPath: ${JSON.stringify(repo1)},
        relativePath: 'docs/开放单点登录(SSO)第三方接入规范.md',
        repoName: 'SoilSurveyDataApplyBE',
      });
    })()`);
    await sleep(600);

    const initialFiles = await evaluate(`(() => {
      const exp = window.__workspaceExplorerStore.getState();
      const normKey = ${JSON.stringify(repo1.replace(/\\/g, '/') + '/docs')};
      return (exp.dirChildren[normKey] || []).map(i => i.name);
    })()`);
    report(
      'Initial explorer docs/ shows 1 file before split',
      initialFiles.length === 1 && initialFiles[0] === '开放单点登录(SSO)第三方接入规范.md',
      initialFiles
    );

    // Scenario 1: Externally edit part1.md & split out part2.md, then click Refresh All
    fs.writeFileSync(
      path.join(repo1, 'docs', '开放单点登录(SSO)第三方接入规范.md'),
      '# SSO Spec v2\nUpdated after split.\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(repo1, 'docs', '开放单点登录(SSO)系统内部配置指南.md'),
      '# SSO Internal Config Guide\nSplit second file.\n',
      'utf8'
    );

    await evaluate(`(async () => {
      const btn = document.querySelector('button[title*="刷新文件树"], button[title*="Refresh File Tree"]');
      if (btn) btn.click();
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 150));
        const st = window.__workspaceExplorerStore.getState();
        const items = st.dirChildren[${JSON.stringify(repo1.replace(/\\/g, '/') + '/docs')}] || [];
        if (!st.isRefreshing && items.length >= 2) break;
      }
      await window.__editorTabsStore.getState().syncActiveTabWithDisk();
    })()`);

    const afterRefreshState = await evaluate(`(() => {
      const exp = window.__workspaceExplorerStore.getState();
      const items = exp.dirChildren[${JSON.stringify(repo1.replace(/\\/g, '/') + '/docs')}] || [];
      const tab = window.__editorTabsStore.getState().tabs[0];
      return {
        names: items.map(i => i.name),
        domHasSecondFile: document.body.innerText.includes('开放单点登录(SSO)系统内部配置指南.md'),
        tabContent: tab?.content || '',
      };
    })()`);
    report(
      'Click Refresh updates expanded docs/ with newly split 2nd file & syncs editor content',
      afterRefreshState.names.includes('开放单点登录(SSO)第三方接入规范.md') &&
        afterRefreshState.names.includes('开放单点登录(SSO)系统内部配置指南.md') &&
        afterRefreshState.domHasSecondFile &&
        afterRefreshState.tabContent.includes('Updated after split.'),
      afterRefreshState
    );

    // Scenario 2: Externally add doc-part3.md -> collapse & re-expand docs/ (SWR)
    fs.writeFileSync(path.join(repo1, 'docs', 'doc-part3.md'), '# Part 3\n', 'utf8');
    const afterCollapseExpand = await evaluate(`(async () => {
      const exp = window.__workspaceExplorerStore.getState();
      await exp.toggleExpandDir(${JSON.stringify(repo1)}, 'docs'); // collapse
      await exp.toggleExpandDir(${JSON.stringify(repo1)}, 'docs'); // re-expand (triggers SWR)
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 150));
        const items = window.__workspaceExplorerStore.getState().dirChildren[${JSON.stringify(repo1.replace(/\\/g, '/') + '/docs')}] || [];
        if (items.some(x => x.name === 'doc-part3.md')) break;
      }
      return (window.__workspaceExplorerStore.getState().dirChildren[${JSON.stringify(repo1.replace(/\\/g, '/') + '/docs')}] || []).map(i => i.name);
    })()`);
    report(
      'Collapse & re-expand docs/ (SWR) detects new doc-part3.md automatically',
      afterCollapseExpand.includes('doc-part3.md'),
      afterCollapseExpand
    );

    // Scenario 3: Add doc-part4.md in secondary repo while in Git mode, then switch back to Explorer mode
    const afterModeSwitch = await evaluate(`(async () => {
      window.__workbenchStore.getState().setWorkbenchMode('git');
      await new Promise(r => setTimeout(r, 200));
      return true;
    })()`);
    fs.writeFileSync(path.join(repo2, 'docs', 'doc-part4.md'), '# Part 4 in repo2\n', 'utf8');
    const repo2FilesAfterSwitch = await evaluate(`(async () => {
      window.__workbenchStore.getState().setWorkbenchMode('explorer');
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 150));
        const items = window.__workspaceExplorerStore.getState().dirChildren[${JSON.stringify(repo2.replace(/\\/g, '/') + '/docs')}] || [];
        if (items.some(x => x.name === 'doc-part4.md')) break;
      }
      await new Promise(r => setTimeout(r, 150));
      return {
        names: (window.__workspaceExplorerStore.getState().dirChildren[${JSON.stringify(repo2.replace(/\\/g, '/') + '/docs')}] || []).map(i => i.name),
        domHasFourthFile: document.body.innerText.includes('doc-part4.md'),
      };
    })()`);
    report(
      'Switching back to Explorer auto-refreshes all expanded repos (repo2 docs/ shows doc-part4.md in DOM)',
      afterModeSwitch && repo2FilesAfterSwitch.names.includes('doc-part4.md') && repo2FilesAfterSwitch.domHasFourthFile,
      repo2FilesAfterSwitch
    );

    // Scenario 4: Deleting open file on disk marks readError instead of keeping phantom content
    fs.unlinkSync(path.join(repo1, 'docs', '开放单点登录(SSO)第三方接入规范.md'));
    const deletedTabState = await evaluate(`(async () => {
      await window.__editorTabsStore.getState().syncActiveTabWithDisk();
      const tab = window.__editorTabsStore.getState().tabs[0];
      return { readError: tab?.readError || null, mtime: tab?.mtime };
    })()`);
    report(
      'Deleting active file on disk marks explicit readError in editor tab',
      Boolean(deletedTabState.readError) && deletedTabState.mtime === 0,
      deletedTabState
    );

    // Clean up browser localStorage for isolated test workspace
    await evaluate(`(() => {
      const s = window.__appStore.getState();
      if (s.removeSavedWorkspace) {
        s.removeSavedWorkspace('e2e_explorer_split_sync');
      }
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.includes('e2e_explorer_split_sync') || k.includes('omnigit_explorer_split_e2e_'))) {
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
