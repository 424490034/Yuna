// info Bots 渠道表单映射：表单值写入集成、局部补丁与删除
import type { ChannelConfigParams } from '../../../apis/channel';
import { isSupportedBotPlatform } from './botChannelSource';
import type { BotIntegrationConfig, BotPlatformConfig } from './botChannelSource';

// info 平台凭证字段名
type PlatformKey = 'telegram' | 'slack' | 'discord' | 'feishu' | 'qq' | 'wechat';

// info 判断平台对应的凭证对象字段
function platformConfigField(platform: string): PlatformKey | undefined {
  switch (platform) {
    case 'telegram':
    case 'slack':
    case 'discord':
    case 'feishu':
    case 'qq':
    case 'wechat':
      return platform;
    default:
      return undefined;
  }
}

// info 合并表单值到单个 bot 集成（新增或更新）
export function applyChannelForm(
  integrations: BotIntegrationConfig[],
  params: ChannelConfigParams,
): BotIntegrationConfig[] {
  if (!isSupportedBotPlatform(params.channelType)) {
    return integrations;
  }
  const index = integrations.findIndex(
    (item) => item.id === params.accountId && item.platform === params.channelType,
  );
  const existing = index >= 0 ? integrations[index] : undefined;
  const base: BotIntegrationConfig = existing ?? {
    id: params.accountId,
    name: params.accountId,
    platform: params.channelType,
    enabled: false,
  };
  const allowed = params.allowed_chat_ids ?? params.allowed_channel_ids ?? [];
  const next: BotIntegrationConfig = {
    ...base,
    id: params.accountId,
    platform: params.channelType,
    name: params.name?.trim() || base.name || params.accountId,
    enabled: params.enabled !== false,
  };
  if (params.agentId !== undefined) {
    if (params.agentId.trim()) {
      next.agentId = params.agentId.trim();
    } else {
      delete next.agentId;
    }
  }
  const field = platformConfigField(params.channelType);
  if (field) {
    const current: BotPlatformConfig = base[field] ?? {};
    next[field] = {
      ...current,
      ...(field === 'telegram' ? { botToken: params.bot_token, allowedChatIds: allowed } : {}),
      ...(field === 'slack'
        ? { botToken: params.bot_token, appToken: params.app_token, allowedChannelIds: allowed }
        : {}),
      ...(field === 'discord'
        ? { botToken: params.bot_token, allowedChannelIds: allowed }
        : {}),
      ...(field === 'feishu'
        ? {
            appId: params.app_id,
            appSecret: params.app_secret,
            encryptKey: params.encrypt_key,
            verificationToken: params.verification_token,
            allowedChatIds: allowed,
          }
        : {}),
      ...(field === 'qq'
        ? { appId: params.app_id, clientSecret: params.client_secret, allowedChatIds: allowed }
        : {}),
      ...(field === 'wechat'
        ? {
            // info 旧表单的 token_path 视作扫码令牌回填，baseUrl 沿用既有配置
            botToken: params.bot_token ?? params.token_path,
            allowedChatIds: allowed,
          }
        : {}),
    };
  }
  if (index < 0) {
    return [...integrations, next];
  }
  const result = [...integrations];
  result[index] = next;
  return result;
}

// info 更新单个 bot 集成的局部字段
export function patchBotIntegration(
  integrations: BotIntegrationConfig[],
  channelType: string,
  accountId: string,
  patch: Partial<BotIntegrationConfig>,
): BotIntegrationConfig[] {
  return integrations.map((item) => {
    if (item.id !== accountId || item.platform !== channelType) {
      return item;
    }
    const next: BotIntegrationConfig = { ...item, ...patch };
    if (patch.agentId !== undefined && !patch.agentId.trim()) {
      delete next.agentId;
    }
    return next;
  });
}

// info 删除账号或平台下全部 bot 集成
export function removeBotIntegrations(
  integrations: BotIntegrationConfig[],
  channelType: string,
  accountId?: string,
): BotIntegrationConfig[] {
  return integrations.filter((item) => {
    if (item.platform !== channelType) {
      return true;
    }
    return accountId !== undefined && item.id !== accountId;
  });
}
