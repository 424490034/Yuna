/**
 * SSH 连接池策略
 *
 * 口径：
 * - 只管理连接生命周期与配额，不建立真实套接字（传输由调用方注入）；
 * - 同一目标（用户 + 主机 + 端口）受并发上限约束，空闲连接按阈值回收；
 * - 断链后按指数退避给出重连延迟，成功使用一次即重置退避。
 */

/** 连接目标 */
export interface SshTarget {
  /** 主机名或地址 */
  host: string;
  /** 端口 */
  port?: number;
  /** 登录用户 */
  user: string;
}

/** 池选项 */
export interface SshPoolOptions {
  /** 单目标并发上限 */
  maxPerTarget?: number;
  /** 空闲回收阈值（毫秒） */
  idleEvictionMs?: number;
  /** 重连基础延迟（毫秒） */
  reconnectBaseMs?: number;
  /** 重连延迟上限（毫秒） */
  reconnectMaxMs?: number;
  /** 抖动函数（缺省不加抖动） */
  jitter?: (baseMs: number) => number;
}

/** 连接状态 */
export type SshConnectionState = 'idle' | 'busy' | 'broken';

/** 连接记录 */
export interface SshConnection {
  /** 连接编号 */
  id: string;
  /** 目标键 */
  key: string;
  /** 状态 */
  state: SshConnectionState;
  /** 创建时间 */
  createdAt: number;
  /** 最近使用时间 */
  lastUsedAt: number;
  /** 连续失败次数 */
  failures: number;
}

/** 租约 */
export interface SshLease {
  /** 连接编号 */
  connectionId: string;
  /** 目标键 */
  key: string;
}

/** 池统计 */
export interface SshPoolStats {
  /** 总数 */
  total: number;
  /** 空闲数 */
  idle: number;
  /** 占用数 */
  busy: number;
  /** 断链数 */
  broken: number;
}

/** 连接池 */
export interface SshPool {
  /** 申请连接（无空闲则新建，达上限返回 undefined） */
  acquire(target: SshTarget, now?: number): SshLease | undefined;
  /** 归还连接 */
  release(connectionId: string | undefined, now?: number): void;
  /** 标记断链并移出池 */
  markBroken(connectionId: string, now?: number): void;
  /** 心跳保活 */
  keepAlive(connectionId: string, now?: number): void;
  /** 回收空闲超时连接，返回被关闭的连接编号 */
  evictIdle(now?: number): string[];
  /** 读取重连延迟 */
  nextRetryDelay(connectionId: string): number;
  /** 按目标读取重连延迟（断链后连接已移出池，按目标键退避） */
  nextRetryDelayForTarget(target: SshTarget): number;
  /** 读取统计 */
  stats(key?: string): SshPoolStats;
  /** 读取连接 */
  get(connectionId: string): SshConnection | undefined;
}

/** 默认并发上限 */
const DEFAULT_MAX_PER_TARGET = 4;

/** 默认空闲回收阈值 */
const DEFAULT_IDLE_EVICTION_MS = 10 * 60 * 1000;

/** 默认重连基础延迟 */
const DEFAULT_RECONNECT_BASE_MS = 500;

/** 默认重连上限 */
const DEFAULT_RECONNECT_MAX_MS = 30 * 1000;

/** 目标键 */
export function sshTargetKey(target: SshTarget): string {
  return `${target.user}@${target.host}:${target.port ?? 22}`;
}

/**
 * 创建 SSH 连接池
 *
 * @param options 池选项
 * @returns 连接池
 */
export function createSshPool(options: SshPoolOptions = {}): SshPool {
  const maxPerTarget = Math.max(1, options.maxPerTarget ?? DEFAULT_MAX_PER_TARGET);
  const idleEvictionMs = options.idleEvictionMs ?? DEFAULT_IDLE_EVICTION_MS;
  const reconnectBaseMs = options.reconnectBaseMs ?? DEFAULT_RECONNECT_BASE_MS;
  const reconnectMaxMs = options.reconnectMaxMs ?? DEFAULT_RECONNECT_MAX_MS;
  const jitter = options.jitter;

  const connections = new Map<string, SshConnection>();
  const failureCounters = new Map<string, number>();
  let idSeed = 0;

  /** 按目标列出连接 */
  const listByKey = (key: string): SshConnection[] =>
    [...connections.values()].filter((connection) => connection.key === key);

  /** 新建连接 */
  const create = (key: string, now: number): SshConnection => {
    idSeed += 1;
    const connection: SshConnection = {
      id: `ssh-${idSeed}`,
      key,
      state: 'idle',
      createdAt: now,
      lastUsedAt: now,
      failures: 0,
    };
    connections.set(connection.id, connection);
    return connection;
  };

  /** 申请连接 */
  const acquire = (target: SshTarget, now = Date.now()): SshLease | undefined => {
    const key = sshTargetKey(target);
    const existing = listByKey(key);
    const idle = existing.find((connection) => connection.state === 'idle');
    if (idle) {
      idle.state = 'busy';
      idle.lastUsedAt = now;
      return { connectionId: idle.id, key };
    }
    if (existing.length >= maxPerTarget) return undefined;
    const created = create(key, now);
    created.state = 'busy';
    return { connectionId: created.id, key };
  };

  /** 归还连接 */
  const release = (connectionId: string | undefined, now = Date.now()): void => {
    if (!connectionId) return;
    const connection = connections.get(connectionId);
    if (!connection || connection.state === 'broken') return;
    connection.state = 'idle';
    connection.lastUsedAt = now;
    connection.failures = 0;
    failureCounters.set(connection.key, 0);
  };

  /** 标记断链 */
  const markBroken = (connectionId: string, now = Date.now()): void => {
    const connection = connections.get(connectionId);
    if (!connection) return;
    connection.state = 'broken';
    connection.lastUsedAt = now;
    connection.failures += 1;
    failureCounters.set(connection.key, (failureCounters.get(connection.key) ?? 0) + 1);
    connections.delete(connectionId);
  };

  /** 心跳保活 */
  const keepAlive = (connectionId: string, now = Date.now()): void => {
    const connection = connections.get(connectionId);
    if (!connection) return;
    connection.lastUsedAt = now;
  };

  /** 回收空闲连接 */
  const evictIdle = (now = Date.now()): string[] => {
    const closed: string[] = [];
    for (const connection of connections.values()) {
      if (connection.state !== 'idle') continue;
      if (now - connection.lastUsedAt < idleEvictionMs) continue;
      connections.delete(connection.id);
      closed.push(connection.id);
    }
    return closed;
  };

  /** 读取重连延迟 */
  const nextRetryDelay = (connectionId: string): number => {
    const connection = connections.get(connectionId);
    const key = connection?.key ?? connectionId;
    const attempt = Math.max(1, failureCounters.get(key) ?? 1);
    const delay = Math.min(reconnectMaxMs, reconnectBaseMs * 2 ** (attempt - 1));
    return jitter ? jitter(delay) : delay;
  };

  /** 按目标读取重连延迟（不依赖连接是否仍在池内） */
  const nextRetryDelayForTarget = (target: SshTarget): number => {
    const key = sshTargetKey(target);
    const attempt = Math.max(1, failureCounters.get(key) ?? 1);
    const delay = Math.min(reconnectMaxMs, reconnectBaseMs * 2 ** (attempt - 1));
    return jitter ? jitter(delay) : delay;
  };

  /** 读取统计 */
  const stats = (key?: string): SshPoolStats => {
    const source = key ? listByKey(key) : [...connections.values()];
    return {
      total: source.length,
      idle: source.filter((connection) => connection.state === 'idle').length,
      busy: source.filter((connection) => connection.state === 'busy').length,
      broken: source.filter((connection) => connection.state === 'broken').length,
    };
  };

  return {
    acquire,
    release,
    markBroken,
    keepAlive,
    evictIdle,
    nextRetryDelay,
    nextRetryDelayForTarget,
    stats,
    get: (connectionId) => {
      const connection = connections.get(connectionId);
      return connection ? { ...connection } : undefined;
    },
  };
}
