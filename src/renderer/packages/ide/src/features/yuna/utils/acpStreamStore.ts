// info ACP 流式外部 store（T22）：模块级单例 + useSyncExternalStore 订阅
// info 每 ACP 事件只重渲染订阅组件（流式区/usage_bar），不触发 App 顶层重渲染
// info 状态：per-thread AcpStreamEntry（draft/lastSeq/boundGen）+ 当前查看线程 id

import { useSyncExternalStore } from 'react';
import type { AcpStreamEntry } from './acpStreamAdapter';
import { createEmptyAcpStreamEntry } from './acpStreamAdapter';
import type { AcpChatDraft } from './acpStreamAdapter';

// info per-thread 流式状态表（handleAcpEvent 写入；切线程/重载读取）
const entriesByThread = new Map<string, AcpStreamEntry>();
// info 当前查看线程 id（AppMainWorkspace 切线程时同步）
let visibleThreadId: string | null = null;
// info 订阅者集合（bump 通知）
const listeners = new Set<() => void>();

/** 通知订阅者（引用稳定快照靠 draft 不可变更新保证） */
function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

/** 订阅 store 变更（useSyncExternalStore 用） */
export function subscribeAcpStream(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 取线程条目（无则建，boundGen 从 binding.gen 初始化） */
export function getOrCreateAcpStreamEntry(threadId: string, boundGen: number): AcpStreamEntry {
  let entry = entriesByThread.get(threadId);
  if (!entry) {
    entry = createEmptyAcpStreamEntry(boundGen);
    entriesByThread.set(threadId, entry);
  }
  return entry;
}

/** 读取线程条目（不创建；无返回 null） */
export function readAcpStreamEntry(threadId: string): AcpStreamEntry | null {
  return entriesByThread.get(threadId) ?? null;
}

/** 设置当前查看线程（AppMainWorkspace 切线程 effect 调用；变化时通知） */
export function setAcpVisibleThreadId(threadId: string | null): void {
  if (visibleThreadId === threadId) {
    return;
  }
  visibleThreadId = threadId;
  notify();
}

/** 当前查看线程的草稿快照（useSyncExternalStore getSnapshot；引用稳定语义由不可变 draft 保证） */
export function getAcpVisibleDraft(): AcpChatDraft | null {
  if (!visibleThreadId) {
    return null;
  }
  return entriesByThread.get(visibleThreadId)?.draft ?? null;
}

/** 当前查看线程的上下文用量快照（usage_bar 数据源；缺数据 undefined） */
export function getAcpVisibleUsage(): { used?: number; total?: number } | undefined {
  return getAcpVisibleDraft()?.config.usage;
}

/**
 * 应用线程草稿更新（handleAcpEvent 折叠完成后调用）：
 * 写回 entry 并 bump 通知；无变更（过滤丢弃）时不通知。
 */
export function commitAcpStreamEntry(
  threadId: string,
  next: { draft: AcpChatDraft; lastSeq: number }
): void {
  const entry = entriesByThread.get(threadId);
  if (!entry) {
    return;
  }
  entry.draft = next.draft;
  entry.lastSeq = next.lastSeq;
  notify();
}

/** 清除线程条目（会话删除联动；防幽灵线程残留） */
export function clearAcpStreamEntry(threadId: string): void {
  if (entriesByThread.delete(threadId)) {
    notify();
  }
}

/** 当前查看线程草稿订阅 hook（流式区渲染数据源） */
export function useAcpVisibleDraft(): AcpChatDraft | null {
  return useSyncExternalStore(subscribeAcpStream, getAcpVisibleDraft, getAcpVisibleDraft);
}

/** 当前查看线程用量订阅 hook（usage_bar 数据源） */
export function useAcpVisibleUsage(): { used?: number; total?: number } | undefined {
  return useSyncExternalStore(subscribeAcpStream, getAcpVisibleUsage, getAcpVisibleUsage);
}
