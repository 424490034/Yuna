/**
 * DAP 空闲会话池
 *
 * 口径：
 * - 以启动签名（适配器/命令/工作区/目标/启动参数）为键复用已握手会话；
 * - 引用计数保护在用会话，空闲条目按 TTL 回收，崩溃条目即时剔除；
 * - 池内只持有仍存活的宿主，条目淘汰时统一释放 socket/监听器/定时器。
 */

/** 可池化宿主最小契约 */
export interface DapPoolHost {
  /** 是否仍在运行 */
  readonly alive: boolean;
  /** 释放宿主（进程/套接字/监听器） */
  dispose: () => void;
}

/** 空闲会话保留时长（毫秒） */
export const DAP_IDLE_SESSION_TTL_MS = 60_000;

/** 崩溃巡检间隔（毫秒） */
export const DAP_IDLE_SESSION_SWEEP_MS = 5_000;

/** 池化条目 */
export interface DapPoolEntry<T extends DapPoolHost, P extends object> {
  /** 启动签名 */
  signature: string;
  /** 宿主 */
  host: T;
  /** 复用载荷 */
  payload: P;
  /** 首次入池时间 */
  createdAt: number;
  /** 最近使用时间 */
  lastUsedAt: number;
  /** 引用计数（在用租约数） */
  refCount: number;
  /** TTL 定时器 */
  timer?: NodeJS.Timeout;
}

/** 条目回收原因 */
export type DapPoolDiscardReason =
  | 'ttl'
  | 'crash'
  | 'replaced'
  | 'fallback'
  | 'session-dispose'
  | 'shutdown'
  | 'manual';

/** 条目回收事件 */
export interface DapPoolDiscardEvent<T extends DapPoolHost, P extends object> {
  /** 启动签名 */
  signature: string;
  /** 回收原因 */
  reason: DapPoolDiscardReason;
  /** 被回收条目 */
  entry: DapPoolEntry<T, P>;
}

/** 池选项 */
export interface DapSessionPoolOptions<T extends DapPoolHost, P extends object> {
  /** 空闲保留时长（毫秒） */
  ttlMs?: number;
  /** 崩溃巡检间隔（毫秒） */
  sweepMs?: number;
  /** 时钟（测试注入） */
  now?: () => number;
  /** 条目回收回调（观测/测试） */
  onDiscard?: (event: DapPoolDiscardEvent<T, P>) => void;
}

/** 入池输入 */
export interface DapPoolParkInput<T extends DapPoolHost, P extends object> {
  /** 启动签名 */
  signature: string;
  /** 宿主 */
  host: T;
  /** 复用载荷 */
  payload: P;
}

/**
 * 稳定序列化：对象键排序、跳过 undefined，保证等价配置得到同一签名。
 * @param value 任意可序列化值
 * @returns 稳定字符串
 */
function stableSerialize(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value
      .map((item) => (item === undefined ? 'null' : stableSerialize(item)))
      .join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key])}`)
      .join(',')}}`;
  }
  return 'null';
}

/**
 * 归一签名路径：统一斜杠，Windows 下大小写不敏感。
 * @param value 原始路径
 * @returns 归一后的路径
 */
function normalizeSignaturePath(value: string): string {
  const unified = value.replace(/\\/g, '/');
  return process.platform === 'win32' ? unified.toLowerCase() : unified;
}

/** 启动签名输入 */
export interface DapSessionSignatureInput {
  /** 适配器标识 */
  adapterId: string;
  /** 适配器命令 */
  command: string;
  /** 启动参数 */
  args: readonly string[];
  /** 工作目录 */
  cwd: string;
  /** 调试目标 */
  program: string;
  /** 传输模式 */
  transport?: string;
  /** 完整 launch 载荷 */
  launch?: Record<string, unknown>;
}

/**
 * 构建会话复用签名：配置/工作区/适配器/启动参数任一变化即视为不同会话。
 * @param input 签名输入
 * @returns 稳定签名
 */
export function buildDapSessionSignature(input: DapSessionSignatureInput): string {
  return stableSerialize({
    adapter: input.adapterId,
    command: normalizeSignaturePath(input.command),
    args: [...input.args],
    cwd: normalizeSignaturePath(input.cwd),
    program: normalizeSignaturePath(input.program),
    transport: input.transport ?? 'stdio',
    launch: input.launch ?? {},
  });
}

/** 空闲会话池 */
export class DapSessionPool<T extends DapPoolHost, P extends object> {
  /** 签名 → 条目 */
  private readonly entries = new Map<string, DapPoolEntry<T, P>>();
  /** 空闲保留时长 */
  private readonly ttlMs: number;
  /** 崩溃巡检间隔 */
  private readonly sweepMs: number;
  /** 时钟 */
  private readonly now: () => number;
  /** 条目回收回调 */
  private readonly onDiscard: ((event: DapPoolDiscardEvent<T, P>) => void) | undefined;
  /** 巡检定时器 */
  private sweepTimer: NodeJS.Timeout | undefined;

  /**
   * @param options 池选项
   */
  constructor(options: DapSessionPoolOptions<T, P> = {}) {
    this.ttlMs = options.ttlMs ?? DAP_IDLE_SESSION_TTL_MS;
    this.sweepMs = options.sweepMs ?? DAP_IDLE_SESSION_SWEEP_MS;
    this.now = options.now ?? (() => Date.now());
    this.onDiscard = options.onDiscard;
  }

  /** 当前池条目数 */
  size(): number {
    return this.entries.size;
  }

  /** 当前无租约的空闲条目数 */
  idleSize(): number {
    let idle = 0;
    for (const entry of this.entries.values()) {
      if (entry.refCount === 0) {
        idle += 1;
      }
    }
    return idle;
  }

  /** 全部签名（观测用） */
  signatures(): string[] {
    return [...this.entries.keys()];
  }

  /**
   * 将已握手宿主放入空闲池（引用计数从 0 开始）。
   * @param input 入池输入
   * @returns 入池条目；宿主已死亡返回 undefined
   */
  park(input: DapPoolParkInput<T, P>): DapPoolEntry<T, P> | undefined {
    if (!input.host.alive) {
      return undefined;
    }
    const existing = this.entries.get(input.signature);
    if (existing && existing.host !== input.host) {
      // info 同签名仅保留最新宿主，旧宿主立即回收避免进程堆积
      this.discard(existing, 'replaced');
    }
    const at = this.now();
    const entry: DapPoolEntry<T, P> = {
      signature: input.signature,
      host: input.host,
      payload: input.payload,
      createdAt: existing?.createdAt ?? at,
      lastUsedAt: at,
      refCount: 0,
    };
    this.entries.set(input.signature, entry);
    this.armTtl(entry);
    this.ensureSweepTimer();
    return entry;
  }

  /**
   * 取得匹配签名的空闲会话租约（引用计数 +1）。
   * @param signature 启动签名
   * @returns 条目；无匹配或宿主已崩溃返回 undefined
   */
  acquire(signature: string): DapPoolEntry<T, P> | undefined {
    const entry = this.entries.get(signature);
    if (!entry) {
      return undefined;
    }
    if (!entry.host.alive) {
      this.discard(entry, 'crash');
      return undefined;
    }
    entry.refCount += 1;
    entry.lastUsedAt = this.now();
    this.clearTtl(entry);
    return entry;
  }

  /**
   * 归还在用条目（引用计数 -1），归零后重新计入 TTL。
   * @param entry 条目
   * @param patch 需要刷新的复用载荷
   */
  release(entry: DapPoolEntry<T, P>, patch?: Partial<P>): void {
    if (this.entries.get(entry.signature) !== entry) {
      return;
    }
    if (patch) {
      entry.payload = { ...entry.payload, ...patch };
    }
    entry.refCount = Math.max(0, entry.refCount - 1);
    entry.lastUsedAt = this.now();
    if (entry.refCount === 0) {
      this.armTtl(entry);
    }
  }

  /**
   * 丢弃条目并释放宿主。
   * @param entry 条目
   * @param reason 回收原因
   */
  discard(entry: DapPoolEntry<T, P>, reason: DapPoolDiscardReason = 'manual'): void {
    if (this.entries.get(entry.signature) === entry) {
      this.entries.delete(entry.signature);
    }
    this.clearTtl(entry);
    entry.host.dispose();
    this.onDiscard?.({ signature: entry.signature, reason, entry });
    if (this.entries.size === 0) {
      this.stopSweepTimer();
    }
  }

  /**
   * 巡检：剔除崩溃宿主与超时空闲条目。
   * @param now 当前时间
   * @returns 回收条目数
   */
  sweep(now = this.now()): number {
    let removed = 0;
    for (const entry of [...this.entries.values()]) {
      if (!entry.host.alive) {
        this.discard(entry, 'crash');
        removed += 1;
        continue;
      }
      if (entry.refCount === 0 && now - entry.lastUsedAt >= this.ttlMs) {
        this.discard(entry, 'ttl');
        removed += 1;
      }
    }
    return removed;
  }

  /** 释放全部条目并停止巡检 */
  disposeAll(): void {
    for (const entry of [...this.entries.values()]) {
      this.discard(entry, 'shutdown');
    }
    this.stopSweepTimer();
  }

  /** 重置条目 TTL（引用计数大于 0 时延后到释放） */
  private armTtl(entry: DapPoolEntry<T, P>): void {
    this.clearTtl(entry);
    if (entry.refCount > 0) {
      return;
    }
    const remaining = Math.max(0, this.ttlMs - (this.now() - entry.lastUsedAt));
    const timer = setTimeout(() => {
      entry.timer = undefined;
      if (this.entries.get(entry.signature) !== entry) {
        return;
      }
      if (entry.refCount > 0) {
        this.armTtl(entry);
        return;
      }
      this.discard(entry, 'ttl');
    }, remaining);
    timer.unref?.();
    entry.timer = timer;
  }

  /** 清除条目 TTL 定时器 */
  private clearTtl(entry: DapPoolEntry<T, P>): void {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
    }
  }

  /** 确保崩溃巡检定时器已启动（不阻止进程退出） */
  private ensureSweepTimer(): void {
    if (this.sweepTimer) {
      return;
    }
    this.sweepTimer = setInterval(() => {
      this.sweep();
    }, this.sweepMs);
    this.sweepTimer.unref?.();
  }

  /** 停止崩溃巡检定时器 */
  private stopSweepTimer(): void {
    if (!this.sweepTimer) {
      return;
    }
    clearInterval(this.sweepTimer);
    this.sweepTimer = undefined;
  }
}
