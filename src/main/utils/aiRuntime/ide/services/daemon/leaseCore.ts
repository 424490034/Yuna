/**
 * leaseCore — 守护进程单实例租约（原子创建 + 持有者存活探测）。
 *
 * 锁文件以 O_EXCL 原子创建，避免“先检查再创建”的竞态；
 * 锁文件已存在时读取持有者 PID 并探测其存活状态，持有者已退出则接管锁文件。
 */
import * as fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import * as path from 'node:path';

/** 租约句柄 */
export type DaemonLeaseHandle = {
  /** 锁文件路径 */
  path: string;
  /** 持有者进程 PID */
  pid: number;
  /** 释放租约 */
  release(): Promise<void>;
};

/** 锁文件内容 */
type DaemonLeaseContent = {
  /** 持有者进程 PID */
  pid: number;
};

/** 锁文件状态 */
type DaemonLeaseState =
  /** 锁文件不存在 */
  | { kind: 'missing' }
  /** 锁文件存在但内容尚未写入 */
  | { kind: 'pending' }
  /** 锁文件内容损坏 */
  | { kind: 'invalid' }
  /** 锁文件记录了持有者 PID */
  | { kind: 'held'; pid: number };

/** 单次获取租约的最大尝试次数 */
const MAX_ACQUIRE_ATTEMPTS = 8;

/** 获取租约时的重试间隔（毫秒） */
const RETRY_DELAY_MS = 20;

/** 读取错误码（避免使用类型断言） */
function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  if (!('code' in error)) {
    return undefined;
  }
  // 错误对象上的 code 字段
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/** 等待指定时长 */
async function delay(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** 探测进程是否存活；无权限（EPERM）同样视为存活 */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // 忽略探测异常：仅 EPERM 表示进程存在但当前无权限
    return errorCodeOf(error) === 'EPERM';
  }
}

/** 以 O_EXCL 原子打开锁文件；文件已存在时返回 null */
async function openExclusive(filePath: string): Promise<FileHandle | null> {
  try {
    return await fs.open(filePath, 'wx', 0o600);
  } catch (error) {
    if (errorCodeOf(error) === 'EEXIST') {
      return null;
    }
    throw error;
  }
}

/** 原子创建锁文件并写入持有者 PID；文件已存在时返回 false */
async function tryCreateLeaseFile(leasePath: string): Promise<boolean> {
  // 原子打开得到的文件句柄
  const handle = await openExclusive(leasePath);
  if (handle === null) {
    return false;
  }
  // 写入锁文件的持有者信息
  const content: DaemonLeaseContent = { pid: process.pid };
  try {
    await handle.writeFile(JSON.stringify(content), 'utf8');
  } finally {
    await handle.close();
  }
  return true;
}

/** 从锁文件内容解析持有者 PID；内容损坏时返回 null */
function parseLeasePid(raw: string): number | null {
  try {
    // 解析后的锁文件内容
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    if (!('pid' in parsed)) {
      return null;
    }
    // 持有者 PID
    const pid: unknown = parsed.pid;
    if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
      return null;
    }
    return pid;
  } catch (_error) {
    // 忽略 JSON 解析失败：内容损坏的锁文件按失效处理
    return null;
  }
}

/** 读取锁文件状态 */
async function readLeaseState(leasePath: string): Promise<DaemonLeaseState> {
  // 锁文件原始内容
  let raw: string;
  try {
    raw = await fs.readFile(leasePath, 'utf8');
  } catch (error) {
    if (errorCodeOf(error) === 'ENOENT') {
      return { kind: 'missing' };
    }
    throw error;
  }
  if (raw.trim().length === 0) {
    return { kind: 'pending' };
  }
  // 锁文件记录的持有者 PID
  const pid = parseLeasePid(raw);
  if (pid === null) {
    return { kind: 'invalid' };
  }
  return { kind: 'held', pid };
}

/** 构造租约句柄 */
function buildLeaseHandle(leasePath: string): DaemonLeaseHandle {
  // 租约句柄
  const handle: DaemonLeaseHandle = {
    path: leasePath,
    pid: process.pid,
    release: async () => {
      await releaseDaemonLease(handle);
    },
  };
  return handle;
}

/**
 * 获取单实例租约。
 * 原子创建（O_EXCL）锁文件；已存在时探测持有者 PID 是否存活：
 * 存活 → 返回 null（他人持有）；死亡 → 接管（重写文件内容）。
 */
export async function acquireDaemonLease(leasePath: string): Promise<DaemonLeaseHandle | null> {
  await fs.mkdir(path.dirname(leasePath), { recursive: true });
  for (let attempt = 0; attempt < MAX_ACQUIRE_ATTEMPTS; attempt += 1) {
    // 是否由本进程原子创建成功
    const created = await tryCreateLeaseFile(leasePath);
    if (created) {
      return buildLeaseHandle(leasePath);
    }
    // 当前锁文件状态
    const state = await readLeaseState(leasePath);
    if (state.kind === 'held' && isProcessAlive(state.pid)) {
      return null;
    }
    if (state.kind === 'held' || state.kind === 'invalid') {
      // 持有者已退出或锁文件损坏：删除锁文件后重新原子创建
      await fs.rm(leasePath, { force: true });
    }
    await delay(RETRY_DELAY_MS);
  }
  return null;
}

/** 释放租约（删除锁文件） */
export async function releaseDaemonLease(handle: DaemonLeaseHandle): Promise<void> {
  // 释放前的锁文件状态
  const state = await readLeaseState(handle.path);
  if (state.kind === 'held' && state.pid !== handle.pid) {
    // 锁已被其他进程接管：保留对方锁文件
    return;
  }
  await fs.rm(handle.path, { force: true });
}
