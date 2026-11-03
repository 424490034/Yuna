import { z } from 'zod';
import { isLatin1HeaderValue } from '../../../httpHeaderSafety';

// info 渠道能力声明（每个适配器静态声明）
export interface ChannelCapability {
  // info 是否支持图片输入（用户可发送图片给 Bot）
  supportsImage: boolean;
  // info 是否支持图片输出（Bot 可发送图片给用户）
  supportsImageOutput: boolean;
  // info 是否支持流式回复（边生成边编辑消息）
  supportsStreaming: boolean;
  // info 单条消息最大长度（超出需自动切分）
  maxMessageLength: number;
  // info 是否支持 markdown 富文本
  supportsMarkdown: boolean;
  // info 是否支持交互式工具审批（IM 渠道一般不支持）
  supportsToolApproval: boolean;
  // info 是否支持文件附件
  supportsFile: boolean;
  // info 速率限制（每秒最大发送消息数）
  rateLimitPerSecond: number;
  // info 流式编辑节流间隔（毫秒）
  streamThrottleMs: number;
}

// info 入站消息 part 类型
export type InboundPart =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string; mimeType?: string }
  | { type: 'file'; url: string; filename?: string; mimeType?: string };

// info 统一入站消息模型
export interface InboundMessage {
  // info 渠道类型
  channelType: string;
  // info 渠道内外部 chatId
  externalChatId: string;
  // info 渠道内外部 messageId（用于幂等去重）
  externalMessageId: string;
  // info 发送者外部 userId
  externalUserId: string;
  // info 发送者显示名
  senderName?: string;
  // info 消息内容 parts
  parts: InboundPart[];
  // info 消息接收时间戳
  receivedAt: number;
  // info 渠道原始元数据
  rawMetadata?: Record<string, unknown>;
}

// info 出站消息内容
export type OutboundContent =
  | { type: 'text'; text: string }
  | { type: 'markdown'; text: string }
  | { type: 'card'; payload: unknown };

// info 统一出站消息模型
export interface OutboundMessage {
  // info 渠道类型
  channelType: string;
  // info 目标 chatId
  externalChatId: string;
  // info 回复的目标 messageId
  replyToMessageId?: string;
  // info 消息内容
  content: OutboundContent;
  // info 是否流式更新
  isStreaming: boolean;
  // info 内部 messageId
  internalMessageId?: string;
  // info 内部标记：绕过安静时段（控制类消息）
  bypassQuietHours?: boolean;
  // info 内部标记：跳过语音合成（控制类与错误提示）
  suppressVoice?: boolean;
}

// info 渠道发送结果
export interface ChannelSendResult {
  // info 渠道返回的 messageId
  externalMessageId: string;
  // info 内部追踪 ID
  internalMessageId: string;
  // info 发送时间戳
  sentAt: number;
}

// info 渠道健康状态
export interface ChannelHealth {
  // info 是否健康
  healthy: boolean;
  // info 状态详情
  detail?: string;
  // info 上次心跳时间
  lastHeartbeatAt: number;
}

// info 渠道配置
export interface ChannelConfig {
  // info 渠道类型
  channelType: string;
  // info 账号 ID
  accountId: string;
  // info 渠道名称
  name?: string;
  // info Discord Bot Token
  bot_token?: string;
  // info Discord 允许的频道 ID 列表
  allowed_channel_ids?: string[];
  // info Telegram 允许的聊天 ID 列表
  allowed_chat_ids?: string[];
  // info 飞书 App ID
  app_id?: string;
  // info 飞书 App Secret
  app_secret?: string;
  // info 飞书加密密钥
  encrypt_key?: string;
  // info 飞书验证令牌
  verification_token?: string;
  // info 飞书域名（feishu / lark）
  domain?: 'feishu' | 'lark';
  // info 微信服务地址（扫码登录换取的服务端点）
  base_url?: string;
  // info 微信登录用户标识
  ilink_user_id?: string;
  // info QQ Client Secret
  client_secret?: string;
  // info Slack Bot Token
  app_token?: string;
  // info 绑定的 Agent ID
  agentId?: string;
  // info 是否启用
  enabled: boolean;
  // info 自定义配置
  custom?: Record<string, string>;
}

// info 渠道日志条目
export interface ChannelLogEntry {
  // info 时间戳
  timestamp: number;
  // info 日志级别
  level: 'debug' | 'info' | 'warn' | 'error';
  // info 日志消息
  message: string;
  // info 渠道 ID
  channelId: string;
}

// info 渠道适配器抽象基类（EventEmitter 模式）
export abstract class ChannelAdapter {
  // info 渠道唯一标识
  abstract readonly channelType: string;
  // info 渠道能力声明
  abstract readonly capabilities: ChannelCapability;

  // info 初始化适配器
  abstract start(config: ChannelConfig): Promise<void>;
  // info 优雅停止
  abstract stop(): Promise<void>;
  // info 将渠道原始消息解析为统一 InboundMessage
  abstract parseInbound(raw: unknown): Promise<InboundMessage | null>;
  // info 发送出站消息
  abstract send(message: OutboundMessage): Promise<ChannelSendResult>;
  // info 更新已发送消息
  abstract update(
    internalMessageId: string,
    content: OutboundContent,
  ): Promise<void>;
  // info 健康检查
  abstract healthCheck(): Promise<ChannelHealth>;

  // info 可选出站切分：子类提供结构感知切分后，收集器优先委托（缺省走按长度朴素切分）
  splitOutboundMessage?(text: string): string[];

  // info 入站消息处理器列表
  private inboundHandlers: InboundHandler[] = [];

  // info 注册入站消息处理器
  onInbound(handler: InboundHandler): void {
    this.inboundHandlers.push(handler);
  }

  // info 触发入站消息（由子类或 ChannelMessageHandler 调用）
  async emitInbound(message: InboundMessage): Promise<void> {
    for (const handler of this.inboundHandlers) {
      await handler(message);
    }
  }

  // info 流式文本更新回调（子类可覆盖）
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async onTextUpdate(_chatId: string, _fullText: string): Promise<void> {
    // info 默认空实现
  }

  // info 流式完成回调（子类可覆盖）
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async onStreamComplete(
    _chatId: string,
    _finalText: string,
  ): Promise<boolean> {
    return false;
  }

  // info 流式错误回调（子类可覆盖）
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async onStreamError(_chatId: string, _error: string): Promise<void> {
    // info 默认空实现
  }
}

// info 入站消息处理器
export type InboundHandler = (message: InboundMessage) => Promise<void>;

// info 渠道适配器注册表项
export interface ChannelAdapterRegistryEntry {
  // info 适配器实例
  adapter: ChannelAdapter;
  // info 渠道配置
  config: ChannelConfig;
  // info 启动时间
  startedAt: number;
}

// info 渠道账号信息
export interface ChannelAccountInfo {
  // info 渠道类型
  channelType: string;
  // info 账号 ID
  accountId: string;
  // info 账号名称
  name: string;
  // info 绑定的 Agent ID
  agentId?: string;
  // info 连接状态
  status: 'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';
  // info 最后错误信息
  lastError?: string;
  // info 是否启用
  enabled: boolean;
}

// info 渠道分组
export interface ChannelAccountGroup {
  // info 渠道类型
  channelType: string;
  // info 账号列表
  accounts: ChannelAccountInfo[];
  // info 整体状态
  status: 'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';
}

// info 渠道列表响应
export interface ChannelListResponse {
  // info 是否成功
  success: boolean;
  // info 渠道分组列表
  channels: ChannelAccountGroup[];
  // info 错误信息
  error?: string;
}

// info Discord 能力声明
export const DISCORD_CAPABILITY: ChannelCapability = {
  supportsImage: true,
  supportsImageOutput: true,
  supportsStreaming: true,
  maxMessageLength: 2000,
  supportsMarkdown: true,
  supportsToolApproval: false,
  supportsFile: true,
  rateLimitPerSecond: 5,
  streamThrottleMs: 1000,
};

// info Telegram 能力声明
export const TELEGRAM_CAPABILITY: ChannelCapability = {
  supportsImage: true,
  supportsImageOutput: true,
  supportsStreaming: true,
  maxMessageLength: 4096,
  supportsMarkdown: true,
  supportsToolApproval: false,
  supportsFile: true,
  rateLimitPerSecond: 30,
  streamThrottleMs: 800,
};

// info 飞书能力声明
export const FEISHU_CAPABILITY: ChannelCapability = {
  supportsImage: true,
  supportsImageOutput: true,
  supportsStreaming: false,
  maxMessageLength: 30000,
  supportsMarkdown: false,
  supportsToolApproval: false,
  supportsFile: true,
  rateLimitPerSecond: 5,
  streamThrottleMs: 2000,
};

// info 微信能力声明
export const WECHAT_CAPABILITY: ChannelCapability = {
  // info 媒体为 CDN 密文，需按 encrypt_query_param 下载并 AES 解密后才能读取，
  // info 当前未实现解密链路，故不声称支持图片入站，避免向模型投递不可用 URL
  supportsImage: false,
  supportsImageOutput: false,
  supportsStreaming: false,
  maxMessageLength: 2048,
  supportsMarkdown: false,
  supportsToolApproval: false,
  // info 同样受密文限制，文件仅以文件名线索形式透出
  supportsFile: false,
  rateLimitPerSecond: 1,
  streamThrottleMs: 3000,
};

// info QQ 能力声明
// info update() 未实现消息编辑（被动回复窗口内也不支持改写已发消息），故不支持流式
export const QQ_CAPABILITY: ChannelCapability = {
  supportsImage: true,
  supportsImageOutput: true,
  supportsStreaming: false,
  maxMessageLength: 4000,
  supportsMarkdown: true,
  supportsToolApproval: false,
  supportsFile: true,
  rateLimitPerSecond: 20,
  streamThrottleMs: 1000,
};

// info Slack 能力声明
export const SLACK_CAPABILITY: ChannelCapability = {
  supportsImage: true,
  supportsImageOutput: true,
  supportsStreaming: true,
  maxMessageLength: 4000,
  supportsMarkdown: true,
  supportsToolApproval: false,
  supportsFile: true,
  rateLimitPerSecond: 5,
  streamThrottleMs: 1000,
};

// info OneBot 桥接能力声明（update 不支持编辑，无流式）
export const ONEBOT_CAPABILITY: ChannelCapability = {
  supportsImage: true,
  supportsImageOutput: true,
  supportsStreaming: false,
  maxMessageLength: 1700,
  supportsMarkdown: true,
  supportsToolApproval: false,
  supportsFile: true,
  rateLimitPerSecond: 20,
  streamThrottleMs: 1000,
};

// info 渠道名称映射
export const CHANNEL_NAMES: Record<string, string> = {
  discord: 'Discord',
  telegram: 'Telegram',
  feishu: '飞书',
  wechat: '微信',
  qq: 'QQ',
  slack: 'Slack',
  onebot: 'QQ (OneBot)',
};

// info 渠道元数据
export const CHANNEL_META: Record<
  string,
  { name: string; description: string; icon: string }
> = {
  discord: {
    name: 'Discord',
    description: '通过 Discord Bot 接入 AI 对话',
    icon: '💬',
  },
  telegram: {
    name: 'Telegram',
    description: '通过 Telegram Bot 接入 AI 对话',
    icon: '✈️',
  },
  feishu: {
    name: '飞书',
    description: '通过飞书机器人接入 AI 对话',
    icon: '🐦',
  },
  wechat: {
    name: '微信',
    description: '通过微信机器人扫码接入 AI 对话',
    icon: '💚',
  },
  qq: { name: 'QQ', description: '通过 QQ 机器人接入 AI 对话', icon: '💬' },
  slack: {
    name: 'Slack',
    description: '通过 Slack Bot 接入 AI 对话',
    icon: '💬',
  },
  onebot: {
    name: 'QQ (OneBot)',
    description: '通过 OneBot 协议端反向 WS 接入 QQ 对话',
    icon: '🔗',
  },
};

// info 渠道列表
export const CHANNEL_TYPES = [
  'discord',
  'telegram',
  'feishu',
  'wechat',
  'qq',
  'slack',
  'onebot',
] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

// info 渠道日志级别
export type ChannelLogLevel = 'debug' | 'info' | 'warn' | 'error';

// info 渠道状态变更事件
export type ChannelStatusEvent = {
  channelId: string;
  connected: boolean;
  error?: string;
};

// info 渠道消息事件
export type ChannelMessageEvent = {
  chatId: string;
  userId: string;
  userName: string;
  text: string;
};

// info 渠道命令事件
export type ChannelCommandEvent = {
  chatId: string;
  userId: string;
  userName: string;
  command: 'new' | 'compact' | 'help' | 'whoami';
  args?: string;
};

// info 发送消息选项
export type SendMessageOptions = {
  parseMode?: 'MarkdownV2' | 'HTML';
  replyToMessageId?: number;
};

// info Zod 渠道配置校验

/**
 * 凭据字段 schema：非空 + Latin-1 可表示
 *
 * 这些字段最终会作为 HTTP 请求头发送，而底层 HTTP 栈要求头值为单字节 ByteString。
 * 含中文等非 Latin-1 字符的值会在 `Headers.set` 抛 ByteString TypeError，
 * 且该抛出位于同步构造路径、冒泡后成为未捕获异常，因此必须在写库前就拒绝。
 */
function credential(label: string) {
  return z
    .string()
    .min(1, `${label} 不能为空`)
    .refine(isLatin1HeaderValue, {
      message: `${label} 只能包含 ASCII 或 Latin-1 字符（中文等字符会导致请求失败）`,
    });
}

// info Discord 渠道配置 schema
const DiscordChannelConfigSchema = z.object({
  channelType: z.literal('discord'),
  accountId: z.string().min(1, '账号 ID 不能为空'),
  name: z.string().optional(),
  bot_token: credential('Bot Token'),
  allowed_channel_ids: z.array(z.string()).default([]),
  agentId: z.string().optional(),
  enabled: z.boolean().default(true),
  custom: z.record(z.string(), z.string()).optional(),
});

// info Telegram 渠道配置 schema
const TelegramChannelConfigSchema = z.object({
  channelType: z.literal('telegram'),
  accountId: z.string().min(1, '账号 ID 不能为空'),
  name: z.string().optional(),
  bot_token: credential('Bot Token'),
  allowed_chat_ids: z.array(z.string()).default([]),
  agentId: z.string().optional(),
  enabled: z.boolean().default(true),
  custom: z.record(z.string(), z.string()).optional(),
});

// info 飞书渠道配置 schema
const FeishuChannelConfigSchema = z.object({
  channelType: z.literal('feishu'),
  accountId: z.string().min(1, '账号 ID 不能为空'),
  name: z.string().optional(),
  app_id: credential('App ID'),
  app_secret: credential('App Secret'),
  encrypt_key: z.string().optional(),
  verification_token: z.string().optional(),
  domain: z.enum(['feishu', 'lark']).default('feishu'),
  allowed_chat_ids: z.array(z.string()).default([]),
  agentId: z.string().optional(),
  enabled: z.boolean().default(true),
  custom: z.record(z.string(), z.string()).optional(),
});

// info 微信渠道配置 schema（扫码登录型：bot_token 由扫码换取）
const WechatChannelConfigSchema = z.object({
  channelType: z.literal('wechat'),
  accountId: z.string().min(1, '账号 ID 不能为空'),
  name: z.string().optional(),
  bot_token: credential('Bot Token'),
  base_url: credential('服务地址'),
  ilink_user_id: z.string().optional(),
  allowed_chat_ids: z.array(z.string()).default([]),
  agentId: z.string().optional(),
  enabled: z.boolean().default(true),
  custom: z.record(z.string(), z.string()).optional(),
});

// info QQ 渠道配置 schema
const QqChannelConfigSchema = z.object({
  channelType: z.literal('qq'),
  accountId: z.string().min(1, '账号 ID 不能为空'),
  name: z.string().optional(),
  app_id: credential('App ID'),
  client_secret: credential('Client Secret'),
  allowed_chat_ids: z.array(z.string()).default([]),
  agentId: z.string().optional(),
  enabled: z.boolean().default(true),
  custom: z.record(z.string(), z.string()).optional(),
});

// info Slack 渠道配置 schema
const SlackChannelConfigSchema = z.object({
  channelType: z.literal('slack'),
  accountId: z.string().min(1, '账号 ID 不能为空'),
  name: z.string().optional(),
  bot_token: credential('Bot Token'),
  app_token: credential('App Token'),
  allowed_channel_ids: z.array(z.string()).default([]),
  agentId: z.string().optional(),
  enabled: z.boolean().default(true),
  custom: z.record(z.string(), z.string()).optional(),
});

// info OneBot 渠道配置 schema（无必填凭据，桥接参数存 custom.onebot_config）
const OnebotChannelConfigSchema = z.object({
  channelType: z.literal('onebot'),
  accountId: z.string().min(1, '账号 ID 不能为空'),
  name: z.string().optional(),
  agentId: z.string().optional(),
  enabled: z.boolean().default(true),
  custom: z.record(z.string(), z.string()).optional(),
});

// info 渠道配置 discriminated union 校验
export const ChannelConfigSchema = z.discriminatedUnion('channelType', [
  DiscordChannelConfigSchema,
  TelegramChannelConfigSchema,
  FeishuChannelConfigSchema,
  WechatChannelConfigSchema,
  QqChannelConfigSchema,
  SlackChannelConfigSchema,
  OnebotChannelConfigSchema,
]);

// info 校验渠道配置
export type ChannelConfigValidated = z.infer<typeof ChannelConfigSchema>;

// info 校验渠道配置并返回结果
export function validateChannelConfig(
  config: unknown,
):
  | { success: true; data: ChannelConfigValidated }
  | { success: false; error: string } {
  const result = ChannelConfigSchema.safeParse(config);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return {
    success: false,
    error: result.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; '),
  };
}

// info 流式 chunk 类型
export interface StreamChunk {
  // info chunk 类型
  type: 'text-delta' | 'tool-call' | 'tool-result' | 'finish' | 'error';
  // info 文本增量
  textDelta?: string;
  // info 工具调用数据
  toolCall?: {
    toolCallId: string;
    toolName: string;
    args: Record<string, unknown>;
  };
  // info 工具结果数据
  toolResult?: {
    toolCallId: string;
    result: unknown;
  };
  // info 完成原因
  finishReason?: string;
  // info 用量统计
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
  // info 错误信息
  error?: string;
}
