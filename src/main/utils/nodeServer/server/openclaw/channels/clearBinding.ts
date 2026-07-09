import { clearChannelBinding } from '../../../../openclaw/utils/agent-config';
import { broadcastToAllWindows } from '../../../utils/ipcBroadcast';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';
import { toOpenClawChannelType } from '../../../../openclaw/utils/channel-alias';

/** 需要全量重启 Gateway 的渠道类型 */
const FORCE_RESTART_CHANNELS = new Set([
  'dingtalk', 'wecom', 'whatsapp', 'feishu', 'qqbot',
  'wechatcom',
  'discord', 'telegram', 'signal', 'imessage', 'matrix',
  'line', 'msteams', 'googlechat', 'mattermost',
]);

/** 清除渠道与 Agent 的绑定关系（与 YuanX /api/channels/binding DELETE 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const { channelType, accountId } = (requestBody.body || {}) as {
      channelType?: string;
      accountId?: string;
    };

    if (!channelType) {
      return { success: false, error: '缺少 channelType 参数' };
    }

    const storedChannelType = toOpenClawChannelType(channelType);

    await clearChannelBinding(storedChannelType, accountId);

    const manager = getGatewayManager();
    if (manager.getStatus().state !== 'stopped') {
      if (FORCE_RESTART_CHANNELS.has(storedChannelType)) {
        manager.debouncedRestart();
      } else {
        manager.debouncedReload();
      }
    }

    broadcastToAllWindows(null, 'gateway:binding-changed');
    broadcastToAllWindows(null, 'gateway:channel-status');

    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
