import { assignChannelAccountToAgent } from '../../../../openclaw/utils/agent-config';
import { broadcastToAllWindows } from '../../../utils/ipcBroadcast';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 需要全量重启 Gateway 的渠道类型 */
const FORCE_RESTART_CHANNELS = new Set([
  'dingtalk',
  'wecom',
  'whatsapp',
  'feishu',
  'qqbot',
  'wechatcom',
  'discord',
  'telegram',
  'signal',
  'imessage',
  'matrix',
  'line',
  'msteams',
  'googlechat',
  'mattermost',
]);

/** 绑定渠道账号到 Agent（与 YuanX /api/channels/binding PUT 一致） */
export default async function ({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const { agentId, channelType, accountId } = (requestBody.body || {}) as {
      agentId?: string;
      channelType?: string;
      accountId?: string;
    };

    if (!agentId || !channelType || !accountId) {
      return { success: false, error: '缺少 agentId、channelType 或 accountId 参数' };
    }

    const snapshot = await assignChannelAccountToAgent(
      agentId,
      channelType,
      accountId,
    );

    const manager = getGatewayManager();
    if (manager.getStatus().state !== 'stopped') {
      if (FORCE_RESTART_CHANNELS.has(channelType)) {
        manager.debouncedRestart();
      } else {
        manager.debouncedReload();
      }
    }

    broadcastToAllWindows(null, 'gateway:binding-changed', snapshot);
    broadcastToAllWindows(null, 'gateway:channel-status', snapshot);

    return { success: true, ...snapshot };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
