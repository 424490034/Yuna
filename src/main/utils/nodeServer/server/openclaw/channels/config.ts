import { saveChannelConfig, getChannelFormValues } from '../../../../openclaw/utils/channel-config';
import { assignChannelAccountToAgent, listAgentsSnapshot } from '../../../../openclaw/utils/agent-config';
import { broadcastToAllWindows } from '../../../utils/ipcBroadcast';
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

/** 根据渠道类型选择正确的 Gateway 刷新策略（与 YuanX scheduleGatewayChannelSaveRefresh 一致） */
function scheduleGatewayChannelSaveRefresh(channelType: string): void {
  const manager = getGatewayManager();
  if (manager.getStatus().state === 'stopped') return;
  const storedChannelType = toOpenClawChannelType(channelType);
  if (FORCE_RESTART_CHANNELS.has(storedChannelType)) {
    manager.debouncedRestart();
  }
}

/** 保存配置前检查插件是否已安装（与 YuanX /api/channels/config POST 一致） */
async function ensureChannelPluginInstalled(storedChannelType: string): Promise<{ installed: boolean; warning?: string }> {
  if (storedChannelType === 'dingtalk') {
    return await ensureDingTalkPluginInstalled();
  }
  if (storedChannelType === 'wecom') {
    return await ensureWeComPluginInstalled();
  }
  if (storedChannelType === 'qqbot') {
    return await ensureQQBotPluginInstalled();
  }
  if (storedChannelType === 'feishu') {
    return await ensureFeishuPluginInstalled();
  }
  if (storedChannelType === OPENCLAW_WECHAT_CHANNEL_TYPE) {
    return await ensureWeChatPluginInstalled();
  }
  return { installed: true };
}

/** 渠道配置管理（本地配置读写，与 YuanX 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = (requestBody.body || {}) as {
      channelType?: string;
      config?: Record<string, unknown>;
      accountId?: string;
      method?: string;
    };
    if (requestBody.method === 'POST' || body.method === 'POST') {
      const { channelType, config, accountId } = body;
      if (!channelType || !config) {
        return { success: false, error: '缺少 channelType 或 config 参数' };
      }
      /* 保存前检查插件安装（与 YuanX 一致） */
      const storedChannelType = toOpenClawChannelType(channelType);
      const pluginResult = await ensureChannelPluginInstalled(storedChannelType);
      if (!pluginResult.installed) {
        return { success: false, error: pluginResult.warning || '插件安装失败' };
      }
      const existingValues = await getChannelFormValues(channelType, accountId);
      if (existingValues && isSameConfigValues(existingValues, config)) {
        const snapshotBefore = await ensureScopedChannelBinding(channelType, accountId);
        if (snapshotBefore) {
          broadcastToAllWindows(null, 'gateway:binding-changed', snapshotBefore);
          broadcastToAllWindows(null, 'gateway:channel-status', snapshotBefore);
        }
        return { success: true, noChange: true };
      }
      await saveChannelConfig(channelType, config, accountId);
      const snapshot = await ensureScopedChannelBinding(channelType, accountId);
      if (snapshot) {
        broadcastToAllWindows(null, 'gateway:binding-changed', snapshot);
        broadcastToAllWindows(null, 'gateway:channel-status', snapshot);
      }
      scheduleGatewayChannelSaveRefresh(channelType);
      return { success: true };
    }
    const channelType = body.channelType as string;
    const accountId = body.accountId as string | undefined;
    if (!channelType) {
      return { success: false, error: '缺少 channelType 参数' };
    }
    const values = await getChannelFormValues(channelType, accountId);
    return { success: true, values };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

/** 比较配置值是否相同 */
function isSameConfigValues(
  existing: Record<string, string> | undefined,
  incoming: Record<string, unknown>,
): boolean {
  if (!existing) return false;
  const keys = new Set([...Object.keys(existing), ...Object.keys(incoming)]);
  for (const key of keys) {
    if (String(existing[key] ?? '') !== String(incoming[key] ?? '')) return false;
  }
  return true;
}

/** 确保渠道账号有正确的 Agent 绑定 */
async function ensureScopedChannelBinding(
  channelType: string,
  accountId?: string,
): Promise<Awaited<ReturnType<typeof listAgentsSnapshot>> | null> {
  if (!accountId || accountId === 'default') return null;
  const snapshot = await listAgentsSnapshot();
  const bindingKey = `${channelType}:${accountId}`;
  if (!snapshot.channelAccountOwners[bindingKey]) return null;
  const agentId = snapshot.channelAccountOwners[bindingKey];
  if (!agentId) return null;

  try {
    return await assignChannelAccountToAgent(agentId, channelType, accountId);
  } catch {
    // 绑定失败不阻塞保存
    return null;
  }
}
