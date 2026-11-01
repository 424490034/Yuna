/**
 * DAP 状态事件发布器
 *
 * 口径：
 * - 订阅 dapSessionManager 的会话状态变更，经 ide-chat:event 通道广播给全部 IDE 窗口；
 * - 同一会话的状态风暴按 100ms 尾随合并；终态（exited/terminated）立即发出；
 * - 调试会话为进程级单例，事件跨窗口可见（渲染层 store 按 sessionId 收敛）。
 */

import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';
import { IDE_CHAT_EVENT_CHANNEL } from '../chat/ideChatService';
import {
  dapSessionManager,
  type DapSessionChange,
  type DapSessionChangeKind,
  type DapSessionSummary,
} from './dapSessionManager';

/** 状态事件载荷（渲染层 debugStateStore 消费） */
export interface IdeDapStateEventPayload {
  /** 事件类型 */
  type: 'ide_dap_state';
  /** 聊天线程 id（事件路由与 store 键） */
  threadId: string;
  /** DAP 会话 id */
  sessionId: string;
  /** 变更种类 */
  kind: DapSessionChangeKind;
  /** 停止原因 */
  stopReason?: string;
  /** DAP 线程号 */
  dapThreadId?: number;
  /** 停止帧 */
  frameId?: number;
  /** 停止源文件 */
  source?: string;
  /** 停止行号 */
  line?: number;
  /** 停止列号 */
  column?: number;
  /** 全部会话快照 */
  sessions: DapSessionSummary[];
}

/** 尾随合并窗口（毫秒） */
const THROTTLE_MS = 100;

/** 发布出口（测试可注入） */
export type DapStateEventSink = (payload: IdeDapStateEventPayload) => void;

/** 待发送的节流条目 */
interface PendingEntry {
  /** 尾随定时器 */
  timer: NodeJS.Timeout;
  /** 最近一次变更 */
  change: DapSessionChange;
}

/** 会话 id → 待发送条目 */
const pendingBySession = new Map<string, PendingEntry>();

/** 当前订阅退订句柄 */
let unsubscribe: (() => void) | null = null;

/** 清除指定会话的待发送条目 */
function clearPending(sessionId: string): void {
  const entry = pendingBySession.get(sessionId);
  if (entry) {
    clearTimeout(entry.timer);
    pendingBySession.delete(sessionId);
  }
}

/** 组装事件载荷（会话列表在发送时刻取最新快照） */
function buildPayload(change: DapSessionChange): IdeDapStateEventPayload {
  const summary = change.summary;
  return {
    type: 'ide_dap_state',
    threadId: summary?.threadId ?? change.threadId ?? '',
    sessionId: summary?.id ?? '',
    kind: change.kind,
    ...(summary?.stopReason !== undefined ? { stopReason: summary.stopReason } : {}),
    ...(summary?.dapThreadId !== undefined ? { dapThreadId: summary.dapThreadId } : {}),
    ...(summary?.frameId !== undefined ? { frameId: summary.frameId } : {}),
    ...(summary?.source !== undefined ? { source: summary.source } : {}),
    ...(summary?.line !== undefined ? { line: summary.line } : {}),
    ...(summary?.column !== undefined ? { column: summary.column } : {}),
    sessions: dapSessionManager.listSessions(),
  };
}

/**
 * 处理一条会话变更（节流/终态分流入口）。
 * @param sink 发布出口
 * @param change 会话变更
 */
export function handleDapSessionChange(sink: DapStateEventSink, change: DapSessionChange): void {
  // info 无会话的 pending 断点变更以线程键参与合并，避免不同线程互相覆盖
  const sessionId = change.summary?.id ?? `pending:${change.threadId ?? ''}`;
  const terminal = change.kind === 'exited' || change.kind === 'terminated';
  clearPending(sessionId);
  if (terminal) {
    sink(buildPayload(change));
    return;
  }
  // info 尾随合并：新变更重置定时器并覆盖待发内容，静默 100ms 后发出最新一条
  const timer = setTimeout(() => {
    const entry = pendingBySession.get(sessionId);
    pendingBySession.delete(sessionId);
    if (entry) {
      sink(buildPayload(entry.change));
    }
  }, THROTTLE_MS);
  timer.unref?.();
  pendingBySession.set(sessionId, { timer, change });
}

/** 默认发布出口：广播给全部 IDE 窗口（复用聊天事件通道） */
function broadcastDapState(payload: IdeDapStateEventPayload): void {
  broadcastToYunaWindows(IDE_CHAT_EVENT_CHANNEL, payload);
}

/** 启动发布器（幂等；重复调用返回同一停止函数） */
export function startDapEventPublisher(sink: DapStateEventSink = broadcastDapState): () => void {
  if (!unsubscribe) {
    unsubscribe = dapSessionManager.onChange((change) => handleDapSessionChange(sink, change));
  }
  return () => stopDapEventPublisher();
}

/** 停止发布器并清空待发送条目（应用退出/测试清理用） */
export function stopDapEventPublisher(): void {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  for (const sessionId of [...pendingBySession.keys()]) {
    clearPending(sessionId);
  }
}
