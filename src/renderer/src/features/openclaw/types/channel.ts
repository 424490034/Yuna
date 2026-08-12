/**
 * Channel Type Definitions
 * Types for messaging channels (WhatsApp, Telegram, etc.)
 */

/**
 * Supported channel types
 */
export const SUPPORTED_CHANNEL_TYPES = [
  'telegram',
  'discord',
  'whatsapp',
  'wechat',
  'dingtalk',
  'feishu',
  'wecom',
  'qqbot',
] as const;

export type ChannelType = (typeof SUPPORTED_CHANNEL_TYPES)[number];

/**
 * Channel connection status
 */
export type ChannelStatus = 'connected' | 'disconnected' | 'connecting' | 'degraded' | 'error';

/**
 * Channel connection type
 */
export type ChannelConnectionType = 'token' | 'qr' | 'oauth' | 'webhook';

/**
 * Channel data structure
 */
export interface Channel {
  id: string;
  type: ChannelType;
  name: string;
  status: ChannelStatus;
  accountId?: string;
  lastActivity?: string;
  error?: string;
  avatar?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Channel configuration field definition
 */
export interface ChannelConfigField {
  key: string;
  label: string;
  type: 'text' | 'password' | 'select';
  placeholder?: string;
  required?: boolean;
  envVar?: string;
  description?: string;
  options?: { value: string; label: string }[];
}

/**
 * Channel metadata with configuration info
 */
export interface ChannelMeta {
  id: ChannelType;
  name: string;
  icon: string;
  description: string;
  connectionType: ChannelConnectionType;
  docsUrl: string;
  configFields: ChannelConfigField[];
  instructions: string[];
  isPlugin?: boolean;
}

/**
 * Channel icons mapping
 */
export const CHANNEL_ICONS: Record<ChannelType, string> = {
  whatsapp: '📱',
  wechat: '💬',
  dingtalk: '💬',
  telegram: '✈️',
  discord: '🎮',
  feishu: '🐦',
  wecom: '💼',
  qqbot: '🐧',
};

/**
 * Channel display names
 */
export const CHANNEL_NAMES: Record<ChannelType, string> = {
  whatsapp: 'WhatsApp',
  wechat: 'WeChat',
  dingtalk: 'DingTalk',
  telegram: 'Telegram',
  discord: 'Discord',
  feishu: 'Feishu / Lark',
  wecom: 'WeCom',
  qqbot: 'QQ Bot',
};

/**
 * Channel metadata with configuration information
 */
export const CHANNEL_META: Record<ChannelType, ChannelMeta> = {
  qqbot: {
    id: 'qqbot',
    name: 'QQ Bot',
    icon: '🐧',
    description: 'QQ 机器人频道（openclaw 内置插件）',
    connectionType: 'token',
    docsUrl: 'https://icnnp7d0dymg.feishu.cn/wiki/KPIJwlyiGiupMrkiS9ice39Zn2c',
    configFields: [
      {
        key: 'appId',
        label: 'App ID',
        type: 'text',
        placeholder: '您的 QQ 机器人 App ID',
        required: true,
      },
      {
        key: 'clientSecret',
        label: 'Client Secret',
        type: 'password',
        placeholder: '您的 QQ 机器人 Client Secret',
        required: true,
      },
    ],
    instructions: [
      '前往 QQ 机器人开放平台注册应用',
      '获取 App ID 和 Client Secret',
      '在下方填写凭证信息',
    ],
    isPlugin: true,
  },
  dingtalk: {
    id: 'dingtalk',
    name: 'DingTalk',
    icon: '💬',
    description: '通过 OpenClaw 渠道插件连接钉钉（Stream 模式）',
    connectionType: 'token',
    docsUrl: 'https://icnnp7d0dymg.feishu.cn/wiki/Y5eNwiSiZidkLskrwtJc1rUln0b#doxcnr8KfaA2mNPeQUeHO83eDPh',
    configFields: [
      {
        key: 'clientId',
        label: 'Client ID (AppKey)',
        type: 'text',
        placeholder: 'dingxxxxxx',
        required: true,
      },
      {
        key: 'clientSecret',
        label: 'Client Secret (AppSecret)',
        type: 'password',
        placeholder: '您的应用密钥',
        required: true,
      },
    ],
    instructions: [
      '先在 OpenClaw 安装并启用 dingtalk 插件',
      '在钉钉开发者后台创建企业内部应用并开启 Stream 模式',
      '填写 Client ID 和 Client Secret（必填）',
      '新版钉钉插件已移除 Robot Code / Corp ID / Agent ID 字段',
    ],
    isPlugin: true,
  },
  wecom: {
    id: 'wecom',
    name: 'WeCom',
    icon: '💼',
    description: '通过插件连接企业微信机器人',
    connectionType: 'token',
    docsUrl: 'https://icnnp7d0dymg.feishu.cn/wiki/JTGnwoV0RixKPtkr4w7c7gpAnDc',
    configFields: [
      {
        key: 'botId',
        label: '机器人 Bot ID',
        type: 'text',
        placeholder: 'ww_xxxxxx',
        required: true,
      },
      {
        key: 'secret',
        label: '应用 Secret',
        type: 'password',
        placeholder: '您的企业微信机器人 Secret',
        required: true,
      },
    ],
    instructions: [
      '您可以在企业微信管理后台创建应用并获取配置信息',
      '确保已启用接收消息服务器配置',
      '填写 Bot ID（可选企业 ID 或者直接使用机器人专属 ID）及 Secret 即可建立连接',
    ],
    isPlugin: true,
  },
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    icon: '✈️',
    description: '使用 @BotFather 提供的机器人令牌连接 Telegram',
    connectionType: 'token',
    docsUrl: 'https://icnnp7d0dymg.feishu.cn/wiki/TjiGwxsMWi7hpDkDAQBc0ydMnEf#PL8ndvsEwoYVWIx1T4mcB1EvnSb',
    configFields: [
      {
        key: 'botToken',
        label: '机器人令牌',
        type: 'password',
        placeholder: '123456:ABC-DEF...',
        required: true,
        envVar: 'TELEGRAM_BOT_TOKEN',
      },
      {
        key: 'allowedUsers',
        label: '允许的用户 ID',
        type: 'text',
        placeholder: '例如 123456789, 987654321',
        description: '允许使用机器人的用户 ID 列表（逗号分隔）。出于安全考虑，此项为必填。',
        required: true,
      },
    ],
    instructions: [
      '打开 Telegram 并搜索 @BotFather',
      '发送 /newbot 并按照说明操作',
      '复制提供的机器人令牌',
      '在下方粘贴令牌',
      '从 @userinfobot 获取您的用户 ID 并粘贴在下方',
    ],
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    icon: '🎮',
    description: '使用开发者门户提供的机器人令牌连接 Discord',
    connectionType: 'token',
    docsUrl: 'https://icnnp7d0dymg.feishu.cn/wiki/BkOywJYCAiYRN9k4KTTceKPMnxg#C9zjdBRT1oqZ4VxF8q7ceRxQnLk',
    configFields: [
      {
        key: 'token',
        label: '机器人令牌',
        type: 'password',
        placeholder: '您的 Discord 机器人令牌',
        required: true,
        envVar: 'DISCORD_BOT_TOKEN',
      },
      {
        key: 'guildId',
        label: '服务器 ID',
        type: 'text',
        placeholder: '例如 123456789012345678',
        required: true,
        description: '限制机器人仅在特定服务器工作。右键点击服务器 → 复制服务器 ID。',
      },
      {
        key: 'channelId',
        label: '频道 ID (可选)',
        type: 'text',
        placeholder: '例如 123456789012345678',
        required: false,
        description: '限制机器人仅在特定频道工作。右键点击频道 → 复制频道 ID。',
      },
    ],
    instructions: [
      '前往 Discord 开发者门户 → Applications → New Application',
      '在 Bot 部分：添加 Bot，然后复制 Bot Token',
      '在 Bot → Privileged Gateway Intents 中启用 Message Content Intent 和 Server Members Intent',
      '在 OAuth2 → URL Generator：选择 "bot" + "applications.commands"，添加消息权限',
      '使用生成的 URL 邀请机器人加入您的服务器',
      '在下方粘贴机器人令牌',
    ],
  },

  whatsapp: {
    id: 'whatsapp',
    name: 'WhatsApp',
    icon: '📱',
    description: '通过扫描二维码连接 WhatsApp（无需手机号）',
    connectionType: 'qr',
    docsUrl: 'https://icnnp7d0dymg.feishu.cn/wiki/ES7fwUfH8iGl8FkHYfFcyWB3n4d#doxcnsDDFbeEzqgjN6HSlyonLvc',
    configFields: [],
    instructions: [
      '在手机上打开 WhatsApp',
      '前往 设置 > 已关联设备 > 包含连接设备',
      '扫描下方显示的二维码',
      '系统将自动识别您的手机号',
    ],
  },
  wechat: {
    id: 'wechat',
    name: 'WeChat',
    icon: '💬',
    description: '通过腾讯官方 OpenClaw 插件扫码连接个人微信',
    connectionType: 'qr',
    docsUrl: 'https://icnnp7d0dymg.feishu.cn/wiki/GHYZwuPCriF0gWkXwkFcJ9zon3b',
    configFields: [],
    instructions: [
      '点击生成二维码，YuanX 会在 OpenClaw 中安装并启用官方微信插件',
      '使用微信扫描下方二维码，并在手机上确认连接',
      '连接成功后，微信里会自动出现新的「微信 ClawBot」对话',
      '之后可再次通过扫码流程添加更多微信账号，或重新连接已有账号',
    ],
    isPlugin: true,
  },
  feishu: {
    id: 'feishu',
    name: 'Feishu / Lark',
    icon: '🐦',
    description: '飞书/Lark 机器人频道（openclaw 内置插件）',
    connectionType: 'token',
    docsUrl: 'https://icnnp7d0dymg.feishu.cn/wiki/GKn8wOvHnibpPNkNkPzcAvGlnzK#Py88dTltfoJc1jxAhIBcW3Pkn7b',
    configFields: [
      {
        key: 'appId',
        label: '应用 ID (App ID)',
        type: 'text',
        placeholder: 'cli_xxxxxx',
        required: true,
        envVar: 'FEISHU_APP_ID',
      },
      {
        key: 'appSecret',
        label: '应用密钥 (App Secret)',
        type: 'password',
        placeholder: '您的应用密钥',
        required: true,
        envVar: 'FEISHU_APP_SECRET',
      },
    ],
    instructions: [
      '前往 飞书开放平台 (open.feishu.cn) 并创建企业自建应用',
      '在应用详情页获取 App ID 和 App Secret 并填入下方',
      '确保应用已开通"机器人"能力',
      '保存配置后，根据网关提示扫码完成机器人创建',
      '详细步骤请参考飞书官方文档',
    ],
    isPlugin: true,
  },
};

/**
 * 获取当前支持的渠道类型列表
 */
export function getPrimaryChannels(): ChannelType[] {
  return [...SUPPORTED_CHANNEL_TYPES];
}

/**
 * 判断渠道类型是否为当前支持的渠道
 * @param channelType - 渠道类型标识
 * @returns 是否为受支持的渠道
 */
export function isSupportedChannelType(channelType: string): channelType is ChannelType {
  return (SUPPORTED_CHANNEL_TYPES as readonly string[]).includes(channelType);
}
