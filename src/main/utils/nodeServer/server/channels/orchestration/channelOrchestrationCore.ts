/**
 * channelOrchestrationCore — 渠道工作区编排纯核心
 *
 * 负责任务状态迁移、等待结果判定、线程候选匹配、派发文本与结果裁剪；
 * 不依赖 Electron、数据库或渠道适配器，可直接单测。
 */

/** 编排任务状态 */
export type ChannelOrchestrationTaskStatus =
  | 'queued'
  | 'running'
  | 'waiting_input'
  | 'completed'
  | 'failed'
  | 'timed_out'
  | 'canceled'
  | 'interrupted';

/** 终态集合 */
const TERMINAL_STATUSES: ReadonlySet<ChannelOrchestrationTaskStatus> = new Set([
  'completed',
  'failed',
  'timed_out',
  'canceled',
  'interrupted',
]);

/** 是否终态 */
export function isTerminalTaskStatus(
  status: ChannelOrchestrationTaskStatus,
): boolean {
  return TERMINAL_STATUSES.has(status);
}

/** 状态迁移白名单 */
const TRANSITIONS: Record<
  ChannelOrchestrationTaskStatus,
  readonly ChannelOrchestrationTaskStatus[]
> = {
  queued: ['running', 'waiting_input', 'completed', 'failed', 'timed_out', 'canceled', 'interrupted'],
  running: ['waiting_input', 'completed', 'failed', 'timed_out', 'canceled', 'interrupted'],
  waiting_input: ['running', 'completed', 'failed', 'timed_out', 'canceled', 'interrupted'],
  completed: [],
  failed: [],
  timed_out: [],
  canceled: [],
  interrupted: [],
};

/** 判断状态迁移是否合法（同态幂等放行） */
export function canTransitionTaskStatus(
  from: ChannelOrchestrationTaskStatus,
  to: ChannelOrchestrationTaskStatus,
): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

/** 将等待秒数裁剪到 0~300 */
export function normalizeWaitSeconds(value: unknown, fallback = 30): number {
  const num =
    typeof value === 'number' && Number.isFinite(value)
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(300, Math.max(0, Math.floor(num)));
}

/** 线程摘要 */
export interface OrchestrationThreadSummary {
  /** 线程 id */
  threadId: string;
  /** 线程标题 */
  title: string;
  /** 更新时间 */
  updatedAt: number;
  /** 是否运行中 */
  running: boolean;
  /** 最后一条可见消息摘要 */
  lastMessagePreview?: string;
}

/** 线程消息最小形状 */
export interface OrchestrationMessage {
  /** 消息 id */
  id: string;
  /** 角色 */
  role: string;
  /** 文本内容 */
  content: string;
}

/** 线程候选匹配结果 */
export type ThreadMatchResult = {
  /** 匹配类型 */
  kind: 'exact' | 'unique' | 'multiple' | 'none';
  /** 匹配线程 */
  matches: OrchestrationThreadSummary[];
};

/** 按标题与关键词筛选线程候选 */
export function matchThreadCandidates(
  threads: readonly OrchestrationThreadSummary[],
  query: string | undefined,
): ThreadMatchResult {
  const keyword = (query ?? '').trim().toLowerCase();
  const byKeyword = keyword
    ? threads.filter((thread) => thread.title.toLowerCase().includes(keyword))
    : [...threads];
  if (keyword) {
    const exact = byKeyword.filter(
      (thread) => thread.title.trim().toLowerCase() === keyword,
    );
    if (exact.length === 1) {
      return { kind: 'exact', matches: exact };
    }
  }
  if (byKeyword.length === 0) {
    return { kind: 'none', matches: [] };
  }
  if (byKeyword.length === 1) {
    return { kind: 'unique', matches: byKeyword };
  }
  return { kind: 'multiple', matches: byKeyword.slice(0, 20) };
}

/** 构建派发到目标线程的文本 */
export function buildChannelTaskPrompt(params: {
  channelType: string;
  senderName?: string;
  senderId: string;
  text: string;
  maxChars?: number;
}): string {
  const maxChars = Math.max(200, params.maxChars ?? 8000);
  const sender = (params.senderName ?? '').trim() || params.senderId;
  const body = params.text.trim().slice(0, maxChars);
  return [
    `[渠道任务: ${params.channelType} / 私聊 / ${sender}]`,
    '这是渠道调度任务，不是用户本人直接输入；请继续推进并给出最终结果。',
    '',
    body,
  ].join('\n');
}

/** 读取派发后的新增 assistant 正文 */
export function pickNewAssistantReply(
  messages: readonly OrchestrationMessage[],
  baselineCount: number,
): string {
  const start = Math.max(0, Math.min(messages.length, baselineCount));
  for (let index = messages.length - 1; index >= start; index -= 1) {
    const message = messages[index];
    if (message.role !== 'assistant') {
      continue;
    }
    const text = message.content.trim();
    if (text) {
      return text;
    }
  }
  return '';
}

/** 生成单条消息摘要 */
export function buildMessagePreview(
  content: string,
  maxChars = 160,
): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(0, maxChars - 1))}…`;
}

/** 读取最近可见消息并裁剪 */
export function sanitizeRecentMessages(
  messages: readonly OrchestrationMessage[],
  limit: number,
  maxCharsPerMessage = 2000,
): Array<{ id: string; role: 'user' | 'assistant'; content: string }> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const selected = messages
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .slice(-safeLimit);
  return selected.map((message) => ({
    id: message.id,
    role: message.role as 'user' | 'assistant',
    content: message.content.trim().slice(0, maxCharsPerMessage),
  }));
}

/** 根据等待结果决定任务状态 */
export function resolveWaitTaskStatus(params: {
  hasReply: boolean;
  stillActive: boolean;
}): 'completed' | 'accepted' {
  return params.hasReply ? 'completed' : 'accepted';
}

/** 是否是编排允许的会话类型 */
export function isOrchestrationChatKind(
  kind: 'direct' | 'group' | 'channel' | 'unknown' | null | undefined,
): boolean {
  return kind === 'direct';
}
