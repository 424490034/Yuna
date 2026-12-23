/**
 * SSE 订阅客户端：EventSource + 指数退避重连（1s/2s/4s/8s 封顶 15s）。
 * 事件解析经 isDiscussionEvent 守卫，非法事件丢弃；connect 幂等，disconnect 清待重连定时器。
 */

import { getServePort } from '../../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../../vendor/renderer/packages/ide/src/consts/request';
import { isDiscussionEvent } from '../../vendor/shared/ide/discussionSettings';
import type { DiscussionEvent } from '../../vendor/shared/ide/discussionSettings';

/** SSE 订阅控制器 */
export interface DiscussionSseClient {
  /** 连接（幂等——已连接或待重连时忽略；带 sessionId 时首帧可回真实快照） */
  connect: (sessionId?: string) => void;
  /** 断开（清 pending 重连定时器，之后可再次 connect） */
  disconnect: () => void;
  /** 是否已连接 */
  isConnected: () => boolean;
}

/** 退避基准间隔（毫秒） */
const RETRY_BASE_MS = 1000;

/** 退避封顶间隔（毫秒） */
const RETRY_CAP_MS = 15000;

/** SSE 事件流地址（页面由 vite dev / file:// 加载，需绝对路径；带 sessionId 时首帧回真实快照） */
function buildEventsUrl(sessionId: string): string {
  const base = `http://127.0.0.1:${getServePort()}/api${NodeIPCServerUrl.AiDiscussionEvents}`;
  return sessionId ? `${base}?sessionId=${encodeURIComponent(sessionId)}` : base;
}

/** 创建语音讨论 SSE 订阅 */
export function createDiscussionSseClient(handlers: {
  /** 收到合法事件 */
  onEvent: (evt: DiscussionEvent) => void;
  /** 连接状态变化 */
  onStatus?: (connected: boolean) => void;
}): DiscussionSseClient {
  /** 当前 EventSource 实例 */
  let source: EventSource | null = null;
  /** 是否已连接 */
  let connected = false;
  /** 待重连定时器 */
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** 下次重连延迟（毫秒，指数退避） */
  let retryDelay = RETRY_BASE_MS;
  /** 手动断开标记（断开期间 onerror 不重连不通知） */
  let manualClose = false;
  /** 最近一次连接携带的会话 id（断线自动重连沿用，保证首帧快照不丢） */
  let activeSessionId = '';

  /** 更新连接状态（去重避免重复通知） */
  const setStatus = (next: boolean): void => {
    if (connected === next) {
      return;
    }
    connected = next;
    handlers.onStatus?.(next);
  };

  /** 调度退避重连（每次失败延迟翻倍，封顶 15s；沿用最近 sessionId） */
  const scheduleRetry = (): void => {
    if (manualClose || retryTimer) {
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, RETRY_CAP_MS);
  };

  /** 建立连接（同会话幂等；切换会话时关闭旧连接/清重连后重建） */
  const connect = (sessionId?: string): void => {
    const nextSessionId = sessionId !== undefined ? sessionId : activeSessionId;
    if (source || retryTimer) {
      // info 同会话幂等：已连接或已调度重连时不再重复建连
      if (nextSessionId === activeSessionId) {
        return;
      }
      // info 会话已切换：关闭旧连接并清掉旧会话的待重连定时器
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (source) {
        const previous = source;
        source = null;
        previous.close();
      }
      setStatus(false);
    }
    activeSessionId = nextSessionId;
    manualClose = false;
    const es = new EventSource(buildEventsUrl(activeSessionId));
    source = es;
    es.onopen = () => {
      // info 连接成功：退避复位
      retryDelay = RETRY_BASE_MS;
      setStatus(true);
    };
    es.onmessage = (ev: MessageEvent) => {
      let raw: unknown;
      try {
        raw = JSON.parse(String(ev.data));
      } catch {
        console.warn('[discussion] SSE 事件解析失败，已丢弃');
        return;
      }
      if (isDiscussionEvent(raw)) {
        handlers.onEvent(raw);
      }
    };
    es.onerror = () => {
      // info 手动断开或旧实例的迟到 error 不处理
      if (manualClose || es !== source) {
        return;
      }
      es.close();
      source = null;
      setStatus(false);
      scheduleRetry();
    };
  };

  /** 断开连接并清理待重连定时器 */
  const disconnect = (): void => {
    manualClose = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (source) {
      const es = source;
      source = null;
      es.close();
    }
    setStatus(false);
  };

  /** 是否已连接 */
  const isConnected = (): boolean => connected;

  return { connect, disconnect, isConnected };
}
