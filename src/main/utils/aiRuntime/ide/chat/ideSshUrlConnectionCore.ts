/**
 * ssh:// 连接管理器：按终端 SSH Profile 复用 SFTP 连接。
 *
 * 本仓库宿主基于 SFTP 客户端（无共享连接语义），由本模块提供 ssh:// 复用层：
 * 复用取向如下：
 * - 复用：同 Profile 的多次远端操作共用一条连接，在途引用计数防误关
 * - 空闲超时：无在途操作超过阈值即关闭，归还宿主连接池名额
 * - 失败重连：连接级错误丢弃复用连接，换新连接重试一次
 * - 单操作超时：15-30s 阈值收口本次调用，不判定连接失效
 * - 取消隔离：AbortSignal 只结算本次调用；不关闭共享连接，
 *   同一连接上的其他并发操作不因取消被连带中断（底层请求完成后丢弃结果）
 * - 进程退出清理：首个连接建立时注册一次性退出钩子，池内连接尽力关闭
 *
 * 远端 HOME 事实：宿主建连时以 SFTP 会话起始目录（`client.cwd()`）作为登录初始目录，
 * OpenSSH 的 sftp 会话起始于账号 HOME，故该目录即远端 HOME（按 Profile 缓存）。
 */
import {
	closeTerminalSftpConnection,
	openTerminalSftpConnection,
	type TerminalSftpProfileSnapshot,
} from '../terminal/terminalSftpService';
import {
	recordConnectionFailure,
	recordConnectionRecovery,
} from '../observability/connectionObservabilityCore';

/** 空闲关闭阈值（毫秒；无在途操作达到该时长即关闭复用连接） */
const SSH_URL_IDLE_CLOSE_MS = 5 * 60 * 1000;

/** 单操作超时阈值（毫秒；防远端挂死占住整条复用连接） */
const SSH_URL_OPERATION_TIMEOUT_MS = 25 * 1000;

/** 连接级错误特征（复用连接失效 → 丢弃后重连一次） */
const CONNECTION_LEVEL_ERROR_RE =
  /连接已断开|Connection closed|Connection lost|No response|Not connected|ECONNRESET|EPIPE|socket hang up/i;

/** 复用连接条目 */
interface PooledSshConnection {
  // info 宿主 SFTP 连接句柄 id
  connectionId: string;
  // info 最近一次使用时间戳（空闲判定基准）
  lastUsedAt: number;
  // info 在途操作引用计数（>0 时不回收）
  uses: number;
  // info 空闲回收定时器（无在途操作时挂起）
  idleTimer: NodeJS.Timeout | null;
}

/** key → 复用连接 */
const pooledByKey = new Map<string, PooledSshConnection>();

/** key → 在途建连（并发打开去重，避免同一 Profile 建出两条连接） */
const openingByKey = new Map<string, Promise<PooledSshConnection>>();

/** key → 远端 HOME（按 Profile 缓存，重复 /~/ 展开零额外往返） */
const homeByKey = new Map<string, string>();

/** 退出钩子是否已安装（首个连接建立时装一次，复位/退出时摘除） */
let exitHooksInstalled = false;

/** 空闲关闭阈值（测试可注入更短值以覆盖空闲回收路径） */
let idleCloseMs = SSH_URL_IDLE_CLOSE_MS;

/** 单操作超时阈值（测试可注入更短值以覆盖超时路径） */
let operationTimeoutMs = SSH_URL_OPERATION_TIMEOUT_MS;

/** 远端单操作超时错误（超时不关闭共享连接，仅本次调用失败） */
export class SshUrlOperationTimeoutError extends Error {
  /** 实际超时阈值（毫秒） */
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`ssh:// 操作超过 ${timeoutMs}ms 未完成，已放弃本次调用（共享连接保持可用）。`);
    this.name = 'SshUrlOperationTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

/**
 * 连接复用键：Profile id 优先；无 id 时按目标三元组（用户@主机:端口）。
 * @param snapshot Profile 快照
 * @returns 复用键
 */
function connectionKey(snapshot: TerminalSftpProfileSnapshot): string {
  return snapshot.id || `${snapshot.sshUser}@${snapshot.sshHost}:${snapshot.sshPort}`;
}

/** 提取可读错误文本 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 中止检查：已中止即抛出中止原因。
 * 部分运行时的 AbortSignal 没有 `throwIfAborted`（按 reason 回退，语义等价）。
 * @param signal 中止信号（缺省不检查）
 */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  if (typeof signal.throwIfAborted === 'function') {
    signal.throwIfAborted();
    return;
  }
  throw signal.reason ?? new DOMException('This operation was aborted', 'AbortError');
}

/**
 * 连接级错误判定：连接被服务端断开、宿主池回收或底层 socket 失效。
 * @param message 错误文本
 * @returns 属连接级错误时 true
 */
export function isSshUrlConnectionLevelError(message: string): boolean {
  return CONNECTION_LEVEL_ERROR_RE.test(message);
}

/** 远端 HOME 合法性（必须绝对路径且不含 NUL） */
function isAbsoluteHome(value: string): boolean {
  return value.startsWith('/') && !value.includes('\0');
}

/** 安全关闭单条连接（关闭失败静默，不阻塞调用方） */
async function safeClose(connectionId: string): Promise<void> {
  try {
    await closeTerminalSftpConnection(connectionId);
  } catch {
    // info 关闭失败静默：连接可能已被宿主侧回收
  }
}

/**
 * 回收指定复用连接：摘表、清定时器、关闭句柄。
 * @param key 复用键
 * @param entry 待回收条目
 */
async function retireEntry(key: string, entry: PooledSshConnection): Promise<void> {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
  if (pooledByKey.get(key) === entry) {
    pooledByKey.delete(key);
  }
  await safeClose(entry.connectionId);
}

/**
 * 调度空闲回收：到期且仍无在途操作才关闭（期间有新操作会重新调度）。
 * @param key 复用键
 * @param entry 复用条目
 */
function scheduleIdleClose(key: string, entry: PooledSshConnection): void {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
  }
  const timer = setTimeout(() => {
    entry.idleTimer = null;
    if (entry.uses === 0 && pooledByKey.get(key) === entry) {
      void retireEntry(key, entry);
    }
  }, idleCloseMs);
  // info 不阻塞进程退出：空闲连接的回收是可延迟的后台动作
  timer.unref?.();
  entry.idleTimer = timer;
}

/** 摘除空闲定时器（取到连接准备干活时） */
function cancelIdleClose(entry: PooledSshConnection): void {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
}

/**
 * 打开新连接并登记复用（含远端 HOME 预热与退出钩子安装）。
 * @param key 复用键
 * @param snapshot Profile 快照
 * @param displayName 报错文案用的展示名（按名寻址的 Profile 名）
 * @returns 复用条目
 */
async function openEntry(
  key: string,
  snapshot: TerminalSftpProfileSnapshot,
  displayName: string,
): Promise<PooledSshConnection> {
  ensureExitHooks();
  const opened = await openTerminalSftpConnection(snapshot);
  if (!opened.ok) {
    const authHint = opened.authRequired
      ? `（需要${opened.authRequired.kind === 'password' ? '密码' : '私钥口令'}交互认证）`
      : '';
    throw new Error(`SSH connect failed for ${displayName}${authHint}: ${opened.error}`);
  }
  // info 建连返回的初始目录即 SFTP 会话起始目录（账号 HOME），直接作为远端 HOME 缓存
  if (isAbsoluteHome(opened.initialPath)) {
    homeByKey.set(key, opened.initialPath);
  }
  const entry: PooledSshConnection = {
    connectionId: opened.connectionId,
    lastUsedAt: Date.now(),
    uses: 0,
    idleTimer: null,
  };
  pooledByKey.set(key, entry);
  return entry;
}

/**
 * 取复用连接：已有即复用并续期，没有则打开（并发打开去重）。
 * @param key 复用键
 * @param snapshot Profile 快照
 * @param displayName 报错展示名
 * @returns 复用条目
 */
async function acquireEntry(
  key: string,
  snapshot: TerminalSftpProfileSnapshot,
  displayName: string,
): Promise<PooledSshConnection> {
  const existing = pooledByKey.get(key);
  if (existing) {
    existing.lastUsedAt = Date.now();
    cancelIdleClose(existing);
    return existing;
  }
  const pending = openingByKey.get(key);
  if (pending) {
    return pending;
  }
  const promise = openEntry(key, snapshot, displayName).finally(() => {
    openingByKey.delete(key);
  });
  openingByKey.set(key, promise);
  return promise;
}

/** 由中止信号构造 AbortError（保留原因文本） */
function abortErrorFromSignal(signal: AbortSignal): Error {
  const reason = signal.reason;
  if (reason instanceof Error) {
    return reason;
  }
  const error = new Error(typeof reason === 'string' ? reason : 'This operation was aborted');
  error.name = 'AbortError';
  return error;
}

/**
 * 以超时与中止信号收口单次远端操作。
 * 关键约束：中止/超时只结算本次调用的 Promise，绝不关闭共享连接；
 * 底层 SFTP 请求继续在连接上完成（其结果被丢弃），其他并发操作不受连带影响。
 * @param params 执行参数
 * @returns 操作结果
 */
function runWithOperationLimits<T>(params: {
  connectionId: string;
  signal: AbortSignal | undefined;
  timeoutMs: number;
  run: (connectionId: string) => Promise<T>;
}): Promise<T> {
  const { connectionId, signal, timeoutMs, run } = params;
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const cleanup = (): void => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener('abort', onAbort);
    };
    const settle = (action: () => void): void => {
      if (settled) return;
      settled = true;
      cleanup();
      action();
    };
    const onAbort = (): void => {
      if (!signal) return;
      settle(() => reject(abortErrorFromSignal(signal)));
    };
    if (timeoutMs > 0) {
      timer = setTimeout(
        () => settle(() => reject(new SshUrlOperationTimeoutError(timeoutMs))),
        timeoutMs,
      );
      timer.unref?.();
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    // info 底层操作继续运行：完成后仅当本调用尚未结算时采纳结果，异常一律吞掉
    try {
      run(connectionId).then(
        (value) => settle(() => resolve(value)),
        (error) => settle(() => reject(error)),
      );
    } catch (error) {
      settle(() => reject(error));
    }
    if (signal?.aborted) {
      onAbort();
    }
  });
}

/**
 * 单次执行：借连接（引用计数 +1）→ 带超时/中止跑操作 → 归还（引用计数 -1，空则调度回收）。
 * @param key 复用键
 * @param snapshot Profile 快照
 * @param displayName 报错展示名
 * @param signal 中止信号
 * @param timeoutMs 单操作超时毫秒
 * @param run 以连接 id 执行的远端操作
 * @returns 操作结果
 */
async function runOnce<T>(params: {
  key: string;
  snapshot: TerminalSftpProfileSnapshot;
  displayName: string;
  signal: AbortSignal | undefined;
  timeoutMs: number;
  run: (connectionId: string) => Promise<T>;
}): Promise<T> {
  const { key, snapshot, displayName, signal, timeoutMs, run } = params;
  const entry = await acquireEntry(key, snapshot, displayName);
  entry.uses += 1;
  cancelIdleClose(entry);
  try {
    throwIfAborted(signal);
    return await runWithOperationLimits({
      connectionId: entry.connectionId,
      signal,
      timeoutMs,
      run,
    });
  } finally {
    entry.uses = Math.max(0, entry.uses - 1);
    entry.lastUsedAt = Date.now();
    if (entry.uses === 0 && pooledByKey.get(key) === entry) {
      scheduleIdleClose(key, entry);
    }
  }
}

/**
 * 借用复用连接执行远端操作（失败重连 + 中止联动）。
 * 连接级错误时丢弃复用连接并换新连接重试一次；中止导致的失败以中止错误透出、不重试。
 * @param params 连接与执行参数
 * @returns 操作结果
 */
export async function withSshUrlConnection<T>(params: {
  /** Profile 快照 */
  snapshot: TerminalSftpProfileSnapshot;
  /** 报错文案展示名 */
  displayName: string;
  /** 调用方中止信号 */
  signal?: AbortSignal;
  /** 单操作超时毫秒（缺省 25s） */
  timeoutMs?: number;
  /** 以连接 id 执行的远端操作 */
  run: (connectionId: string) => Promise<T>;
}): Promise<T> {
  const { snapshot, displayName, signal, run } = params;
  const timeoutMs = params.timeoutMs ?? operationTimeoutMs;
  throwIfAborted(signal);
  const key = connectionKey(snapshot);
  try {
    return await runOnce({ key, snapshot, displayName, signal, timeoutMs, run });
  } catch (error) {
    // info 中止只结算本次调用（共享连接不关闭）：以中止错误透出，不进入重连
    if (signal?.aborted) {
      throwIfAborted(signal);
    }
    // info 单操作超时：不判定连接失效、不重试，共享连接留给后续操作复用
    if (error instanceof SshUrlOperationTimeoutError) {
      recordConnectionFailure({ surface: 'ssh', error, stage: 'timeout' });
      throw error;
    }
    if (!isSshUrlConnectionLevelError(errorMessage(error))) {
      recordConnectionFailure({ surface: 'ssh', error, stage: 'run' });
      throw error;
    }
    // info 复用连接失效（服务端断开/宿主池回收）：丢弃后换新连接重试一次
    recordConnectionFailure({ surface: 'ssh', error, stage: 'connect' });
    const stale = pooledByKey.get(key);
    if (stale) {
      await retireEntry(key, stale);
    }
    throwIfAborted(signal);
    const result = await runOnce({ key, snapshot, displayName, signal, timeoutMs, run });
    // info 断链后换新连接成功：记一次重连恢复
    recordConnectionRecovery({ surface: 'ssh' });
    return result;
  }
}

/**
 * 解析远端 HOME（按 Profile 缓存）。
 * 事实来源：宿主建连返回的 SFTP 会话起始目录（账号 HOME），绝对路径校验后缓存。
 * @param params Profile 与展示名
 * @returns 远端 HOME（绝对路径）
 */
export async function resolveSshUrlHomeDirectory(params: {
  /** Profile 快照 */
  snapshot: TerminalSftpProfileSnapshot;
  /** 报错文案展示名 */
  displayName: string;
  /** 调用方中止信号 */
  signal?: AbortSignal;
}): Promise<string> {
  const { snapshot, displayName, signal } = params;
  const key = connectionKey(snapshot);
  const cached = homeByKey.get(key);
  if (cached) {
    return cached;
  }
  return withSshUrlConnection({
    snapshot,
    displayName,
    signal,
    run: async () => {
      // info 建连时已预热；仍未取得说明会话起始目录非法，诚实报错（不猜测 HOME）
      const seeded = homeByKey.get(key);
      if (seeded) {
        return seeded;
      }
      throw new Error(`ssh://: ${displayName} did not return an absolute remote HOME`);
    },
  });
}

/** 摘除进程退出钩子（钩子触发或测试复位时） */
function removeExitHooks(): void {
  if (!exitHooksInstalled) {
    return;
  }
  process.removeListener('beforeExit', handleProcessExit);
  process.removeListener('exit', handleProcessExit);
  exitHooksInstalled = false;
}

/** 进程退出清理：摘钩并尽力关闭全部复用连接 */
function handleProcessExit(): void {
  removeExitHooks();
  void closeAllSshUrlConnections(false);
}

/** 安装一次性进程退出钩子（首个连接建立时） */
function ensureExitHooks(): void {
  if (exitHooksInstalled) {
    return;
  }
  exitHooksInstalled = true;
  // info beforeExit 走异步关闭；exit 为兜底尽力关闭（进程即将终止，套接字同样由系统回收）
  process.once('beforeExit', handleProcessExit);
  process.once('exit', handleProcessExit);
}

/**
 * 关闭全部复用连接并清空缓存（进程退出与测试复位共用）。
 * @param removeHooks 是否摘除退出钩子（测试复位为 true；退出钩子内部已摘过）
 * @returns 全部关闭动作完成
 */
export async function closeAllSshUrlConnections(removeHooks = true): Promise<void> {
  if (removeHooks) {
    removeExitHooks();
  }
  const entries = [...pooledByKey.values()];
  pooledByKey.clear();
  openingByKey.clear();
  homeByKey.clear();
  await Promise.all(
    entries.map(async (entry) => {
      if (entry.idleTimer) {
        clearTimeout(entry.idleTimer);
        entry.idleTimer = null;
      }
      await safeClose(entry.connectionId);
    }),
  );
}

/**
 * 测试复位：关闭全部复用连接并清空缓存/钩子/阈值。
 * @returns 关闭完成
 */
export async function resetSshUrlConnectionManagerForTests(): Promise<void> {
  idleCloseMs = SSH_URL_IDLE_CLOSE_MS;
  operationTimeoutMs = SSH_URL_OPERATION_TIMEOUT_MS;
  await closeAllSshUrlConnections();
}

/**
 * 测试用：注入空闲关闭阈值（缺省恢复 5 分钟）。
 * @param ms 空闲毫秒数
 */
export function setSshUrlIdleCloseMsForTests(ms?: number): void {
  idleCloseMs = ms ?? SSH_URL_IDLE_CLOSE_MS;
}

/**
 * 测试用：注入单操作超时阈值（缺省恢复 25 秒）。
 * @param ms 超时毫秒数
 */
export function setSshUrlOperationTimeoutMsForTests(ms?: number): void {
  operationTimeoutMs = ms ?? SSH_URL_OPERATION_TIMEOUT_MS;
}
