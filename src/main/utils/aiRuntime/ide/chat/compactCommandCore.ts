/**
 * compactCommandCore — /compact 命令判定与压缩后持久化重写纯核心
 * 零运行时依赖：供 chatRpc（命令拦截 + 轮内持久化）与单测共享。
 */

import {
	isStructuredAssistantMessage,
	parseAgentAssistantPayload,
	parseAgentAssistantPayloadRepaired,
} from './structuredAssistantCore';

/**
 * 判定文本是否为 /compact 命令：
 * 仅允许「/compact」或其后跟随空白，防误匹配 /compaction、/compact-x 等派生词
 */
export function isCompactCommandText(text: string): boolean {
  return /^\/compact$/.test(text.trim());
}

/**
 * 判定文本是否为 /context 命令（含中文别名 /上下文）
 * 仅允许命令本身或其后跟随空白，避免误匹配 /context-x 等派生词
 */
export function isContextCommandText(text: string): boolean {
  return /^\/(context|上下文)$/.test(text.trim());
}

/** 压缩提示元数据（持久化到摘要消息 meta；渲染层据此渲染系统提示卡，不参与用户轮次语义） */
export interface CompactionNoticeMeta {
  /**
   * 压缩来源：summary=LLM 摘要替换 / fallback=丢弃最旧的标记兜底 / budget=预算裁剪落库
   * budget 级别表示压缩区间的工具结果正文在模型上下文侧被裁为占位（原文仍留存在会话文件，展示层可见），非消息条数替换
   */
  level: 'summary' | 'fallback' | 'budget';
  /**
   * 已被后续压缩取代（历史压缩）：摘要正文降级为占位。
   * 多次压缩的线程在展示层只保留最新一次压缩的真实摘要，历史压缩只留占位标记。
   */
  superseded?: boolean;
  /** 被压缩（替换为摘要）的消息条数 */
  compressedCount: number;
  /** 保留原文的最近消息条数 */
  keptCount: number;
  /** 估算释放的 token 数（展示用） */
  freedTokens?: number;
  /** 压缩发生时间戳（毫秒） */
  at: number;
  /** 压缩线路（原生压缩时携带签名，供跨轮回放） */
  line?: 'native' | 'local-summary';
  /** 原生压缩签名块 */
  signature?: string;
  /** 产生签名的模型 id */
  modelId?: string;
  /** 工具集修订号 */
  toolsRevision?: string;
  /**
   * 被压缩区间内 TaskCreate 工具调用 id 集合（子 Agent 卡片锚点）。
   * 压缩会整条丢弃原 assistant 消息，卡片锚点随之丢失；此处随摘要消息保留，
   * 渲染层据此把卡片挂回压缩点之后，而非回落到最新轮。
   */
  anchoredTaskCallIds?: string[];
  /**
   * 死路告警文案（压缩后残余仍贴近阈值时设置）。
   * 非空表示本次压缩未腾出足够空间，自动续跑已被阻断以避免压缩死循环；
   * 渲染层据此在提示卡上给出警示。
   */
  deadEndWarning?: string;
}

/** 压缩摘要消息（持久化重写注入的首条消息；role 恒为 user，id 沿用 assistant 前缀约定） */
export interface CompactionSummaryMessage {
  id: string;
  role: 'user';
  content: string;
  /** 压缩提示元数据（渲染层识别系统提示卡） */
  meta?: { compaction: CompactionNoticeMeta };
}

/**
 * 判定 retainedFrom 是否满足持久化重写前置：
 * 必须大于 0（至少压缩掉一条）且小于历史长度（保留尾部非空）
 */
export function isRetainedFromValid(retainedFrom: number, historyLength: number): boolean {
  return retainedFrom > 0 && retainedFrom < historyLength;
}

/** 可承载压缩锚点的落库消息（压缩摘要消息与普通消息统一按此形状读取锚点） */
type CompactionAnchorCarrier = {
  role: 'user' | 'assistant';
  content: string;
  meta?: { compaction?: { anchoredTaskCallIds?: string[] } };
};

/**
 * 从单条结构化 assistant 消息提取 TaskCreate 工具调用 id（子 Agent 卡片锚点数据源）。
 * 严格解析失败时按修复性解析兜底，覆盖历史脏数据（合法包络 + 尾部裸文本）。
 */
function readTaskCreateToolCallIds(content: string): string[] {
  if (!isStructuredAssistantMessage(content) || !content.includes('TaskCreate')) {
    return [];
  }
  const payload = parseAgentAssistantPayload(content) ?? parseAgentAssistantPayloadRepaired(content);
  if (!payload) {
    return [];
  }
  return payload.parts
    .filter((part) => part.type === 'tool' && part.name === 'TaskCreate' && Boolean(part.toolUseId))
    .map((part) => (part.type === 'tool' ? part.toolUseId : ''));
}

/**
 * 收集即将被压缩区间内的子 Agent 卡片锚点（TaskCreate 工具调用 id）。
 * 压缩整条丢弃原 assistant 消息后，锚点不再出现在落库历史中，渲染层只能把卡片
 * 回落到最新轮；此处提前收集并随摘要消息保留，使卡片位置可复原。
 * 二次压缩时上一轮摘要消息自身携带的锚点一并传递，避免锚点永久丢失。
 */
export function collectCompactedTaskCallIds<T extends CompactionAnchorCarrier>(
  prev: readonly T[],
  retainedFrom: number,
): string[] {
  const dropped = prev.slice(0, Math.max(0, retainedFrom));
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const message of dropped) {
    // 摘要/占位消息只携带上一轮沉淀的锚点，普通消息从结构化内容现读
    const candidates =
      message.role === 'assistant'
        ? readTaskCreateToolCallIds(message.content)
        : (message.meta?.compaction?.anchoredTaskCallIds ?? []);
    for (const id of candidates) {
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

/**
 * 把被压缩区间的卡片锚点并入压缩提示元数据（无锚点时原样返回）。
 * 调用方在构造 noticeMeta 后调用，避免各调用点重复实现锚点收集。
 */
export function withCompactionTaskAnchors<T extends CompactionAnchorCarrier>(
  meta: CompactionNoticeMeta,
  prev: readonly T[],
  retainedFrom: number,
): CompactionNoticeMeta {
  const anchoredTaskCallIds = collectCompactedTaskCallIds(prev, retainedFrom);
  return anchoredTaskCallIds.length > 0 ? { ...meta, anchoredTaskCallIds } : meta;
}

/** 构建压缩摘要首条消息（id 复用落库消息 id 体系；meta 供渲染层识别系统提示卡） */
export function buildCompactionSummaryMessage(
  summaryText: string,
  createId: (role: 'user' | 'assistant') => string,
  meta?: CompactionNoticeMeta,
): CompactionSummaryMessage {
  return {
    id: createId('assistant'),
    role: 'user',
    content: summaryText,
    ...(meta ? { meta: { compaction: meta } } : {}),
  };
}

/**
 * 压缩后持久化重写（纯函数）：返回 [摘要消息, ...保留尾部]；
 * retainedFrom 非法（≤0 或 ≥ 历史长度）时返回 null，调用方按无操作处理
 */
export function rewriteCompactedHistory<T extends { id: string; role: 'user' | 'assistant'; content: string }>(
  prev: readonly T[],
  retainedFrom: number,
  summaryText: string,
  createId: (role: 'user' | 'assistant') => string,
  meta?: CompactionNoticeMeta,
): Array<T | CompactionSummaryMessage> | null {
  if (!isRetainedFromValid(retainedFrom, prev.length)) {
    return null;
  }
  // info 保留区 usage 锚随重写剥离：锚描述的是重写前的旧请求前缀计量，
  // 重写后已失效——若保留，下一轮锚定估算 = 旧锚（大）+ 重写后历史（小）仍虚高超限，
  // 再次触发压缩形成循环（与发送路径 stripStaleUsageAnchors 同语义）
  return [
    buildCompactionSummaryMessage(summaryText, createId, meta),
    ...stripKeptTailUsageAnchors(prev.slice(retainedFrom)),
  ];
}

/** 可剥离 usage 锚的落库消息最小形状（锚字段与落库域键名一致） */
type UsageAnchorCarrier = {
  role: 'user' | 'assistant';
  content: string;
  usage?: { inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
};

/**
 * 剥离保留区消息上的 usage 锚（纯函数）：
 * 锚是压缩前整次请求的 provider 计量（含已被压缩掉的前缀），重写后继续沿用会让
 * 锚定估算虚高、每轮重复触发压缩；压缩摘要消息自身不带锚，天然不受影响。
 * 无锚历史原样返回（不产生新数组，满足幂等语义）。
 */
export function stripKeptTailUsageAnchors<T extends UsageAnchorCarrier>(keptTail: readonly T[]): T[] {
  if (!keptTail.some((m) => m.usage)) {
    return keptTail as T[];
  }
  return keptTail.map((m) => (m.usage ? { ...m, usage: undefined } : m));
}

/**
 * 压缩幂等门禁（纯函数）：压缩区间 [0, retainedFrom) 内必须存在至少一条真实消息。
 * 区间只剩历史压缩卡时（重试链路反复压缩的形态），再压只会产出空收益的重写并堆叠卡片——
 * 调用方据此跳过落库，保证同一压缩点不会追加重复 compaction entry。
 */
export function hasCompactableRealMessages<T extends { role: 'user' | 'assistant' }>(
  prev: readonly T[],
  retainedFrom: number,
): boolean {
  if (!Number.isInteger(retainedFrom) || retainedFrom <= 0) {
    return false;
  }
  for (let i = 0; i < retainedFrom && i < prev.length; i += 1) {
    const message = prev[i];
    if (message && !isCompactionNoticeShape(message)) {
      return true;
    }
  }
  return false;
}

/** 判定消息是否为压缩卡形状（role=user 且 meta.compaction 存在；与渲染层判定同构） */
function isCompactionNoticeShape(message: { role: 'user' | 'assistant'; meta?: unknown }): boolean {
  if (message.role !== 'user') {
    return false;
  }
  const meta = message.meta;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return false;
  }
  const compaction = (meta as { compaction?: unknown }).compaction;
  return compaction !== null && compaction !== undefined;
}
