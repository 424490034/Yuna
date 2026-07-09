import type { ToolEntry, ToolFilter, ToolApplyScope } from './types';

// info 进程级工具注册中心
// info 单例模式，全局唯一实例，管理所有工具的注册、查询、过滤和选择
// info 对齐 cherry-studio ToolRegistry 设计
export class ToolRegistry {
  // info 工具条目存储 Map（key = 工具名称）
  private entries: Map<string, ToolEntry> = new Map();

  // info 注册工具条目
  // info 同名覆盖（支持 MCP 工具 schema 变更时热替换）
  register(entry: ToolEntry): void {
    this.entries.set(entry.name, entry);
  }

  // info 批量注册多个工具条目
  registerAll(entries: ToolEntry[]): void {
    for (const entry of entries) {
      this.entries.set(entry.name, entry);
    }
  }

  // info 注销指定名称的工具
  // info 返回 true 表示成功删除，false 表示工具不存在
  deregister(name: string): boolean {
    return this.entries.delete(name);
  }

  // info 获取全部工具条目
  // info 支持按命名空间过滤和按名称/描述模糊查询
  // info 结果按名称字母序排列（确定性顺序，缓存友好）
  getAll(filter?: ToolFilter): ToolEntry[] {
    let result = [...this.entries.values()];

    // info 按命名空间过滤
    if (filter?.namespace) {
      result = result.filter(
        (entry) => entry.namespace === filter.namespace,
      );
    }

    // info 按名称/描述模糊匹配
    if (filter?.query) {
      const queryLower = filter.query.toLowerCase();
      result = result.filter(
        (entry) =>
          entry.name.toLowerCase().includes(queryLower) ||
          entry.description.toLowerCase().includes(queryLower),
      );
    }

    // info 按名称排序
    result.sort((a, b) => a.name.localeCompare(b.name));

    return result;
  }

  // info 按名称精确获取工具条目
  getByName(name: string): ToolEntry | undefined {
    return this.entries.get(name);
  }

  // info 检查指定名称的工具是否已注册
  has(name: string): boolean {
    return this.entries.has(name);
  }

  // info 按命名空间分组返回工具条目
  // info 返回 Map<namespace, ToolEntry[]>，可用于生成命名空间概览
  getByNamespace(filter?: ToolFilter): Map<string, ToolEntry[]> {
    const entryList = this.getAll(filter);
    const result = new Map<string, ToolEntry[]>();

    for (const entry of entryList) {
      const list = result.get(entry.namespace);
      if (list) {
        list.push(entry);
      } else {
        result.set(entry.namespace, [entry]);
      }
    }

    return result;
  }

  // info 选择当前作用域下的活跃工具
  // info 遍历所有工具条目，对每个条目评估 applies() 函数
  // info applies() 返回 false → 不活跃（跳过）
  // info applies() 抛出异常 → 视为不活跃（fail-closed 安全策略）
  // info 未定义 applies → 默认活跃（全作用域可见）
  selectActive(scope: ToolApplyScope): ToolEntry[] {
    return [...this.entries.values()].filter((entry) => {
      // info 无 applies 函数 → 默认所有 scope 均可见
      if (!entry.applies) {
        return true;
      }

      try {
        return entry.applies(scope);
      } catch {
        // info 评估失败视为不活跃（fail-closed 安全策略）
        return false;
      }
    });
  }

  // info 清空全部工具条目
  clear(): void {
    this.entries.clear();
  }

  // info 获取已注册工具总数
  get size(): number {
    return this.entries.size;
  }
}
