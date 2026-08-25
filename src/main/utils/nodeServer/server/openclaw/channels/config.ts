import { saveChannelConfig, getChannelFormValues } from '../../../../openclaw/utils/channel-config';
import { assignChannelAccountToAgent, listAgentsSnapshot } from '../../../../openclaw/utils/agent-config';
import { broadcastToAllWindows } from '../../../utils/ipcBroadcast';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';
import { dynamicLogCreate } from '../../../../logger';
import { toOpenClawChannelType, OPENCLAW_WECHAT_CHANNEL_TYPE } from '../../../../openclaw/utils/channel-alias';
import {
  ensureDingTalkPluginInstalled,
  ensureWeComPluginInstalled,
  ensureQQBotPluginInstalled,
  ensureFeishuPluginInstalled,
  ensureWeChatPluginInstalled,
  type PluginInstallResult,
} from '../../../../openclaw/utils/plugin-install';

/* 渠道模块专用 logger */
const logger = dynamicLogCreate('channels');

/* 插件渠道安装器映射表：命中即视为插件承载渠道 */
const CHANNEL_PLUGIN_INSTALLERS: Record<string, () => Promise<PluginInstallResult>> = {
  dingtalk: ensureDingTalkPluginInstalled,
  wecom: ensureWeComPluginInstalled,
  qqbot: ensureQQBotPluginInstalled,
  feishu: ensureFeishuPluginInstalled,
  [OPENCLAW_WECHAT_CHANNEL_TYPE]: ensureWeChatPluginInstalled,
};

/** 判断渠道是否由外部插件承载 */
function isPluginBackedChannel(storedChannelType: string): boolean {
  return Object.hasOwn(CHANNEL_PLUGIN_INSTALLERS, storedChannelType);
}

/** Gateway 处于运行态且渠道为插件承载时，保存后需要重启才能激活插件 */
function shouldRestartRunningGateway(storedChannelType: string): boolean {
  return isPluginBackedChannel(storedChannelType)
    && getGatewayManager().getStatus().state === 'running';
}

/** 调度 Gateway 立即重启以激活插件渠道（配置已提交，宿主请求先行返回） */
function scheduleGatewayRestartForPluginChannel(
  storedChannelType: string,
  reason: 'noChange' | 'peerLinkRepairFailed' = 'noChange',
): void {
  const manager = getGatewayManager();
  // 配置与作用域绑定已提交，由 GatewayManager 负责错误日志、状态传播与重启合并
  logger.info(
    `[channels.saveConfig] scheduling Gateway restart to activate plugin channel=${storedChannelType} reason=${reason}`,
  );
  manager.debouncedRestart(0);
}

/** 保存配置前检查插件是否已安装，并返回 openclaw peer 链接审计结果 */
async function ensureChannelPluginInstalled(storedChannelType: string): Promise<{ peerLinkOk: boolean }> {
  const install = CHANNEL_PLUGIN_INSTALLERS[storedChannelType];
  if (!install) return { peerLinkOk: true };
  const result = await install();
  if (!result.installed) {
    throw new Error(result.warning || '插件安装失败');
  }
  return { peerLinkOk: result.peerLinkOk !== false };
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
      const storedChannelType = toOpenClawChannelType(channelType);
      const restartGateway = shouldRestartRunningGateway(storedChannelType);
      /* 插件安装检查与现有配置读取并行执行，降低保存延迟 */
      const [installResult, existingValues] = await Promise.all([
        ensureChannelPluginInstalled(storedChannelType).catch((error: unknown) => ({
          error: true,
          message: error instanceof Error ? error.message : String(error),
          peerLinkOk: true,
        })),
        getChannelFormValues(channelType, accountId),
      ]);
      if ('error' in installResult && installResult.error) {
        return { success: false, error: installResult.message || '插件安装失败' };
      }
      if (existingValues && isSameConfigValues(existingValues, config)) {
        const snapshotBefore = await ensureScopedChannelBinding(channelType, accountId);
        if (snapshotBefore) {
          broadcastToAllWindows(null, 'gateway:binding-changed', snapshotBefore);
          broadcastToAllWindows(null, 'gateway:channel-status', snapshotBefore);
        }
        /* 无配置变更时无 config.set 原生重载可依赖，需显式重启让新复制插件被发现 */
        if (restartGateway) {
          scheduleGatewayRestartForPluginChannel(storedChannelType, 'noChange');
          return { success: true, noChange: true, activationPending: true };
        }
        return { success: true, noChange: true };
      }
      await saveChannelConfig(channelType, config, accountId);
      const snapshot = await ensureScopedChannelBinding(channelType, accountId);
      if (snapshot) {
        broadcastToAllWindows(null, 'gateway:binding-changed', snapshot);
        broadcastToAllWindows(null, 'gateway:channel-status', snapshot);
      }
      /* peer 链接修复失败时插件可能不可用，需显式重启兜底 */
      if (restartGateway && !installResult.peerLinkOk) {
        scheduleGatewayRestartForPluginChannel(storedChannelType, 'peerLinkRepairFailed');
        return { success: true, activationPending: true };
      }
      /* 配置已变更时由 config.set 原生重载激活插件；
         再调度全量重启会与 code-1012 重载竞争，触发 OpenClaw 重启环路熔断，故不再重启 */
      return { success: true, ...(restartGateway ? { activationPending: true } : {}) };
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
