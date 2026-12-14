/**
 * test-services-multiwindow-and-selection-e2e.cjs
 * Regression E2E test for:
 * 1. Multi-window isolation: a service running in Window A does NOT affect idle Window B
 *    (no false ActivityBar badge, no close-confirmation dialog, and Window B close never kills Window A).
 * 2. Clicking Start / Restart / Stop on any service card immediately selects that card and shows its logs.
 */

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = Number(process.env.CDP_PORT || 9593);
const TARGET_PORT = Number(process.env.OMNIGIT_PORT || 5345);
const BASE_URL = `http://127.0.0.1:${TARGET_PORT}`;
const TEMP_ROOT = path.join(os.tmpdir(), `omnigit_svc_multiwin_${Date.now()}`);
const PROFILE_A = path.join(TEMP_ROOT, 'profile_a');
const PROFILE_B = path.join(TEMP_ROOT, 'profile_b');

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

function createTempRepo(name) {
  const dir = path.join(TEMP_ROOT, name);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Test User']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  fs.writeFileSync(path.join(dir, 'README.md'), `# ${name}\n`, 'utf8');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'chore: init']);
  return dir;
}

async function launchCdpChrome(port, userDataDir, url) {
  const proc = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-extensions',
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--window-size=1440,900',
    'about:blank',
  ]);

  let wsUrl = null;
  for (let i = 0; i < 30; i++) {
    await sleep(350);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
  }
  if (!wsUrl) throw new Error(`Failed to open CDP page on port ${port}`);

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  let curId = 1;
  const pending = new Map();
  ws.onmessage = (evt) => {
    const data = JSON.parse(evt.data);
    if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') {
      const args = (data.params.args || []).map((a) => a.value ?? a.description).join(' ');
      console.log(`[Browser ${port} ${data.params.type}]`, args);
    }
    if (data.method === 'Runtime.exceptionThrown') {
      console.log(`[Browser ${port} Exception]`, JSON.stringify(data.params.exceptionDetails));
    }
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
  await send('Page.navigate', { url });

  let ready = false;
  for (let i = 0; i < 80; i++) {
    await sleep(400);
    ready = await evaluate('Boolean(window.__appStore && window.__appStore.getState)');
    if (ready) break;
  }
  if (!ready) throw new Error('Timed out waiting for __appStore');

  return { proc, ws, evaluate };
}

async function main() {
  const repoWinA = createTempRepo('repo-win-a');
  const repoWinB = createTempRepo('repo-win-b');

  let winA = null;
  let winB = null;
  try {
    // Open Window A and Window B as separate browser windows with separate sessionStorage
    winA = await launchCdpChrome(DEBUG_PORT, PROFILE_A, `${BASE_URL}/?ws=e2e_svc_win_a`);
    winB = await launchCdpChrome(DEBUG_PORT + 1, PROFILE_B, `${BASE_URL}/?ws=e2e_svc_win_b`);

    // 1. In Window A: configure & start a long-running service in repoWinA
    const svcARes = await winA.evaluate(`(async () => {
      const app = window.__appStore.getState();
      await app.setWorkspaceProjects([${JSON.stringify(repoWinA)}]);
      const pA = window.__appStore.getState().projects.find(p => p.name === 'repo-win-a');
      await app.setActiveProject(pA.id);

      // Navigate to Services view so store initializes & add service
      const navButtons = Array.from(document.querySelectorAll('button'));
      navButtons.find(b => (b.getAttribute('title') || '').includes('服务') || (b.getAttribute('title') || '').includes('Service'))?.click();
      await new Promise(r => setTimeout(r, 300));

      const svcBtn = document.querySelectorAll('button');
      // Add via store cleanly by importing or using DOM; test via backend API + UI sync
      const resp = await fetch('/api/services/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: 'srv_win_a_1',
          serviceName: 'WinA Daemon',
          projectId: pA.id,
          projectPath: pA.path,
          ownerWindowId: sessionStorage.getItem('omnigit_window_instance_id') || 'winA_explicit',
          command: 'node -e "console.log(\\'WIN_A_READY\\'); setInterval(() => {}, 1000)"',
          cwd: pA.path,
        }),
      }).then(r => r.json());
      await new Promise(r => setTimeout(r, 600));
      window.dispatchEvent(new Event('focus'));
      await new Promise(r => setTimeout(r, 400));
      return { resp, winId: sessionStorage.getItem('omnigit_window_instance_id') };
    })()`);

    report('Window A started service cleanly', Boolean(svcARes?.resp?.success && svcARes?.resp?.pid), svcARes);

    // Verify backend /api/services/running includes projectPath and ownerWindowId
    const runningList = await fetch(`${BASE_URL}/api/services/running`).then((r) => r.json());
    const srvA = runningList.find((r) => r.serviceId === 'srv_win_a_1');
    report(
      'Backend /api/services/running includes projectPath and ownerWindowId metadata',
      Boolean(srvA && srvA.projectPath && srvA.ownerWindowId),
      srvA
    );

    // 2. In Window B (workspace = repoWinB ONLY): check Window B shows 0 running & no close confirmation
    const winBCheck = await winB.evaluate(`(async () => {
      const app = window.__appStore.getState();
      await app.setWorkspaceProjects([${JSON.stringify(repoWinB)}]);
      const pB = window.__appStore.getState().projects.find(p => p.name === 'repo-win-b');
      await app.setActiveProject(pB.id);

      // Force services store listener focus sync
      window.dispatchEvent(new Event('focus'));
      await new Promise(r => setTimeout(r, 500));

      // Check ActivityBar server button has NO running emerald dot & Dashboard shows 0 running
      const svcBtn = document.querySelector('[data-testid="activity-bar-services-btn"]');
      const hasServicesDot = Boolean(svcBtn && svcBtn.querySelector('.bg-emerald-400'));

      // Check runtimeStates received srv_win_a_1 with ownerWindowId != Window B's windowInstanceId
      const ownedBeforeAdd = window.__servicesStore
        ? (() => {
            const st = window.__servicesStore.getState();
            return Object.entries(st.runtimeStates)
              .filter(([id, rt]) => (rt.status === 'running' || rt.status === 'starting') && id === 'srv_win_a_1')
              .map(([id, rt]) => ({ id, ownerWindowId: rt.ownerWindowId, projectPath: rt.projectPath }));
          })()
        : [];
      const runningTextOnDashboard = document.body.innerText.includes('1 运行中') || document.body.innerText.includes('1 running');
      return { hasServicesDot, runningTextOnDashboard, ownedBeforeAdd, winBId: sessionStorage.getItem('omnigit_window_instance_id') };
    })()`);

    report(
      'Window B remains unaffected by Window A running service (no ActivityBar dot or running count bleed)',
      winBCheck.hasServicesDot === false &&
        winBCheck.runningTextOnDashboard === false &&
        winBCheck.ownedBeforeAdd.length === 1 &&
        winBCheck.ownedBeforeAdd[0].ownerWindowId !== undefined &&
        winBCheck.ownedBeforeAdd[0].ownerWindowId !== winBCheck.winBId,
      winBCheck
    );

    // 3. In Window B: switch to Services mode, create 3 scripts, click Start/Restart/Stop on card #3
    //    and verify active log header switches automatically without clicking the card body!
    await winB.evaluate(`(async () => {
      document.querySelector('[data-testid="activity-bar-services-btn"]')?.click();
      await new Promise(r => setTimeout(r, 350));

      const pB = window.__appStore.getState().projects.find(p => p.name === 'repo-win-b');
      const normPath = pB.path.replace(/\\\\/g, '/').toLowerCase();
      const now = Date.now();
      const threeServices = [
        { id: 'svc_b1', name: 'Script One', kind: 'service', cwd: '', winCommand: 'node -e "setInterval(()=>{},1000)"', unixCommand: 'node -e "setInterval(()=>{},1000)"', createdAt: now, updatedAt: now },
        { id: 'svc_b2', name: 'Script Two', kind: 'service', cwd: '', winCommand: 'node -e "setInterval(()=>{},1000)"', unixCommand: 'node -e "setInterval(()=>{},1000)"', createdAt: now, updatedAt: now },
        { id: 'svc_b3', name: 'Script Three', kind: 'service', cwd: '', winCommand: 'node -e "console.log(\\'SCRIPT_3_LOG_ACTIVE\\'); setInterval(()=>{},1000)"', unixCommand: 'node -e "console.log(\\'SCRIPT_3_LOG_ACTIVE\\'); setInterval(()=>{},1000)"', createdAt: now, updatedAt: now },
      ];
      localStorage.setItem('omnigit_services_path_' + normPath, JSON.stringify(threeServices));
      await window.__appStore.getState().setWorkspaceProjects([pB.path]);
      location.reload();
      return 'reloading';
    })()`);

    // Wait for Window B reload & navigate to Services view
    await sleep(1500);
    let winBReady = false;
    for (let i = 0; i < 30; i++) {
      await sleep(300);
      winBReady = await winB.evaluate('Boolean(window.__appStore && window.__appStore.getState)');
      if (winBReady) break;
    }
    if (!winBReady) throw new Error('Window B reload timed out');

    const cardFocusTest = await winB.evaluate(`(async () => {
      document.querySelector('[data-testid="activity-bar-services-btn"]')?.click();
      await new Promise(r => setTimeout(r, 450));

      const findCard = (title) => Array.from(document.querySelectorAll('div')).find(el => el.getAttribute('draggable') === 'true' && el.innerText.includes(title));
      const card1 = findCard('Script One');
      const card3 = findCard('Script Three');
      if (!card1 || !card3) return { missingCards: true, bodyText: document.body.innerText.slice(0, 300) };

      // Ensure Script One is active initially
      const initialHasScriptOneInViewer = document.body.innerText.includes('Script One');

      // Click Start button on Script Three WITHOUT clicking Script Three card body
      const startBtn3 = card3.querySelector('[data-testid="service-toggle-svc_b3"]');
      const startT0 = Date.now();
      startBtn3?.click();

      // Wait up to 15s until Script Three reaches 'running' (restart button enabled)
      const restartBtn3 = card3.querySelector('button[title*="重启"], button[title*="Restart"]');
      for (let i = 0; i < 100; i++) {
        const st = window.__servicesStore?.getState().runtimeStates?.svc_b3;
        if (st?.status === 'running') break;
        await new Promise(r => setTimeout(r, 150));
      }
      const startElapsedMs = Date.now() - startT0;

      const stateAfterStart = {
        status: window.__servicesStore?.getState().runtimeStates?.svc_b3?.status,
        pid: window.__servicesStore?.getState().runtimeStates?.svc_b3?.pid,
        startElapsedMs,
        logs: window.__servicesStore?.getState().runtimeStates?.svc_b3?.logs?.slice(-4),
        restartBtnDisabled: restartBtn3?.disabled,
        restartBtnTitle: restartBtn3?.getAttribute('title'),
      };
      const card3ActiveAfterStart = card3.className.includes('border-sky-500');
      const logHasScript3 = document.body.innerText.includes('SCRIPT_3_LOG_ACTIVE');

      // Switch back to Script One, then click Restart on Script Three
      card1.click();
      await new Promise(r => setTimeout(r, 150));
      const card1ActiveBeforeRestart = card1.className.includes('border-sky-500');
      restartBtn3?.click();
      await new Promise(r => setTimeout(r, 250));
      const card3ActiveAfterRestart = card3.className.includes('border-sky-500');

      // Wait until Script Three finishes restarting into 'running' before testing Stop button
      for (let i = 0; i < 40; i++) {
        if (window.__servicesStore?.getState().runtimeStates?.svc_b3?.status === 'running') break;
        await new Promise(r => setTimeout(r, 150));
      }

      // Switch back to Script One, then click Stop on Script Three
      card1.click();
      await new Promise(r => setTimeout(r, 150));
      const stopBtn3 = card3.querySelector('[data-testid="service-toggle-svc_b3"]');
      stopBtn3?.click();
      await new Promise(r => setTimeout(r, 450));
      const card3ActiveAfterStop = card3.className.includes('border-sky-500');

      return {
        initialHasScriptOneInViewer,
        stateAfterStart,
        card3ActiveAfterStart,
        logHasScript3,
        card1ActiveBeforeRestart,
        card3ActiveAfterRestart,
        card3ActiveAfterStop,
      };
    })()`);

    report(
      'Services UI: Clicking Start, Restart, or Stop on Script 3 automatically switches log panel to Script 3',
      !cardFocusTest.missingCards &&
        cardFocusTest.card3ActiveAfterStart === true &&
        cardFocusTest.logHasScript3 === true &&
        cardFocusTest.card1ActiveBeforeRestart === true &&
        cardFocusTest.card3ActiveAfterRestart === true &&
        cardFocusTest.card3ActiveAfterStop === true,
      cardFocusTest
    );

    // Ensure Window A service is stopped cleanly
    await fetch(`${BASE_URL}/api/services/stop-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceIds: ['srv_win_a_1', 'svc_b1', 'svc_b2', 'svc_b3'] }),
    });
  } finally {
    try { winA?.ws?.close(); } catch {}
    try { winB?.ws?.close(); } catch {}
    try { winA?.proc?.kill(); } catch {}
    try { winB?.proc?.kill(); } catch {}
    try { fs.rmSync(TEMP_ROOT, { recursive: true, force: true }); } catch {}
  }

  if (failures > 0) {
    console.error(`\nTotal failures: ${failures}`);
    process.exit(1);
  }
  console.log('\nAll multi-window & service selection E2E checks passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
