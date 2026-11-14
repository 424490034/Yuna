/**
 * 可选 relay 客户端：只负责配置校验、连接状态与透明转发。
 * 未配置时完全不连接；连接失败也只影响 relay 状态，不阻塞本地房间。
 */
import { collabFail, collabOk, type CollabResult } from './types';
import { sealJson } from './cryptoCore';

/** relay 配置 */
export interface CollabRelayConfig {
  /** ws/wss 地址 */
  url: string;
  /** 可选访问令牌（不会拼进 URL） */
  token?: string;
}

/** relay 状态 */
export type CollabRelayStatus = 'disabled' | 'unsupported' | 'connecting' | 'connected' | 'error';

/** 可注入的 socket 抽象（测试不触网） */
export interface RelaySocketLike {
  /** 发送文本帧 */
  send(data: string): void;
  /** 关闭连接 */
  close(): void;
  /** 连接建立回调 */
  onopen: (() => void) | null;
  /** 连接关闭回调 */
  onclose: (() => void) | null;
  /** 连接错误回调 */
  onerror: (() => void) | null;
  /** 消息回调 */
  onmessage: ((event: { data: unknown }) => void) | null;
}

/** socket 工厂 */
export type RelaySocketFactory = (url: string) => RelaySocketLike;

/** 校验 relay 配置；空 URL 表示未启用 */
export function normalizeRelayConfig(input: { url?: unknown; token?: unknown }): CollabResult<CollabRelayConfig | undefined> {
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
  if (!rawUrl) {
    return collabOk(undefined);
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return collabFail('relay-invalid', 'relay 地址不是合法 URL');
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    return collabFail('relay-invalid', 'relay 地址必须使用 ws:// 或 wss://');
  }
  if (parsed.username || parsed.password) {
    return collabFail('relay-invalid', 'relay 地址不能携带账号信息');
  }
  if (parsed.protocol === 'ws:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
    return collabFail('relay-invalid', '非本机 relay 必须使用 wss://');
  }
  const token = typeof input.token === 'string' ? input.token.trim().slice(0, 512) : '';
  return collabOk({ url: parsed.toString(), ...(token ? { token } : {}) });
}

/** 使用全局 WebSocket 创建连接 */
function createDefaultSocket(url: string): RelaySocketLike | null {
  if (typeof WebSocket === 'undefined') {
    return null;
  }
  return new WebSocket(url) as unknown as RelaySocketLike;
}

/** relay 客户端 */
export class CollabRelayClient {
  private readonly config: CollabRelayConfig;
  private readonly socketFactory: RelaySocketFactory;
  private socket: RelaySocketLike | null = null;
  private currentStatus: CollabRelayStatus = 'disabled';
  private closed = false;

  constructor(config: CollabRelayConfig, socketFactory?: RelaySocketFactory) {
    this.config = config;
    this.socketFactory =
      socketFactory ??
      (url => {
        const socket = createDefaultSocket(url);
        if (!socket) {
          throw new Error('当前运行环境不支持 WebSocket');
        }
        return socket;
      });
  }

  /** 当前状态 */
  get status(): CollabRelayStatus {
    return this.currentStatus;
  }

  /** 建立连接；未配置时保持 disabled，不产生副作用 */
  connect(): CollabRelayStatus {
    if (this.closed) {
      return this.currentStatus;
    }
    if (this.currentStatus === 'connecting' || this.currentStatus === 'connected') {
      return this.currentStatus;
    }
    let socket: RelaySocketLike;
    try {
      socket = this.socketFactory(this.config.url);
    } catch {
      this.currentStatus = 'unsupported';
      return this.currentStatus;
    }
    this.socket = socket;
    this.currentStatus = 'connecting';
    socket.onopen = () => {
      if (this.closed) {
        return;
      }
      this.currentStatus = 'connected';
      if (this.config.token) {
        socket.send(JSON.stringify({ type: 'auth', token: this.config.token }));
      }
    };
    socket.onclose = () => {
      if (!this.closed) {
        this.currentStatus = 'error';
      }
    };
    socket.onerror = () => {
      if (!this.closed) {
        this.currentStatus = 'error';
      }
    };
    return this.currentStatus;
  }

  /** 转发协作帧；有房间密钥时 AES-GCM 密封，relay 只看到密文 */
  sendFrame(frame: unknown, key?: Buffer): boolean {
    if (!key) {
      return this.send({ type: 'frame', payload: JSON.stringify(frame) });
    }
    return this.send({ type: 'frame', sealed: true, payload: sealJson(key, frame) });
  }

  /** 发送 JSON 消息；未连接时返回 false */
  send(value: unknown): boolean {
    if (this.currentStatus !== 'connected' || !this.socket) {
      return false;
    }
    try {
      this.socket.send(JSON.stringify(value));
      return true;
    } catch {
      this.currentStatus = 'error';
      return false;
    }
  }

  /** 断开连接（幂等） */
  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.currentStatus = 'disabled';
    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onclose = null;
      this.socket.onerror = null;
      this.socket.onmessage = null;
      try {
        this.socket.close();
      } catch {
        // 关闭失败不影响本地功能
      }
      this.socket = null;
    }
  }

  /** 可对外展示的非敏感状态（不含 token 与完整 URL 查询串） */
  describe(): { enabled: boolean; status: CollabRelayStatus; origin: string } {
    let origin = '';
    try {
      const parsed = new URL(this.config.url);
      origin = `${parsed.protocol}//${parsed.host}`;
    } catch {
      origin = '';
    }
    return { enabled: true, status: this.currentStatus, origin };
  }
}

/** 未配置 relay 时的占位状态 */
export function relayDisabledStatus(): { enabled: false; status: 'disabled'; origin: '' } {
  return { enabled: false, status: 'disabled', origin: '' };
}
