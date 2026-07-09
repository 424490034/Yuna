// info Feature 注册表
// info 参考 cherry-studio src/main/ai/runtime/aiSdk/params/features/index.ts INTERNAL_FEATURES
// info 管理 Feature 列表，支持注册和应用筛选

import type { RequestFeature } from './RequestFeature';
import type { RequestScope } from './scope';

// info Feature 注册表
// info 维护 Feature 列表，按注册顺序排列
export class FeatureRegistry {
  // info 已注册的 Feature 列表（按注册顺序）
  private features: RequestFeature[] = [];

  // info 注册一个 Feature
  register(feature: RequestFeature): void {
    this.features.push(feature);
  }

  // info 批量注册 Feature
  registerAll(features: readonly RequestFeature[]): void {
    this.features.push(...features);
  }

  // info 获取所有已注册的 Feature
  list(): readonly RequestFeature[] {
    return this.features;
  }

  // info 获取适用于指定作用域的 Feature 列表
  // info 遍历所有 Feature，检查 applies 门控
  getApplicable(scope: RequestScope): RequestFeature[] {
    const applicable: RequestFeature[] = [];

    for (const feature of this.features) {
      if (!feature.applies) {
        applicable.push(feature);
        continue;
      }
      try {
        if (feature.applies(scope)) {
          applicable.push(feature);
        }
      } catch {
        // info 门控异常：跳过此 Feature
        continue;
      }
    }

    return applicable;
  }

  // info 移除指定名称的 Feature
  remove(name: string): boolean {
    const index = this.features.findIndex((f) => f.name === name);
    if (index === -1) return false;
    this.features.splice(index, 1);
    return true;
  }

  // info 清空所有 Feature
  clear(): void {
    this.features = [];
  }

  // info 获取 Feature 数量
  get size(): number {
    return this.features.length;
  }
}

// info 全局 Feature 注册表单例
let globalRegistry: FeatureRegistry | null = null;

// info 获取全局 Feature 注册表（懒初始化单例）
export function getFeatureRegistry(): FeatureRegistry {
  if (!globalRegistry) {
    globalRegistry = new FeatureRegistry();
  }
  return globalRegistry;
}

// info 重置全局注册表（测试用）
export function resetFeatureRegistry(): void {
  globalRegistry = null;
}
