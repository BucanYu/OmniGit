import { spawn } from 'child_process';
import type { IncomingMessage, ServerResponse } from 'http';
import * as fs from 'fs';
import * as path from 'path';
import { killProcessTree, withRepoWriteLock } from './gitExec';
import type { CommitHookInfo, RepoTechStack } from '../gitTypes';

const ANSI_ESCAPE_REGEX = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><~]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_REGEX, '');
}

/**
 * Lightweight filesystem inspection identifying the repository's primary language stack
 * and configured commit/lint hook tools so UI and execution adapt across languages.
 */
export function detectRepoCommitHooks(repoPath: string): CommitHookInfo {
  const tools = new Set<string>();
  let stack: RepoTechStack = 'generic';
  let hasHooks = false;

  if (!repoPath) return { stack, hasHooks, tools: [] };

  const hookFiles = [
    path.join(repoPath, '.git', 'hooks', 'pre-commit'),
    path.join(repoPath, '.git', 'hooks', 'commit-msg'),
    path.join(repoPath, '.husky', 'pre-commit'),
    path.join(repoPath, '.husky', 'commit-msg'),
  ];
  if (hookFiles.some((p) => fs.existsSync(p))) {
    hasHooks = true;
  }

  const pkgPath = path.join(repoPath, 'package.json');
  if (fs.existsSync(pkgPath)) {
    stack = 'frontend';
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (pkg['simple-git-hooks'] || deps['simple-git-hooks']) {
        tools.add('simple-git-hooks');
        hasHooks = true;
      }
      if (deps.husky || fs.existsSync(path.join(repoPath, '.husky'))) {
        tools.add('husky');
        hasHooks = true;
      }
      if (pkg['lint-staged'] || deps['lint-staged']) tools.add('lint-staged');
      if (deps.eslint) tools.add('eslint');
      if (deps.stylelint) tools.add('stylelint');
      if (deps.prettier) tools.add('prettier');
      if (deps['@commitlint/cli'] || pkg.commitlint) tools.add('commitlint');
    } catch {}
  } else if (
    fs.existsSync(path.join(repoPath, 'pom.xml')) ||
    fs.existsSync(path.join(repoPath, 'build.gradle')) ||
    fs.existsSync(path.join(repoPath, 'build.gradle.kts')) ||
    fs.existsSync(path.join(repoPath, 'mvnw'))
  ) {
    stack = 'java';
    if (fs.existsSync(path.join(repoPath, 'checkstyle.xml'))) tools.add('checkstyle');
    try {
      const pomPath = path.join(repoPath, 'pom.xml');
      if (fs.existsSync(pomPath)) {
        const pomHead = fs.readFileSync(pomPath, 'utf8').slice(0, 12000);
        if (pomHead.includes('spotless')) tools.add('spotless');
        if (pomHead.includes('checkstyle')) tools.add('checkstyle');
      }
    } catch {}
  } else if (
    fs.existsSync(path.join(repoPath, 'pyproject.toml')) ||
    fs.existsSync(path.join(repoPath, 'requirements.txt')) ||
    fs.existsSync(path.join(repoPath, 'setup.py'))
  ) {
    stack = 'python';
  } else if (fs.existsSync(path.join(repoPath, 'go.mod'))) {
    stack = 'go';
    if (fs.existsSync(path.join(repoPath, '.golangci.yml')) || fs.existsSync(path.join(repoPath, '.golangci.yaml'))) {
      tools.add('golangci-lint');
    }
  } else if (fs.existsSync(path.join(repoPath, 'Cargo.toml'))) {
    stack = 'rust';
  }

  if (fs.existsSync(path.join(repoPath, '.pre-commit-config.yaml'))) {
    tools.add('pre-commit');
    hasHooks = true;
  }

  return { stack, hasHooks, tools: Array.from(tools) };
}

/**
 * Enhances hook child process env: when skipping hooks, sets bypass variables recognized
 * across hook managers; when running hooks, prepends local toolchains (Node/Python) and disables update prompts.
 */
export function buildHookExecEnv(repoPath?: string, skipHooks = false): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_OPTIONAL_LOCKS: '0',
    NO_UPDATE_NOTIFIER: '1',
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    DISABLE_OPENCOLLECTIVE: '1',
    ADBLOCK: '1',
    FORCE_COLOR: '0',
  };

  if (skipHooks) {
    env.HUSKY = '0';
    env.SKIP_SIMPLE_GIT_HOOKS = '1';
    env.PRE_COMMIT_ALLOW_NO_CONFIG = '1';
    return env;
  }

  if (repoPath) {
    const candidateBins = [
      path.join(repoPath, 'node_modules', '.bin'),
      path.join(repoPath, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin'),
      path.join(repoPath, 'venv', process.platform === 'win32' ? 'Scripts' : 'bin'),
    ];
    const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
    const sep = process.platform === 'win32' ? ';' : ':';
    let currentPath = env[pathKey] || '';
    for (const binDir of candidateBins) {
      if (fs.existsSync(binDir) && !currentPath.toLowerCase().includes(binDir.toLowerCase())) {
        currentPath = currentPath ? `${binDir}${sep}${currentPath}` : binDir;
      }
    }
    env[pathKey] = currentPath;
  }
  return env;
}

export interface RunGitStreamOptions {
  cwd: string;
  skipHooks?: boolean;
  idleTimeoutMs?: number;
  maxTimeoutMs?: number;
  onProgress?: (line: string) => void;
  signal?: AbortSignal;
}

/**
 * Executes a git command using `spawn` inside `withRepoWriteLock`, streaming sanitized progress
 * lines and resetting an idle timer on hook activity so long frontend lint hooks do not look stalled.
 */
export function runGitStream(
  args: string[],
  options: RunGitStreamOptions
): Promise<{ stdout: string; stderr: string; code: number }> {
  const {
    cwd,
    skipHooks = false,
    idleTimeoutMs = 180_000,
    maxTimeoutMs = 600_000,
    onProgress,
    signal,
  } = options;

  return withRepoWriteLock(cwd, () => {
    return new Promise((resolve) => {
      const gitArgs = args.includes('core.quotepath=false')
        ? args
        : ['-c', 'core.quotepath=false', ...args];

      const child = spawn('git', gitArgs, {
        cwd: cwd || process.cwd(),
        windowsHide: true,
        env: buildHookExecEnv(cwd, skipHooks),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdoutAll = '';
      let stderrAll = '';
      let timedOutMessage = '';
      let settled = false;

      let idleTimer: NodeJS.Timeout | null = null;
      let maxTimer: NodeJS.Timeout | null = null;

      const clearTimers = () => {
        if (idleTimer) clearTimeout(idleTimer);
        if (maxTimer) clearTimeout(maxTimer);
        idleTimer = null;
        maxTimer = null;
      };

      const resetIdleTimer = () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          timedOutMessage = `Git 提交执行超时（超过 ${Math.round(idleTimeoutMs / 1000)} 秒无新输出），已中止进程`;
          killProcessTree(child);
        }, idleTimeoutMs);
      };

      resetIdleTimer();
      maxTimer = setTimeout(() => {
        timedOutMessage = `Git 提交总耗时超过 ${Math.round(maxTimeoutMs / 1000)} 秒，已强制中止`;
        killProcessTree(child);
      }, maxTimeoutMs);

      const handleAbort = () => {
        timedOutMessage = 'Commit cancelled';
        killProcessTree(child);
      };
      if (signal) {
        if (signal.aborted) {
          handleAbort();
        } else {
          signal.addEventListener('abort', handleAbort, { once: true });
        }
      }

      const emitChunkLines = (raw: string) => {
        const clean = stripAnsi(raw);
        const lines = clean.split(/[\r\n]+/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed && onProgress) {
            onProgress(trimmed);
          }
        }
      };

      child.stdout?.on('data', (chunk: Buffer) => {
        const str = chunk.toString('utf8');
        stdoutAll += str;
        resetIdleTimer();
        emitChunkLines(str);
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const str = chunk.toString('utf8');
        stderrAll += str;
        resetIdleTimer();
        emitChunkLines(str);
      });

      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimers();
        signal?.removeEventListener('abort', handleAbort);
        resolve({
          stdout: stdoutAll.trim(),
          stderr: err.message || 'Failed to spawn git',
          code: 1,
        });
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimers();
        signal?.removeEventListener('abort', handleAbort);
        const cleanStdout = stripAnsi(stdoutAll).replace(/\r?\n$/, '');
        let cleanStderr = stripAnsi(stderrAll).replace(/\r?\n$/, '');
        if (timedOutMessage) {
          cleanStderr = cleanStderr ? `${cleanStderr}\n${timedOutMessage}` : timedOutMessage;
        }
        resolve({
          stdout: cleanStdout,
          stderr: cleanStderr,
          code: timedOutMessage ? 1 : (typeof code === 'number' ? code : 1),
        });
      });
    });
  });
}

export async function streamSseGitAction(
  req: IncomingMessage,
  res: ServerResponse,
  runner: (
    signal: AbortSignal,
    onProgress: (line: string) => void
  ) => Promise<{ success: boolean; message: string }>
): Promise<boolean> {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });
  const sendEvent = (payload: Record<string, any>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };
  try {
    const result = await runner(abortController.signal, (line) => {
      sendEvent({ type: 'progress', line });
    });
    sendEvent({ type: 'complete', ...result });
  } catch (err: any) {
    sendEvent({ type: 'complete', success: false, message: err?.message || 'Commit error' });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
  return true;
}
