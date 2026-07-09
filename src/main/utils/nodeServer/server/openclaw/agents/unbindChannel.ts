import { clearChannelBinding, listAgentsSnapshot, resolveAccountIdForAgent } from '../../../../openclaw/utils/agent-config';
import { deleteChannelAccountConfig } from '../../../../openclaw/utils/channel-config';
import { broadcastToAllWindows } from '../../../utils/ipcBroadcast';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 解绑 Agent 的渠道（本地配置清除 + 清理渠道账号配置 + 触发 Gateway 重载） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const { agentId, channelType } = requestBody.body as { agentId?: string; channelType?: string };
    if (!agentId || !channelType) {
      return { success: false, error: '缺少 agentId 或 channelType 参数' };
    }
    const snapshotBefore = await listAgentsSnapshot();
    const ownerId = agentId.trim().toLowerCase();
    const ownedAccountIds = Object.entries(snapshotBefore.channelAccountOwners)
      .filter(([channelAccountKey, owner]) => {
        if (owner !== ownerId) return false;
        return channelAccountKey.startsWith(`${channelType}:`);
      })
      .map(([channelAccountKey]) => channelAccountKey.slice(channelAccountKey.indexOf(':') + 1));
    if (ownedAccountIds.length === 0) {
      const legacyAccountId = resolveAccountIdForAgent(agentId);
      if (snapshotBefore.channelAccountOwners[`${channelType}:${legacyAccountId}`] === ownerId) {
        ownedAccountIds.push(legacyAccountId);
      }
    }
    for (const accountId of ownedAccountIds) {
      await deleteChannelAccountConfig(channelType, accountId);
      await clearChannelBinding(channelType, accountId);
    }
    const snapshot = await listAgentsSnapshot();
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
