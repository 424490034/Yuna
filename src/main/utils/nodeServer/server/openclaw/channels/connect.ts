import { saveChannelConfig, setChannelEnabled } from '../../../../openclaw/utils/channel-config';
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

/** 连接渠道（保存配置 + 启用渠道 + 触发 Gateway 刷新） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { channelType, config } = (requestBody.body || {}) as Record<string, unknown>;
  if (typeof channelType !== 'string' || !channelType.trim()) {
    return { success: false, error: '缺少 channelType 参数' };
  }
  try {
    /* 保存前检查插件安装（与 YuanX 一致） */
    const storedChannelType = toOpenClawChannelType(channelType);
    const pluginResult = ensureChannelPluginInstalled(storedChannelType);
    if (!pluginResult.installed) {
      return { success: false, error: pluginResult.warning || '插件安装失败' };
    }
    /* 仅在提供了 config 时才覆盖保存，避免绑定 Agent 时清空已有配置 */
    if (config && typeof config === 'object' && Object.keys(config).length > 0) {
      await saveChannelConfig(channelType, config as Record<string, string>);
    }
    await setChannelEnabled(channelType, true);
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
