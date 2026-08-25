import { getGatewayManager } from '../instance';
import {
  listConfiguredChannels,
  listConfiguredChannelAccounts,
  type ConfiguredChannelAccounts,
} from '../../../../openclaw/utils/channel-config';
import { listAgentsSnapshot } from '../../../../openclaw/utils/agent-config';
import type { LogicFuncProps } from '../../../router';

/** 渠道连接状态类型 */
type ChannelConnectionStatus = 'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';

/** 渠道账户视图 */
interface ChannelAccountView {
  accountId: string;
  name: string;
  configured: boolean;
  connected: boolean;
  running: boolean;
  linked: boolean;
  lastError?: string;
  status: ChannelConnectionStatus;
  /** 状态原因说明（degraded 或 error 时提供） */
  statusReason?: string;
  isDefault: boolean;
  agentId?: string;
}

/** 渠道组视图 */
interface ChannelGroupItem {
  channelType: string;
  defaultAccountId: string;
  status: ChannelConnectionStatus;
  /** 状态原因说明（degraded 或 error 时提供） */
  statusReason?: string;
  accounts: ChannelAccountView[];
}

/** Gateway 运行时账户信息 */
interface RuntimeAccount {
  accountId?: string;
  name?: string;
  configured?: boolean;
  connected?: boolean;
  running?: boolean;
  linked?: boolean;
  lastError?: string;
}

/** Gateway channels.status 响应结构 */
interface GatewayChannelStatus {
  channels?: Record<string, unknown>;
  channelAccounts?: Record<string, RuntimeAccount[]>;
  channelDefaultAccountId?: Record<string, string>;
}

/** 判断运行时账户是否存在非空错误 */
function hasRuntimeError(account: RuntimeAccount): boolean {
  return typeof account.lastError === 'string' && account.lastError.trim().length > 0;
}

/** 判断运行时账户是否实际连接（含 running 无错误视为连接） */
function isRuntimeConnected(account: RuntimeAccount): boolean {
  if (account.connected === true || account.linked === true) return true;
  // 部分渠道（如飞书/企微）可能仅 running 但不设 connected 标志
  // 无错误且 running 视为连接
  return account.running === true && !hasRuntimeError(account);
}

/** 从运行时账户中提取状态（含 degraded 处理） */
function computeStatus(account: RuntimeAccount): ChannelConnectionStatus {
  if (hasRuntimeError(account)) return 'error';
  if (isRuntimeConnected(account)) return 'connected';
  if (account.running === true) return 'connecting';
  if (account.configured) return 'disconnected';
  return 'disconnected';
}

/** 从多个运行时账户中选取整体状态（含 degraded 处理） */
function pickOverallStatus(accounts: RuntimeAccount[]): ChannelConnectionStatus {
  if (accounts.length === 0) return 'disconnected';

  const hasConnected = accounts.some((a) => isRuntimeConnected(a));
  const hasError = accounts.some((a) => hasRuntimeError(a));
  const hasRunning = accounts.some((a) => a.running === true);
  const hasConfigured = accounts.some((a) => a.configured === true);

  // 部分连接、部分错误 → degraded
  if (hasConnected && hasError) return 'degraded';
  if (hasConnected) return 'connected';
  if (hasError) return 'error';
  // 部分运行中、部分已配置但未连接 → degraded
  if (hasRunning && hasConfigured) return 'degraded';
  if (hasRunning) return 'connecting';
  if (hasConfigured) return 'disconnected';
  return 'disconnected';
}

/** 获取渠道账户信息（混合实现：本地配置 + Gateway RPC，参考 YuanX）
 * 支持 GET query 参数 mode=config（仅读文件配置，不 probe 运行时）与 probe=true/false */
export default async function ({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>) {
  const query = (requestBody.query || {}) as {
    mode?: string;
    probe?: string;
  };
  const configOnly = query.mode === 'config';
  const probe = !configOnly && query.probe === 'true';

  const [configuredChannels, configuredAccounts, agentsSnapshot] = await Promise.all([
    listConfiguredChannels().catch(() => [] as string[]),
    listConfiguredChannelAccounts().catch(() => ({} as Record<string, ConfiguredChannelAccounts>)),
    listAgentsSnapshot().catch(() => ({ agents: [], channelAccountOwners: {} as Record<string, string> })),
  ]);

  let gatewayStatus: GatewayChannelStatus | null = null;
  /* config 模式跳过运行时 probe，避免保存后 Gateway 重启期间读取到过时运行时状态 */
  if (!configOnly) {
    try {
      const manager = getGatewayManager();
      if (manager.isConnected()) {
        gatewayStatus = await manager.rpc('channels.status', { probe }) as GatewayChannelStatus;
      }
    } catch {
      gatewayStatus = null;
    }
  }

  const channelTypes = new Set<string>([
    ...configuredChannels,
    ...Object.keys(configuredAccounts),
    ...Object.keys(gatewayStatus?.channelAccounts || {}),
  ]);

  const channels: ChannelGroupItem[] = [];
  for (const channelType of channelTypes) {
    const configAccounts = configuredAccounts[channelType];
    const channelAccountsFromConfig = configAccounts?.accountIds ?? [];
    const hasLocalConfig = configuredChannels.includes(channelType) || Boolean(configAccounts);
    const runtimeAccounts: RuntimeAccount[] = gatewayStatus?.channelAccounts?.[channelType] ?? [];
    const hasRuntimeConfigured = runtimeAccounts.some((a) => a.configured === true);

    if (!hasLocalConfig && !hasRuntimeConfigured) continue;

    const defaultAccountId = configAccounts?.defaultAccountId
      ?? gatewayStatus?.channelDefaultAccountId?.[channelType]
      ?? channelAccountsFromConfig[0]
      ?? 'default';

    const runtimeAccountIds = runtimeAccounts
      .map((a) => a.accountId)
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
    const allAccountIds = Array.from(new Set([...channelAccountsFromConfig, ...runtimeAccountIds, defaultAccountId]));

    const accounts: ChannelAccountView[] = allAccountIds.map((accountId) => {
      const runtime = runtimeAccounts.find((a) => a.accountId === accountId) ?? {};
      const accountStatus = computeStatus(runtime);
      return {
        accountId,
        name: runtime.name || accountId,
        configured: channelAccountsFromConfig.includes(accountId) || runtime.configured === true,
        connected: runtime.connected === true,
        running: runtime.running === true,
        linked: runtime.linked === true,
        lastError: typeof runtime.lastError === 'string' ? runtime.lastError : undefined,
        status: accountStatus,
        statusReason: accountStatus === 'degraded'
          ? 'partial_connection'
          : accountStatus === 'error'
            ? (typeof runtime.lastError === 'string' && runtime.lastError.trim() ? runtime.lastError : 'runtime_error')
            : undefined,
        isDefault: accountId === defaultAccountId,
        agentId: agentsSnapshot.channelAccountOwners?.[`${channelType}:${accountId}`],
      };
    }).sort((a, b) => {
      if (a.accountId === defaultAccountId) return -1;
      if (b.accountId === defaultAccountId) return 1;
      return a.accountId.localeCompare(b.accountId);
    });

    const groupStatus = pickOverallStatus(runtimeAccounts);
    channels.push({
      channelType,
      defaultAccountId,
      status: groupStatus,
      statusReason: groupStatus === 'degraded'
        ? 'partial_connection'
        : groupStatus === 'error'
          ? 'runtime_error'
          : undefined,
      accounts,
    });
  }

  channels.sort((a, b) => a.channelType.localeCompare(b.channelType));
  return { success: true, channels };
}
