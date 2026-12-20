// info MCP elicitation 统一表单队列纯核心
// info 同一会话同一时刻只暴露一个待填写表单，其余按到达顺序排队；会话关闭时统一取消

import { Deque } from '@deepseek-ai/dsh-deque';
import { flattenElicitSchema, type McpElicitFieldDescriptor } from './mcpElicitationFormCore';
import type {
  McpElicitInput,
  McpElicitRequest,
  McpElicitResult,
} from './dataPlane/types';

// info 待填写表单条目
export interface McpElicitPending {
  // info 表单请求 id（同一会话内单调递增）
  readonly requestId: string;
  // info 会话标识
  readonly sessionId: string;
  // info server 标识与名称
  readonly serverId: string;
  readonly serverName: string;
  // info 原始表单请求
  readonly request: McpElicitRequest;
  // info 拍平后的字段描述（供渲染层直接消费）
  readonly fields: readonly McpElicitFieldDescriptor[];
  // info 入队时间
  readonly at: number;
}

// info 队列事件
export type McpElicitBrokerEvent =
  | { kind: 'pending'; entry: McpElicitPending }
  | { kind: 'closed'; requestId: string; sessionId: string; result: McpElicitResult };

// info 队列监听器
export type McpElicitBrokerListener = (event: McpElicitBrokerEvent) => void;

// info 队列接口
export interface McpElicitationBroker {
  /** 提交表单并等待用户应答；signal 中止或会话关闭时返回 cancel */
  ask(input: McpElicitInput): Promise<McpElicitResult>;
  /** 回填用户应答；只接受当前活动表单 */
  respond(sessionId: string, requestId: string, result: McpElicitResult): boolean;
  /** 取消会话全部待填写表单 */
  cancelSession(sessionId: string): number;
  /** 列出待填写表单（省略会话时返回全部） */
  listPending(sessionId?: string): McpElicitPending[];
  /** 订阅队列事件；返回取消订阅函数 */
  subscribe(listener: McpElicitBrokerListener): () => void;
}

// info 队列选项
export interface McpElicitationBrokerOptions {
  // info 时钟注入
  now?: () => number;
  // info 单次表单等待超时（超时按 cancel 收敛）
  timeoutMs?: number;
}

// info 默认等待超时（5 分钟）
export const MCP_ELICIT_BROKER_TIMEOUT_MS = 5 * 60_000;

// info 单个会话的等待态
interface SessionQueue {
  // info 排队中的表单（允许中止项惰性跳过）
  items: Deque<McpElicitPending>;
  // info 有效排队表单索引（避免扫描队列执行定向取消）
  pendingById: Map<string, McpElicitPending>;
  // info 排队表单等待回调（激活时接管为当前活动回调）
  resolversById: Map<string, (result: McpElicitResult) => void>;
  // info 当前活动表单
  active: McpElicitPending | null;
  // info 当前活动表单的应答回调
  resolve: ((result: McpElicitResult) => void) | null;
  // info 当前活动表单的超时定时器
  timer: ReturnType<typeof setTimeout> | null;
  // info 活动表单是否已结算
  settled: boolean;
}

// info 创建统一 elicitation 表单队列
export function createMcpElicitationBroker(
  options: McpElicitationBrokerOptions = {},
): McpElicitationBroker {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? MCP_ELICIT_BROKER_TIMEOUT_MS;
  const sessions = new Map<string, SessionQueue>();
  const listeners = new Set<McpElicitBrokerListener>();
  let nextRequestId = 1;

  // info 广播事件（单个监听器异常不影响其他监听器）
  const emit = (event: McpElicitBrokerEvent): void => {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // info 监听器异常忽略
      }
    }
  };

  // info 读取或创建会话队列
  const queueOf = (sessionId: string): SessionQueue => {
    let queue = sessions.get(sessionId);
    if (!queue) {
      queue = {
        items: new Deque<McpElicitPending>(),
        pendingById: new Map<string, McpElicitPending>(),
        resolversById: new Map<string, (result: McpElicitResult) => void>(),
        active: null,
        resolve: null,
        timer: null,
        settled: false,
      };
      sessions.set(sessionId, queue);
    }
    return queue;
  };

  // info 结算活动表单并激活下一条
  const settleActive = (
    sessionId: string,
    result: McpElicitResult,
  ): void => {
    const queue = sessions.get(sessionId);
    if (!queue?.active || queue.settled) return;
    queue.settled = true;
    if (queue.timer) {
      clearTimeout(queue.timer);
      queue.timer = null;
    }
    const active = queue.active;
    const resolve = queue.resolve;
    queue.active = null;
    queue.resolve = null;
    emit({ kind: 'closed', requestId: active.requestId, sessionId, result });
    resolve?.(result);
    activateNext(sessionId);
  };

  // info 激活下一条排队表单
  const activateNext = (sessionId: string): void => {
    const queue = sessions.get(sessionId);
    if (!queue || queue.active) return;
    let next: McpElicitPending | undefined;
    while (queue.items.size > 0) {
      const candidate = queue.items.popFront();
      if (candidate && queue.pendingById.delete(candidate.requestId)) {
        next = candidate;
        break;
      }
    }
    if (!next) {
      if (queue.items.size === 0 && !queue.active) sessions.delete(sessionId);
      return;
    }
    queue.active = next;
    queue.resolve = queue.resolversById.get(next.requestId) ?? null;
    queue.resolversById.delete(next.requestId);
    queue.settled = false;
    queue.timer = setTimeout(() => {
      settleActive(sessionId, { action: 'cancel' });
    }, timeoutMs);
    queue.timer.unref?.();
    emit({ kind: 'pending', entry: next });
  };

  return {
    ask(input: McpElicitInput): Promise<McpElicitResult> {
      if (input.signal?.aborted) return Promise.resolve({ action: 'cancel' });
      const requestId = `mcp-elicit-${nextRequestId++}`;
      const entry: McpElicitPending = {
        requestId,
        sessionId: sessionKeyOf(input),
        serverId: input.serverId,
        serverName: input.serverName,
        request: input.request,
        fields: flattenElicitSchema(input.request),
        at: now(),
      };
      const queue = queueOf(entry.sessionId);
      return new Promise<McpElicitResult>((resolve) => {
        // info 中止信号：直接按 cancel 收敛当前请求
        input.signal?.addEventListener(
          'abort',
          () => {
            // info 未激活时从排队列表移除；已激活时结算 cancel
            if (queue.pendingById.delete(requestId)) {
              queue.resolversById.delete(requestId);
              resolve({ action: 'cancel' });
              return;
            }
            if (queue.active?.requestId === requestId) {
              queue.resolve = (result) => {
                resolve(result);
              };
              settleActive(entry.sessionId, { action: 'cancel' });
            }
          },
          { once: true },
        );
        if (queue.active) {
          queue.items.pushBack(entry);
          queue.pendingById.set(requestId, entry);
          queue.resolversById.set(requestId, resolve);
          // info 排队表单在真正激活时再暴露给 UI
          return;
        }
        queue.active = entry;
        queue.settled = false;
        queue.resolve = resolve;
        queue.timer = setTimeout(() => {
          settleActive(entry.sessionId, { action: 'cancel' });
        }, timeoutMs);
        queue.timer.unref?.();
        emit({ kind: 'pending', entry });
      });
    },

    respond(sessionId: string, requestId: string, result: McpElicitResult): boolean {
      const queue = sessions.get(sessionId);
      if (!queue?.active || queue.active.requestId !== requestId) return false;
      settleActive(sessionId, result);
      return true;
    },

    cancelSession(sessionId: string): number {
      const queue = sessions.get(sessionId);
      if (!queue) return 0;
      const pending = [...queue.pendingById.values()].map((item) => ({
        item,
        resolve: queue.resolversById.get(item.requestId),
      }));
      const pendingCount = pending.length + (queue.active ? 1 : 0);
      queue.items.clear();
      queue.pendingById.clear();
      queue.resolversById.clear();
      for (const { item, resolve } of pending) {
        emit({ kind: 'closed', requestId: item.requestId, sessionId, result: { action: 'cancel' } });
        resolve?.({ action: 'cancel' });
      }
      if (queue.active) settleActive(sessionId, { action: 'cancel' });
      sessions.delete(sessionId);
      return pendingCount;
    },
    listPending(sessionId?: string): McpElicitPending[] {
      const result: McpElicitPending[] = [];
      for (const [key, queue] of sessions) {
        if (sessionId && key !== sessionId) continue;
        if (queue.active) result.push(queue.active);
        result.push(...queue.pendingById.values());
      }
      return result;
    },

    subscribe(listener: McpElicitBrokerListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// info 会话键：sessionId 缺失时归入默认会话
function sessionKeyOf(input: McpElicitInput): string {
  return input.sessionId?.trim() || 'default';
}
