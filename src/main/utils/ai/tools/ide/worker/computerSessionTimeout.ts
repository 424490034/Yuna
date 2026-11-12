// info 桌面会话超时配置与守卫：统一启动 / 能力读取 / 脚本执行 / 关闭预算
// info 定时器解除进程保活，关闭超时也不阻塞宿主退出

/** 会话超时预算（毫秒） */
export interface ComputerSessionTimeouts {
  /** 启动超时 */
  startMs: number;
  /** 能力读取超时 */
  capabilitiesMs: number;
  /** 脚本执行超时余量（叠加在调用方预算之上） */
  runGraceMs: number;
  /** 关闭超时 */
  closeMs: number;
}

/** 默认超时预算：启动与能力读取留给原生会话初始化，关闭保持短预算 */
export const COMPUTER_SESSION_DEFAULT_TIMEOUTS: ComputerSessionTimeouts = {
  startMs: 10_000,
  capabilitiesMs: 12_000,
  runGraceMs: 1_000,
  closeMs: 1_500,
};

/** 会话超时错误（调用方可据此区分超时与普通失败） */
export class ComputerSessionTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ComputerSessionTimeoutError';
  }
}

/** 合并并规整超时配置（非法值回落默认） */
export function resolveComputerSessionTimeouts(
  overrides?: Partial<ComputerSessionTimeouts>,
): ComputerSessionTimeouts {
  const pick = (value: number | undefined, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.trunc(value)) : fallback;
  return {
    startMs: pick(overrides?.startMs, COMPUTER_SESSION_DEFAULT_TIMEOUTS.startMs),
    capabilitiesMs: pick(
      overrides?.capabilitiesMs,
      COMPUTER_SESSION_DEFAULT_TIMEOUTS.capabilitiesMs,
    ),
    runGraceMs: pick(overrides?.runGraceMs, COMPUTER_SESSION_DEFAULT_TIMEOUTS.runGraceMs),
    closeMs: pick(overrides?.closeMs, COMPUTER_SESSION_DEFAULT_TIMEOUTS.closeMs),
  };
}

/** 定时器解除保活（运行时支持时调用，缺省忽略） */
function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  const candidate = timer as unknown as { unref?: () => void };
  candidate.unref?.();
}

/**
 * 给 Promise 加有界超时
 * @param promise 被守护的异步任务
 * @param timeoutMs 超时毫秒数（非法或非正数按 1ms 兜底）
 * @param message 超时错误文案
 * @returns 原任务结果或带可读文案的超时错误
 */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  const boundedMs = Number.isFinite(timeoutMs) ? Math.max(1, Math.trunc(timeoutMs)) : 1;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new ComputerSessionTimeoutError(message));
    }, boundedMs);
    unrefTimer(timer);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
