import { spawn } from 'child_process';
import type { IncomingMessage, ServerResponse } from 'http';
import * as fs from 'fs';
import * as path from 'path';
import { killProcessTree, withRepoWriteLock } from './gitExec';

const ANSI_ESCAPE_REGEX = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><~]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_REGEX, '');
}

/**
 * Enhances hook child process env by prepending local `<repo>/node_modules/.bin` and disabling
 * slow npm/telemetry update checks during frontend pre-commit hooks (`npx`, `lint-staged`, etc.).
 */
export function buildHookExecEnv(repoPath?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_OPTIONAL_LOCKS: '0',
    NO_UPDATE_NOTIFIER: '1',
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    DISABLE_OPENCOLLECTIVE: '1',
    ADBLOCK: '1',
    FORCE_COLOR: '0',
  };

  if (repoPath) {
    const localBin = path.join(repoPath, 'node_modules', '.bin');
    if (fs.existsSync(localBin)) {
      const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
      const sep = process.platform === 'win32' ? ';' : ':';
      const currentPath = env[pathKey] || '';
      if (!currentPath.toLowerCase().includes(localBin.toLowerCase())) {
        env[pathKey] = currentPath ? `${localBin}${sep}${currentPath}` : localBin;
      }
    }
  }
  return env;
}

export interface RunGitStreamOptions {
  cwd: string;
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
        env: buildHookExecEnv(cwd),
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
