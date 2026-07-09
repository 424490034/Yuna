/**
 * info 服务生命周期接口 — Activatable 模式
 *
 * 提供标准化的服务激活/停用/协调生命周期。
 *
 * 参考：Cherry Studio BaseService + Activatable
 */

// info 服务状态
export type ServiceState = 'inactive' | 'activating' | 'active' | 'deactivating' | 'error';

// info 可激活服务接口
export interface Activatable {
  // info 激活服务
  activate(): Promise<void>;
  // info 停用服务
  deactivate(): Promise<void>;
  // info 是否已激活
  isActive(): boolean;
  // info 获取当前状态
  getState(): ServiceState;
}

// info 服务基类
export abstract class BaseService implements Activatable {
  // info 当前状态
  private state: ServiceState = 'inactive';
  // info 状态变更监听器
  private stateListeners: Set<(state: ServiceState) => void> = new Set();
  // info 依赖服务列表
  protected readonly dependencies: BaseService[] = [];

  // info 构造函数
  constructor(public readonly name: string) {}

  // info 激活服务
  async activate(): Promise<void> {
    if (this.state === 'active' || this.state === 'activating') {
      return;
    }

    this.setState('activating');

    try {
      // info 激活依赖服务
      for (const dep of this.dependencies) {
        if (!dep.isActive()) {
          await dep.activate();
        }
      }

      // info 执行初始化
      await this.onActivate();
      this.setState('active');
    } catch (error) {
      this.setState('error');
      throw error;
    }
  }

  // info 停用服务
  async deactivate(): Promise<void> {
    if (this.state === 'inactive' || this.state === 'deactivating') {
      return;
    }

    this.setState('deactivating');

    try {
      await this.onDeactivate();
      this.setState('inactive');
    } catch (error) {
      this.setState('error');
      throw error;
    }
  }

  // info 是否已激活
  isActive(): boolean {
    return this.state === 'active';
  }

  // info 获取当前状态
  getState(): ServiceState {
    return this.state;
  }

  // info 协调检查 — 确保服务处于期望状态
  async reconcile(): Promise<void> {
    // info 默认实现：检查依赖状态
    for (const dep of this.dependencies) {
      if (dep.getState() === 'error') {
        await dep.reconcile();
      }
    }
  }

  // info 注册状态变更监听器
  onStateChange(listener: (state: ServiceState) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  // info 设置状态并通知监听器
  private setState(state: ServiceState): void {
    this.state = state;
    for (const listener of this.stateListeners) {
      try {
        listener(state);
      } catch {
        // info 忽略监听器错误
      }
    }
  }

  // info 子类实现：激活逻辑
  protected abstract onActivate(): Promise<void>;

  // info 子类实现：停用逻辑
  protected abstract onDeactivate(): Promise<void>;
}

// info 服务管理器
export class ServiceManager {
  // info 服务注册表
  private services: Map<string, BaseService> = new Map();

  // info 注册服务
  register(service: BaseService): void {
    this.services.set(service.name, service);
  }

  // info 获取服务
  get<T extends BaseService>(name: string): T | undefined {
    return this.services.get(name) as T | undefined;
  }

  // info 激活所有服务
  async activateAll(): Promise<void> {
    for (const [, service] of this.services) {
      if (!service.isActive()) {
        await service.activate();
      }
    }
  }

  // info 停用所有服务
  async deactivateAll(): Promise<void> {
    for (const [, service] of this.services) {
      if (service.isActive()) {
        await service.deactivate();
      }
    }
  }

  // info 协调所有服务
  async reconcileAll(): Promise<void> {
    for (const [, service] of this.services) {
      await service.reconcile();
    }
  }

  // info 获取所有服务状态
  getAllStates(): Record<string, ServiceState> {
    const states: Record<string, ServiceState> = {};
    for (const [name, service] of this.services) {
      states[name] = service.getState();
    }
    return states;
  }
}

// info 全局服务管理器
export const serviceManager = new ServiceManager();