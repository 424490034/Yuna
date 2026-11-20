/**
 * mcpStartupCore — MCP 启动窗口纯核心
 * 1. 启动窗口解析：env 部署级覆盖 > 用户在设置中的值 > 默认 250ms（0 = 等待全部连接落定）
 * 2. 有界等待：窗口内完成的连接即刻可用，窗口外仍未完成的连接不阻塞调用方，
 *    由调用方在迟到结果落地时自行关闭，避免孤儿连接/进程
 */

/** 默认启动窗口（250ms，不阻塞会话创建） */
export const DEFAULT_MCP_STARTUP_TIMEOUT_MS = 250;

/** 启动窗口 env 变量名（YUNA_MCP_STARTUP_TIMEOUT_MS，0 表示等待全部连接落定） */
export const MCP_STARTUP_TIMEOUT_ENV = 'YUNA_MCP_STARTUP_TIMEOUT_MS';

/** 启动窗口最大值（10 分钟，防止异常配置造成永久等待） */
export const MAX_MCP_STARTUP_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * 归一启动窗口数值
 * @param value 原始值（设置或环境变量字符串）
 * @returns 合法毫秒数；非法返回 undefined
 */
export function normalizeMcpStartupTimeoutMs(value: unknown): number | undefined {
  const numeric =
    typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isFinite(numeric) || numeric < 0) {
    return undefined;
  }
  return Math.min(Math.floor(numeric), MAX_MCP_STARTUP_TIMEOUT_MS);
}

/**
 * 解析启动窗口毫秒数
 * 优先级：env（≥0，0=等待全部）> 设置值 > 默认 250ms
 * @param configured 设置中的值（可缺失）
 * @param envRaw env 原始字符串（注入便于测试；缺省读 process.env）
 */
export function resolveMcpStartupTimeoutMs(configured?: unknown, envRaw?: string): number {
  const raw = (envRaw ?? process.env[MCP_STARTUP_TIMEOUT_ENV] ?? '').trim();
  if (raw !== '') {
    const fromEnv = normalizeMcpStartupTimeoutMs(raw);
    if (fromEnv !== undefined) {
      return fromEnv;
    }
  }
  const fromSetting = normalizeMcpStartupTimeoutMs(configured);
  return fromSetting ?? DEFAULT_MCP_STARTUP_TIMEOUT_MS;
}

/** 启动窗口结果 */
export interface McpStartupWindowResult<T> {
  /** 窗口内已完成的结果（保持任务顺序，仅含已完成项） */
  results: PromiseSettledResult<T>[];
  /** 窗口结束时仍未完成的任务（调用方负责迟到清理） */
  pending: Promise<T>[];
  /** 是否因窗口到期而未等待全部任务 */
  timedOut: boolean;
}

/** 启动窗口参数 */
export interface McpStartupWindowParams<T> {
  /** 待等待的连接/预热任务 */
  tasks: readonly Promise<T>[];
  /** 启动窗口毫秒数（0 = 等待全部） */
  timeoutMs: number;
  /** 迟到结果落地回调（超时后每个未完成任务恰好调用一次，用于关闭连接/进程） */
  onLateSettled?: (result: PromiseSettledResult<T>) => void;
}

/** 任务落定状态跟踪项 */
interface StartupEntry<T> {
  /** 任务序号 */
  index: number;
  /** 任务 Promise */
  promise: Promise<T>;
  /** 是否已落定 */
  settled: boolean;
  /** 落定结果 */
  result?: PromiseSettledResult<T>;
}

/** 将任务包装为带落定状态的 Promise */
function trackTask<T>(task: Promise<T>, index: number): { entry: StartupEntry<T>; tracked: Promise<StartupEntry<T>> } {
  const entry: StartupEntry<T> = { index, promise: task, settled: false };
  const tracked = task.then(
    (value) => {
      entry.settled = true;
      entry.result = { status: 'fulfilled', value };
      return entry;
    },
    (reason) => {
      entry.settled = true;
      entry.result = { status: 'rejected', reason };
      return entry;
    },
  );
  return { entry, tracked };
}

/**
 * 在启动窗口内等待任务落定
 * - 窗口内完成：返回已完成结果
 * - 窗口到期：返回仍在途任务，迟到结果经 onLateSettled 收敛，不阻塞调用方
 * @param params 任务列表、窗口与迟到回调
 */
export async function runMcpStartupWindow<T>(
  params: McpStartupWindowParams<T>,
): Promise<McpStartupWindowResult<T>> {
  const { tasks, timeoutMs, onLateSettled } = params;
  const tracked = tasks.map((task, index) => trackTask(task, index));
  const entries = tracked.map((item) => item.entry);
  const allSettled = Promise.all(tracked.map((item) => item.tracked));
  // info 0 = 等待全部连接落定（显式关闭启动窗口）
  if (timeoutMs <= 0) {
    await allSettled;
    return {
      results: entries.map((entry) => entry.result).filter((result): result is PromiseSettledResult<T> => Boolean(result)),
      pending: [],
      timedOut: false,
    };
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
    // info 仅窗口定时器不应阻止进程退出
    timer.unref?.();
  });
  const completed = await Promise.race([allSettled, deadline]);
  if (timer) clearTimeout(timer);
  if (completed !== null) {
    return {
      results: entries.map((entry) => entry.result).filter((result): result is PromiseSettledResult<T> => Boolean(result)),
      pending: [],
      timedOut: false,
    };
  }
  const results: PromiseSettledResult<T>[] = [];
  const pending: Promise<T>[] = [];
  for (const entry of entries) {
    if (entry.settled && entry.result) {
      results.push(entry.result);
      continue;
    }
    pending.push(entry.promise);
  }
  // info 迟到结果逐个收敛（含窗口到期与回调注册之间落定的任务）
  for (const promise of pending) {
    void promise.then(
      (value) => onLateSettled?.({ status: 'fulfilled', value }),
      (reason) => onLateSettled?.({ status: 'rejected', reason }),
    );
  }
  return { results, pending, timedOut: true };
}
