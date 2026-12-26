/**
 * preStepDurableCore — agent/pre-step 注入消息的持久化与回放内核
 *
 * 官方 DSH 语义：带 source 的 pre-step 新增消息（如工作区指令基线）是持久会话内容，
 * 只应注入一次，之后从历史回放并由插件按可见历史去重。宿主原本只把它们合并进当前轮
 * 请求尾部，下一轮重新构建历史时丢失，导致插件每轮重插、破坏前缀缓存。
 *
 * 本内核负责：
 * 1. 从 pre-step 新增消息构造官方 `user/message` 事件与宿主锚点事件（纯函数）；
 * 2. 从持久事件日志还原带锚点的注入消息（纯函数）；
 * 3. 回放索引与按锚点选择（在消息/工具结果后插入）、原始 content/source 保留表。
 */
import type { ModelMessage } from 'ai';
import { blocksFromModelMessage } from './messageBlocks';
import { preStepMessageFingerprint, type PreStepPreservedMessage } from './preStepLedgerCore';

/** 宿主记录 pre-step 注入消息锚点的会话事件类型（非 surface 事件，不进入模型表面） */
export const PRE_STEP_ANCHOR_EVENT_TYPE = 'yuna/pre-step-message-anchor';

/** pre-step 注入消息在持久会话中的锚点 */
export interface DurablePreStepAnchor {
  /** 插在该持久消息（用户消息）之后 */
  afterMessageId?: string;
  /** 插在包含该工具结果的模型消息之后 */
  afterToolCallId?: string;
  /** 缺少锚点时（如历史基线）插在首条用户消息之后 */
  afterFirstUser?: boolean;
}

/** 带 source 的 pre-step 用户消息（官方 UserMessage 形状） */
export interface SourcedPreStepMessage {
  /** 消息稳定 id（事件校验要求非空） */
  id: string;
  /** 角色（官方注入消息恒为 user） */
  role: 'user';
  /** 原始内容（官方为 content blocks 数组，允许字符串投影） */
  content: unknown;
  /** 官方 source 元数据（如 agent-instructions） */
  source: Record<string, unknown>;
}

/** 可从事件日志还原的持久 pre-step 消息 */
export interface DurablePreStepMessage {
  /** 原始消息 id */
  messageId: string;
  /** 带锚点的原始消息（content/source 原样保留） */
  raw: SourcedPreStepMessage;
  /** 回放锚点 */
  anchor: DurablePreStepAnchor;
  /** 送入宿主模型历史的纯文本投影（不含 source） */
  text: string;
  /** 按 content/source 去重键 */
  dedupeKey: string;
}

/** 回放索引：按锚点分桶，按事件顺序保存 */
export interface DurablePreStepReplayIndex {
  /** 按持久消息 id 索引 */
  byMessageId: Map<string, DurablePreStepMessage[]>;
  /** 按工具调用 id 索引 */
  byToolCallId: Map<string, DurablePreStepMessage[]>;
  /** 无锚点/历史基线的首用户后回退桶 */
  afterFirstUser: DurablePreStepMessage[];
}

/** 待提交的会话事件草稿（由宿主 emitCordisSessionEvent 提交） */
export interface DurablePreStepEventDraft {
  /** 事件类型 */
  type: string;
  /** 事件载荷 */
  data: unknown;
  /** surface 操作（仅 user/message 带 append） */
  surfaceOp?: 'append';
}

/** 判断是否为带 source 的 pre-step 注入消息 */
export function isSourcedPreStepMessage(value: unknown): value is SourcedPreStepMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (record.role !== 'user' || typeof record.id !== 'string' || record.id.length === 0) {
    return false;
  }
  if (record.content === undefined) {
    return false;
  }
  if (!record.source || typeof record.source !== 'object') {
    return false;
  }
  const kind = (record.source as Record<string, unknown>).kind;
  // info 普通用户消息的投影 source.kind='user' 不是插件注入内容
  return typeof kind === 'string' && kind.length > 0 && kind !== 'user';
}

/** 把带 source 消息的内容投影为模型文本（与历史构建同口径） */
function projectSourcedText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  try {
    return blocksFromModelMessage({ role: 'user', content } as ModelMessage).content;
  } catch {
    return '';
  }
}

/** 生成 content/source 去重键 */
function durableMessageDedupeKey(message: SourcedPreStepMessage): string {
  try {
    return JSON.stringify({ content: message.content, source: message.source });
  } catch {
    return '';
  }
}

/** 从工具消息内容中提取工具结果 id（最后一项优先） */
function lastToolResultId(message: unknown): string | undefined {
  if (!message || typeof message !== 'object') {
    return undefined;
  }
  const record = message as Record<string, unknown>;
  if (record.role !== 'tool') {
    return undefined;
  }
  let found: string | undefined;
  const content = record.content;
  const blocks = Array.isArray(content) ? content : [];
  for (const block of blocks) {
    if (!block || typeof block !== 'object') {
      continue;
    }
    const item = block as Record<string, unknown>;
    if (item.type === 'tool-result' && typeof item.toolCallId === 'string' && item.toolCallId.length > 0) {
      found = item.toolCallId;
    }
  }
  return found;
}

/**
 * 解析 pre-step 新增消息写入的持久锚点
 *
 * @param params.lastInputMessage 插件处理前的 pre-step 历史最后一条消息
 * @param params.lastUserMessageId 本轮当前用户消息的持久 id（未知时省略）
 * @returns 锚点；无法确定时仅返回空锚点（历史基线仍按首用户回退）
 */
export function resolveDurablePreStepAnchor(params: {
  lastInputMessage: unknown;
  lastUserMessageId?: string;
}): DurablePreStepAnchor {
  const toolCallId = lastToolResultId(params.lastInputMessage);
  if (toolCallId) {
    return { afterToolCallId: toolCallId };
  }
  if (params.lastUserMessageId) {
    return { afterMessageId: params.lastUserMessageId };
  }
  return {};
}

/**
 * 为 pre-step 新增消息构造待持久化事件（官方 user/message + 宿主锚点事件）
 *
 * @param addedMessages pre-step 返回的新增消息
 * @param anchor 锚点
 * @returns 事件草稿列表（仅 source 注入消息生成事件）
 */
export function buildDurablePreStepEvents(
  addedMessages: readonly unknown[],
  anchor: DurablePreStepAnchor,
): DurablePreStepEventDraft[] {
  const drafts: DurablePreStepEventDraft[] = [];
  const seenIds = new Set<string>();
  for (const candidate of addedMessages) {
    if (!isSourcedPreStepMessage(candidate)) {
      continue;
    }
    if (seenIds.has(candidate.id)) {
      continue;
    }
    seenIds.add(candidate.id);
    const anchorData: Record<string, unknown> = { messageId: candidate.id };
    if (anchor.afterMessageId) {
      anchorData.afterMessageId = anchor.afterMessageId;
    }
    if (anchor.afterToolCallId) {
      anchorData.afterToolCallId = anchor.afterToolCallId;
    }
    drafts.push({
      type: 'user/message',
      data: {
        id: candidate.id,
        role: 'user',
        content: candidate.content,
        source: candidate.source,
      },
      surfaceOp: 'append',
    });
    drafts.push({
      type: PRE_STEP_ANCHOR_EVENT_TYPE,
      data: anchorData,
    });
  }
  return drafts;
}

/** 从事件载荷解析锚点事件 */
function parseAnchorEvent(data: unknown): { messageId: string; anchor: DurablePreStepAnchor } | null {
  if (!data || typeof data !== 'object') {
    return null;
  }
  const record = data as Record<string, unknown>;
  if (typeof record.messageId !== 'string' || record.messageId.length === 0) {
    return null;
  }
  const anchor: DurablePreStepAnchor = {};
  if (typeof record.afterMessageId === 'string' && record.afterMessageId.length > 0) {
    anchor.afterMessageId = record.afterMessageId;
  }
  if (typeof record.afterToolCallId === 'string' && record.afterToolCallId.length > 0) {
    anchor.afterToolCallId = record.afterToolCallId;
  }
  return { messageId: record.messageId, anchor };
}

/**
 * 从 DSH 持久会话事件日志还原可回放的 pre-step 注入消息
 *
 * 只采用带 source 的 user/message 事件；必须有对应锚点事件，或属于历史基线的
 * 兼容回退（首用户后）。无锚点的普通插件消息不还原，避免误插位置。
 *
 * @param events 持久会话事件（按 seq 顺序）
 * @returns 带锚点的注入消息列表
 */
export function extractDurablePreStepMessages(
  events: readonly { type: string; data?: unknown }[],
): DurablePreStepMessage[] {
  const anchors = new Map<string, DurablePreStepAnchor>();
  for (const event of events) {
    if (event.type !== PRE_STEP_ANCHOR_EVENT_TYPE) {
      continue;
    }
    const parsed = parseAnchorEvent(event.data);
    if (parsed) {
      anchors.set(parsed.messageId, parsed.anchor);
    }
  }
  const result: DurablePreStepMessage[] = [];
  const seenMessageIds = new Set<string>();
  for (const event of events) {
    if (event.type !== 'user/message') {
      continue;
    }
    const data = event.data;
    if (!data || typeof data !== 'object') {
      continue;
    }
    const record = data as Record<string, unknown>;
    if (
      typeof record.id !== 'string'
      || record.role !== 'user'
      || record.content === undefined
      || !record.source
      || typeof record.source !== 'object'
    ) {
      continue;
    }
    const source = record.source as Record<string, unknown>;
    if (typeof source.kind !== 'string' || source.kind.length === 0 || source.kind === 'user') {
      continue;
    }
    if (seenMessageIds.has(record.id)) {
      continue;
    }
    const raw: SourcedPreStepMessage = {
      id: record.id,
      role: 'user',
      content: record.content,
      source,
    };
    const anchorRecord = anchors.get(record.id);
    let anchor: DurablePreStepAnchor;
    if (anchorRecord) {
      anchor = anchorRecord;
      // info 只有锚点事件但无字段：基线回退首用户，其余不还原
      if (!anchor.afterMessageId && !anchor.afterToolCallId && source.baseline !== true) {
        continue;
      }
    } else if (source.baseline === true) {
      anchor = { afterFirstUser: true };
    } else {
      continue;
    }
    seenMessageIds.add(record.id);
    const text = projectSourcedText(record.content);
    if (!text) {
      continue;
    }
    result.push({
      messageId: record.id,
      raw,
      anchor,
      text,
      dedupeKey: durableMessageDedupeKey(raw),
    });
  }
  return result;
}

/** 构建回放索引（保持事件顺序） */
export function indexDurablePreStepMessages(
  entries: readonly DurablePreStepMessage[],
): DurablePreStepReplayIndex {
  const index: DurablePreStepReplayIndex = {
    byMessageId: new Map(),
    byToolCallId: new Map(),
    afterFirstUser: [],
  };
  for (const entry of entries) {
    if (entry.anchor.afterMessageId) {
      const bucket = index.byMessageId.get(entry.anchor.afterMessageId) ?? [];
      bucket.push(entry);
      index.byMessageId.set(entry.anchor.afterMessageId, bucket);
    }
    if (entry.anchor.afterToolCallId) {
      const bucket = index.byToolCallId.get(entry.anchor.afterToolCallId) ?? [];
      bucket.push(entry);
      index.byToolCallId.set(entry.anchor.afterToolCallId, bucket);
    }
    if (
      entry.anchor.afterFirstUser === true
      || (!entry.anchor.afterMessageId && !entry.anchor.afterToolCallId)
    ) {
      index.afterFirstUser.push(entry);
    }
  }
  return index;
}

/**
 * 按锚点在当前历史中挑选尚未注入的条目（同 content/source 仅注入一次）
 *
 * @param entries 该锚点桶内条目（事件顺序）
 * @param seen 本轮历史已注入的内容键集合
 * @returns 应注入的条目
 */
export function takeDurablePreStepEntries(
  entries: readonly DurablePreStepMessage[] | undefined,
  seen: Set<string>,
): DurablePreStepMessage[] {
  if (!entries || entries.length === 0) {
    return [];
  }
  const selected: DurablePreStepMessage[] = [];
  for (const entry of entries) {
    if (seen.has(entry.dedupeKey)) {
      continue;
    }
    seen.add(entry.dedupeKey);
    selected.push(entry);
  }
  return selected;
}

/** 转换为宿主模型消息（纯文本 user 消息，无 source 字段，不污染 wire） */
export function toDurablePreStepModelMessage(entry: DurablePreStepMessage): ModelMessage {
  return { role: 'user', content: entry.text };
}

/**
 * 在助手回放模型消息的工具结果后插入工具锚点注入消息
 *
 * @param builtMessages 助手消息构建出的模型消息序列
 * @param index 回放索引
 * @param seen 本轮历史已注入的内容键集合
 * @returns 插入后的消息序列（无插入时返回原数组）
 */
export function insertDurableAfterToolResults(
  builtMessages: ModelMessage[],
  index: DurablePreStepReplayIndex,
  seen: Set<string>,
): ModelMessage[] {
  if (index.byToolCallId.size === 0) {
    return builtMessages;
  }
  const inserted: ModelMessage[] = [];
  let changed = false;
  for (const message of builtMessages) {
    inserted.push(message);
    if (message.role !== 'tool' || !Array.isArray(message.content)) {
      continue;
    }
    const seenToolIds = new Set<string>();
    for (const block of message.content as unknown[]) {
      if (!block || typeof block !== 'object') {
        continue;
      }
      const record = block as Record<string, unknown>;
      if (record.type !== 'tool-result' || typeof record.toolCallId !== 'string') {
        continue;
      }
      if (seenToolIds.has(record.toolCallId)) {
        continue;
      }
      seenToolIds.add(record.toolCallId);
      const picked = takeDurablePreStepEntries(index.byToolCallId.get(record.toolCallId), seen);
      if (picked.length === 0) {
        continue;
      }
      changed = true;
      for (const entry of picked) {
        inserted.push(toDurablePreStepModelMessage(entry));
      }
    }
  }
  return changed ? inserted : builtMessages;
}

/** 构建下一轮 pre-step 还原 source 所需的指纹映射（不修改原始消息） */
export function buildDurablePreStepPreservedMap(
  entries: readonly DurablePreStepMessage[],
): Map<string, PreStepPreservedMessage> {
  const preserved = new Map<string, PreStepPreservedMessage>();
  for (const entry of entries) {
    const fingerprint = preStepMessageFingerprint({
      role: 'user',
      content: entry.raw.content,
    });
    if (fingerprint) {
      preserved.set(fingerprint, {
        source: entry.raw.source,
        content: entry.raw.content,
      });
    }
  }
  return preserved;
}
