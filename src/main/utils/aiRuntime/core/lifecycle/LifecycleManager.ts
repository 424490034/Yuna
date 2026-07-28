// info 生命周期管理器：按阶段引导服务启动
// info 支持 phased bootstrap（BeforeReady -> Background -> WhenReady）
// info 支持依赖拓扑排序

import { Phase } from './constants';
import { ServiceContainer } from './ServiceContainer';
import { BaseService } from './BaseService';
import { getServiceMetadata } from './decorators';
import type { ServiceConstructor, ServiceMetadata } from './types';

// info 服务分组
interface ServiceGroups {
  beforeReady: string[];
  background: string[];
  whenReady: string[];
}

export class LifecycleManager {
  private readonly container = new ServiceContainer();
  private initialized = false;

  // info 注册单个服务
  register(ctor: ServiceConstructor): void {
    this.container.register(ctor);
  }

  // info 批量注册服务
  registerAll(ctors: ServiceConstructor[]): void {
    for (const ctor of ctors) {
      this.register(ctor);
    }
  }

  // info 引导启动所有服务（按阶段顺序）
  async bootstrap(): Promise<void> {
    if (this.initialized) {
      return;
    }

    const names = this.container.getAllNames();
    const grouped = this.groupByPhase(names);

    // Phase 1: BeforeReady — 基础服务（数据库、配置等）
    if (grouped.beforeReady.length > 0) {
      await this.initializePhase(grouped.beforeReady);
    }

    // Phase 2: Background — 后台服务（fire-and-forget，不阻塞后续启动）
    if (grouped.background.length > 0) {
      this.initializePhase(grouped.background).catch((error) => {
        console.error('[LifecycleManager] Background phase error:', error);
      });
    }

    // Phase 3: WhenReady — 业务服务
    if (grouped.whenReady.length > 0) {
      await this.initializePhase(grouped.whenReady);
    }

    this.initialized = true;
  }

  // info 按阶段分组
  private groupByPhase(names: string[]): ServiceGroups {
    const result: ServiceGroups = {
      beforeReady: [],
      background: [],
      whenReady: [],
    };

    for (const name of names) {
      const ctor = this.container.getConstructor(name);
      if (!ctor) {
        result.whenReady.push(name);
        continue;
      }
      const meta: ServiceMetadata | undefined = getServiceMetadata(ctor);
      const phase = meta?.phase ?? Phase.WhenReady;

      if (phase === Phase.BeforeReady) {
        result.beforeReady.push(name);
      } else if (phase === Phase.Background) {
        result.background.push(name);
      } else {
        result.whenReady.push(name);
      }
    }

    return result;
  }

  // info 初始化一组服务（按依赖拓扑排序）
  private async initializePhase(names: string[]): Promise<void> {
    const sorted = this.topologicalSort(names);

    for (const name of sorted) {
      const instance = await this.container.createInstance(name);
      try {
        await instance.onInit();
      } catch (error) {
        const ctor = this.container.getConstructor(name);
        const meta: ServiceMetadata | undefined = ctor ? getServiceMetadata(ctor) : undefined;
        const strategy = meta?.errorHandling ?? 'graceful';

        if (strategy === 'fail-fast') {
          throw new Error(
            `[LifecycleManager] Service "${name}" failed to initialize (fail-fast): ${error}`,
          );
        }
        // graceful 模式下记录错误但不阻止其他服务启动
        console.error(`[LifecycleManager] Service "${name}" failed to initialize (graceful):`, error);
      }
    }
  }

  // info 拓扑排序：根据依赖关系排序
  private topologicalSort(names: string[]): string[] {
    const visited = new Set<string>();
    const visiting = new Set<string>();
    const result: string[] = [];

    const visit = (name: string): void => {
      if (visited.has(name)) {
        return;
      }
      if (visiting.has(name)) {
        // 检测到循环依赖，跳过当前节点
        console.warn(`[LifecycleManager] Circular dependency detected for "${name}"`);
        return;
      }

      visiting.add(name);

      const ctor = this.container.getConstructor(name);
      if (ctor) {
        const meta: ServiceMetadata | undefined = getServiceMetadata(ctor);
        if (meta?.dependsOn) {
          for (const dep of meta.dependsOn) {
            if (names.includes(dep)) {
              visit(dep);
            }
          }
        }
      }

      visiting.delete(name);
      visited.add(name);
      result.push(name);
    };

    for (const name of names) {
      visit(name);
    }

    return result;
  }

  // info 获取已初始化的服务实例
  get<T extends BaseService>(name: string): T | undefined {
    return this.container.getInstance<T>(name);
  }

  // info 是否已初始化完成
  isInitialized(): boolean {
    return this.initialized;
  }

  // info 停止所有服务（按注册顺序逆序停止）
  async stopAll(): Promise<void> {
    if (!this.initialized) {
      return;
    }

    const names = this.container.getAllNames();
    // 逆序停止：先注册的后停止
    for (let i = names.length - 1; i >= 0; i--) {
      const instance = this.container.getInstance(names[i]);
      if (instance) {
        try {
          await instance.stop();
        } catch (error) {
          console.error(`[LifecycleManager] Error stopping service "${names[i]}":`, error);
        }
      }
    }

    this.container.clearInstances();
    this.initialized = false;
  }

  // info 获取容器实例（用于测试和扩展）
  getContainer(): ServiceContainer {
    return this.container;
  }
}