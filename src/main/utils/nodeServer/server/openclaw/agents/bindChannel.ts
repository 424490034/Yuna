import { assignChannelToAgent } from '../../../../openclaw/utils/agent-config';
import { broadcastToAllWindows } from '../../../utils/ipcBroadcast';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 绑定渠道到 Agent（本地配置写入 + 触发 Gateway 重载，与 YuanX /api/agents/:id/channels/:channelType PUT 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const { agentId, channelType } = requestBody.body as { agentId?: string; channelType?: string };
    if (!agentId || !channelType) {
      return { success: false, error: '缺少 agentId 或 channelType 参数' };
    }
    const snapshot = await assignChannelToAgent(agentId, channelType);
    const manager = getGatewayManager();
    if (manager.isConnected()) {
      manager.debouncedReload();
    }
    broadcastToAllWindows(null, 'gateway:binding-changed', snapshot);
    broadcastToAllWindows(null, 'gateway:channel-status', snapshot);
    return { success: true, ...snapshot };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
