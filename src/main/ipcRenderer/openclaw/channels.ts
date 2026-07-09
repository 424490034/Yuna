import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayManager } from '../../utils/nodeServer/server/openclaw/instance';
import type {
  OpenClawChannelIdPayload,
  OpenClawChannelCreatePayload,
  OpenClawChannelEditPayload,
} from './types';

/** 初始化 OpenClaw Channels 相关 IPC 处理器 */
export function initOpenClawChannelsIpc() {
  /* 获取渠道列表（通过 channels.status） */
  ipcMainHandle(IpcMainKey.OpenClawChannelsList, async () => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return [];
    try {
      const result = await manager.rpc('channels.status');
      return result;
    } catch {
      return [];
    }
  });

  /* 获取渠道详情（通过 channels.status 筛选） */
  ipcMainHandle(IpcMainKey.OpenClawChannelsDetail, async (_, { channelId }: OpenClawChannelIdPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return null;
    try {
      const result = await manager.rpc('channels.status');
      const channels = (result as Record<string, unknown>)?.channels || result;
      if (Array.isArray(channels)) {
        return channels.find((ch: Record<string, unknown>) => ch.id === channelId || ch.channelId === channelId) || null;
      }
      return result;
    } catch {
      return null;
    }
  });

  /* 创建渠道（通过 config.patch 添加配置） */
  ipcMainHandle(IpcMainKey.OpenClawChannelsCreate, async (_, payload: OpenClawChannelCreatePayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
    try {
      const result = await manager.rpc('config.patch', { channels: payload });
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  /* 编辑渠道（通过 config.patch 更新配置） */
  ipcMainHandle(IpcMainKey.OpenClawChannelsEdit, async (_, payload: OpenClawChannelEditPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
    try {
      const result = await manager.rpc('config.patch', { channels: payload });
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  /* 删除渠道（通过 config.patch 清除配置） */
  ipcMainHandle(IpcMainKey.OpenClawChannelsDel, async (_, { channelId }: OpenClawChannelIdPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
    try {
      const result = await manager.rpc('config.patch', { channels: { [channelId]: null } });
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  /* 连接渠道（通过配置实现） */
  ipcMainHandle(IpcMainKey.OpenClawChannelsConnect, async (_, { channelId: _channelId }: OpenClawChannelIdPayload) => {
    return { success: false, error: '渠道连接功能需要通过配置实现' };
  });

  /* 断开渠道（通过 Gateway channels.logout） */
  ipcMainHandle(IpcMainKey.OpenClawChannelsDisconnect, async (_, { channelId }: OpenClawChannelIdPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
    try {
      return await manager.rpc('channels.logout', { channelId });
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  /* 获取渠道状态（通过 Gateway channels.status） */
  ipcMainHandle(IpcMainKey.OpenClawChannelsStatus, async () => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { channels: [] };
    return manager.rpc('channels.status');
  });
}
