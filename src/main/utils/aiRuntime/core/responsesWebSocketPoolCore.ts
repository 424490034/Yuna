/**
 * responsesWebSocketPoolCore — Responses WebSocket 连接池与失败冷却
 *
 * 按「provider + 端点 + 模型 + 会话 + 鉴权指纹」维度池化物理连接：空闲窗口内复用，超时回收；
 * 连接失败进入冷却并累计连续失败，达到上限后该会话固定走 HTTP+SSE，
 * 避免对不可用端点反复重连形成风暴。
 */

import {
  ResponsesWebSocketConnection,
  type ResponsesSocketFactory,
} from './responsesWebSocketTransportCore';

// info 鉴权指纹计算独立成模块；此处重导出保持既有调用面
export { responsesWebSocketAuthFingerprint } from './responsesWebSocketAuthFingerprintCore';

/** 连接池条目（同一会话/模型维度） */
interface PoolEntry {
  /** 当前空闲连接（在途连接不入池） */
  connection?: ResponsesWebSocketConnection;
  /** 空闲回收定时器 */
  idleTimer?: NodeJS.Timeout;
  /** 连续建连失败次数（成功一次清零） */
  failures: number;
  /** 固定回退 HTTP+SSE（连续失败达上限后置位） */
  stickySse: boolean;
  /** 冷却截止时间（毫秒时间戳） */
  cooldownUntil: number;
}

/** 池化连接构造参数 */
export interface ResponsesWebSocketPoolOptions {
  /** socket 工厂 */
  createSocket: ResponsesSocketFactory;
  /** 建连超时 */
  connectTimeoutMs: number;
  /** 首帧超时 */
  firstEventTimeoutMs: number;
  /** 帧间空闲超时 */
  idleTimeoutMs: number;
  /** 空闲连接复用窗口（同时作为回收窗口） */
  idleReuseMs: number;
  /** 失败冷却时长 */
  cooldownMs: number;
  /** 连续失败达此次数后固定 HTTP+SSE */
  maxReconnect: number;
}

/** 单次取用所需的端点信息 */
export interface ResponsesWebSocketPoolSpec {
  /** WS(S) 端点 */
  url: string;
  /** 握手请求头 */
  headers: Record<string, string>;
}

/** 连接池键作用域（端点 + 模型 + 会话 + 鉴权指纹） */
export interface ResponsesWebSocketPoolScope {
  /** provider 标识（不同 provider 即使端点相同也不共享连接） */
  provider: string;
  /** WS(S) 端点 */
  url: string;
  /** 模型标识 */
  modelId: string;
  /** 会话标识 */
  sessionId: string;
  /** 鉴权指纹（provider + 账号 Key + 鉴权头变体的不可逆 hash） */
  authFingerprint: string;
}

/** 连接池键（provider + 端点 + 模型 + 会话 + 鉴权指纹） */
export function responsesWebSocketPoolKey(scope: ResponsesWebSocketPoolScope): string {
  return `${scope.provider}\u0000${scope.url}\u0000${scope.modelId}\u0000${scope.sessionId}\u0000${scope.authFingerprint}`;
}

/** 影响连接建立与失败裁决的参数指纹（变化时才重建连接） */
function poolOptionsFingerprint(options: ResponsesWebSocketPoolOptions): string {
  return [
    options.idleTimeoutMs,
    options.cooldownMs,
    options.maxReconnect,
    options.connectTimeoutMs,
    options.firstEventTimeoutMs,
  ].join('|');
}

/** Responses WebSocket 连接池 */
export class ResponsesWebSocketPool {
  #options: ResponsesWebSocketPoolOptions;
  #optionsFingerprint: string;
  readonly #entries = new Map<string, PoolEntry>();

  constructor(options: ResponsesWebSocketPoolOptions) {
    this.#options = options;
    this.#optionsFingerprint = poolOptionsFingerprint(options);
  }

  /**
   * 更新连接池参数：指纹变化时清空全部连接并替换参数，不变时保持既有连接。
   * @param options 最新连接池参数
   * @returns 是否发生参数变化并重建
   */
  configure(options: ResponsesWebSocketPoolOptions): boolean {
    const nextFingerprint = poolOptionsFingerprint(options);
    if (nextFingerprint === this.#optionsFingerprint) {
      return false;
    }
    this.closeAll();
    this.#options = options;
    this.#optionsFingerprint = nextFingerprint;
    return true;
  }

  /** 当前池内条目数（测试与诊断用） */
  get size(): number {
    return this.#entries.size;
  }

  /** 该会话当前是否允许尝试 WebSocket（未固定 SSE 且不在冷却期） */
  isAvailable(key: string, now = Date.now()): boolean {
    const entry = this.#entries.get(key);
    if (!entry) {
      return true;
    }
    return !entry.stickySse && now >= entry.cooldownUntil;
  }

  /** 取用连接：空闲健康连接复用，否则新建 */
  acquire(key: string, spec: ResponsesWebSocketPoolSpec): ResponsesWebSocketConnection {
    let entry = this.#entries.get(key);
    if (!entry) {
      entry = { failures: 0, stickySse: false, cooldownUntil: 0 };
      this.#entries.set(key, entry);
    }
    if (entry.idleTimer !== undefined) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = undefined;
    }
    const cached = entry.connection;
    if (cached) {
      // info 取出后即从空闲槽摘除，避免并发取用复用同一条在途连接
      entry.connection = undefined;
      if (cached.isHealthyForReuse()) {
        return cached;
      }
      cached.close('idle-expired');
    }
    const connection = new ResponsesWebSocketConnection({
      url: spec.url,
      headers: spec.headers,
      connectTimeoutMs: this.#options.connectTimeoutMs,
      firstEventTimeoutMs: this.#options.firstEventTimeoutMs,
      idleTimeoutMs: this.#options.idleTimeoutMs,
      idleReuseMs: this.#options.idleReuseMs,
      createSocket: this.#options.createSocket,
    });
    return connection;
  }

  /** 归还连接：健康连接入池并挂空闲回收，否则立即关闭 */
  release(key: string, connection: ResponsesWebSocketConnection, healthy: boolean): void {
    const entry = this.#entries.get(key);
    if (!entry) {
      connection.close('released');
      return;
    }
    if (!healthy || !connection.isHealthyForReuse()) {
      connection.close('released');
      return;
    }
    entry.connection = connection;
    const timer = setTimeout(() => {
      if (this.#entries.get(key)?.connection === connection) {
        this.#entries.delete(key);
      }
      connection.close('idle-expired');
    }, this.#options.idleReuseMs);
    timer.unref?.();
    entry.idleTimer = timer;
  }

  /** 记录一次失败：进入冷却，连续失败达上限后固定 SSE */
  recordFailure(key: string, now = Date.now()): void {
    const entry = this.#getOrCreate(key);
    entry.failures += 1;
    entry.cooldownUntil = now + this.#options.cooldownMs;
    if (entry.failures >= Math.max(1, this.#options.maxReconnect)) {
      entry.stickySse = true;
    }
  }

  /** 记录一次成功：清空失败计数与冷却 */
  recordSuccess(key: string): void {
    const entry = this.#entries.get(key);
    if (!entry) {
      return;
    }
    entry.failures = 0;
    entry.cooldownUntil = 0;
  }

  /** 清除指定会话的全部池状态（会话结束后调用） */
  closeKey(key: string): void {
    const entry = this.#entries.get(key);
    if (!entry) {
      return;
    }
    if (entry.idleTimer !== undefined) {
      clearTimeout(entry.idleTimer);
    }
    entry.connection?.close('released');
    this.#entries.delete(key);
  }

  /** 清空全部池状态 */
  closeAll(): void {
    for (const key of [...this.#entries.keys()]) {
      this.closeKey(key);
    }
  }

  /** 读取或创建条目 */
  #getOrCreate(key: string): PoolEntry {
    let entry = this.#entries.get(key);
    if (!entry) {
      entry = { failures: 0, stickySse: false, cooldownUntil: 0 };
      this.#entries.set(key, entry);
    }
    return entry;
  }
}

/** 进程级连接池单例（同一会话跨模型实例共享） */
let globalPool: ResponsesWebSocketPool | undefined;

/** 获取全局连接池（首次调用按参数创建，后续调用按最新参数重建或复用） */
export function getResponsesWebSocketPool(options: ResponsesWebSocketPoolOptions): ResponsesWebSocketPool {
  if (!globalPool) {
    globalPool = new ResponsesWebSocketPool(options);
  } else {
    globalPool.configure(options);
  }
  return globalPool;
}

/** 重置全局连接池（测试与会话清理用） */
export function resetResponsesWebSocketPool(): void {
  globalPool?.closeAll();
  globalPool = undefined;
}
