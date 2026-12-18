/**
 * 预步上下文账本桥接内核
 *
 * 官方 agent/pre-step 插件按消息的 content/source 元数据做上下文去重（如工作区指令基线）。
 * 宿主发送视图由条目账本派生，源码元数据不进入展示块；本内核在调用 pre-step 前
 * 以条目账本中的会话历史为准还原插件消息的原始 content/source，并回传本轮新增消息。
 */
import type { ModelMessage } from 'ai';
import { buildContext } from './buildContext';
import { blocksFromModelMessage } from './messageBlocks';
import type { ContextEntry } from './types';

/** 插件消息还原载荷（官方 UserMessage 的 content 与 source 原样保留） */
export interface PreStepPreservedMessage {
  /** 官方插件的 source 元数据 */
  source: unknown;
  /** 官方插件的原始内容形状（与插件期望的结构深等） */
  content: unknown;
}

/** 内容块文本投影指纹：忽略文本块与纯字符串的包装差异 */
function fingerprintOf(role: string, content: unknown): string | null {
  if (content === undefined) {
    return null;
  }
  try {
    const projected = blocksFromModelMessage({ role, content } as ModelMessage);
    return `${role}\u0000${projected.content}`;
  } catch {
    return null;
  }
}

/** 生成插件消息的语义指纹（角色 + 文本投影） */
export function preStepMessageFingerprint(message: unknown): string | null {
  if (!message || typeof message !== 'object') {
    return null;
  }
  const record = message as { role?: unknown; content?: unknown };
  if (typeof record.role !== 'string' || record.content === undefined) {
    return null;
  }
  return fingerprintOf(record.role, record.content);
}

/**
 * 构建 pre-step 会话历史
 *
 * 从条目账本派生不含待注入 steer 的会话历史，并为已登记的插件消息还原
 * 原始 content/source（官方 sameContextPayload 对 content 与 source 做结构深等）。
 * @param entries 当前条目账本
 * @param preservedByFingerprint 指纹到已登记插件消息载荷的映射
 * @returns pre-step 输入消息序列
 */
export function buildPreStepHistory(
  entries: readonly ContextEntry[],
  preservedByFingerprint: ReadonlyMap<string, PreStepPreservedMessage>,
): unknown[] {
  const conversationEntries = entries.filter((entry) => entry.kind !== 'steer');
  const messages = buildContext(conversationEntries).messages;
  return messages.map((message) => {
    const fingerprint = preStepMessageFingerprint(message);
    const preserved = fingerprint ? preservedByFingerprint.get(fingerprint) : undefined;
    if (!preserved) {
      return message as unknown;
    }
    return {
      ...message,
      content: preserved.content,
      source: preserved.source,
    } as unknown;
  });
}

/**
 * 提取 pre-step 插件新增消息并登记其原始载荷
 *
 * 按语义指纹配额对比输入与输出，仅把超出输入配额的消息视为新增；
 * 新增消息自带 source 时登记 content/source 到映射表，供后续步还原并触发官方去重。
 * @param inputMessages 传入 pre-step 的消息
 * @param outputMessages pre-step 返回的消息
 * @param preservedByFingerprint 指纹到插件消息载荷的映射（就地更新）
 * @returns 插件新增消息
 */
export function collectPreStepAddedMessages(
  inputMessages: readonly unknown[],
  outputMessages: readonly unknown[],
  preservedByFingerprint: Map<string, PreStepPreservedMessage>,
): unknown[] {
  const remaining = new Map<string, number>();
  for (const message of inputMessages) {
    const fingerprint = preStepMessageFingerprint(message);
    if (fingerprint) {
      remaining.set(fingerprint, (remaining.get(fingerprint) ?? 0) + 1);
    }
  }
  const added: unknown[] = [];
  for (const message of outputMessages) {
    const fingerprint = preStepMessageFingerprint(message);
    if (fingerprint) {
      const quota = remaining.get(fingerprint) ?? 0;
      if (quota > 0) {
        remaining.set(fingerprint, quota - 1);
        continue;
      }
    }
    added.push(message);
    if (fingerprint && message && typeof message === 'object') {
      const record = message as { source?: unknown; content?: unknown };
      if (record.source && typeof record.source === 'object') {
        preservedByFingerprint.set(fingerprint, {
          source: record.source,
          content: record.content,
        });
      }
    }
  }
  return added;
}

/** 剥离消息顶层的官方 source 字段（仅用于宿主内部消息） */
export function stripPreStepMessageSource(message: unknown): ModelMessage {
  if (!message || typeof message !== 'object') {
    return message as ModelMessage;
  }
  const record = message as Record<string, unknown>;
  if (!('source' in record)) {
    return record as unknown as ModelMessage;
  }
  const copy = { ...record };
  delete copy.source;
  return copy as unknown as ModelMessage;
}
