/**
 * 轮次动作纯逻辑：菜单可用性、回退截断索引、草稿快照与撤销登记。
 * 统一放在此处便于 hook 与组件测试复用，不依赖 React 运行时。
 */
import { isAsideChatMessage, type ChatMessage } from '../types/threadTypes';
import type { ComposerSegment } from './composerSegments';

/** 轮次动作标识 */
export type TurnActionId = 'copy' | 'edit' | 'retry' | 'continue' | 'rewind' | 'fork';

/** 单个菜单项可用状态（文案由调用方按语言解析） */
export interface TurnActionAvailability {
  /** 动作标识 */
  id: TurnActionId;
  /** 是否可执行 */
  enabled: boolean;
}

/** 渲染层菜单项：可用状态 + 已解析文案 */
export interface TurnActionMenuItem extends TurnActionAvailability {
  /** 展示文案 */
  label: string;
}

/** 菜单可用性输入 */
export interface TurnActionContext {
  /** 消息角色 */
  role: ChatMessage['role'];
  /** 是否已落库（具备稳定消息 id） */
  persisted: boolean;
  /** 本线程是否仍在等待回复 */
  awaitingReply: boolean;
  /** 消息正文是否非空 */
  hasContent: boolean;
  /** 重试落点（用户消息下标；-1 表示无可重试目标） */
  retryUserIndex: number;
  /** 是否为当前会话最后一条消息（「继续」只在末条助手轮开放） */
  isLastMessage?: boolean;
}

/** 按顺序给出六个轮次动作的可用状态 */
export function buildTurnActionAvailability(context: TurnActionContext): TurnActionAvailability[] {
  const editable = context.role === 'user' && context.persisted && !context.awaitingReply;
  const persistedIdle = context.persisted && !context.awaitingReply;
  // info 继续执行只在末条助手消息开放：续跑语义针对最近一轮产出
  const canContinue =
    context.role === 'assistant' &&
    context.persisted &&
    !context.awaitingReply &&
    context.isLastMessage === true;
  return [
    { id: 'copy', enabled: context.hasContent },
    { id: 'edit', enabled: editable },
    { id: 'retry', enabled: context.retryUserIndex >= 0 && !context.awaitingReply },
    { id: 'continue', enabled: canContinue },
    { id: 'rewind', enabled: persistedIdle },
    { id: 'fork', enabled: persistedIdle },
  ];
}

/** 从消息下标向前寻找可重试的用户消息（跳过旁注消息），失败返回 -1 */
export function resolveRetryUserIndex(messages: readonly ChatMessage[], index: number): number {
  if (index < 0 || index >= messages.length) {
    return -1;
  }
  const current = messages[index];
  if (current?.role === 'user') {
    return isAsideChatMessage(current) ? -1 : index;
  }
  for (let i = index - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role === 'user' && !isAsideChatMessage(message)) {
      return i;
    }
  }
  return -1;
}

/** 回退保留条数：目标消息（含）之前全部保留；非法下标返回 -1 */
export function resolveRewindKeepCount(total: number, targetIndex: number): number {
  if (total <= 0 || targetIndex < 0 || targetIndex >= total) {
    return -1;
  }
  return targetIndex + 1;
}

/** 统计目标消息之后被截断的用户轮次数（跳过旁注消息） */
export function countTurnsAfter(messages: readonly ChatMessage[], targetIndex: number): number {
  if (targetIndex < 0 || targetIndex >= messages.length) {
    return 0;
  }
  let turns = 0;
  for (let i = targetIndex + 1; i < messages.length; i += 1) {
    const message = messages[i];
    if (message?.role === 'user' && !isAsideChatMessage(message)) {
      turns += 1;
    }
  }
  return turns;
}

/** 复制草稿片段（顶层浅拷贝即可，片段内容按不可变使用） */
export function cloneComposerSegments(segments: readonly ComposerSegment[]): ComposerSegment[] {
  return segments.map((segment) => ({ ...segment }));
}

/** 并发锁：同一时间只允许一个轮次动作落库 */
export interface TurnActionLock {
  /** 尝试获取锁，已占用返回 false */
  tryAcquire: () => boolean;
  /** 释放锁 */
  release: () => void;
  /** 当前是否占用 */
  isLocked: () => boolean;
}

/** 创建并发锁 */
export function createTurnActionLock(): TurnActionLock {
  let locked = false;
  return {
    tryAcquire: () => {
      if (locked) {
        return false;
      }
      locked = true;
      return true;
    },
    release: () => {
      locked = false;
    },
    isLocked: () => locked,
  };
}

/** 一次回退的撤销现场：恢复 leaf 与回退前草稿 */
export interface RewindUndoRecord {
  /** 线程 id */
  threadId: string;
  /** 回退前分支 leaf entry id */
  leafEntryId: string;
  /** 回退前草稿片段 */
  draftSegments: ComposerSegment[];
}

/** 撤销登记表：取出即消费，保证同一撤销只执行一次 */
export interface RewindUndoRegistry {
  /** 登记现场，返回撤销令牌 */
  put: (record: RewindUndoRecord) => string;
  /** 消费令牌，重复消费返回 null */
  take: (token: string) => RewindUndoRecord | null;
}

/** 创建撤销登记表 */
export function createRewindUndoRegistry(): RewindUndoRegistry {
  const records = new Map<string, RewindUndoRecord>();
  let seq = 0;
  return {
    put: (record) => {
      seq += 1;
      const token = `rewind-undo-${seq}`;
      records.set(token, record);
      return token;
    },
    take: (token) => {
      const record = records.get(token);
      if (!record) {
        return null;
      }
      records.delete(token);
      return record;
    },
  };
}

/** 从消息列表定位落库消息下标（无 id 或未命中返回 -1） */
export function findPersistedMessageIndex(messages: readonly ChatMessage[], messageId: string): number {
  if (!messageId) {
    return -1;
  }
  for (let i = 0; i < messages.length; i += 1) {
    if (messages[i]?.id === messageId) {
      return i;
    }
  }
  return -1;
}
