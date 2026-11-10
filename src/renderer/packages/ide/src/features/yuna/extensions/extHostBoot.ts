/**
 * 扩展宿主引导编排（非阻塞）：入口/布局切换只触发引导，不等待 App 渲染。
 * 壳体在编辑器区挂载前读取状态；失败时降级为无扩展的 Monaco 编辑器。
 */

/** 引导状态 */
export type ExtHostBootStatus = 'idle' | 'loading' | 'ready' | 'failed';

/** 当前引导状态（模块单例） */
let status: ExtHostBootStatus = 'idle';

/** 进行中的引导 Promise（并发调用合并为一次） */
let bootPromise: Promise<boolean> | null = null;

/** 状态订阅者 */
const listeners = new Set<() => void>();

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
 */
export function startExtHostBootstrap(): Promise<boolean> {
  if (bootPromise) {
    return bootPromise;
  }
  status = 'loading';
  notify();
  bootPromise = import('./extHostRuntime')
    .then((runtime) => runtime.ensureExtHostInitializedFromRpc())
    .then((available) => {
      status = available ? 'ready' : 'failed';
      notify();
      return available;
    })
    .catch((error: unknown) => {
      status = 'failed';
      notify();
      console.warn('[ext-host] 扩展宿主服务编排失败，编辑器降级为无扩展模式:', error);
      return false;
    });
  return bootPromise;
}
