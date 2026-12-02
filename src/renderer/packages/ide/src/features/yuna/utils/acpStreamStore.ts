// info ACP 流式外部 store（T22）：模块级单例 + useSyncExternalStore 订阅
// info 每 ACP 事件只重渲染订阅组件（流式区/usage_bar），不触发 App 顶层重渲染
// info 状态：per-thread AcpStreamEntry（draft/lastSeq/boundGen）+ 当前查看线程 id

import { useSyncExternalStore } from 'react';
import type { AcpStreamEntry } from './acpStreamAdapter';
import { createEmptyAcpStreamEntry } from './acpStreamAdapter';
import type { AcpChatDraft } from './acpStreamAdapter';
import type { AcpSessionInit, PendingPermission } from '../../../../../../../shared/types/codeCliAcp';

// info per-thread 流式状态表（handleAcpEvent 写入；切线程/重载读取）
const entriesByThread = new Map<string, AcpStreamEntry>();
// info 当前查看线程 id（AppMainWorkspace 切线程时同步）
let visibleThreadId: string | null = null;
// info per-thread 绑定快照（T23：选择回调/loadMessages 恢复写入；徽标与选择器渲染门控；T26 携带 YOLO 态）
const boundByThread = new Map<
  string,
  { cliId: string; model?: string; sessionInit?: AcpSessionInit; supportsYolo?: boolean; yoloAutoAnswer?: boolean }
>();
// info 订阅者集合（bump 通知）
const listeners = new Set<() => void>();
// info 快照合成卡死提示阈值（ms，服务端事件丢失时兜底提示）
const SNAPSHOT_STALL_WARN_MS = 120_000;
// info 全表挂起权限缓存（notify 时重建；保证 useSyncExternalStore getSnapshot 引用稳定）
let pendingMapCache: ReadonlyMap<string, PendingPermission> = new Map();

/** 比较两版挂起权限映射内容是否一致（条目为不可变对象，按引用判等） */
function pendingMapsEqual(
  prev: ReadonlyMap<string, PendingPermission>,
  next: ReadonlyMap<string, PendingPermission>,
): boolean {
  if (prev === next) {
    return true;
  }
  if (prev.size !== next.size) {
    return false;
  }
  for (const [threadId, permission] of next) {
    if (prev.get(threadId) !== permission) {
      return false;
    }
  }
  return true;
}

/** 通知订阅者（引用稳定快照靠 draft 不可变更新保证） */
function notify(): void {
  // info 全表挂起权限缓存随变更重建；内容未变时保留旧引用，避免订阅组件无谓重渲染
  const next = new Map<string, PendingPermission>();
  for (const [threadId, entry] of entriesByThread) {
    const first = entry.draft.pendingPermissions[0];
    if (first) {
      next.set(threadId, first);
    }
  }
  if (!pendingMapsEqual(pendingMapCache, next)) {
    pendingMapCache = next;
  }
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
 * 事件到达即刷新 lastEventAt（T24 防御：15s 无活动判定的活性依据）；
 * 终止类状态事件收敛 turnActive。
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
  entry.lastEventAt = Date.now();
  // info 终止类状态：error/recovering/dormant 收敛回合标记（active 保持由发送方管理）
  if (entry.turnActive) {
    const st = next.draft.sessionState;
    if (st === 'error' || st === 'recovering' || st === 'dormant') {
      entry.turnActive = false;
    }
  }
  notify();
}

/**
 * 回合标记维护（T24 防御）：发送置位 / 15s 无活动超时收敛。
 * turn=true 仅置位；turn=false 仅在无待确认权限时收敛（权限等待暂停计时语义）。
 */
export function setAcpTurnActive(threadId: string, turn: boolean): void {
  const entry = entriesByThread.get(threadId);
  if (!entry) {
    return;
  }
  if (turn) {
    entry.turnActive = true;
    entry.lastEventAt = Date.now();
    return;
  }
  if (entry.draft.pendingPermissions.length > 0) {
    // info 权限等待中暂停超时判定（保持回合标记，等待权限应答事件刷新活性）
    return;
  }
  entry.turnActive = false;
  notify();
}

/** 渲染层主动置会话状态（选 CLI 后立即 connecting：状态卡即时反馈，成功/失败由 state_change 推送收敛） */
export function markAcpSessionState(threadId: string, state: AcpChatDraft['sessionState']): void {
  if (!state) {
    return;
  }
  const entry = getOrCreateAcpStreamEntry(threadId, 0);
  entry.draft = { ...entry.draft, sessionState: state };
  notify();
}

/** 清除线程条目（会话删除联动；防幽灵线程残留） */
export function clearAcpStreamEntry(threadId: string): void {
  if (entriesByThread.delete(threadId)) {
    notify();
  }
}

/**
 * 应用线程状态快照（T24 重载重建）：binding 更新 boundGen；
 * 快照存在时收敛 draft 会话级状态（队列/权限/状态）与 lastSeq 起点零值。
 * lastSeq 以 0 重放安全：事件流单调，快照后新事件 seq 一定 > 已应用值——
 * 若快照晚于重放（竞态），保持 lastSeq 不回退（取 max）。
 */
export function restoreAcpStreamSnapshot(
  threadId: string,
  snapshot: {
    state: string;
    gen: number;
    turnActive: boolean;
    lastEventAt: number;
    turnStartedAt?: number;
    turnIdleTimeoutMs?: number;
    queue: { id: string; text: string }[];
    pendingPermissions: unknown[];
    pendingElicitations?: unknown[];
    supportsYolo?: boolean;
    yoloAutoAnswer?: boolean;
  }
): void {
  const entry = getOrCreateAcpStreamEntry(threadId, snapshot.gen);
  if (snapshot.gen > entry.boundGen) {
    entry.boundGen = snapshot.gen;
  }
  // info 服务端权威回合态：重载/切线程后恢复停止键（此前只清不复位，导致无法停止）
  entry.turnActive = snapshot.turnActive;
  entry.lastReconcileAt = Date.now();
  // info 快照表明仍在回合中且久无活动：合成卡死提示（防事件丢失后 UI 无感）
  const idleMs = Math.max(0, Date.now() - snapshot.lastEventAt);
  const staleStall =
    snapshot.turnActive && idleMs >= SNAPSHOT_STALL_WARN_MS && snapshot.pendingPermissions.length === 0
      ? { phase: 'warning' as const, idleMs }
      : null;
  const draft = entry.draft;
  entry.draft = {
    ...draft,
    sessionState: snapshot.state as AcpChatDraft['sessionState'],
    queue: snapshot.queue,
    pendingPermissions: snapshot.pendingPermissions as AcpChatDraft['pendingPermissions'],
    ...(snapshot.pendingElicitations
      ? { pendingElicitations: snapshot.pendingElicitations as AcpChatDraft['pendingElicitations'] }
      : {}),
    // info 回合已结束：清除残留卡死提示；仍在回合中则保留/合成
    stall: snapshot.turnActive ? draft.stall ?? staleStall : null,
  };
  // info YOLO 态随快照合并进绑定条目（T26：切线程对账为主恢复路径）
  if (snapshot.supportsYolo !== undefined || snapshot.yoloAutoAnswer !== undefined) {
    const existing = boundByThread.get(threadId);
    boundByThread.set(threadId, {
      cliId: existing?.cliId ?? '',
      ...(existing?.sessionInit ? { sessionInit: existing.sessionInit } : {}),
      ...(snapshot.supportsYolo !== undefined ? { supportsYolo: snapshot.supportsYolo } : existing?.supportsYolo !== undefined ? { supportsYolo: existing.supportsYolo } : {}),
      ...(snapshot.yoloAutoAnswer !== undefined ? { yoloAutoAnswer: snapshot.yoloAutoAnswer } : existing?.yoloAutoAnswer !== undefined ? { yoloAutoAnswer: existing.yoloAutoAnswer } : {}),
    });
  }
  notify();
}

/** 写入线程绑定快照（T23：选择回调成功/loadMessages 恢复；T26 支持合并 YOLO 态；存在则合并更新） */
export function setAcpThreadBinding(
  threadId: string,
  binding: { cliId: string; model?: string; sessionInit?: AcpSessionInit; supportsYolo?: boolean; yoloAutoAnswer?: boolean }
): void {
  const existing = boundByThread.get(threadId);
  boundByThread.set(threadId, {
    cliId: binding.cliId,
    // info 显式传 undefined 的字段保留旧值（合并语义，STATE 对账可单独补 YOLO 态）
    // info model：绑定记录的对话框模型目录 id（状态卡重试透传复用同一凭证来源）
    ...(binding.model !== undefined ? { model: binding.model } : existing?.model !== undefined ? { model: existing.model } : {}),
    ...(binding.sessionInit ? { sessionInit: binding.sessionInit } : existing?.sessionInit ? { sessionInit: existing.sessionInit } : {}),
    ...(binding.supportsYolo !== undefined ? { supportsYolo: binding.supportsYolo } : existing?.supportsYolo !== undefined ? { supportsYolo: existing.supportsYolo } : {}),
    ...(binding.yoloAutoAnswer !== undefined ? { yoloAutoAnswer: binding.yoloAutoAnswer } : existing?.yoloAutoAnswer !== undefined ? { yoloAutoAnswer: existing.yoloAutoAnswer } : {}),
  });
  notify();
}

/** 移除线程绑定快照（启动失败清理占位绑定；不存在时静默） */
export function removeAcpThreadBinding(threadId: string): void {
  if (boundByThread.delete(threadId)) {
    notify();
  }
}

/** 当前查看线程的绑定快照（徽标/选择器/YOLO 开关渲染门控；无绑定 null） */
export function getAcpVisibleBound(): {
  cliId: string;
  model?: string;
  sessionInit?: AcpSessionInit;
  supportsYolo?: boolean;
  yoloAutoAnswer?: boolean;
} | null {
  if (!visibleThreadId) {
    return null;
  }
  return boundByThread.get(visibleThreadId) ?? null;
}

/** 当前查看线程 id（ACP 路由调用方携带；无查看线程 null） */
export function getAcpVisibleThreadId(): string | null {
  return visibleThreadId;
}

/** 全表挂起权限映射（T25 会话列表标记数据源：threadId → 首条挂起权限；缓存引用稳定） */
export function getAcpPendingMap(): ReadonlyMap<string, PendingPermission> {
  return pendingMapCache;
}

/** 全表挂起权限订阅 hook（T25 会话列表「待确认」标记；无挂起返回空映射） */
export function useAcpPendingMap(): ReadonlyMap<string, PendingPermission> {
  return useSyncExternalStore(subscribeAcpStream, getAcpPendingMap, getAcpPendingMap);
}

/** 当前查看线程绑定订阅 hook（T23 会话头徽标数据源；T26 含 YOLO 态） */
export function useAcpVisibleBound(): {
  cliId: string;
  model?: string;
  sessionInit?: AcpSessionInit;
  supportsYolo?: boolean;
  yoloAutoAnswer?: boolean;
} | null {
  return useSyncExternalStore(subscribeAcpStream, getAcpVisibleBound, getAcpVisibleBound);
}

/** 当前查看线程草稿订阅 hook（流式区渲染数据源） */
export function useAcpVisibleDraft(): AcpChatDraft | null {
  return useSyncExternalStore(subscribeAcpStream, getAcpVisibleDraft, getAcpVisibleDraft);
}

/** 当前查看线程用量订阅 hook（usage_bar 数据源） */
export function useAcpVisibleUsage(): { used?: number; total?: number } | undefined {
  return useSyncExternalStore(subscribeAcpStream, getAcpVisibleUsage, getAcpVisibleUsage);
}
