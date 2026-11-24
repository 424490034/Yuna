// info 内置 MCP 空闲预热调度器（单飞、可取消，纯调度逻辑可独立测试）
// info 只在配置与运行时就绪后延迟触发，不阻塞启动；关闭或配置变更可取消

// info 调度器依赖
export interface BuiltinPrewarmSchedulerDeps {
  // info 实际预热执行体，支持取消信号
  run: (signal: AbortSignal) => Promise<void>;
  // info 默认空闲延迟
  delayMs?: number;
  // info 定时器实现（测试可注入）
  setTimeoutFn?: (handler: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  // info 清理定时器实现（测试可注入）
  clearTimeoutFn?: (timer: ReturnType<typeof setTimeout>) => void;
}

// info 调度器接口
export interface BuiltinPrewarmScheduler {
  // info 安排一次空闲预热（已安排或执行中则忽略）
  schedule: (delayMs?: number) => void;
  // info 取消定时器并中止执行中的预热
  cancel: () => void;
  // info 是否已安排或在执行中
  isActive: () => boolean;
}

// info 默认空闲延迟（远离首帧与首轮输入）
const DEFAULT_PREWARM_DELAY_MS = 800;

// info 创建空闲预热调度器
export function createBuiltinPrewarmScheduler(
  deps: BuiltinPrewarmSchedulerDeps,
): BuiltinPrewarmScheduler {
  // info 延迟定时器句柄
  let timer: ReturnType<typeof setTimeout> | null = null;
  // info 执行中的预热 Promise
  let running: Promise<void> | null = null;
  // info 当前执行体的取消控制器
  let controller: AbortController | null = null;
  // info 注入或默认的定时器
  const setTimer = deps.setTimeoutFn ?? setTimeout;
  // info 注入或默认的定时器清理
  const clearTimer = deps.clearTimeoutFn ?? clearTimeout;
  // info 默认空闲延迟
  const defaultDelay = deps.delayMs ?? DEFAULT_PREWARM_DELAY_MS;

  // info 触发执行体并维护单飞状态
  const start = (abortController: AbortController): void => {
    const task: Promise<void> = deps
      .run(abortController.signal)
      .catch(() => undefined)
      .finally(() => {
        running = null;
        if (controller === abortController) {
          controller = null;
        }
      });
    running = task;
  };

  // info 安排空闲预热
  const schedule = (delayMs: number = defaultDelay): void => {
    if (timer || running) {
      return;
    }
    const abortController = new AbortController();
    controller = abortController;
    const handle = setTimer(() => {
      timer = null;
      if (abortController.signal.aborted) {
        return;
      }
      start(abortController);
    }, Math.max(0, Math.floor(delayMs)));
    // info 定时器不阻止进程退出
    const unrefable = handle as { unref?: () => void };
    unrefable.unref?.();
    timer = handle;
  };

  // info 取消定时器并中止执行中的预热
  const cancel = (): void => {
    if (timer) {
      clearTimer(timer);
      timer = null;
    }
    controller?.abort();
    controller = null;
  };

  // info 返回是否已安排或执行中
  const isActive = (): boolean => timer !== null || running !== null;

  return { schedule, cancel, isActive };
}
