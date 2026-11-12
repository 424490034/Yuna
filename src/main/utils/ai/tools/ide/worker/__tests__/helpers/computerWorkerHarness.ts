// info 桌面 worker 测试替身：模拟 Bun Worker 的构造、消息与事件，供崩溃恢复用例驱动
// info 仅测试使用，不进入运行时代码

/** Bun Worker 替身（记录构造参数、投递消息与事件订阅） */
export class FakeBunWorker {
  /** 已构造实例（按构造顺序） */
  static instances: FakeBunWorker[] = [];

  /** 最近一次构造参数 */
  static lastArgs: { url: string; options: { type?: string; argv?: string[] } } | null = null;

  /** 收到的消息 */
  readonly posted: unknown[] = [];

  /** 事件监听器表（按事件类型分组） */
  readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  /** 是否已终止 */
  terminated = false;

  constructor(url: string, options: { type?: string; argv?: string[] }) {
    FakeBunWorker.lastArgs = { url, options };
    FakeBunWorker.instances.push(this);
  }

  /** 投递消息 */
  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  /** 订阅事件 */
  addEventListener(type: string, listener: (event: unknown) => void): void {
    const group = this.listeners.get(type) ?? new Set<(event: unknown) => void>();
    group.add(listener);
    this.listeners.set(type, group);
  }

  /** 退订事件 */
  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  /** 终止线程 */
  terminate(): void {
    this.terminated = true;
  }

  /** 触发事件（按类型广播给全部监听器） */
  emit(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
    }
  }
}

/** 安装 Fake Worker 运行时（返回还原函数） */
export function installFakeWorkerRuntime(): () => void {
  const originalWorker = (globalThis as { Worker?: unknown }).Worker;
  const originalBun = (globalThis as { Bun?: unknown }).Bun;
  (globalThis as { Worker?: unknown }).Worker = FakeBunWorker;
  (globalThis as { Bun?: unknown }).Bun = { main: '/virtual/main.js' };
  return () => {
    (globalThis as { Worker?: unknown }).Worker = originalWorker;
    (globalThis as { Bun?: unknown }).Bun = originalBun;
  };
}
