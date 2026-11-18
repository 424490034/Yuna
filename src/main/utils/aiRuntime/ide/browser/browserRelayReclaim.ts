/**
 * browserRelayReclaim — Relay 陈旧空白标签真实回收（CDP Target.closeTarget）。
 *
 * 语义：
 * - 只处理调用方已判定的陈旧空白 page 标签；
 * - 通过 relay `/json/version` 的浏览器级 WebSocket 发送关闭，不依赖页面级 endpoint；
 * - 关闭结果由调用方重新探活 `/json/list` 校验，失败不抛出、不阻塞状态查询。
 */

import WebSocket from 'ws';

import type { RelayTabSnapshot } from './browserRelayTabs';

/** 关闭请求超时（毫秒） */
const CLOSE_TIMEOUT_MS = 3_000;

/** 回收结果 */
export interface RelayReclaimResult {
  /** 尝试关闭的标签数 */
  attempted: number;
  /** 收到成功应答的标签数 */
  closed: number;
  /** 未能关闭的标签数 */
  failed: number;
}

/** 读取浏览器级 WebSocket 地址 */
async function readBrowserWebSocketUrl(relayUrl: string): Promise<string | null> {
  try {
    const response = await fetch(`${relayUrl}/json/version`, {
      signal: AbortSignal.timeout(CLOSE_TIMEOUT_MS),
    });
    if (response.status !== 200) {
      return null;
    }
    const body = (await response.json()) as unknown;
    if (!body || typeof body !== 'object') {
      return null;
    }
    const url = (body as { webSocketDebuggerUrl?: unknown }).webSocketDebuggerUrl;
    return typeof url === 'string' && url ? url : null;
  } catch {
    return null;
  }
}

/** 打开 WebSocket（超时拒绝） */
async function openSocket(url: string): Promise<WebSocket | null> {
  return await new Promise<WebSocket | null>((resolve) => {
    const socket = new WebSocket(url, { handshakeTimeout: CLOSE_TIMEOUT_MS });
    const timer = setTimeout(() => {
      socket.terminate();
      resolve(null);
    }, CLOSE_TIMEOUT_MS);
    timer.unref?.();
    socket.once('open', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

/** 关闭单个标签（成功返回 true） */
async function closeTarget(
  socket: WebSocket,
  nextId: () => number,
  targetId: string,
): Promise<boolean> {
  return await new Promise<boolean>((resolve) => {
    const id = nextId();
    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      socket.off('message', onMessage);
      resolve(ok);
    };
    const onMessage = (raw: WebSocket.RawData): void => {
      try {
        const frame = JSON.parse(String(raw)) as {
          id?: unknown;
          result?: { success?: unknown };
          error?: unknown;
        };
        if (frame.id !== id) {
          return;
        }
        finish(frame.error === undefined && frame.result?.success === true);
      } catch {
        // 非 JSON 帧忽略
      }
    };
    const timer = setTimeout(() => finish(false), CLOSE_TIMEOUT_MS);
    timer.unref?.();
    socket.on('message', onMessage);
    try {
      socket.send(
        JSON.stringify({ id, method: 'Target.closeTarget', params: { targetId } }),
      );
    } catch {
      finish(false);
    }
  });
}

/**
 * 关闭陈旧空白 relay 标签。
 * 无标签、无浏览器级 WS 或关闭失败都返回失败计数，由调用方按重新探活结果决策。
 */
export async function reclaimStaleBlankRelayTabs(input: {
  /** relay HTTP 端点 */
  relayUrl: string;
  /** 已判定为陈旧空白的标签 */
  tabs: readonly RelayTabSnapshot[];
}): Promise<RelayReclaimResult> {
  const targets = input.tabs.filter(
    (tab): tab is RelayTabSnapshot & { id: string } =>
      typeof tab.id === 'string' && tab.id.length > 0,
  );
  if (targets.length === 0) {
    return { attempted: 0, closed: 0, failed: 0 };
  }
  const wsUrl = await readBrowserWebSocketUrl(input.relayUrl);
  if (!wsUrl) {
    return { attempted: targets.length, closed: 0, failed: targets.length };
  }
  const socket = await openSocket(wsUrl);
  if (!socket) {
    return { attempted: targets.length, closed: 0, failed: targets.length };
  }
  let seq = 0;
  const nextId = (): number => {
    seq += 1;
    return seq;
  };
  try {
    const results = await Promise.all(
      targets.map((tab) => closeTarget(socket, nextId, tab.id)),
    );
    const closed = results.filter(Boolean).length;
    return { attempted: targets.length, closed, failed: targets.length - closed };
  } finally {
    socket.terminate();
  }
}
