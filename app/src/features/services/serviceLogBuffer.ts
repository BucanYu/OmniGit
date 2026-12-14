import { StreamLogBuffer } from './serviceStorage';

const serviceLogBuffers = new Map<string, StreamLogBuffer>();
const pendingLogFlushTimers = new Map<string, ReturnType<typeof setTimeout>>();
const lastLogFlushTime = new Map<string, number>();
const LOG_FLUSH_INTERVAL_MS = 32;

function getOrCreateBuffer(serviceId: string): StreamLogBuffer {
  let buffer = serviceLogBuffers.get(serviceId);
  if (!buffer) {
    buffer = new StreamLogBuffer(2000);
    serviceLogBuffers.set(serviceId, buffer);
  }
  return buffer;
}

export function clearPendingLogFlush(serviceId: string): void {
  const pendingTimer = pendingLogFlushTimers.get(serviceId);
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingLogFlushTimers.delete(serviceId);
  }
}

export function clearServiceLogStream(serviceId: string): void {
  clearPendingLogFlush(serviceId);
  serviceLogBuffers.get(serviceId)?.clear();
}

export function scheduleServiceLogAppend(
  serviceId: string,
  text: string,
  onFlush: (lines: string[]) => void
): void {
  const buffer = getOrCreateBuffer(serviceId);
  buffer.append(text);

  const flushNow = () => {
    pendingLogFlushTimers.delete(serviceId);
    lastLogFlushTime.set(serviceId, Date.now());
    const currentBuffer = serviceLogBuffers.get(serviceId);
    onFlush(currentBuffer ? currentBuffer.getDisplayLines() : []);
  };

  const now = Date.now();
  const lastFlush = lastLogFlushTime.get(serviceId) || 0;
  if (!pendingLogFlushTimers.has(serviceId)) {
    if (now - lastFlush >= LOG_FLUSH_INTERVAL_MS) {
      flushNow();
    } else {
      const delay = Math.max(8, LOG_FLUSH_INTERVAL_MS - (now - lastFlush));
      pendingLogFlushTimers.set(serviceId, setTimeout(flushNow, delay));
    }
  }
}

export function appendImmediateServiceExitLog(serviceId: string, exitMsg: string): string[] {
  clearPendingLogFlush(serviceId);
  const buffer = getOrCreateBuffer(serviceId);
  const finalLogs = buffer.append(exitMsg);
  lastLogFlushTime.set(serviceId, Date.now());
  return finalLogs;
}
