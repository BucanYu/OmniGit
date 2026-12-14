import * as path from 'path';
import { app, ipcMain } from 'electron';
import {
  nodeServiceProcessManager,
  ServiceRunConfig,
  ActiveProcessRecord,
} from '../src/server/nodeServiceProcessManager';
import { gitSnapshotService } from '../src/server/gitSnapshotService';

export type { ServiceRunConfig, ActiveProcessRecord };

try {
  nodeServiceProcessManager.setCustomLockFilePath(
    path.join(app.getPath('userData'), 'active_service_pids.json')
  );
} catch {}

export const serviceProcessManager = nodeServiceProcessManager;

export function setupServiceIpcHandlers() {
  ipcMain.handle('services:start', async (event, config: ServiceRunConfig) => {
    const sender = event.sender;
    return await nodeServiceProcessManager.start(
      config,
      (serviceId, data, stream) => {
        if (!sender.isDestroyed()) {
          sender.send('services:log', { serviceId, data, stream });
        }
      },
      (serviceId, exitCode, signal, pid) => {
        if (!sender.isDestroyed()) {
          sender.send('services:exit', { serviceId, exitCode, signal, pid });
        }
      }
    );
  });

  ipcMain.handle('services:stop', async (_event, serviceId: string) => {
    return { success: await nodeServiceProcessManager.stop(serviceId) };
  });

  ipcMain.handle('services:stop-all', async (_event, projectId?: string, serviceIds?: string[]) => {
    const stoppedCount = await nodeServiceProcessManager.stopAll(projectId, serviceIds);
    return { success: true, count: stoppedCount };
  });

  ipcMain.handle('services:get-running', (_event, projectId?: string) => {
    return nodeServiceProcessManager.getRunningServices(projectId);
  });

  ipcMain.handle('services:check-orphans', () => {
    return nodeServiceProcessManager.checkAndCleanOrphanProcesses();
  });

  ipcMain.handle('services:scan-scripts', (_event, projectPath: string) => {
    return nodeServiceProcessManager.scanProjectScripts(projectPath);
  });

  ipcMain.handle('services:check-port', async (_event, port: number) => {
    return await nodeServiceProcessManager.checkPortOccupancy(Number(port) || 0);
  });

  ipcMain.handle('services:kill-port', async (_event, port: number) => {
    return await nodeServiceProcessManager.killPortProcess(Number(port) || 0);
  });

  ipcMain.handle('services:get-backup', () => {
    return gitSnapshotService.getServicesBackup();
  });

  ipcMain.handle('services:save-backup', (_event, data: { servicesByProject?: Record<string, any[]> }) => {
    return gitSnapshotService.saveServicesBackup(data);
  });
}
