import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayManager } from '../../utils/nodeServer/server/openclaw/instance';
import type {
  OpenClawSettingsGetPayload,
  OpenClawSettingsSetPayload,
} from './types';

/** 初始化 OpenClaw Settings 相关 IPC 处理器 */
export function initOpenClawSettingsIpc() {
  /* 获取配置（通过 Gateway config.get） */
  ipcMainHandle(IpcMainKey.OpenClawSettingsGet, async (_, payload?: OpenClawSettingsGetPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return {};
    return manager.rpc('config.get', payload || {});
  });

  /* 更新配置（通过 Gateway config.set） */
  ipcMainHandle(IpcMainKey.OpenClawSettingsSet, async (_, payload: OpenClawSettingsSetPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
    try {
      const result = await manager.rpc('config.set', payload);
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
}
