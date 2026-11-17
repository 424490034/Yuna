/**
 * webview 消息处理：来源校验与上行事件分发，以及宿主与 iframe 之间的基础工具。
 */

import { WEBVIEW_EVENT_KEY } from './webviewDocument';
import { isAllowedWebviewMessageOrigin } from '../../utils/webviewRegistry';

/** 消息处理目标 */
export interface WebviewMessageTarget {
  /** 目标 iframe */
  readonly iframe: HTMLIFrameElement;
  /** 允许的父窗口来源 */
  readonly parentOrigin: string;
  /** 收到内容消息 */
  onMessage(message: unknown): void;
  /** 收到状态变更 */
  onState(state: string | undefined): void;
  /** 收到聚焦 */
  onFocus(): void;
  /** 收到失焦 */
  onBlur(): void;
}

/** 生成 iframe 上行消息处理器（来源不匹配时直接丢弃） */
export function createWebviewMessageHandler(target: WebviewMessageTarget): (event: MessageEvent) => void {
  return (event: MessageEvent): void => {
    const contentWindow = target.iframe.contentWindow;
    if (!contentWindow || event.source !== contentWindow) {
      return;
    }
    if (
      !isAllowedWebviewMessageOrigin({
        origin: event.origin,
        source: event.source,
        expectedSource: contentWindow,
        allowedOrigins: [target.parentOrigin, 'null'],
      })
    ) {
      return;
    }
    const data = event.data;
    if (!data || typeof data !== 'object') {
      return;
    }
    const record = data as Record<string, unknown>;
    const eventName = record[WEBVIEW_EVENT_KEY];
    if (eventName === 'message') {
      target.onMessage(record.message);
      return;
    }
    if (eventName === 'state') {
      target.onState(typeof record.state === 'string' ? record.state : JSON.stringify(record.state));
      return;
    }
    if (eventName === 'focus') {
      target.onFocus();
      return;
    }
    if (eventName === 'blur') {
      target.onBlur();
    }
  };
}

/** 读取父窗口来源（file:// 场景返回 null 串） */
export function currentParentOrigin(): string {
  try {
    const origin = window.location.origin;
    return origin && origin !== 'null' ? origin : 'null';
  } catch {
    return 'null';
  }
}

/** 生成实例 id */
export function generateWebviewId(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* 环境不支持 randomUUID 时回退 */
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** JSON 状态解析（非法串按 undefined） */
export function parseWebviewState(raw: string | undefined): unknown {
  if (raw == null) {
    return undefined;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
