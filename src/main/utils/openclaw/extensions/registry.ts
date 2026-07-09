import type {
  Extension,
  ExtensionContext,
  MarketplaceProviderExtension,
} from './types';
import {
  isMarketplaceProviderExtension,
} from './types';

/**
 * 扩展注册表单例
 * 管理扩展生命周期：注册、初始化、过滤、销毁
 */
class ExtensionRegistry {
  private extensions = new Map<string, Extension>();
  private ctx: ExtensionContext | null = null;

  /** 初始化所有已注册的扩展 */
  async initialize(ctx: ExtensionContext): Promise<void> {
    this.ctx = ctx;
    for (const ext of this.extensions.values()) {
      try {
        await ext.setup(ctx);
        console.log(`[extensions] 扩展 "${ext.id}" 已初始化`);
      } catch (err) {
        console.error(`[extensions] 扩展 "${ext.id}" 初始化失败:`, err);
      }
    }
  }

  /** 注册扩展 */
  register(extension: Extension): void {
    if (this.extensions.has(extension.id)) {
      console.warn(`[extensions] 扩展 "${extension.id}" 已注册，跳过重复`);
      return;
    }
    this.extensions.set(extension.id, extension);
    console.debug(`[extensions] 已注册扩展 "${extension.id}"`);

    /* 如果注册表已初始化，立即设置新扩展 */
    if (this.ctx) {
      void Promise.resolve(extension.setup(this.ctx)).catch((err) => {
        console.error(`[extensions] 延迟注册的扩展 "${extension.id}" 初始化失败:`, err);
      });
    }
  }

  /** 按 ID 获取扩展 */
  get(id: string): Extension | undefined {
    return this.extensions.get(id);
  }

  /** 获取所有扩展 */
  getAll(): Extension[] {
    return [...this.extensions.values()];
  }

  /** 获取市场供应者扩展 */
  getMarketplaceProvider(): MarketplaceProviderExtension | undefined {
    return this.getAll().find(isMarketplaceProviderExtension) as MarketplaceProviderExtension | undefined;
  }

  /** 销毁所有扩展 */
  async teardownAll(): Promise<void> {
    for (const ext of this.extensions.values()) {
      try {
        await ext.teardown?.();
      } catch (err) {
        console.warn(`[extensions] 扩展 "${ext.id}" 销毁失败:`, err);
      }
    }
    this.extensions.clear();
    this.ctx = null;
  }
}

export const extensionRegistry = new ExtensionRegistry();
