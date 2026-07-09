import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayManager } from '../../utils/nodeServer/server/openclaw/instance';
import type {
  OpenClawSessionsListPayload,
  OpenClawSessionsHistoryPayload,
  OpenClawChannelIdPayload,
} from './types';

/** 初始化 OpenClaw Sessions 相关 IPC 处理器 */
export function initOpenClawSessionsIpc() {
  /* 获取会话列表 */
  ipcMainHandle(IpcMainKey.OpenClawSessionsList, async (_, payload?: OpenClawSessionsListPayload) => {
    const manager = getGatewayManager();
    return manager.rpc('sessions.list', payload || {});
  });

  /* 获取会话详情 */
  ipcMainHandle(IpcMainKey.OpenClawSessionsDetail, async (_, { channelId }: OpenClawChannelIdPayload) => {
    const manager = getGatewayManager();
    return manager.rpc('sessions.get', { sessionId: channelId });
  });

  /* 获取会话历史（通过 sessions.get 获取消息） */
  ipcMainHandle(IpcMainKey.OpenClawSessionsHistory, async (_, payload: OpenClawSessionsHistoryPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return [];
    try {
      return await manager.rpc('sessions.get', payload);
    } catch {
      return [];
    }
  });

  /* 删除会话 */
  ipcMainHandle(IpcMainKey.OpenClawSessionsDel, async (_, { channelId }: OpenClawChannelIdPayload) => {
    const manager = getGatewayManager();
    return manager.rpc('sessions.delete', { sessionId: channelId });
  });
}
