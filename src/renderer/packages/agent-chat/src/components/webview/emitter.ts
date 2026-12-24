/**
 * 轻量事件源：webview 宿主内部使用，避免在渲染模块顶层加载官方事件实现。
 * 监听异常逐个隔离，单个订阅者报错不影响其余订阅者。
 */

/** 事件订阅句柄 */
export interface IdeEmitterDisposable {
  /** 解除订阅 */
  dispose(): void;
}

/** 最简事件源 */
export class SimpleEmitter<T> {
  /** 当前监听集合 */
  private readonly listeners = new Set<(event: T) => void>();

  /** 订阅事件（返回解除句柄） */
  readonly event = (listener: (event: T) => void): IdeEmitterDisposable => {
    this.listeners.add(listener);
    return {
      dispose: () => {
        this.listeners.delete(listener);
      },
    };
  };

  /** 广播事件（逐个隔离监听异常） */
  fire(event: T): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        /* 单个监听异常不影响其他订阅者 */
      }
    }
  }

  /** 清空全部监听 */
  clear(): void {
    this.listeners.clear();
  }
}
