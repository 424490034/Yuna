/**
 * Provider Extension 类
 *  @cherrystudio/ai-core/src/core/providers/core/ProviderExtension.ts
 *
 * 核心职责：
 * 1. 定义 Provider 的统一接口
 * 2. 管理 Provider 实例生命周期和缓存（LRU，最大 10 个实例）
 * 3. 防止并发的重复创建
 * 4. 支持链式配置
 */

import { mergeDeep } from '../../utils';
import type { PlainObject } from '../../types';
import type {
  ProviderCreatorFunction,
  ProviderExtensionConfig,
  ProviderVariant,
} from '../types';

/**
 * Provider Extension 实例缓存最大容量
 */
const MAX_CACHE_SIZE = 10;

/**
 * Provider Extension 类
 *
 * @typeParam TSettings - Provider 配置类型
 * @typeParam TConfig - 配置对象类型（幻影类型参数，用于自动推导 Provider IDs）
 */
export class ProviderExtension<
  TSettings = Record<string, unknown>,
  TConfig extends ProviderExtensionConfig<TSettings, string> =
    ProviderExtensionConfig<TSettings, string>,
> {
  /** Provider 实例缓存 - 按 settings hash 存储，LRU 自动清理 */
  private instances: Map<string, unknown>;

  /** In-flight promise map - 防止并发创建相同 settings 的 provider */
  private pendingCreations: Map<string, Promise<unknown>> = new Map();

  /** 实例创建顺序队列 - 用于 LRU 驱逐 */
  private instanceOrder: string[] = [];

  constructor(public readonly config: TConfig) {
    if (!config.name) {
      throw new Error('ProviderExtension: name is required');
    }

    this.instances = new Map<string, unknown>();
  }

  /**
   * 静态工厂方法 - 创建 Provider Extension
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  static create<const TConfig extends ProviderExtensionConfig<any, string>>(
    config: TConfig | (() => TConfig),
  ): ProviderExtension<Record<string, unknown>, TConfig> {
    const resolvedConfig = typeof config === 'function' ? config() : config;
    return new ProviderExtension(resolvedConfig);
  }

  /**
   * Options getter - 只读配置
   */
  get options(): Readonly<Partial<TSettings>> {
    return Object.freeze({ ...this.config.defaultOptions });
  }

  /**
   * 计算 settings 的稳定 hash 用于缓存键
   */
  private computeHash(settings?: TSettings, variantSuffix?: string): string {
    const baseKey = (() => {
      if (settings === undefined || settings === null) {
        return 'default';
      }

      // 按 key 排序后 JSON 序列化，保证稳定性
      const sortedKeys = Object.keys(
        settings as Record<string, unknown>,
      ).sort();
      const sorted: Record<string, unknown> = {};
      for (const key of sortedKeys) {
        sorted[key] = (settings as Record<string, unknown>)[key];
      }

      try {
        return JSON.stringify(sorted);
      } catch {
        // 如果 JSON.stringify 失败（如 BigInt），使用安全回退
        return `settings:${sortedKeys.join(',')}:${Date.now()}`;
      }
    })();

    return variantSuffix ? `${baseKey}:${variantSuffix}` : baseKey;
  }

  /**
   * LRU 驱逐 - 当缓存超过最大容量时移除最旧的条目
   */
  private evictLRU(): void {
    while (this.instanceOrder.length > MAX_CACHE_SIZE) {
      const oldestKey = this.instanceOrder.shift();
      if (oldestKey) {
        this.instances.delete(oldestKey);
      }
    }
  }

  /**
   * 记录缓存访问 - 将条目移到 LRU 队列末尾
   */
  private touchCache(key: string): void {
    const index = this.instanceOrder.indexOf(key);
    if (index !== -1) {
      this.instanceOrder.splice(index, 1);
    }
    this.instanceOrder.push(key);
  }

  /**
   * 创建 Provider 实例
   * 相同 settings 会复用实例，不同 settings 会创建新实例
   * 防并发：相同 key 的并发请求共享同一个创建 Promise
   *
   * @param settings - Provider 配置
   * @param variantSuffix - 变体后缀
   * @returns Provider 实例
   */
  async createProvider(
    settings?: TSettings,
    variantSuffix?: string,
  ): Promise<unknown> {
    // 验证变体存在
    if (variantSuffix) {
      const variant = this.getVariant(variantSuffix);
      if (!variant) {
        const availableVariants =
          this.config.variants
            ?.map((v: ProviderVariant) => v.suffix)
            .join(', ') || 'none';
        throw new Error(
          `ProviderExtension "${this.config.name}": variant "${variantSuffix}" not found. Available variants: ${availableVariants}`,
        );
      }
    }

    // 合并默认选项和传入设置
    const mergedSettings = mergeDeep(
      (this.config.defaultOptions || {}) as PlainObject,
      (settings || {}) as PlainObject,
    ) as unknown as TSettings;

    const hash = this.computeHash(mergedSettings, variantSuffix);

    // 检查缓存
    const cachedInstance = this.instances.get(hash);
    if (cachedInstance) {
      this.touchCache(hash);
      return cachedInstance;
    }

    // 检查是否有进行中的创建
    const pending = this.pendingCreations.get(hash);
    if (pending) {
      return pending;
    }

    // 创建新实例
    const creationPromise = this.doCreateProvider(
      mergedSettings,
      variantSuffix,
      hash,
    );
    this.pendingCreations.set(hash, creationPromise);

    try {
      return await creationPromise;
    } finally {
      this.pendingCreations.delete(hash);
    }
  }

  /**
   * 执行 Provider 创建
   */
  private async doCreateProvider(
    mergedSettings: TSettings,
    variantSuffix: string | undefined,
    hash: string,
  ): Promise<unknown> {
    let baseProvider: unknown;

    // 创建基础 Provider
    if (this.config.create) {
      baseProvider = await Promise.resolve(this.config.create(mergedSettings));
    } else if (this.config.import && this.config.creatorFunctionName) {
      const module = await this.config.import();
      const creatorFn = module[this.config.creatorFunctionName];

      if (!creatorFn || typeof creatorFn !== 'function') {
        throw new Error(
          `ProviderExtension "${this.config.name}": creatorFunctionName "${this.config.creatorFunctionName}" not found in imported module`,
        );
      }

      baseProvider = await Promise.resolve(
        (creatorFn as ProviderCreatorFunction<TSettings>)(mergedSettings),
      );
    } else {
      throw new Error(
        `ProviderExtension "${this.config.name}": cannot create provider, invalid configuration`,
      );
    }

    // 处理变体
    let finalProvider: unknown;
    if (variantSuffix) {
      const variant = this.getVariant(variantSuffix);
      if (
        variant &&
        (
          variant as {
            transform?: (base: unknown, settings: TSettings) => unknown;
          }
        ).transform
      ) {
        // 缓存基础 provider
        const baseHash = this.computeHash(mergedSettings);
        if (!this.instances.has(baseHash)) {
          this.instances.set(baseHash, baseProvider);
          this.instanceOrder.push(baseHash);
          this.evictLRU();
        }
        // 应用变体转换
        const variantWithTransform = variant as unknown as {
          transform: (
            base: unknown,
            settings: Record<string, unknown>,
          ) => unknown;
        };
        finalProvider = await Promise.resolve(
          variantWithTransform.transform(
            baseProvider,
            mergedSettings as Record<string, unknown>,
          ),
        );
      } else {
        finalProvider = baseProvider;
      }
    } else {
      finalProvider = baseProvider;
    }

    // 存入缓存
    this.instances.set(hash, finalProvider);
    this.instanceOrder.push(hash);
    this.evictLRU();

    return finalProvider;
  }

  /**
   * 配置 provider（链式调用）
   * 返回一个新的 Extension 实例，不修改原实例
   *
   * @param settings - 要合并的配置
   * @returns 新的 ProviderExtension 实例
   */
  configure(settings: Partial<TSettings>): ProviderExtension<TSettings> {
    return new ProviderExtension({
      ...this.config,
      defaultOptions: mergeDeep(
        (this.config.defaultOptions || {}) as PlainObject,
        (settings as PlainObject) || {},
      ) as Partial<TSettings>,
    });
  }

  /**
   * 获取所有 provider IDs（包含变体和别名）
   */
  getProviderIds(): string[] {
    const ids = [this.config.name, ...(this.config.aliases || [])];

    if (this.config.variants) {
      for (const variant of this.config.variants) {
        ids.push(`${this.config.name}-${variant.suffix}`);
      }
    }

    return ids;
  }

  /**
   * 检查给定 ID 是否属于此 Extension
   */
  hasProviderId(id: string): boolean {
    return this.getProviderIds().includes(id);
  }

  /**
   * 获取变体配置
   */
  getVariant(suffix: string): ProviderVariant | undefined {
    return this.config.variants?.find(
      (v: ProviderVariant) => v.suffix === suffix,
    );
  }

  /**
   * 清除所有缓存的 Provider 实例
   */
  clearCache(): void {
    this.instances.clear();
    this.pendingCreations.clear();
    this.instanceOrder = [];
  }

  /**
   * 获取已缓存的 provider 实例（如果存在）
   * 优先返回非变体的基础实例
   */
  getCachedProvider(): unknown | undefined {
    // 优先找非变体实例
    for (const [key, value] of this.instances) {
      if (!key.includes(':')) return value;
    }
    // 回退到任意实例
    for (const [, value] of this.instances) {
      return value;
    }
    return undefined;
  }

  /**
   * 获取缓存统计信息
   */
  getCacheStats(): { size: number } {
    return {
      size: this.instances.size,
    };
  }
}

// 类型重导出，避免循环引用
export type {
  ProviderCreatorFunction,
  ProviderExtensionConfig,
  ProviderModule,
} from '../types';
