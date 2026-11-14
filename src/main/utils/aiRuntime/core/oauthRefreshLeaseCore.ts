/**
 * OAuth 刷新跨进程租约核心。
 *
 * 口径：
 * - 租约文件以独占方式原子创建（O_CREAT|O_EXCL），只记录归属与过期时间，不落任何凭证；
 * - 租约到期即可被其他进程接管；释放只删除自己持有的租约，接管后旧持有者释放不误删；
 * - 获取失败按轮询等待，超过等待窗口返回 skipped，由调用方沿用旧凭证。
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';

/** 默认租约有效期（毫秒） */
const DEFAULT_TTL_MS = 120_000;

/** 默认等待他进程释放的窗口（毫秒） */
const DEFAULT_WAIT_MS = 15_000;

/** 默认轮询间隔（毫秒） */
const DEFAULT_POLL_MS = 100;

/** 租约获取参数 */
export interface OAuthRefreshLeaseOptions {
  /** 租约目录（多进程共享） */
  directory: string;
  /** 租约键（同一凭证使用同一键） */
  key: string;
  /** 租约有效期 */
  ttlMs?: number;
  /** 等待窗口 */
  waitMs?: number;
  /** 轮询间隔 */
  pollMs?: number;
  /** 当前时间（测试注入） */
  now?: () => number;
  /** 进程号（测试注入） */
  pid?: number;
}

/** 租约持有上下文 */
export interface OAuthRefreshLeaseContext {
  /** 当前进程是否仍持有该租约 */
  isHeld(): boolean;
}

/** 租约持有句柄 */
export interface OAuthRefreshLeaseHandle extends OAuthRefreshLeaseContext {
  /** 租约键 */
  readonly key: string;
  /** 本次持有标识 */
  readonly ownerToken: string;
  /** 租约到期时间 */
  readonly expiresAt: number;
  /** 释放租约（仅删除自己持有的文件） */
  release(): void;
}

/** 带租约执行参数 */
export interface OAuthRefreshLeaseRunOptions<T> extends OAuthRefreshLeaseOptions {
  /** 持租约期间执行的任务 */
  task: (context: OAuthRefreshLeaseContext) => Promise<T>;
}

/** 带租约执行结果 */
export type OAuthRefreshLeaseRunResult<T> =
  | { status: 'executed'; value: T }
  | { status: 'skipped'; reason: 'busy' | 'unavailable' };

/** 租约文件内容 */
interface LeaseRecord {
  key: string;
  ownerToken: string;
  pid: number;
  acquiredAt: number;
  expiresAt: number;
}

/** 判断是否为指定 errno 错误 */
function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === code
  );
}

/** 计算租约文件名（键哈希避免非法字符） */
function leaseFileName(key: string): string {
  return `${createHash('sha256').update(key).digest('hex').slice(0, 24)}.lease`;
}

/** 读取租约文件；缺失或内容非法返回 null */
function readLease(file: string): LeaseRecord | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const value = parsed as Record<string, unknown>;
    if (
      typeof value.key !== 'string' ||
      typeof value.ownerToken !== 'string' ||
      typeof value.pid !== 'number' ||
      typeof value.acquiredAt !== 'number' ||
      typeof value.expiresAt !== 'number'
    ) {
      return null;
    }
    return {
      key: value.key,
      ownerToken: value.ownerToken,
      pid: value.pid,
      acquiredAt: value.acquiredAt,
      expiresAt: value.expiresAt,
    };
  } catch {
    return null;
  }
}

/** 删除租约文件（忽略缺失） */
function safeUnlink(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    /* 已被其他进程接管或删除，忽略 */
  }
}

/** 原子创建租约文件；已存在返回 false */
function tryCreateLease(file: string, record: LeaseRecord): boolean {
  try {
    writeFileSync(file, JSON.stringify(record), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    return true;
  } catch (error) {
    if (isErrnoCode(error, 'EEXIST')) return false;
    throw error;
  }
}

/** 等待指定毫秒 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 创建持有句柄 */
function createHandle(
  file: string,
  record: LeaseRecord,
  now: () => number,
): OAuthRefreshLeaseHandle {
  // info 归属与有效期同时校验：过期后旧持有者不再视为持有，避免接管后误写
  const isHeld = (): boolean => {
    const current = readLease(file);
    return current?.ownerToken === record.ownerToken && current.expiresAt > now();
  };
  return {
    key: record.key,
    ownerToken: record.ownerToken,
    expiresAt: record.expiresAt,
    isHeld,
    release: () => {
      if (isHeld()) safeUnlink(file);
    },
  };
}

/**
 * 获取跨进程刷新租约；等待窗口内未获取返回 null。
 * @param options 租约参数
 * @returns 租约句柄或 null
 */
export async function acquireOAuthRefreshLease(
  options: OAuthRefreshLeaseOptions,
): Promise<OAuthRefreshLeaseHandle | null> {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const waitMs = options.waitMs ?? DEFAULT_WAIT_MS;
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  mkdirSync(options.directory, { recursive: true, mode: 0o700 });
  const file = path.join(options.directory, leaseFileName(options.key));
  const deadline = now() + waitMs;
  // info 过期回收允许有限次重试（回收失败时防死循环）
  let reclaimAttempts = 0;

  for (;;) {
    const record: LeaseRecord = {
      key: options.key,
      ownerToken: `${options.pid ?? process.pid}-${now()}-${createHash('sha256')
        .update(`${Math.random()}`)
        .digest('hex')
        .slice(0, 12)}`,
      pid: options.pid ?? process.pid,
      acquiredAt: now(),
      expiresAt: now() + ttlMs,
    };
    if (tryCreateLease(file, record)) return createHandle(file, record, now);

    const existing = readLease(file);
    // info 过期或损坏租约：回收后立即重试（原子创建仍决定唯一胜者）
    if (!existing || existing.expiresAt <= now()) {
      safeUnlink(file);
      reclaimAttempts += 1;
      if (reclaimAttempts > 3) return null;
      continue;
    }
    if (now() >= deadline) return null;
    await sleep(pollMs);
  }
}

/**
 * 获取租约后执行刷新任务；未获取到租约时不执行任务。
 * @param options 任务与租约参数
 * @returns 执行结果或跳过原因
 */
export async function runOAuthRefreshWithLease<T>(
  options: OAuthRefreshLeaseRunOptions<T>,
): Promise<OAuthRefreshLeaseRunResult<T>> {
  let handle: OAuthRefreshLeaseHandle | null;
  try {
    handle = await acquireOAuthRefreshLease(options);
  } catch {
    // info 租约目录不可用：交由调用方决定是否退化执行
    return { status: 'skipped', reason: 'unavailable' };
  }
  if (!handle) return { status: 'skipped', reason: 'busy' };
  try {
    const value = await options.task(handle);
    return { status: 'executed', value };
  } finally {
    handle.release();
  }
}
