/**
 * Extension Registry（Extension 注册表）
 *  @cherrystudio/ai-core/src/core/providers/core/ExtensionRegistry.ts
 *
 * 核心职责：
 * 1. 进程级单例，管理所有 ProviderExtension 的注册、查找、解析
 * 2. 支持别名映射和变体遍历
 * 3. 提供 Provider 创建和能力解析
 */

import { ProviderExtension } from './ProviderExtension';
import { ProviderCreationError } from './utils';
import type { ProviderVariant } from '../types';

/**
 * Provider Extension 注册表
 *
 * 职责:
 * - 注册和管理 Provider Extensions
 * - 根据 ID 查找对应的 Extension
 * - 解析变体和别名
 * - 创建并缓存 Provider 实例
 */
export class ExtensionRegistry {
  /** Extension 存储: name -> Extension */
  private extensions: Map<string, ProviderExtension> = new Map();

  /** 别名映射: alias -> name */
  private aliasMap: Map<string, string> = new Map();

  /**
   * 注册单个 Extension（幂等操作）
   * 支持链式调用
   */
  register(extension: ProviderExtension): this {
    const { name, aliases, variants } = extension.config;

    // 幂等：已注册则跳过（支持 HMR/重复导入）
    if (this.extensions.has(name)) {
      return this;
    }

    this.extensions.set(name, extension);

    // 注册别名
    if (aliases) {
      for (const alias of aliases) {
        if (this.aliasMap.has(alias)) {
          throw new Error(
            `Provider alias "${alias}" is already registered for "${this.aliasMap.get(alias)}"`,
          );
        }
        this.aliasMap.set(alias, name);
      }
    }

    // 注册变体 ID
    if (variants) {
      for (const variant of variants) {
        const variantId = `${name}-${variant.suffix}`;
        if (this.aliasMap.has(variantId)) {
          throw new Error(
            `Provider variant ID "${variantId}" is already registered for "${this.aliasMap.get(variantId)}"`,
          );
        }
        this.aliasMap.set(variantId, name);
      }
    }

    return this;
  }

  /**
   * 批量注册 Extensions
   * 支持 readonly 数组
   */
  registerAll(extensions: readonly ProviderExtension[]): this {
    for (const ext of extensions) {
      this.register(ext);
    }
    return this;
  }

  /**
   * 取消注册 Extension
   *
   * @param name - Extension 名称
   * @returns 是否成功取消注册
   */
  unregister(name: string): boolean {
    const extension = this.extensions.get(name);
    if (!extension) {
      return false;
    }

    // 清除缓存
    extension.clearCache();
    this.extensions.delete(name);

    // 清除别名
    if (extension.config.aliases) {
      for (const alias of extension.config.aliases) {
        this.aliasMap.delete(alias);
      }
    }

    // 清除变体
    if (extension.config.variants) {
      for (const variant of extension.config.variants) {
        this.aliasMap.delete(`${name}-${variant.suffix}`);
      }
    }

    return true;
  }

  /**
   * 获取 Extension（支持别名和变体）
   *
   * @param id - Provider ID（可以是基础名、别名或变体 ID）
   * @returns Extension 或 undefined
   */
  get(id: string): ProviderExtension | undefined {
    // 先检查直接名称
    if (this.extensions.has(id)) {
      return this.extensions.get(id);
    }

    // 再检查别名/变体映射
    const realName = this.aliasMap.get(id);
    if (realName) {
      return this.extensions.get(realName);
    }

    return undefined;
  }

  /**
   * 类型安全的 Extension 获取
   *
   * @param id - Provider ID
   * @returns Extension 或 undefined
   */
  getTyped<T extends string>(id: T): ProviderExtension | undefined {
    return this.get(id);
  }

  /**
   * 检查 Extension 是否已注册
   *
   * @param id - Provider ID
   * @returns 是否已注册
   */
  has(id: string): boolean {
    return this.extensions.has(id) || this.aliasMap.has(id);
  }

  /**
   * 获取所有已注册的 Extension
   */
  getAll(): ProviderExtension[] {
    return Array.from(this.extensions.values());
  }

  /**
   * 获取所有已注册的 provider IDs（包含变体）
   */
  getAllProviderIds(): string[] {
    const ids = new Set<string>();

    for (const extension of this.extensions.values()) {
      for (const id of extension.getProviderIds()) {
        ids.add(id);
      }
    }

    return Array.from(ids);
  }

  /**
   * 根据 base ID + mode 解析到完整的 provider ID
   *
   * @param baseId - 基础 provider ID（可以是别名）
   * @param mode - 模式（如 'chat', 'responses'）
   * @returns 完整的 provider ID，如果无法解析则返回 null
   *
   * @example
   * resolveProviderIdWithMode('openai', 'chat')  // => 'openai-chat'
   * resolveProviderIdWithMode('openai')           // => 'openai'
   */
  resolveProviderIdWithMode(baseId: string, mode?: string): string | null {
    // 如果没有 mode，直接返回解析后的 ID
    if (!mode) {
      const extension = this.get(baseId);
      return extension ? extension.config.name : null;
    }

    // 获取 extension（支持别名）
    const extension = this.get(baseId);
    if (!extension) {
      return null;
    }

    // 检查是否有对应的变体
    if (!extension.config.variants) {
      return null;
    }

    // 查找匹配的变体
    const variant = extension.config.variants.find(
      (v: ProviderVariant) => v.suffix === mode,
    );
    if (!variant) {
      return null;
    }

    return `${extension.config.name}-${variant.suffix}`;
  }

  /**
   * 反向解析：从完整 ID 提取 base ID 和 mode
   *
   * @param providerId - 完整的 provider ID
   * @returns 解析结果，如果无法解析返回 null
   *
   * @example
   * parseProviderId('openai-chat')  // => { baseId: 'openai', mode: 'chat', isVariant: true }
   * parseProviderId('openai')       // => { baseId: 'openai', isVariant: false }
   */
  parseProviderId(providerId: string): {
    baseId: string;
    mode?: string;
    isVariant: boolean;
  } | null {
    // 遍历所有 extensions，查找匹配的变体
    for (const ext of this.extensions.values()) {
      if (!ext.config.variants) {
        continue;
      }

      for (const variant of ext.config.variants) {
        const variantId = `${ext.config.name}-${variant.suffix}`;
        if (variantId === providerId) {
          return {
            baseId: ext.config.name,
            mode: variant.suffix,
            isVariant: true,
          };
        }
      }
    }

    // 检查是否是已注册的 extension（直接或通过别名）
    const extension = this.get(providerId);
    if (extension) {
      return {
        baseId: extension.config.name,
        isVariant: false,
      };
    }

    return null;
  }

  /**
   * 检查是否为变体 ID
   */
  isVariant(id: string): boolean {
    const parsed = this.parseProviderId(id);
    return parsed?.isVariant ?? false;
  }

  /**
   * 获取基础 provider ID
   * 对于变体 ID 返回基础名称，对于别名返回规范名称
   */
  getBaseProviderId(id: string): string | null {
    const parsed = this.parseProviderId(id);
    return parsed?.baseId ?? null;
  }

  /**
   * 获取变体的模式/后缀
   */
  getVariantMode(variantId: string): string | null {
    const parsed = this.parseProviderId(variantId);
    return parsed?.mode ?? null;
  }

  /**
   * 获取某个基础 provider 的所有变体 IDs
   */
  getVariants(baseId: string): string[] {
    const extension = this.get(baseId);
    if (!extension?.config.variants) {
      return [];
    }

    return extension.config.variants.map(
      (v: ProviderVariant) => `${extension.config.name}-${v.suffix}`,
    );
  }

  /**
   * 创建 Provider 实例
   * 委托给 Extension 创建，并处理错误包装
   *
   * @param id - Provider ID
   * @param settings - Provider 配置
   * @returns Provider 实例
   */
  async createProvider(
    id: string,
    settings?: Record<string, unknown>,
  ): Promise<unknown> {
    const parsed = this.parseProviderId(id);
    if (!parsed) {
      throw new Error(
        `Provider extension "${id}" not found. Did you forget to register it?`,
      );
    }

    const { baseId, mode: variantSuffix } = parsed;

    const extension = this.get(baseId);
    if (!extension) {
      throw new Error(
        `Provider extension "${baseId}" not found. Did you forget to register it?`,
      );
    }

    try {
      return await extension.createProvider(settings, variantSuffix);
    } catch (error) {
      throw new ProviderCreationError(
        `Failed to create provider "${id}"`,
        id,
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  /**
   * 清空所有注册
   */
  clear(): void {
    // 清除所有 extension 的缓存
    for (const extension of this.extensions.values()) {
      extension.clearCache();
    }
    this.extensions.clear();
    this.aliasMap.clear();
  }
}

/**
 * 全局单例 Extension Registry
 * 进程级唯一实例，确保整个应用只有一个注册表
 */
export const extensionRegistry = new ExtensionRegistry();
