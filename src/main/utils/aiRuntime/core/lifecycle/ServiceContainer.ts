// info 服务容器：管理服务的注册和实例化

import type { BaseService } from './BaseService';
import type { ServiceConstructor } from './types';

export class ServiceContainer {
  // info 注册表：服务名称 -> 构造函数
  private readonly registry = new Map<string, ServiceConstructor>();

  // info 实例缓存：服务名称 -> 实例
  private readonly instances = new Map<string, BaseService>();

  // info 注册服务构造函数
  register(ctor: ServiceConstructor): void {
    const name = ctor.prototype.constructor.name;
    if (this.registry.has(name)) {
      return;
    }
    this.registry.set(name, ctor);
  }

  // info 获取服务实例
  getInstance<T extends BaseService>(name: string): T | undefined {
    return this.instances.get(name) as T | undefined;
  }

  // info 创建服务实例并缓存
  // info 如果已存在实例则直接返回缓存的实例
  async createInstance(name: string): Promise<BaseService> {
    const existing = this.instances.get(name);
    if (existing) {
      return existing;
    }

    const ctor = this.registry.get(name);
    if (!ctor) {
      throw new Error(`Service "${name}" not registered`);
    }
    const instance = new ctor() as BaseService;
    this.instances.set(name, instance);
    return instance;
  }

  // info 获取所有已注册的服务名称
  getAllNames(): string[] {
    return Array.from(this.registry.keys());
  }

  // info 获取注册的构造函数（内部使用）
  getConstructor(name: string): ServiceConstructor | undefined {
    return this.registry.get(name);
  }

  // info 检查服务是否已注册
  has(name: string): boolean {
    return this.registry.has(name);
  }

  // info 清空所有实例（用于测试和重置）
  clearInstances(): void {
    this.instances.clear();
  }
}