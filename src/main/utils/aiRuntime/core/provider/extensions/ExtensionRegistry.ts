// info Provider 扩展注册表
// info 管理所有 AI 模型提供商的扩展注册和查询

import type { ProviderExtensionConfig } from './types';

export class ExtensionRegistry {
  // info 扩展存储：名称 -> 扩展配置
  // info 别名也作为键存储，指向同一个扩展配置
  private readonly extensions = new Map<string, ProviderExtensionConfig>();

  // info 注册一个 Provider 扩展
  // info 如果已存在同名扩展则忽略，避免重复注册
  register(extension: ProviderExtensionConfig): void {
    if (this.extensions.has(extension.name)) {
      return;
    }
    this.extensions.set(extension.name, extension);

    // info 注册别名
    if (extension.aliases) {
      for (const alias of extension.aliases) {
        if (!this.extensions.has(alias)) {
          this.extensions.set(alias, extension);
        }
      }
    }
  }

  // info 获取指定名称的扩展配置
  get(name: string): ProviderExtensionConfig | undefined {
    return this.extensions.get(name);
  }

  // info 检查指定名称的扩展是否已注册
  has(name: string): boolean {
    return this.extensions.has(name);
  }

  // info 获取所有已注册的扩展（去重，每个扩展只返回一次）
  getAll(): ProviderExtensionConfig[] {
    const seen = new Set<string>();
    const result: ProviderExtensionConfig[] = [];

    for (const ext of this.extensions.values()) {
      if (!seen.has(ext.name)) {
        seen.add(ext.name);
        result.push(ext);
      }
    }

    return result;
  }

  // info 获取所有已注册的扩展名称（包括别名）
  getAllNames(): string[] {
    return Array.from(this.extensions.keys());
  }

  // info 获取所有已注册的扩展名称（去重，仅主名称）
  getAllPrimaryNames(): string[] {
    const seen = new Set<string>();
    const result: string[] = [];

    for (const ext of this.extensions.values()) {
      if (!seen.has(ext.name)) {
        seen.add(ext.name);
        result.push(ext.name);
      }
    }

    return result;
  }

  // info 清空所有注册（用于测试）
  clear(): void {
    this.extensions.clear();
  }
}

// info 全局单例
export const extensionRegistry = new ExtensionRegistry();