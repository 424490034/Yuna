import { deleteChannelConfig, deleteChannelAccountConfig } from '../../../../openclaw/utils/channel-config';
import { clearChannelBinding, clearAllBindingsForChannel } from '../../../../openclaw/utils/agent-config';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';
import { toOpenClawChannelType, OPENCLAW_WECHAT_CHANNEL_TYPE } from '../../../../openclaw/utils/channel-alias';

/* 需要全量重启 Gateway 的渠道类型（与 YuanX FORCE_RESTART_CHANNELS 一致） */
const FORCE_RESTART_CHANNELS = new Set([
  'dingtalk', 'wecom', 'whatsapp', 'feishu', 'qqbot',
  OPENCLAW_WECHAT_CHANNEL_TYPE,
  'discord', 'telegram', 'signal', 'imessage', 'matrix',
  'line', 'msteams', 'googlechat', 'mattermost',
]);

/** 删除渠道配置（本地配置删除 + 清除绑定 + 触发 Gateway 刷新，与 YuanX 一致） */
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
    if (accountId) {
      /* 删除特定账号：区分渠道类型刷新（与 YuanX scheduleGatewayChannelSaveRefresh 一致） */
      await deleteChannelAccountConfig(channelType, accountId);
      await clearChannelBinding(storedChannelType, accountId);
      const manager = getGatewayManager();
      if (manager.getStatus().state !== 'stopped') {
        if (FORCE_RESTART_CHANNELS.has(storedChannelType)) {
          manager.debouncedRestart();
        } else {
          manager.debouncedReload();
        }
      }
    } else {
      /* 删除整个渠道：始终全量重启（与 YuanX scheduleGatewayChannelRestart 一致） */
      await deleteChannelConfig(channelType);
      await clearAllBindingsForChannel(storedChannelType);
      const manager = getGatewayManager();
      if (manager.getStatus().state !== 'stopped') {
        manager.debouncedRestart();
      }
    }
    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
