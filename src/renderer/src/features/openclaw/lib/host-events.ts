import { createHostEventSource } from './host-api';

let eventSource: EventSource | null = null;

const HOST_EVENT_TO_IPC_CHANNEL: Record<string, string> = {
  'gateway:status': 'gateway:status-changed',
  'gateway:error': 'gateway:error',
  'gateway:notification': 'gateway:notification',
  'gateway:chat-message': 'gateway:chat-message',
  'chat:runtime-event': 'chat:runtime-event',
  'gateway:binding-changed': 'gateway:binding-changed',
  'gateway:channel-status': 'gateway:channel-status',
  'gateway:exit': 'gateway:exit',
  'oauth:code': 'oauth:code',
  'oauth:success': 'oauth:success',
  'oauth:error': 'oauth:error',
  'channel:whatsapp-qr': 'channel:whatsapp-qr',
  'channel:whatsapp-success': 'channel:whatsapp-success',
  'channel:whatsapp-error': 'channel:whatsapp-error',
  'channel:wechat-qr': 'channel:wechat-qr',
  'channel:wechat-success': 'channel:wechat-success',
  'channel:wechat-error': 'channel:wechat-error',
  // ACP 事件推送（通道名与 acp-chat-service.ts 中 webContents.send 一致）
  'acp:session-update': 'chat:acp-session-update',
  'acp:permission-request': 'chat:acp-permission-request',
};

function getEventSource(): EventSource {
  if (!eventSource) {
    eventSource = createHostEventSource();
  }
  return eventSource;
}

function allowSseFallback(): boolean {
  try {
    return window.localStorage.getItem('yuanx:allow-sse-fallback') === '1';
  } catch {
    return false;
  }
}

export function subscribeHostEvent<T = unknown>(
  eventName: string,
  handler: (payload: T) => void,
): () => void {
  const ipc = window.electron?.ipcRenderer;
  const ipcChannel = HOST_EVENT_TO_IPC_CHANNEL[eventName];
  if (ipcChannel && ipc?.on && ipc?.off) {
    const listener = (payload: unknown) => {
      handler(payload as T);
    };
    const unsubscribe = ipc.on(ipcChannel, listener);
    if (typeof unsubscribe === 'function') {
      return unsubscribe;
    }
    return () => {
      ipc.off(ipcChannel, listener);
    };
  }

  if (!allowSseFallback()) {
    console.warn(`[host-events] no IPC mapping for event "${eventName}", SSE fallback disabled`);
    return () => {};
  }

  const source = getEventSource();
  const listener = (event: Event) => {
    const payload = JSON.parse((event as MessageEvent).data) as T;
    handler(payload);
  };
  source.addEventListener(eventName, listener);
  return () => {
    source.removeEventListener(eventName, listener);
  };
}

/**
 * Structured hostEvents adapter mirroring ClawX's hostApi.events.* surface.
 *
 * Each method is a convenience wrapper around subscribeHostEvent with a
 * prescriptive event name and typed callback.
 */
export const hostEvents = {
  onAcpSessionUpdate: (
    handler: (payload: unknown) => void,
  ): (() => void) => {
    return subscribeHostEvent('acp:session-update', handler);
  },
  onAcpPermissionRequest: (
    handler: (payload: unknown) => void,
  ): (() => void) => {
    return subscribeHostEvent('acp:permission-request', handler);
  },
  onGatewayChatMessage: (
    handler: (payload: unknown) => void,
  ): (() => void) => {
    return subscribeHostEvent('gateway:chat-message', handler);
  },
  onChatRuntimeEvent: (
    handler: (payload: unknown) => void,
  ): (() => void) => {
    return subscribeHostEvent('chat:runtime-event', handler);
  },
};
