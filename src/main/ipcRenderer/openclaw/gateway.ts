import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayManager } from '../../utils/nodeServer/server/openclaw/instance';

export function initOpenClawGatewayIpc() {
  ipcMainHandle(IpcMainKey.OpenClawGatewayStart, async () => {
    const manager = getGatewayManager();
    await manager.start();
    return { success: true, port: manager.getStatus().port };
  });

  ipcMainHandle(IpcMainKey.OpenClawGatewayStop, async () => {
    const manager = getGatewayManager();
    await manager.stop();
    return { success: true };
  });

  ipcMainHandle(IpcMainKey.OpenClawGatewayStatus, async () => {
    const manager = getGatewayManager();
    return manager.getStatus();
  });

  ipcMainHandle(IpcMainKey.OpenClawGatewayRestart, async () => {
    const manager = getGatewayManager();
    await manager.restart();
    return { success: true };
  });

  ipcMainHandle(IpcMainKey.OpenClawGatewayInfo, async () => {
    const manager = getGatewayManager();
    return manager.isConnected()
      ? manager.rpc<{ version: string; nodeVersion?: string; platform?: string }>(
          'system.version',
        )
      : null;
  });

  ipcMainHandle(IpcMainKey.OpenClawGatewayHealth, async () => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { status: 'disconnected' };
    return manager.rpc<{ status: string; uptime: number; version?: string }>(
      'system.health',
    );
  });
}
