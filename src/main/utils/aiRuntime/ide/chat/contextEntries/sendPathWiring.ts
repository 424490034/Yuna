/**
 * 发送路径接线（条目化派生 + 旧路径开关）
 *
 * 口径：
 * - 旧路径（legacy）：沿用既有「原地改写消息数组」行为，行为等价不变；
 * - 新路径（entry）：step 消息由条目账本派生（压缩 → 裁剪 → steer 固定顺序）；
 * - 两条路径共用同一份条目账本：旧路径发生的压缩 / 裁剪动作会**追加记录**到账本，
 *   使账本始终可回溯「这一轮压缩了什么、裁剪了什么」。
 *
 * 开关：环境变量 `YUAN_CONTEXT_SEND_PATH`（`entry` / `legacy`）。
 * 缺省为 `legacy`：条目模型为消息级（多模态与工具块的结构信息不在条目内），
 * 切到 `entry` 需实机验证后再启用（见执行报告「待人工决策」）。
 */
import type { ModelMessage } from 'ai';
import { sameMessageBlocks } from './blockComparison';
import { buildContext, deriveContextView } from './buildContext';
import { createBudgetTrimEntry } from './applyBudgetTrim';
import { applyCompaction } from './applyCompaction';
import {
  blocksFromModelMessage,
  blocksFromText,
  comparableMessageContent,
} from './messageBlocks';
import {
  CONTEXT_ENTRY_VERSION,
  isMessageEntry,
  type BudgetTrimReplacement,
  type ContextEntry,
  type MessageContentBlock,
  type MessageContextEntry,
} from './types';

/** 发送路径模式 */
export type SendPathMode = 'entry' | 'legacy';

/** 发送路径开关环境变量 */
export const SEND_PATH_ENV = 'YUAN_CONTEXT_SEND_PATH';

/**
 * 解析发送路径模式
 *
 * @param env 环境变量（缺省取进程环境）
 * @returns 模式（非法值按 `legacy` 处理）
 */
export function resolveSendPathMode(env: NodeJS.ProcessEnv = process.env): SendPathMode {
  const raw = (env[SEND_PATH_ENV] ?? '').trim().toLowerCase();
  // info 缺省条目路径；显式 legacy 可回退（等价测试通过后切换默认）
  return raw === 'legacy' ? 'legacy' : 'entry';
}

/** 消息正文投影（结构化内容按块投影为文本） */
function projectContent(message: ModelMessage): string {
  return blocksFromModelMessage(message).content;
}

/** 角色投影（条目模型支持的角色集合） */
export function projectMessageRole(message: ModelMessage): MessageContextEntry['role'] {
  const role = message.role;
  if (role === 'assistant' || role === 'tool' || role === 'system') {
    return role;
  }
  return 'user';
}

/**
 * 由消息序列初始化条目账本
 *
 * @param messages 消息序列
 * @param now 起始时间戳（可注入，便于测试确定性）
 * @returns 条目账本
 */
export function initEntryLedger(
  messages: readonly ModelMessage[],
  now: number = Date.now(),
): ContextEntry[] {
  const entries: ContextEntry[] = [];
  messages.forEach((message, index) => {
    // info 结构与正文同口径投影：块用于发送回放，正文用于旧消费方与定位
    const projected = blocksFromModelMessage(message);
    entries.push({
      id: `m_${index}_${now.toString(36)}`,
      parentId: index === 0 ? null : `m_${index - 1}_${now.toString(36)}`,
      timestamp: now + index,
      version: CONTEXT_ENTRY_VERSION,
      kind: 'message',
      role: projectMessageRole(message),
      content: projected.content,
      blocks: projected.blocks,
    });
  });
  return entries;
}

/**
 * 取账本中第 index 条消息条目的 id
 *
 * @param entries 条目账本
 * @param index 序号
 * @returns 条目 id；越界或非消息条目返回空串
 */
export function entryIdAt(entries: readonly ContextEntry[], index: number): string {
  const entry = entries[index];
  if (!entry || (entry.kind !== 'message' && entry.kind !== 'custom_message')) {
    return '';
  }
  return entry.id;
}

/**
 * 按「派生视图下标」取真实条目 id
 *
 * 派生视图是消息数组的权威来源（压缩折叠、分支投影、裁剪替换都在这一层生效），
 * 视图项自带 entryId，因此视图下标 → id 的映射恒成立；而账本数组下标混排了
 * compaction/budget_trim 等非消息条目与轮内注入消息，按它取 id 会指向错误条目。
 *
 * @param entries 条目账本
 * @param viewIndex 派生视图下标（与发送消息数组同序）
 * @returns 真实条目 id；越界或视图项无 id 返回空串
 */
export function resolveKeptEntryIdByViewIndex(
  entries: readonly ContextEntry[],
  viewIndex: number,
): string {
  if (!Number.isInteger(viewIndex) || viewIndex < 0) {
    return '';
  }
  const item = deriveContextView(entries).items[viewIndex];
  return item?.entryId ?? '';
}

/**
 * 解析轮内压缩的首个保留条目 id
 *
 * 必须在消息数组 splice 替换摘要段之前调用：按「保留区首条消息」的正文锚点定位账本条目，
 * 优先核对派生视图同下标条目，锚点失配时回退正文查找与视图下标解析。
 *
 * @param input 解析输入（账本 / 压缩前消息序列 / 保留区起始下标）
 * @returns 首个保留条目 id（无法定位时返回空串）
 */
export function resolveCompactionKeptEntryId(input: {
  entries: readonly ContextEntry[];
  messages: readonly ModelMessage[];
  keptIndex: number;
}): string {
  const firstKeptMessage = input.messages[input.keptIndex];
  if (!Number.isInteger(input.keptIndex) || input.keptIndex < 0 || !firstKeptMessage) {
    return '';
  }
  const content = projectContent(firstKeptMessage);
  const viewItem = deriveContextView(input.entries).items[input.keptIndex];
  if (viewItem && viewItem.content === content) {
    return viewItem.entryId;
  }
  return (
    entryIdByContent(input.entries, content) ||
    viewItem?.entryId ||
    ''
  );
}

/**
 * 按正文匹配账本中的消息条目 id
 *
 * 用于「消息数组下标与账本下标不一致」的场景（轮内注入会让两者错位）：
 * 以正文为锚点定位，匹配不到时返回空串。
 *
 * @param entries 条目账本
 * @param content 消息正文
 * @param fromIndex 起始序号（缺省从头）
 * @returns 条目 id；未命中返回空串
 */
export function entryIdByContent(
  entries: readonly ContextEntry[],
  content: string,
  fromIndex = 0,
): string {
  // info 优先按派生视图取真实 entryId：账本下标与消息下标会因轮内注入错位，索引猜测必然失配
  const viewItem = deriveContextView(entries).items.find((item) => item.content === content);
  if (viewItem) {
    return viewItem.entryId;
  }
  // info 视图未命中时按账本正文回退扫描
  for (let index = Math.max(0, fromIndex); index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry.kind === 'message' || entry.kind === 'custom_message') {
      if (entry.content === content) {
        return entry.id;
      }
    }
  }
  return '';
}

/**
 * 取消息正文的字符串投影（与账本初始化口径一致）
 *
 * @param message 消息
 * @returns 正文字符串
 */
export function projectMessageContent(message: ModelMessage): string {
  return projectContent(message);
}

/**
 * 派生 step 消息
 *
 * 旧路径直接返回传入的消息（行为等价不变）；新路径按条目账本派生。
 *
 * @param input 派生输入（模式 / 条目账本 / 旧路径消息）
 * @returns step 消息
 */
export function deriveStepMessages(input: {
  mode: SendPathMode;
  entries: readonly ContextEntry[];
  legacyMessages: readonly ModelMessage[];
}): ModelMessage[] {
  if (input.mode === 'legacy') {
    return input.legacyMessages as ModelMessage[];
  }
  return buildContext(input.entries).messages;
}

/**
 * 合并旧路径轮内追加的尾部消息（续写指令 / salvage 合成结果 / 停止边界旁路）
 *
 * 条目账本只登记模型步进与工具边界，轮内直接改 `turnMessages` 的尾部消息不在账本中；
 * 从旧路径末尾向前收集「账本中不存在」的连续尾部，避免整段历史重复。
 *
 * @param entryMessages 条目派生消息
 * @param legacyMessages 旧路径当前消息
 * @returns 需要追加到条目消息之后的尾部
 */
export function mergeLegacyTail(
  entryMessages: readonly ModelMessage[],
  legacyMessages: readonly ModelMessage[],
): ModelMessage[] {
  // info 语义指纹只比角色 + 文本投影，忽略 providerOptions/cache 等 SDK 私有字段差异
  const known = new Set(
    entryMessages.map((message) => `${message.role}\u0000${comparableMessageContent(message)}`),
  );
  const tail: ModelMessage[] = [];
  for (let index = legacyMessages.length - 1; index >= 0; index -= 1) {
    const message = legacyMessages[index];
    const fingerprint = `${message.role}\u0000${comparableMessageContent(message)}`;
    if (known.has(fingerprint)) {
      break;
    }
    tail.push(message);
  }
  return tail.reverse();
}

/**
 * 装配一次 step 请求消息
 *
 * 旧路径：传入消息直接使用并追加尾注；条目路径：只读账本派生，
 * 并合并轮内直接追加到旧路径的尾部消息，保证续写/salvage 不丢失。
 *
 * @param input 装配输入（模式 / 账本 / 旧路径消息 / 尾注）
 * @returns 请求消息
 */
export function buildStepRequestMessages(input: {
  mode: SendPathMode;
  entries: readonly ContextEntry[];
  legacyMessages: readonly ModelMessage[];
  trailingNotices?: readonly string[];
}): ModelMessage[] {
  const notices = (input.trailingNotices ?? []).filter((text) => text.trim().length > 0);
  if (input.mode === 'legacy') {
    return [
      ...input.legacyMessages,
      ...notices.map((text) => ({ role: 'user' as const, content: text }) as ModelMessage),
    ];
  }
  const messages = buildContext(input.entries).messages;
  const pending = new Set(
    input.entries.flatMap((entry) =>
      entry.kind === 'steer' && entry.consumed !== true ? [entry.content] : [],
    ),
  );
  const missing = notices.filter((text) => !pending.has(text));
  const legacyTail = mergeLegacyTail(messages, input.legacyMessages);
  const known = new Set([...messages, ...legacyTail].map((message) => JSON.stringify(message)));
  return [
    ...messages,
    ...legacyTail,
    ...missing
      .map((text) => ({ role: 'user' as const, content: text }) as ModelMessage)
      .filter((message) => !known.has(JSON.stringify(message))),
  ];
}

/**
 * 把压缩动作追加到条目账本
 *
 * @param entries 当前账本
 * @param input 压缩事实（摘要 / 首个保留条目 id / token 前后值）
 * @returns 更新后的账本
 */
export function recordCompactionIntoLedger(
  entries: readonly ContextEntry[],
  input: {
    summary: string;
    firstKeptEntryId: string;
    tokensBefore: number;
    tokensAfter?: number;
    method?: 'summary' | 'fallback';
    line?: 'native' | 'local-summary';
  },
): ContextEntry[] {
  return applyCompaction({
    entries,
    summary: input.summary,
    firstKeptEntryId: input.firstKeptEntryId,
    tokensBefore: input.tokensBefore,
    ...(input.tokensAfter === undefined ? {} : { tokensAfter: input.tokensAfter }),
    ...(input.method ? { method: input.method } : {}),
    ...(input.line ? { line: input.line } : {}),
  }).entries;
}

/**
 * 把裁剪动作追加到条目账本
 *
 * 释放量按实际发生的事实记账：被裁剪条目的估算值取本次释放量，
 * 其余条目按正文折算，目标上限取「总量 − 释放量」。
 *
 * @param entries 当前账本
 * @param input 裁剪事实（目标 token / 释放量 / 被改动的条目 id）
 * @returns 更新后的账本
 */
export function recordTrimIntoLedger(
  entries: readonly ContextEntry[],
  input: {
    targetTokens: number;
    freedTokens: number;
    trimmedEntryIds: readonly string[];
    placeholder?: string;
    /** 单条工具结果精确替换列表（缺省仅用 placeholder） */
    replacements?: readonly BudgetTrimReplacement[];
  },
): ContextEntry[] {
  const trimEntry = createBudgetTrimEntry(entries, {
    targetTokens: input.targetTokens,
    freedTokens: input.freedTokens,
    trimmedEntryIds: input.trimmedEntryIds,
    ...(input.placeholder ? { placeholder: input.placeholder } : {}),
    ...(input.replacements ? { replacements: input.replacements } : {}),
  });
  return [...entries, trimEntry];
}

/**
 * 按 toolCallId 反查工具结果消息条目 id（裁剪记账精确定位）
 *
 * 优先用结构化 blocks 匹配 tool-result.toolCallId；旧会话无 blocks 时
 * 回退正文包含匹配，保证文本投影历史同样可定位。
 *
 * @param entries 当前账本
 * @param toolCallIds 实际被裁剪工具结果的稳定标识
 * @returns 命中的消息条目 id（去重保序）
 */
export function resolveEntryIdsByToolCallIds(
  entries: readonly ContextEntry[],
  toolCallIds: readonly string[],
): string[] {
  if (toolCallIds.length === 0) {
    return [];
  }
  const wanted = new Set(toolCallIds);
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!isMessageEntry(entry) || entry.kind !== 'message' || seen.has(entry.id)) {
      continue;
    }
    let matched = false;
    if (entry.blocks) {
      for (const block of entry.blocks) {
        if (block.type === 'tool-result' && wanted.has(block.toolCallId)) {
          matched = true;
          break;
        }
      }
    }
    if (!matched && entry.content) {
      for (const toolCallId of wanted) {
        if (entry.content.includes(toolCallId)) {
          matched = true;
          break;
        }
      }
    }
    if (matched) {
      seen.add(entry.id);
      ids.push(entry.id);
    }
  }
  return ids;
}

/**
 * 把 legacy 尾部消息同步进条目账本
 *
 * 口径：
 * - withSteer 含初始消息、SDK 累积响应与逐 step 重注入的 steer / 钩子上下文文本；
 *   已由 steer 条目承载的注入正文不再登记为 message 条目，避免派生视图重复与重叠失配；
 * - 账本既有消息按出现顺序游标匹配（语义块比较），未命中者才补 message 条目；
 * - 同 toolCallId 已入账的调用/结果跳过，防展示剥离导致的文本差异重复登记；
 * - 幂等：同一批 legacy 消息重复同步不产生新条目。
 *
 * @param entries 当前账本
 * @param legacyMessages 待同步的 legacy 消息序列
 * @param now 时间戳（可注入，便于测试确定性）
 * @returns 更新后的账本（无新增时返回原引用）
 */
export function syncLegacyTailIntoLedger(
  entries: readonly ContextEntry[],
  legacyMessages: readonly ModelMessage[],
  now: number = Date.now(),
): ContextEntry[] {
  if (legacyMessages.length === 0) {
    return entries as ContextEntry[];
  }
  /** 账本既有消息条目（按键序不敏感的语义比较） */
  const messageEntries = entries.filter(
    (entry): entry is MessageContextEntry => entry.kind === 'message',
  );
  /** 当前轮 steer 条目已承载的注入正文集合 */
  const steerContents = new Set(
    entries.flatMap((entry) => (entry.kind === 'steer' ? [entry.content] : [])),
  );
  /** 账本已入账的工具调用 id / 工具结果 id */
  const knownCallIds = new Set<string>();
  const knownResultIds = new Set<string>();
  for (const entry of messageEntries) {
    if (entry.kind !== 'message' || !entry.blocks) {
      continue;
    }
    for (const block of entry.blocks) {
      if (block.type === 'tool-call' && block.toolCallId) {
        knownCallIds.add(block.toolCallId);
      } else if (block.type === 'tool-result' && block.toolCallId) {
        knownResultIds.add(block.toolCallId);
      }
    }
  }
  /** 按出现顺序推进的账本消息游标 */
  let cursor = 0;
  /** 待追加的 legacy 消息（账本未覆盖的部分） */
  const pending: ModelMessage[] = [];
  for (const message of legacyMessages) {
    const role = projectMessageRole(message);
    const projected = blocksFromModelMessage(message);
    // info 有序游标优先匹配账本既有消息，已入账消息不重复追加
    let matchedIndex = -1;
    for (let index = cursor; index < messageEntries.length; index += 1) {
      const entry = messageEntries[index];
      if (entry.role === role && sameMessageBlocks(entryBlocksOf(entry), projected.blocks)) {
        matchedIndex = index;
        break;
      }
    }
    if (matchedIndex >= 0) {
      cursor = matchedIndex + 1;
      continue;
    }
    // info 轮内 steer / 钩子上下文注入文本由 steer 条目承载，不再登记为消息条目
    if (role === 'user' && steerContents.has(projected.content)) {
      continue;
    }
    // info 工具调用 / 结果 id 已入账时跳过（展示剥离等文本差异不产生重复工具消息）
    if (isKnownToolMessage(role, projected.blocks, knownCallIds, knownResultIds)) {
      continue;
    }
    pending.push(message);
  }
  if (pending.length === 0) {
    return entries as ContextEntry[];
  }
  const result = [...entries];
  let parentId = result.length > 0 ? result[result.length - 1].id : null;
  pending.forEach((message, index) => {
    // info 结构与正文同口径投影，与 initEntryLedger 口径一致
    const projected = blocksFromModelMessage(message);
    const id = `l_${now.toString(36)}_${result.length}_${index}`;
    result.push({
      id,
      parentId,
      timestamp: now + index,
      version: CONTEXT_ENTRY_VERSION,
      kind: 'message',
      role: projectMessageRole(message),
      content: projected.content,
      blocks: projected.blocks,
    });
    parentId = id;
  });
  return result;
}

/** 取条目用于语义比较的块数组（旧数据缺 blocks 时按正文投影） */
function entryBlocksOf(entry: MessageContextEntry): readonly MessageContentBlock[] {
  return entry.blocks && entry.blocks.length > 0 ? entry.blocks : blocksFromText(entry.content);
}

/** 判断消息中的工具调用 / 结果 id 是否全部已入账 */
function isKnownToolMessage(
  role: MessageContextEntry['role'],
  blocks: readonly MessageContentBlock[],
  knownCallIds: ReadonlySet<string>,
  knownResultIds: ReadonlySet<string>,
): boolean {
  const callIds: string[] = [];
  const resultIds: string[] = [];
  for (const block of blocks) {
    if (block.type === 'tool-call' && block.toolCallId) {
      callIds.push(block.toolCallId);
    } else if (block.type === 'tool-result' && block.toolCallId) {
      resultIds.push(block.toolCallId);
    }
  }
  if (role === 'assistant' && callIds.length > 0) {
    return callIds.every((id) => knownCallIds.has(id));
  }
  if (role === 'tool' && resultIds.length > 0) {
    return resultIds.every((id) => knownResultIds.has(id));
  }
  return false;
}
