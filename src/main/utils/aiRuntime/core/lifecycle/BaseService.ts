// info 服务生命周期基类
// info 所有 lifecycle 管理的服务必须继承此类

import type { Disposable, ServiceState } from './types';

export abstract class BaseService {
  // info 已注册的可释放资源列表
  protected readonly disposables: Disposable[] = [];

  // info 内部状态
  private _state: ServiceState = 'created';

  // info 获取当前服务状态
  get state(): ServiceState {
    return this._state;
  }

  // info 服务是否已就绪
  get isReady(): boolean {
    return this._state === 'ready';
  }

  // info 初始化回调（子类重写实现具体初始化逻辑）
  async onInit(): Promise<void> {
    // 子类重写
  }

  // info 停止回调（子类重写实现具体清理逻辑）
  async onStop(): Promise<void> {
    // 子类重写
  }

  // info 销毁回调（子类重写实现最终清理逻辑）
  async onDestroy(): Promise<void> {
    // 子类重写
  }

  // info 注册可释放资源
  // info 服务停止时自动释放所有已注册的资源
  registerDisposable(disposable: Disposable | (() => void)): void {
    if (typeof disposable === 'function') {
      this.disposables.push({ dispose: disposable });
    } else {
      this.disposables.push(disposable);
    }
  }

  // info 停止服务并释放所有资源
  async stop(): Promise<void> {
    this._state = 'stopping';

    try {
      await this.onStop();
    } catch (error) {
      // 停止阶段的错误不应阻止资源释放
      console.error(`[BaseService] Error during onStop:`, error);
    }

    for (const d of this.disposables) {
      try {
        d.dispose();
      } catch {
        // 单个资源释放失败不应影响其他资源
      }
    }
    this.disposables.length = 0;
    this._state = 'stopped';
  }
}