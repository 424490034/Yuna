// info Bots 渠道数据源映射：settings.bots.integrations 归一为渠道分组与状态
import type {
  AgentSummary,
  ChannelAccountGroup,
  ChannelAccountInfo,
} from '../../../apis/channel';
import { CHANNEL_TYPES } from '../channelTypes';

// info 平台凭证配置（仅声明渠道页读写的字段）
export interface BotPlatformConfig {
  botToken?: string;
  appToken?: string;
  appId?: string;
  appSecret?: string;
  clientSecret?: string;
  encryptKey?: string;
  verificationToken?: string;
  allowedChatIds?: string[];
  allowedChannelIds?: string[];
  baseUrl?: string;
  userId?: string;
}

// info bots.integrations 条目（渠道页所需字段）
export interface BotIntegrationConfig {
  id: string;
  name: string;
  platform: string;
  enabled?: boolean;
  agentId?: string;
  telegram?: BotPlatformConfig;
  slack?: BotPlatformConfig;
  discord?: BotPlatformConfig;
  feishu?: BotPlatformConfig;
  qq?: BotPlatformConfig;
  wechat?: BotPlatformConfig;
}

// info 状态查询项
export interface BotStatusItem {
  id: string;
  platform: string;
}

// info 状态查询响应项
export interface BotStatusEntry {
  state: 'running' | 'stopped' | 'error' | 'unknown';
  errorSummary?: string;
}

// info 状态映射表（平台:账号 → 状态）
export type BotStatusMap = Record<string, BotStatusEntry>;

// info 本地乐观状态覆盖
export type BotStatusOverride = Record<string, ChannelAccountInfo['status']>;

// info 支持的 bot 平台集合
const SUPPORTED_PLATFORMS = new Set<string>(CHANNEL_TYPES);

// info 判断普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 判断平台是否受支持
export function isSupportedBotPlatform(platform: string): boolean {
  return SUPPORTED_PLATFORMS.has(platform);
}

// info 生成平台与账号组合键
export function integrationKey(platform: string, accountId: string): string {
  return `${platform}:${accountId}`;
}

// info 从 settings:get 快照读取 bots.integrations（过滤非法条目）
export function readBotIntegrations(snapshot: unknown): BotIntegrationConfig[] {
  if (!isRecord(snapshot)) {
    return [];
  }
  const bots = isRecord(snapshot.bots) ? snapshot.bots : undefined;
  const raw = bots?.integrations;
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: BotIntegrationConfig[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      continue;
    }
    const id = typeof item.id === 'string' ? item.id : '';
    const platform = typeof item.platform === 'string' ? item.platform : '';
    if (!id || !isSupportedBotPlatform(platform)) {
      continue;
    }
    const name = typeof item.name === 'string' && item.name.trim() ? item.name : id;
    result.push({ ...(item as unknown as BotIntegrationConfig), id, name, platform });
  }
  return result;
}

// info 状态查询入参（仅受支持平台）
export function toBotStatusItems(integrations: BotIntegrationConfig[]): BotStatusItem[] {
  return integrations
    .filter((item) => isSupportedBotPlatform(item.platform))
    .map((item) => ({ id: item.id, platform: item.platform }));
}

// info 服务端状态归一为账号状态
function toAccountStatus(entry: BotStatusEntry | undefined): ChannelAccountInfo['status'] {
  if (!entry) {
    return 'disconnected';
  }
  if (entry.state === 'running') {
    return 'connected';
  }
  if (entry.state === 'error') {
    return 'error';
  }
  return 'disconnected';
}

// info 聚合分组整体状态
function toGroupStatus(accounts: ChannelAccountInfo[]): ChannelAccountGroup['status'] {
  if (accounts.some((account) => account.status === 'connected')) {
    return 'connected';
  }
  if (accounts.some((account) => account.status === 'connecting')) {
    return 'connecting';
  }
  if (accounts.some((account) => account.status === 'error')) {
    return 'error';
  }
  return 'disconnected';
}

// info 将 bot 集成列表聚合为渠道分组（非支持平台不展示）
export function groupBotIntegrations(
  integrations: BotIntegrationConfig[],
  statuses: BotStatusMap,
  overrides: BotStatusOverride,
): ChannelAccountGroup[] {
  const groups = new Map<string, ChannelAccountInfo[]>();
  for (const integration of integrations) {
    if (!isSupportedBotPlatform(integration.platform)) {
      continue;
    }
    const key = integrationKey(integration.platform, integration.id);
    const statusEntry = statuses[key];
    const account: ChannelAccountInfo = {
      channelType: integration.platform,
      accountId: integration.id,
      name: integration.name || integration.id,
      agentId: integration.agentId,
      status: overrides[key] ?? toAccountStatus(statusEntry),
      lastError: statusEntry?.errorSummary,
      enabled: integration.enabled !== false,
    };
    const accounts = groups.get(integration.platform) ?? [];
    accounts.push(account);
    groups.set(integration.platform, accounts);
  }
  return CHANNEL_TYPES.filter((type) => groups.has(type)).map((channelType) => {
    const accounts = groups.get(channelType) ?? [];
    return { channelType, accounts, status: toGroupStatus(accounts) };
  });
}

// info 将 listBotAgents 响应归一为 Agent 选项
export function mapBotAgents(response: unknown): AgentSummary[] {
  if (!isRecord(response) || response.ok === false) {
    return [];
  }
  const raw = response.agents;
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: AgentSummary[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id) {
      continue;
    }
    result.push({
      id: item.id,
      name: typeof item.name === 'string' && item.name.trim() ? item.name : item.id,
      isDefault: false,
    });
  }
  return result;
}
