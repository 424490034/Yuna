/**
 * 消息路由绑定共享类型定义
 * 集中管理所有绑定相关的类型、常量和工具函数
 */

/* 绑定匹配条件 */
export interface BindingMatch {
  channel: string;
  accountId?: string;
  peer?: {
    kind: 'direct' | 'group' | 'channel';
    id: string;
  };
  guildId?: string;
  teamId?: string;
  roles?: string[];
  userId?: string;
}

/* 绑定规则 */
export interface BindingRule {
  id: string;
  agentId: string;
  channel: string;
  accountId?: string;
  match?: BindingMatch;
  comment?: string;
  priority?: number;
  enabled: boolean;
  createdAt: number;
  updatedAt?: number;
}

/* 原始绑定数据结构（从配置文件读取） */
export interface RawBindingData {
  agentId: string;
  match: BindingMatch;
  comment?: string;
  priority?: number;
  enabled?: boolean;
}

/* 渠道名称映射 */
export const CHANNEL_NAMES: Record<string, string> = {
  telegram: 'Telegram',
  discord: 'Discord',
  whatsapp: 'WhatsApp',
  wechat: '微信',
  dingtalk: '钉钉',
  feishu: '飞书',
  wecom: '企业微信',
  qqbot: 'QQ机器人',
  slack: 'Slack',
  signal: 'Signal',
  imessage: 'iMessage',
  matrix: 'Matrix',
} as const;

/* 渠道状态 */
export type ChannelStatus = 'connected' | 'connecting' | 'disconnected' | 'error';

/* 渠道信息 */
export interface ChannelInfo {
  channelType: string;
  channelName: string;
  accountId: string;
  accountName: string;
  status: ChannelStatus;
  agentId?: string;
}

/* 判断是否为有效的渠道绑定 */
export function isChannelBinding(binding: unknown): binding is RawBindingData {
  if (!binding || typeof binding !== 'object') {
    return false;
  }

  const candidate = binding as Partial<RawBindingData>;

  // 检查 agentId
  if (typeof candidate.agentId !== 'string' || !candidate.agentId.trim()) {
    return false;
  }

  // 检查 match
  if (!candidate.match || typeof candidate.match !== 'object') {
    return false;
  }

  // 检查 match.channel
  if (typeof candidate.match.channel !== 'string' || !candidate.match.channel.trim()) {
    return false;
  }

  return true;
}

/* 解析绑定 ID */
export function parseBindingId(id: string | undefined): number | null {
  if (!id || typeof id !== 'string') {
    return null;
  }

  const indexStr = id.replace('binding-', '');
  const index = parseInt(indexStr, 10);

  return isNaN(index) || index < 0 ? null : index;
}

/* 生成绑定 ID */
export function generateBindingId(index: number): string {
  return `binding-${index}`;
}

/* 错误处理工具 */
export interface BindingError {
  code: string;
  message: string;
  details?: unknown;
}

/* 创建标准化错误 */
export function createBindingError(
  code: string,
  message: string,
  originalError?: unknown,
): BindingError {
  return {
    code,
    message,
    details: originalError instanceof Error
      ? {
          name: originalError.name,
          message: originalError.message,
          stack: originalError.stack,
        }
      : originalError,
  };
}

/* 标准化错误消息 */
export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }

  return '未知错误';
}

/* 验证绑定 ID */
export function validateBindingId(id: string | undefined): { valid: boolean; error?: string } {
  if (!id || typeof id !== 'string') {
    return { valid: false, error: '绑定规则 ID 不能为空' };
  }

  if (!id.startsWith('binding-')) {
    return { valid: false, error: '绑定规则 ID 格式无效' };
  }

  const index = parseBindingId(id);
  if (index === null) {
    return { valid: false, error: '绑定规则 ID 格式无效' };
  }

  return { valid: true };
}

/* 验证必填字段 */
export function validateRequiredFields(
  fields: Record<string, unknown>,
  fieldNames: string[],
): { valid: boolean; error?: string } {
  for (const fieldName of fieldNames) {
    const value = fields[fieldName];
    if (value === undefined || value === null || value === '') {
      return { valid: false, error: `${fieldName} 是必填字段` };
    }
  }

  return { valid: true };
}

/* 扩展的 OpenClaw 配置类型（包含 bindings 字段） */
export interface ExtendedOpenClawConfig {
  channels?: Record<string, { enabled?: boolean; [key: string]: unknown }>;
  plugins?: {
    entries?: Record<string, { enabled?: boolean; [key: string]: unknown }>;
    allow?: string[];
    enabled?: boolean;
    [key: string]: unknown;
  };
  commands?: Record<string, unknown>;
  bindings?: RawBindingData[];
  [key: string]: unknown;
}

/* 类型安全的配置读取辅助函数 */
export function getBindingsFromConfig(config: unknown): RawBindingData[] {
  if (!config || typeof config !== 'object') {
    return [];
  }

  const cfg = config as ExtendedOpenClawConfig;
  if (!Array.isArray(cfg.bindings)) {
    return [];
  }

  return cfg.bindings;
}

/* 类型安全的配置写入辅助函数 */
export function setBindingsToConfig(
  config: unknown,
  bindings: RawBindingData[],
): ExtendedOpenClawConfig {
  const cfg = (config || {}) as ExtendedOpenClawConfig;
  cfg.bindings = bindings;
  return cfg;
}
