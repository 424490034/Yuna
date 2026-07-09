// info 单例管理工具 — 消除各 Agent 文件中重复的 create/get/reset 模板代码

// info 创建单例管理器
// info @param factory 创建实例的工厂函数
// info @param disposer 实例销毁时的清理函数（可选，reset 时调用）
// info @returns { get, reset } 获取/重置单例
export function createSingleton<T>(
  factory: () => T,
  disposer?: (instance: T) => void,
): { get: () => T; reset: () => void } {
  let instance: T | null = null;

  return {
    get(): T {
      if (!instance) {
        instance = factory();
      }
      return instance;
    },
    reset(): void {
      if (instance && disposer) {
        disposer(instance);
      }
      instance = null;
    },
  };
}
