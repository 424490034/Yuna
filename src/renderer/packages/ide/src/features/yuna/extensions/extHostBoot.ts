/**
 * 扩展宿主引导编排（非阻塞）：入口/布局切换只触发引导，不等待 App 渲染。
 * 壳体在编辑器区挂载前读取状态；失败时降级为无扩展的 Monaco 编辑器。
 * 引导设超时兜底，避免底层 initialize 永不 resolve 时界面永久停留在加载态。
 */

/** 引导状态 */
export type ExtHostBootStatus = 'idle' | 'loading' | 'ready' | 'failed';

/** 引导超时上限（毫秒）：超时按失败降级，后续可再次触发重试 */
export const EXT_HOST_BOOT_TIMEOUT_MS = 20_000;

/** 引导阶段明细（进度文案数据源；loading 态下持续更新） */
export interface ExtHostBootProgress {
	/** 当前阶段标识 */
	phase: 'idle' | 'host-spawn' | 'host-initialize' | 'extensions-ready' | 'ready' | 'failed';
	/** 阶段起始时刻（epoch ms；驱动已等待时长显示） */
	since: number;
}

/** 当前引导阶段（模块单例；骨架屏进度文案数据源） */
let progress: ExtHostBootProgress = { phase: 'idle', since: 0 };

/** 当前引导状态（模块单例） */
let status: ExtHostBootStatus = 'idle';

/** 进行中的引导 Promise（并发调用合并为一次） */
let bootPromise: Promise<boolean> | null = null;

/** 引导尝试序号（超时或新一轮尝试后旧尝试结果不再改写状态） */
let attemptSeq = 0;

/** 状态订阅者 */
const listeners = new Set<() => void>();

/** 清空引导模块状态（测试用） */
export function resetExtHostBootStateForTest(): void {
  status = 'idle';
  bootPromise = null;
  attemptSeq = 0;
  listeners.clear();
  progress = { phase: 'idle', since: 0 };
}

/** 写入引导阶段并广播 */
function setProgress(phase: ExtHostBootProgress['phase']): void {
  progress = { phase, since: Date.now() };
  notify();
}

/** 读取当前引导阶段（骨架屏进度文案数据源） */
export function getExtHostBootProgress(): ExtHostBootProgress {
  return progress;
}

/** 通知状态变化 */
function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

/** 读取当前引导状态 */
export function getExtHostBootStatus(): ExtHostBootStatus {
  return status;
}

/** 订阅引导状态变化 */
export function subscribeExtHostBootStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * 启动扩展宿主服务编排（幂等）。
 * 只做 initialize（必须早于首个 editor）；扩展注册/激活仍由编辑器布局内的停靠组件推进。
 * @param options 可选配置（测试可注入更短超时）
 */
export function startExtHostBootstrap(options?: { timeoutMs?: number }): Promise<boolean> {
  if (status === 'ready') {
    return Promise.resolve(true);
  }
  if (bootPromise) {
    return bootPromise;
  }
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0 ? options.timeoutMs : EXT_HOST_BOOT_TIMEOUT_MS;
  const currentAttempt = attemptSeq + 1;
  attemptSeq = currentAttempt;
  status = 'loading';
  setProgress('host-spawn');
  notify();
  const attempt = import('./extHostRuntime')
    // info 内层超时略早于外层兜底：让底层 initializePromise 能按时复位，超时后下一次调用可重试
    .then((runtime) =>
      runtime.ensureExtHostInitializedFromRpc({
        timeoutMs: Math.max(1000, timeoutMs - 500),
      }),
    )
    .then((available) => {
      setProgress(available ? 'ready' : 'failed');
      if (currentAttempt !== attemptSeq) {
        // info 旧尝试迟到成功：底层已就绪，状态从失败翻回 ready；迟到的失败结果不覆盖新尝试
        if (available && status !== 'ready') {
          status = 'ready';
          notify();
        }
        return available;
      }
      status = available ? 'ready' : 'failed';
      notify();
      return available;
    })
    .catch((error: unknown) => {
      if (currentAttempt !== attemptSeq) {
        return false;
      }
      setProgress('failed');
      status = 'failed';
      notify();
      console.warn('[ext-host] 扩展宿主服务编排失败，编辑器降级为无扩展模式:', error);
      return false;
    });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      if (currentAttempt !== attemptSeq) {
        resolve(false);
        return;
      }
      // info 使仍在进行的底层初始化结果失效，按失败降级并允许下次重新发起
      attemptSeq += 1;
      status = 'failed';
      notify();
      console.warn(`[ext-host] 扩展宿主服务编排超时（${timeoutMs}ms），编辑器降级为无扩展模式`);
      resolve(false);
    }, timeoutMs);
  });
  const wrapped = Promise.race([attempt, timeout]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (bootPromise === wrapped) {
      // info 失败后允许后续调用重新触发；成功保持缓存（ready 幂等短路）
      if (status !== 'ready') {
        bootPromise = null;
      }
    }
  });
  bootPromise = wrapped;
  return wrapped;
}
