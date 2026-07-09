import { saveChannelConfig } from '../../../../openclaw/utils/channel-config';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';
import { toOpenClawChannelType, OPENCLAW_WECHAT_CHANNEL_TYPE } from '../../../../openclaw/utils/channel-alias';
import {
  ensureDingTalkPluginInstalled,
  ensureWeComPluginInstalled,
  ensureQQBotPluginInstalled,
  ensureFeishuPluginInstalled,
  ensureWeChatPluginInstalled,
} from '../../../../openclaw/utils/plugin-install';

/* 需要全量重启 Gateway 的渠道类型（与 YuanX FORCE_RESTART_CHANNELS 一致） */
const FORCE_RESTART_CHANNELS = new Set([
  'dingtalk', 'wecom', 'whatsapp', 'feishu', 'qqbot',
  OPENCLAW_WECHAT_CHANNEL_TYPE,
  'discord', 'telegram', 'signal', 'imessage', 'matrix',
  'line', 'msteams', 'googlechat', 'mattermost',
]);

/** 保存前检查插件是否已安装（与 YuanX 一致） */
function ensureChannelPluginInstalled(storedChannelType: string): { installed: boolean; warning?: string } {
  if (storedChannelType === 'dingtalk') {
    return ensureDingTalkPluginInstalled();
  }
  if (storedChannelType === 'wecom') {
    return ensureWeComPluginInstalled();
  }
  if (storedChannelType === 'qqbot') {
    return ensureQQBotPluginInstalled();
  }
  if (storedChannelType === 'feishu') {
    return ensureFeishuPluginInstalled();
  }
  if (storedChannelType === OPENCLAW_WECHAT_CHANNEL_TYPE) {
    return ensureWeChatPluginInstalled();
  }
  return { installed: true };
}

/** 创建渠道配置（本地配置写入 + 触发 Gateway 刷新，与 YuanX 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = (requestBody.body || {}) as {
      channelType?: string;
      config?: Record<string, unknown>;
      accountId?: string;
    };
    const { channelType, config, accountId } = body;
    if (!channelType || !config) {
      return { success: false, error: '缺少 channelType 或 config 参数' };
    }
    /* 保存前检查插件安装（与 YuanX 一致） */
    const storedChannelType = toOpenClawChannelType(channelType);
    const pluginResult = ensureChannelPluginInstalled(storedChannelType);
    if (!pluginResult.installed) {
      return { success: false, error: pluginResult.warning || '插件安装失败' };
    }
    await saveChannelConfig(channelType, config, accountId);
    const manager = getGatewayManager();
    if (manager.getStatus().state !== 'stopped') {
      if (FORCE_RESTART_CHANNELS.has(storedChannelType)) {
        manager.debouncedRestart();
      } else {
        manager.debouncedReload();
      }
    }
    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
