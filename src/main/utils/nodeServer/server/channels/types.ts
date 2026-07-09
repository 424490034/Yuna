import { z } from 'zod';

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
  // info Bot Token
  token: string;
  // info 应用 ID
  appId?: string;
  // info 应用密钥
  appSecret?: string;
  // info webhook 验证 token
  verifyToken?: string;
  // info 加密密钥
  encryptKey?: string;
  // info 绑定的 Agent ID
  agentId?: string;
  // info 是否启用
  enabled: boolean;
  // info 自定义配置
  custom?: Record<string, string>;
}

// info 渠道会话
export interface ChannelSession {
  // info 渠道类型
  channelType: string;
  // info 外部 chatId
  externalChatId: string;
  // info 内部 sessionId
  sessionId: string;
  // info 创建时间
  createdAt: number;
  // info 最后活跃时间
  lastActiveAt: number;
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
// info 参考：Cherry Studio ChannelAdapter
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
  abstract update(internalMessageId: string, content: OutboundContent): Promise<void>;
  // info 健康检查
  abstract healthCheck(): Promise<ChannelHealth>;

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
  async onStreamComplete(_chatId: string, _finalText: string): Promise<boolean> {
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
  supportsImage: true,
  supportsImageOutput: false,
  supportsStreaming: false,
  maxMessageLength: 2048,
  supportsMarkdown: false,
  supportsToolApproval: false,
  supportsFile: false,
  rateLimitPerSecond: 1,
  streamThrottleMs: 3000,
};

// info 渠道名称映射
export const CHANNEL_NAMES: Record<string, string> = {
  discord: 'Discord',
  telegram: 'Telegram',
  feishu: '飞书',
  wechat: '微信',
};

// info 渠道元数据
export const CHANNEL_META: Record<string, { name: string; description: string; icon: string }> = {
  discord: { name: 'Discord', description: '通过 Discord Bot 接入 AI 对话', icon: '💬' },
  telegram: { name: 'Telegram', description: '通过 Telegram Bot 接入 AI 对话', icon: '✈️' },
  feishu: { name: '飞书', description: '通过飞书机器人接入 AI 对话', icon: '🐦' },
  wechat: { name: '微信', description: '通过微信公众号接入 AI 对话', icon: '💚' },
};

// info 渠道列表
export const CHANNEL_TYPES = ['discord', 'telegram', 'feishu', 'wechat'] as const;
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

// info 通用渠道配置 schema
const ChannelConfigBaseSchema = z.object({
  channelType: z.enum(CHANNEL_TYPES),
  accountId: z.string().min(1, '账号 ID 不能为空'),
  token: z.string().min(1, 'Token 不能为空'),
  agentId: z.string().optional(),
  enabled: z.boolean().default(true),
  custom: z.record(z.string(), z.string()).optional(),
});

// info Discord 渠道配置 schema
const DiscordChannelConfigSchema = ChannelConfigBaseSchema.extend({
  channelType: z.literal('discord'),
  appId: z.string().optional(),
  appSecret: z.string().optional(),
  verifyToken: z.string().optional(),
  encryptKey: z.string().optional(),
});

// info Telegram 渠道配置 schema
const TelegramChannelConfigSchema = ChannelConfigBaseSchema.extend({
  channelType: z.literal('telegram'),
  appId: z.string().optional(),
  appSecret: z.string().optional(),
  verifyToken: z.string().optional(),
  encryptKey: z.string().optional(),
});

// info 飞书渠道配置 schema
const FeishuChannelConfigSchema = ChannelConfigBaseSchema.extend({
  channelType: z.literal('feishu'),
  appId: z.string().min(1, '飞书 App ID 不能为空'),
  appSecret: z.string().min(1, '飞书 App Secret 不能为空'),
  verifyToken: z.string().optional(),
  encryptKey: z.string().optional(),
});

// info 微信渠道配置 schema
const WechatChannelConfigSchema = ChannelConfigBaseSchema.extend({
  channelType: z.literal('wechat'),
  appId: z.string().min(1, '微信 App ID 不能为空'),
  appSecret: z.string().min(1, '微信 App Secret 不能为空'),
  verifyToken: z.string().optional(),
  encryptKey: z.string().optional(),
});

// info 渠道配置 discriminated union 校验
export const ChannelConfigSchema = z.discriminatedUnion('channelType', [
  DiscordChannelConfigSchema,
  TelegramChannelConfigSchema,
  FeishuChannelConfigSchema,
  WechatChannelConfigSchema,
]);

// info 校验渠道配置
export type ChannelConfigValidated = z.infer<typeof ChannelConfigSchema>;

// info 校验渠道配置并返回结果
export function validateChannelConfig(config: unknown): { success: true; data: ChannelConfigValidated } | { success: false; error: string } {
  const result = ChannelConfigSchema.safeParse(config);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return { success: false, error: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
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