import { setChannelEnabled } from '../../../../openclaw/utils/channel-config';
import { assignChannelAccountToAgent, clearChannelBinding } from '../../../../openclaw/utils/agent-config';
import { broadcastToAllWindows } from '../../../utils/ipcBroadcast';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 更新渠道配置（本地配置写入 + 触发 Gateway 刷新，与 YuanX 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = (requestBody.body || {}) as {
      channelType?: string;
      enabled?: boolean;
      accountId?: string;
      agentId?: string;
      action?: string;
    };
    const { action } = body;

    /* 启用/禁用渠道：始终使用 debouncedRestart（与 YuanX scheduleGatewayChannelRestart 一致） */
    if (action === 'setEnabled') {
      const { channelType, enabled } = body;
      if (!channelType) {
        return { success: false, error: '缺少 channelType 参数' };
      }
      await setChannelEnabled(channelType, Boolean(enabled));
      const manager = getGatewayManager();
      if (manager.getStatus().state !== 'stopped') {
        manager.debouncedRestart();
      }
      return { success: true };
    }

    /* 绑定 Agent 到渠道账号（无需 Gateway 刷新，与 YuanX 一致） */
    if (action === 'bindAgent') {
      const { channelType, accountId, agentId } = body;
      if (!channelType || !accountId || !agentId) {
        return { success: false, error: '缺少 channelType、accountId 或 agentId 参数' };
      }
      const snapshot = await assignChannelAccountToAgent(agentId, channelType, accountId);
      broadcastToAllWindows(null, 'gateway:binding-changed', snapshot);
      broadcastToAllWindows(null, 'gateway:channel-status', snapshot);
      return { success: true, ...snapshot };
    }

    /* 解绑 Agent（无需 Gateway 刷新，与 YuanX 一致） */
    if (action === 'unbindAgent') {
      const { channelType, accountId } = body;
      if (!channelType || !accountId) {
        return { success: false, error: '缺少 channelType 或 accountId 参数' };
      }
      const snapshot = await clearChannelBinding(channelType, accountId);
      broadcastToAllWindows(null, 'gateway:binding-changed', snapshot);
      broadcastToAllWindows(null, 'gateway:channel-status', snapshot);
      return { success: true, ...snapshot };
    }
    return { success: false, error: `未知的编辑操作: ${action}` };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
