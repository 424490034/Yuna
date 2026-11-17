/**
 * 协作设置默认值与归一化。
 * 设置只承载行为参数与可选 relay 地址，不保存任何房间密钥。
 */
import { userInfo } from 'node:os';
import { DEFAULT_REPLICATION_SHRINK_LIMITS } from './replicationShrinkCore';
import { DEFAULT_COLLAB_QUEUE_LIMITS } from './queueCore';
import { normalizeDisplayName } from './cryptoCore';
import { DEFAULT_OP_LOG_LIMITS } from './opLogCore';

/** 协作设置 */
export interface CollabSettings {
  /** guest 显示名默认值 */
  displayName: string;
  /** 可选 relay WebSocket 地址 */
  relayUrl: string;
  /** 可选 relay 访问令牌 */
  relayToken: string;
  /** guest 心跳超时清理毫秒数 */
  guestTimeoutMs: number;
  /** host 心跳超时结束房间毫秒数 */
  hostOfflineTimeoutMs: number;
  /** 新 guest 默认只读 */
  readOnlyDefault: boolean;
  /** guest 队列最大帧数 */
  maxQueueFrames: number;
  /** guest 队列最大字节数 */
  maxQueueBytes: number;
  /** op 日志最大条数 */
  maxOpLogOps: number;
  /** op 日志最大字节数 */
  maxOpLogBytes: number;
  /** 单条复制负载最大字节数 */
  maxReplicatedBytes: number;
}

/** 读取操作系统用户名作为显示名默认值 */
function defaultDisplayName(): string {
  try {
    return normalizeDisplayName(userInfo().username);
  } catch {
    return 'guest';
  }
}

/** 默认协作设置 */
export function defaultCollabSettings(): CollabSettings {
  return {
    displayName: defaultDisplayName(),
    relayUrl: '',
    relayToken: '',
    guestTimeoutMs: 2 * 60 * 1000,
    hostOfflineTimeoutMs: 2 * 60 * 1000,
    readOnlyDefault: true,
    maxQueueFrames: DEFAULT_COLLAB_QUEUE_LIMITS.maxFrames,
    maxQueueBytes: DEFAULT_COLLAB_QUEUE_LIMITS.maxBytes,
    maxOpLogOps: DEFAULT_OP_LOG_LIMITS.maxOps,
    maxOpLogBytes: DEFAULT_OP_LOG_LIMITS.maxBytes,
    maxReplicatedBytes: DEFAULT_REPLICATION_SHRINK_LIMITS.maxBytes,
  };
}

/** 读取有限数字并夹到区间 */
function readNumber(source: Record<string, unknown>, key: string, min: number, max: number, fallback: number): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(Math.max(Math.floor(value), min), max);
}

/** 读取布尔值并回落默认 */
function readBoolean(source: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = source[key];
  return typeof value === 'boolean' ? value : fallback;
}

/** 归一化外部传入的设置对象 */
export function normalizeCollabSettings(input: unknown): CollabSettings {
  const base = defaultCollabSettings();
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return base;
  }
  const source = input as Record<string, unknown>;
  return {
    displayName: normalizeDisplayName(source.displayName ?? base.displayName),
    relayUrl: typeof source.relayUrl === 'string' ? source.relayUrl.trim() : base.relayUrl,
    relayToken: typeof source.relayToken === 'string' ? source.relayToken.trim().slice(0, 512) : base.relayToken,
    guestTimeoutMs: readNumber(source, 'guestTimeoutMs', 10_000, 24 * 60 * 60 * 1000, base.guestTimeoutMs),
    hostOfflineTimeoutMs: readNumber(
      source,
      'hostOfflineTimeoutMs',
      10_000,
      24 * 60 * 60 * 1000,
      base.hostOfflineTimeoutMs,
    ),
    readOnlyDefault: readBoolean(source, 'readOnlyDefault', base.readOnlyDefault),
    maxQueueFrames: readNumber(source, 'maxQueueFrames', 1, 4096, base.maxQueueFrames),
    maxQueueBytes: readNumber(source, 'maxQueueBytes', 1024, 64 * 1024 * 1024, base.maxQueueBytes),
    maxOpLogOps: readNumber(source, 'maxOpLogOps', 1, 100_000, base.maxOpLogOps),
    maxOpLogBytes: readNumber(source, 'maxOpLogBytes', 1024, 64 * 1024 * 1024, base.maxOpLogBytes),
    maxReplicatedBytes: readNumber(
      source,
      'maxReplicatedBytes',
      1024,
      16 * 1024 * 1024,
      base.maxReplicatedBytes,
    ),
  };
}
