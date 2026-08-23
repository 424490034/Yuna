// info 运行时驱动注册表
// info 按 type / alias 注册与查找 AgentSessionRuntimeDriver
// info AgentSessionRuntimeService 通过本注册表获取驱动，不再硬编码具体实现

import type { AgentSessionRuntimeDriver } from './types';

class RuntimeDriverRegistry {
  // info 类型 → 驱动映射
  private readonly drivers = new Map<string, AgentSessionRuntimeDriver>();

  // info 注册驱动（type 与所有 alias 均建立索引）
  register(driver: AgentSessionRuntimeDriver): void {
    this.drivers.set(driver.type, driver);
    for (const alias of driver.aliases ?? []) {
      this.drivers.set(alias, driver);
    }
  }

  // info 按类型（含别名）查找驱动
  get(type: string): AgentSessionRuntimeDriver | undefined {
    return this.drivers.get(type);
  }

  // info 列出所有已注册驱动
  list(): AgentSessionRuntimeDriver[] {
    return Array.from(this.drivers.values());
  }

  // info 清空注册表（仅测试用）
  clearForTest(): void {
    this.drivers.clear();
  }
}

// info 全局注册表单例
export const runtimeDriverRegistry = new RuntimeDriverRegistry();
