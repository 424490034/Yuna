import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayManager, getGatewayClient } from '../../utils/nodeServer/server/openclaw/instance';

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
    const client = getGatewayClient();
    return client.isConnected() ? client.getVersion() : null;
  });

  ipcMainHandle(IpcMainKey.OpenClawGatewayHealth, async () => {
    const client = getGatewayClient();
    if (!client.isConnected()) return { status: 'disconnected' };
    return client.getHealth();
  });
}
