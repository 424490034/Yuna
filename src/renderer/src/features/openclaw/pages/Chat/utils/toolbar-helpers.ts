/**
 * ChatToolbar 工具函数
 * Session 显示名称、模型显示名称、分组等辅助函数
 */
import type { ChatSession, ModelCatalogItem } from '../../../stores/chat';

/* 从 session key 提取 agentId */
export function getAgentIdFromKey(key: string): string {
  if (!key.startsWith('agent:')) return 'main';
  const parts = key.split(':');
  return parts[1] || 'main';
}

/* 格式化相对时间 */
export function formatRelativeTime(timestamp: number): string {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return '-';
  const now = Date.now();
  const diff = now - timestamp;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}小时前`;
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)}天前`;
  const d = new Date(timestamp);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString();
}

/* 获取 session 显示名称 */
export function getSessionDisplayName(
  session: ChatSession,
  sessionLabels: Record<string, string>,
): string {
  if (sessionLabels[session.key]) {
    return sessionLabels[session.key];
  }
  if (session.label) {
    return session.label;
  }
  if (session.displayName && !session.displayName.startsWith('agent:')) {
    return session.displayName;
  }
  if (session.derivedTitle) {
    return session.derivedTitle;
  }
  const parts = session.key.split(':');
  const suffix = parts.slice(2).join(':');
  if (suffix === 'main') return '主会话';
  if (suffix.startsWith('session-')) return '新对话';
  if (suffix.startsWith('cron:')) return `定时任务: ${suffix.slice(5)}`;
  if (suffix.includes(':direct:')) {
    const channelParts = suffix.split(':');
    return `${channelParts[0]} 私聊`;
  }
  if (suffix.includes(':group:')) {
    const channelParts = suffix.split(':');
    return `${channelParts[0]} 群聊`;
  }
  return suffix;
}

/* 获取模型显示名称 */
export function getModelDisplayName(modelId: string | undefined, catalog: ModelCatalogItem[]): string {
  if (!modelId) return '默认模型';
  const item = catalog.find((m) => m.id === modelId);
  if (item?.name) return item.name;
  const slashIdx = modelId.lastIndexOf('/');
  if (slashIdx >= 0) return modelId.slice(slashIdx + 1);
  return modelId;
}

/* 按 provider 分组模型目录 */
export function groupModelsByProvider(catalog: ModelCatalogItem[]): ModelProviderGroup[] {
  const map = new Map<string, ModelCatalogItem[]>();
  for (const model of catalog) {
    const provider = model.provider || '其他';
    if (!map.has(provider)) map.set(provider, []);
    map.get(provider)!.push(model);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([provider, models]) => ({ provider, models }));
}

/* 按 agent 分组的 session 组 */
export interface SessionGroup {
  /* Agent ID */
  agentId: string;
  /* Agent 名称 */
  agentName: string;
  /* 会话列表 */
  sessions: ChatSession[];
}

/* 模型提供商分组 */
export interface ModelProviderGroup {
  /* 提供商名称 */
  provider: string;
  /* 模型列表 */
  models: ModelCatalogItem[];
}
