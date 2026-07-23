/**
 * 渠道类型元数据
 * 定义 6 种渠道的图标、名称、描述、配置字段等信息
 */
import type { ChannelAccountInfo } from '../../apis/channel';

/* 渠道类型 */
export const CHANNEL_TYPES = [
  'telegram',
  'feishu',
  'qq',
  'wechat',
  'discord',
  'slack',
] as const;

export type ChannelType = (typeof CHANNEL_TYPES)[number];

/* 渠道元数据 */
export interface ChannelTypeMeta {
  /** 渠道类型标识 */
  type: string;
  /** 显示名称 */
  name: string;
  /** 图标 emoji */
  icon: string;
  /** 描述 */
  description: string;
  /** 配置表单字段 */
  fields: ChannelFormField[];
}

/* 表单字段定义 */
export interface ChannelFormField {
  /** 字段名 */
  name: string;
  /** 显示标签 */
  label: string;
  /** 字段类型 */
  type: 'text' | 'password' | 'select' | 'textarea';
  /** 是否必填 */
  required?: boolean;
  /** 占位符 */
  placeholder?: string;
  /** 选项（select 类型） */
  options?: { value: string; label: string }[];
}

/* 6 种渠道元数据 */
export const AVAILABLE_CHANNELS: ChannelTypeMeta[] = [
  {
    type: 'telegram',
    name: 'Telegram',
    icon: '✈️',
    description: '通过 Telegram Bot 接入 AI 对话',
    fields: [
      { name: 'bot_token', label: 'Bot Token', type: 'password', required: true, placeholder: '请输入 Telegram Bot Token' },
      { name: 'allowed_chat_ids', label: '允许的聊天 ID', type: 'textarea', placeholder: '每行一个，留空则允许所有' },
    ],
  },
  {
    type: 'feishu',
    name: '飞书',
    icon: '🐦',
    description: '通过飞书机器人接入 AI 对话',
    fields: [
      { name: 'app_id', label: 'App ID', type: 'text', required: true, placeholder: '请输入飞书 App ID' },
      { name: 'app_secret', label: 'App Secret', type: 'password', required: true, placeholder: '请输入飞书 App Secret' },
      { name: 'verification_token', label: '验证 Token', type: 'password', placeholder: '飞书事件订阅验证 Token' },
      { name: 'encrypt_key', label: 'Encrypt Key', type: 'password', placeholder: '飞书事件订阅加密密钥' },
      { name: 'domain', label: '域名', type: 'select', options: [{ value: 'feishu', label: '飞书' }, { value: 'lark', label: 'Lark' }] },
      { name: 'allowed_chat_ids', label: '允许的聊天 ID', type: 'textarea', placeholder: '每行一个，留空则允许所有' },
    ],
  },
  {
    type: 'qq',
    name: 'QQ',
    icon: '💬',
    description: '通过 QQ 机器人接入 AI 对话',
    fields: [
      { name: 'app_id', label: 'App ID', type: 'text', required: true, placeholder: '请输入 QQ Bot App ID' },
      { name: 'client_secret', label: 'Client Secret', type: 'password', required: true, placeholder: '请输入 QQ Bot Client Secret' },
      { name: 'allowed_chat_ids', label: '允许的聊天 ID', type: 'textarea', placeholder: '每行一个，留空则允许所有' },
    ],
  },
  {
    type: 'wechat',
    name: '微信',
    icon: '💚',
    description: '通过微信公众号接入 AI 对话',
    fields: [
      { name: 'token_path', label: 'Token 路径', type: 'text', required: true, placeholder: '请输入微信公众号 Token 路径' },
      { name: 'allowed_chat_ids', label: '允许的聊天 ID', type: 'textarea', placeholder: '每行一个，留空则允许所有' },
    ],
  },
  {
    type: 'discord',
    name: 'Discord',
    icon: '💬',
    description: '通过 Discord Bot 接入 AI 对话',
    fields: [
      { name: 'bot_token', label: 'Bot Token', type: 'password', required: true, placeholder: '请输入 Discord Bot Token' },
      { name: 'allowed_channel_ids', label: '允许的频道 ID', type: 'textarea', placeholder: '每行一个，留空则允许所有' },
    ],
  },
  {
    type: 'slack',
    name: 'Slack',
    icon: '🔷',
    description: '通过 Slack Bot 接入 AI 对话',
    fields: [
      { name: 'bot_token', label: 'Bot Token', type: 'password', required: true, placeholder: '请输入 Slack Bot Token (xoxb-)' },
      { name: 'app_token', label: 'App Token', type: 'password', required: true, placeholder: '请输入 Slack App Token (xapp-)' },
      { name: 'allowed_channel_ids', label: '允许的频道 ID', type: 'textarea', placeholder: '每行一个，留空则允许所有' },
    ],
  },
];

/* 获取渠道元数据 */
export function getChannelMeta(type: string): ChannelTypeMeta | undefined {
  return AVAILABLE_CHANNELS.find((c) => c.type === type);
}

/* 获取渠道名称 */
export function getChannelName(type: string): string {
  return getChannelMeta(type)?.name || type;
}

/* 获取渠道图标 */
export function getChannelIcon(type: string): string {
  return getChannelMeta(type)?.icon || '💬';
}

/* 获取渠道描述 */
export function getChannelDescription(type: string): string {
  return getChannelMeta(type)?.description || '接入 AI 对话';
}

/* 状态标签映射 */
export function getStatusLabel(status: string): string {
  const map: Record<string, string> = {
    connected: '已连接',
    connecting: '连接中',
    degraded: '降级',
    disconnected: '已断开',
    error: '错误',
  };
  return map[status] || status;
}

/* 状态颜色映射 */
export function getStatusColor(status: string): string {
  const map: Record<string, string> = {
    connected: '#21c990',
    connecting: '#2c68ff',
    degraded: '#f9c047',
    error: '#ff4d4f',
  };
  return map[status] || '#BBBDC1';
}

/* 将文本字段解析为数组 */
export function parseIdList(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

/* 将数组转为文本 */
export function formatIdList(list: string[]): string {
  return list.join('\n');
}

/* 检测账号状态 */
export function getAccountStatus(account: ChannelAccountInfo): string {
  return account.status;
}

/* 账号是否可用 */
export function isAccountConnected(account: ChannelAccountInfo): boolean {
  return account.status === 'connected';
}