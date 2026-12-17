/**
 * test-window-drag-and-compact-resize-e2e.cjs
 * Regression E2E test for restored / compact window dragging & panel resizing:
 * 1. In Electron desktop mode at compact 820x620 viewport, TopBar exposes real draggable
 *    regions (`-webkit-app-region: drag`) on the logo & flexible header spacer (`>= 20px` wide)
 *    while keeping interactive dropdowns/buttons `no-drag`.
 * 2. Panel horizontal ResizeDividers remain responsive and unconstrained down to compact widths.
 */

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = Number(process.env.CDP_PORT || 9595);
const TARGET_PORT = Number(process.env.OMNIGIT_PORT || 5345);
const APP_URL = `http://127.0.0.1:${TARGET_PORT}/?ws=e2e_compact_drag`;
const TEMP_ROOT = path.join(os.tmpdir(), `omnigit_compact_drag_${Date.now()}`);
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
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
}

function createTempRepo() {
  const dir = path.join(TEMP_ROOT, 'repo-compact');
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Test User']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  fs.writeFileSync(path.join(dir, 'README.md'), '# compact drag test\n', 'utf8');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'chore: init']);
  fs.writeFileSync(path.join(dir, 'README.md'), '# compact drag test v2\n', 'utf8');
  return dir;
}

async function main() {
  const repoDir = createTempRepo();
  let chromeProcess = null;
  let ws = null;

  try {
    chromeProcess = spawn(CHROME_PATH, [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--disable-extensions',
      `--user-data-dir=${TEMP_USER_DATA}`,
      '--disable-gpu',
      '--window-size=820,620',
      'about:blank',
    ]);

    let wsUrl = null;
    for (let i = 0; i < 30; i++) {
      await sleep(350);
      try {
        const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
        const list = await res.json();
        const page = list.find((t) => t.type === 'page');
        if (page?.webSocketDebuggerUrl) {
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
    const pending = new Map();
    ws.onmessage = (evt) => {
      const data = JSON.parse(evt.data);
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) reject(data.error);
        else resolve(data.result);
      }
    };

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = curId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    const evaluate = async (expression) => {
      const res = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (res.exceptionDetails) {
        throw new Error(JSON.stringify(res.exceptionDetails));
      }
      return res.result ? res.result.value : undefined;
    };

    await send('Page.enable');
    await send('Runtime.enable');
    // Simulate Electron renderer context so TopBar renders Electron drag regions & window controls
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.electronAPI = {
          isElectron: true,
          platform: 'win32',
          minimize: () => {},
          maximize: () => {},
          isMaximized: async () => false,
          close: () => {},
        };
      `,
    });
    await send('Page.navigate', { url: APP_URL });

    let ready = false;
    for (let i = 0; i < 60; i++) {
      await sleep(350);
      ready = await evaluate('Boolean(window.__appStore && window.__appStore.getState)');
      if (ready) break;
    }
    if (!ready) throw new Error('Timed out waiting for __appStore');

    const result = await evaluate(`(async () => {
      const s = window.__appStore;
      await s.getState().setWorkspaceProjects([${JSON.stringify(repoDir)}]);
      const proj = s.getState().projects[0];
      await s.getState().setActiveProject(proj.id);
      await new Promise(r => setTimeout(r, 350));

      const leftArea = document.querySelector('[data-testid="topbar-left-drag-area"]');
      const spacer = document.querySelector('[data-testid="topbar-drag-spacer"]');
      const newWinBtn = Array.from(document.querySelectorAll('button')).find(b => (b.getAttribute('title') || '').includes('窗口') || (b.getAttribute('title') || '').includes('Window'));
      const header = document.querySelector('header');
      const projectCapsule = leftArea?.querySelector('.app-region-no-drag');

      const spacerRect = spacer?.getBoundingClientRect();
      const dragCheck = {
        windowInnerWidth: window.innerWidth,
        headerRegion: header ? getComputedStyle(header).webkitAppRegion : null,
        leftAreaRegion: leftArea ? getComputedStyle(leftArea).webkitAppRegion : null,
        spacerRegion: spacer ? getComputedStyle(spacer).webkitAppRegion : null,
        spacerWidth: spacerRect ? spacerRect.width : 0,
        spacerHeight: spacerRect ? spacerRect.height : 0,
        projectCapsuleRegion: projectCapsule ? getComputedStyle(projectCapsule).webkitAppRegion : null,
        newWinBtnRegion: newWinBtn ? getComputedStyle(newWinBtn).webkitAppRegion : null,
      };

      // Test dragging first ResizeDivider (Sidebar) and second ResizeDivider (StatusPanel) in 820px compact window
      const dividers = Array.from(document.querySelectorAll('[class*="cursor-col-resize"]'));
      const initialSidebar = s.getState().sidebarWidth;
      const initialStatus = s.getState().statusPanelWidth;

      if (dividers[0]) {
        const r0 = dividers[0].getBoundingClientRect();
        dividers[0].dispatchEvent(new MouseEvent('mousedown', { clientX: r0.left + 2, bubbles: true }));
        await new Promise(r => setTimeout(r, 50));
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: r0.left - 60, bubbles: true }));
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        await new Promise(r => setTimeout(r, 50));
      }
      const resizedSidebar = s.getState().sidebarWidth;

      if (dividers[1]) {
        const r1 = dividers[1].getBoundingClientRect();
        dividers[1].dispatchEvent(new MouseEvent('mousedown', { clientX: r1.left + 2, bubbles: true }));
        await new Promise(r => setTimeout(r, 50));
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: r1.left + 60, bubbles: true }));
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        await new Promise(r => setTimeout(r, 50));
      }
      const resizedStatus = s.getState().statusPanelWidth;

      return {
        dragCheck,
        dividerCount: dividers.length,
        initialSidebar,
        resizedSidebar,
        initialStatus,
        resizedStatus,
      };
    })()`);

    report(
      'TopBar exposes real draggable spacer & header drag regions in compact 820x620 Electron window while keeping buttons no-drag',
      result.dragCheck.spacerRegion === 'drag' &&
        result.dragCheck.leftAreaRegion === 'drag' &&
        result.dragCheck.spacerWidth >= 20 &&
        result.dragCheck.spacerHeight >= 30 &&
        result.dragCheck.projectCapsuleRegion === 'no-drag' &&
        result.dragCheck.newWinBtnRegion === 'no-drag',
      result.dragCheck
    );

    report(
      'Horizontal panel dividers remain draggable in compact 820x620 window',
      result.dividerCount >= 2 &&
        result.resizedSidebar < result.initialSidebar &&
        result.resizedStatus > result.initialStatus,
      {
        dividerCount: result.dividerCount,
        initialSidebar: result.initialSidebar,
        resizedSidebar: result.resizedSidebar,
        initialStatus: result.initialStatus,
        resizedStatus: result.resizedStatus,
      }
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
  console.log('\nAll compact window drag & resize E2E checks passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
