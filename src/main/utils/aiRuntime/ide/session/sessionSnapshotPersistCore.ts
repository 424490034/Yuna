// info 会话快照持久化核心：整份快照原子写（临时文件 + fsync + 重命名）、崩溃恢复与防抖异步落盘
// info 旧路径保留：legacy 模式仍走调用方原有同步落盘，仅由环境开关切换
import * as fs from 'node:fs';
import * as path from 'node:path';
import { stringifyJsonAsync } from '../chat/stringifyJsonAsync';

// info 快照持久化模式：atomic=临时文件原子替换；legacy=旧同步落盘路径
export type SessionSnapshotPersistMode = 'atomic' | 'legacy';

// info 模式切换环境变量（值为 legacy/off/0/false 时回退旧路径）
export const SESSION_SNAPSHOT_PERSIST_ENV = 'YUNA_SESSION_SNAPSHOT_PERSIST';

// info 快照落盘信封（保留版本与落盘时刻，供恢复与诊断）
export interface SessionSnapshotEnvelope<T> {
  // info 信封版本
  v: number;
  // info 落盘时刻（毫秒）
  savedAt: number;
  // info 快照载荷
  payload: T;
}

// info 临时文件前缀（崩溃恢复时按前缀扫描同目录残留）
const TEMP_SUFFIX_PREFIX = '.tmp-';

// info 重命名可重试错误码：Windows 上目标文件被杀软扫描/短暂占用时 rename 抛 EPERM/EBUSY/EACCES
const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
// info rename 重试次数与线性退避基数（毫秒）
const RENAME_RETRY_ATTEMPTS = 6;
const RENAME_RETRY_BASE_DELAY_MS = 20;

/** 判断重命名错误是否属于可重试的瞬时占用（非权限缺失类持久错误） */
function isRetryableRenameError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && RETRYABLE_RENAME_CODES.has(code);
}

/** 同步退避（仅 shutdown/flush 同步路径使用，短阻塞可接受） */
function sleepSync(ms: number): void {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    // info 环境不支持 Atomics.wait 时不退避，直接进入下一次尝试
  }
}

/** 同步原子替换：瞬时占用（EPERM/EBUSY/EACCES）线性退避重试，耗尽后抛出 */
export function renameSyncWithRetry(
  tmp: string,
  file: string,
  rename: (from: string, to: string) => void = (from, to) => fs.renameSync(from, to),
): void {
  for (let attempt = 0; ; attempt += 1) {
    try {
      rename(tmp, file);
      return;
    } catch (error) {
      if (attempt >= RENAME_RETRY_ATTEMPTS - 1 || !isRetryableRenameError(error)) {
        throw error;
      }
      sleepSync(RENAME_RETRY_BASE_DELAY_MS * (attempt + 1));
    }
  }
}

/** 异步原子替换：瞬时占用线性退避重试，耗尽后抛出 */
export async function renameWithRetry(
  tmp: string,
  file: string,
  rename: (from: string, to: string) => Promise<void> = (from, to) =>
    fs.promises.rename(from, to),
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(tmp, file);
      return;
    } catch (error) {
      if (attempt >= RENAME_RETRY_ATTEMPTS - 1 || !isRetryableRenameError(error)) {
        throw error;
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, RENAME_RETRY_BASE_DELAY_MS * (attempt + 1));
      });
    }
  }
}

/**
 * 解析快照持久化模式。
 * 显式环境变量优先；测试环境缺省回退旧路径，避免共享临时目录跨用例串味。
 * @param env 环境变量读取源（测试可注入）
 * @returns 快照持久化模式
 */
export function resolveSessionSnapshotPersistMode(
  env: NodeJS.ProcessEnv = process.env,
): SessionSnapshotPersistMode {
  const raw = env[SESSION_SNAPSHOT_PERSIST_ENV]?.trim().toLowerCase();
  if (raw === 'atomic') {
    return 'atomic';
  }
  if (raw === 'legacy' || raw === 'off' || raw === '0' || raw === 'false') {
    return 'legacy';
  }
  // info 测试环境缺省旧路径：单测共享 userData 临时目录，避免历史快照干扰
  if (env.NODE_ENV === 'test' || env.JEST_WORKER_ID !== undefined) {
    return 'legacy';
  }
  return 'atomic';
}

// info 生成同目录唯一临时文件名（含 pid/时刻/随机段，防并发写互踩）
function makeTempFilePath(file: string): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `${file}${TEMP_SUFFIX_PREFIX}${process.pid}-${Date.now()}-${random}`;
}

/**
 * 原子写入 JSON 文件（同步）：临时文件写完并 fsync 后重命名覆盖。
 * 失败时清理临时文件，主文件保持上一次完整内容。
 * @param file 目标文件路径
 * @param payload 可序列化载荷
 */
export function writeJsonFileAtomicSync(file: string, payload: unknown): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = makeTempFilePath(file);
  let fd: number | undefined;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, JSON.stringify(payload), 'utf8');
    // info 尽力 fsync：确保重命名前数据已落盘
    try {
      fs.fsyncSync(fd);
    } catch {
      // info 部分文件系统不支持 fsync：忽略，不阻断原子替换
    }
    fs.closeSync(fd);
    fd = undefined;
    renameSyncWithRetry(tmp, file);
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // info 关闭失败忽略：清理临时文件兜底
      }
    }
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // info 临时文件清理失败忽略
    }
    throw error;
  }
}

/**
 * 原子写入 JSON 文件（异步）：语义同同步版本，供防抖定时器调用。
 * @param file 目标文件路径
 * @param payload 可序列化载荷
 */
export async function writeJsonFileAtomicAsync(file: string, payload: unknown): Promise<void> {
  const dir = path.dirname(file);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmp = makeTempFilePath(file);
  try {
    const handle = await fs.promises.open(tmp, 'w');
    try {
      const serialized = await stringifyJsonAsync(payload);
      await handle.writeFile(serialized ?? 'null', 'utf8');
      try {
        await handle.sync();
      } catch {
        // info 部分文件系统不支持 fsync：忽略
      }
    } finally {
      await handle.close();
    }
    await renameWithRetry(tmp, file);
  } catch (error) {
    await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
    throw error;
  }
}

// info 尝试解析并校验单个候选文件（失败返回 null）
function tryReadJsonFile<T>(
  file: string,
  validate?: (value: unknown) => value is T,
): T | null {
  try {
    const text = fs.readFileSync(file, 'utf8');
    const parsed: unknown = JSON.parse(text);
    if (validate && !validate(parsed)) {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

/**
 * 读取 JSON 文件并做崩溃恢复：主文件缺失/损坏时按修改时间取最新可用临时文件。
 * 仅接受完整可解析的临时文件，半写文件自动跳过。
 * @param file 目标文件路径
 * @param validate 可选形状校验
 * @returns 恢复结果（含是否来自临时文件）；均不可用时 null
 */
export function readJsonFileWithRecovery<T>(
  file: string,
  validate?: (value: unknown) => value is T,
): { value: T; recoveredFromTemp: boolean } | null {
  const main = tryReadJsonFile(file, validate);
  if (main !== null) {
    return { value: main, recoveredFromTemp: false };
  }
  const dir = path.dirname(file);
  const prefix = `${path.basename(file)}${TEMP_SUFFIX_PREFIX}`;
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  // info 候选临时文件按修改时间倒序：优先恢复最近一次完整写入
  const candidates = names
    .filter((name) => name.startsWith(prefix))
    .map((name) => {
      const candidatePath = path.join(dir, name);
      try {
        return { candidatePath, mtimeMs: fs.statSync(candidatePath).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((item): item is { candidatePath: string; mtimeMs: number } => item !== null)
    .sort((left, right) => right.mtimeMs - left.mtimeMs);
  for (const candidate of candidates) {
    const value = tryReadJsonFile(candidate.candidatePath, validate);
    if (value !== null) {
      return { value, recoveredFromTemp: true };
    }
  }
  return null;
}

// info 快照持久化器接口（与既有防抖句柄同形，便于替换实现）
export interface SessionSnapshotPersist<T> {
  // info 提交最新值（重置防抖窗口）
  push: (value: T) => void;
  // info 立即同步落盘挂起值
  flush: () => void;
  // info 立即异步落盘挂起值
  flushAsync: () => Promise<void>;
  // info 丢弃挂起值并取消定时器
  cancel: () => void;
  // info 是否存在未落盘挂起值
  hasPending: () => boolean;
}

// info 快照持久化器选项
export interface SessionSnapshotPersistOptions<T> {
  // info 持久化模式
  mode: SessionSnapshotPersistMode;
  // info 解析目标文件（app 未就绪返回 null 时回退 legacy）
  resolveFile: () => string | null;
  // info 防抖窗口（毫秒）
  debounceMs: number;
  // info 旧路径落盘回调（legacy 模式或无目标文件时使用）
  legacyPersist: (value: T) => void;
  // info 落盘异常回调（仅留痕，不抛出）
  onError?: (error: unknown) => void;
  // info 落盘载荷投影钩子（可选）：写盘前对快照做投影（如剥离大字段），内存权威不受影响
  serialize?: (value: T) => unknown;
  // info 定时器创建注入（测试用）
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  // info 定时器清除注入（测试用）
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

/**
 * 创建快照持久化器：atomic 模式走防抖 + 原子写，legacy 模式直接调用旧回调。
 * 定时器到期的写盘为异步执行，写盘串行链保证落盘顺序。
 * @param options 持久化选项
 * @returns 快照持久化器
 */
export function createSessionSnapshotPersist<T>(
  options: SessionSnapshotPersistOptions<T>,
): SessionSnapshotPersist<T> {
  // info 挂起快照（同窗口多次 push 只保留最新值）
  let pending: { value: T } | null = null;
  // info 防抖定时器句柄
  let timer: ReturnType<typeof setTimeout> | null = null;
  // info 异步写盘串行链
  let writeChain: Promise<void> = Promise.resolve();
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle));

  // info 清除挂起定时器
  const clearPendingTimer = (): void => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  };

  // info 判断是否走原子路径（legacy 或目标文件缺失时回退旧回调）
  const atomicFile = (): string | null =>
    options.mode === 'atomic' ? options.resolveFile() : null;

  // info 组装落盘信封
  const buildEnvelope = (value: T): SessionSnapshotEnvelope<T> => ({
    v: 1,
    savedAt: Date.now(),
    payload: value,
  });

  // info 同步落盘（shutdown/关键点使用）
  const writeSync = (value: T): void => {
    const file = atomicFile();
    if (!file) {
      options.legacyPersist(value);
      return;
    }
    try {
      writeJsonFileAtomicSync(file, buildEnvelope(options.serialize ? (options.serialize(value) as T) : value));
    } catch (error) {
      options.onError?.(error);
    }
  };

  // info 异步落盘（防抖定时器/异步冲刷使用）
  const writeAsync = (value: T): Promise<void> => {
    const file = atomicFile();
    if (!file) {
      try {
        options.legacyPersist(value);
      } catch (error) {
        options.onError?.(error);
      }
      return Promise.resolve();
    }
    const run = writeChain.then(async () => {
      try {
        await writeJsonFileAtomicAsync(file, buildEnvelope(options.serialize ? (options.serialize(value) as T) : value));
      } catch (error) {
        options.onError?.(error);
      }
    });
    // info 串行链吞掉异常：单次失败不阻断后续落盘
    writeChain = run.catch(() => undefined);
    return run;
  };

  // info 定时器到期：取出挂起值异步落盘
  const onTimer = (): void => {
    timer = null;
    if (!pending) {
      return;
    }
    const value = pending.value;
    pending = null;
    void writeAsync(value);
  };

  return {
    push: (value: T) => {
      pending = { value };
      clearPendingTimer();
      timer = setTimer(onTimer, options.debounceMs);
      // info 定时器不阻止进程退出：退出前由显式 flush 兜底
      const handle = timer as { unref?: () => void };
      handle.unref?.();
    },
    flush: () => {
      clearPendingTimer();
      if (!pending) {
        return;
      }
      const value = pending.value;
      pending = null;
      writeSync(value);
    },
    flushAsync: () => {
      clearPendingTimer();
      if (!pending) {
        return writeChain;
      }
      const value = pending.value;
      pending = null;
      return writeAsync(value);
    },
    cancel: () => {
      clearPendingTimer();
      pending = null;
    },
    hasPending: () => pending !== null,
  };
}
