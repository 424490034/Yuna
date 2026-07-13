/**
 * Plugin 管理器
 *  @cherrystudio/ai-core/src/core/plugins/manager.ts
 *
 * 核心职责：
 * 1. 管理插件列表，按 enforce 优先级排序（pre -> normal -> post）
 * 2. 执行不同类型的钩子（First/Sequential/Parallel/Stream）
 * 3. 提供插件统计信息
 */

import type { AiPlugin, AiRequestContext } from './types';

/**
 * 插件统计信息
 */
interface PluginStats {
  /** 插件总数 */
  total: number;
  /** 按 enforce 阶段分类 */
  byPhase: {
    pre: number;
    normal: number;
    post: number;
  };
  /** 按钩子类型分类 */
  byHook: {
    resolveModel: number;
    loadTemplate: number;
    configureContext: number;
    transformParams: number;
    transformResult: number;
    onRequestStart: number;
    onRequestEnd: number;
    onError: number;
    transformStream: number;
  };
}

/**
 * 插件管理器
 * 管理插件生命周期和钩子执行
 *
 * @typeParam TParams - 请求参数类型
 * @typeParam TResult - 请求结果类型
 */
export class PluginManager<TParams = unknown, TResult = unknown> {
  /** 插件列表（已排序） */
  private plugins: AiPlugin<TParams, TResult>[] = [];

  /**
   * @param plugins - 初始插件列表
   */
  constructor(plugins: AiPlugin<TParams, TResult>[] = []) {
    this.plugins = this.sortPlugins(plugins);
  }

  /**
   * 添加插件
   */
  use(plugin: AiPlugin<TParams, TResult>): this {
    this.plugins = this.sortPlugins([...this.plugins, plugin]);
    return this;
  }

  /**
   * 移除插件
   *
   * @param pluginName - 插件名称
   */
  remove(pluginName: string): this {
    this.plugins = this.plugins.filter((p) => p.name !== pluginName);
    return this;
  }

  /**
   * 插件排序：pre -> normal -> post
   */
  private sortPlugins(
    plugins: AiPlugin<TParams, TResult>[],
  ): AiPlugin<TParams, TResult>[] {
    const pre: AiPlugin<TParams, TResult>[] = [];
    const normal: AiPlugin<TParams, TResult>[] = [];
    const post: AiPlugin<TParams, TResult>[] = [];

    for (const plugin of plugins) {
      if (plugin.enforce === 'pre') {
        pre.push(plugin);
      } else if (plugin.enforce === 'post') {
        post.push(plugin);
      } else {
        normal.push(plugin);
      }
    }

    return [...pre, ...normal, ...post];
  }

  /**
   * 执行 First 钩子 - 返回第一个有效结果
   * 用于 resolveModel 和 loadTemplate 钩子
   *
   * @param hookName - 钩子名称
   * @param arg - 传递给钩子的参数
   * @param context - AI 请求上下文
   * @returns 第一个非空结果，或 null
   */
  async executeFirst<T>(
    hookName: 'resolveModel' | 'loadTemplate',
    arg: unknown,
    context: AiRequestContext<TParams, TResult>,
  ): Promise<T | null> {
    for (const plugin of this.plugins) {
      const hook = plugin[hookName];
      if (hook) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const result = await (hook as any)(arg, context);
        if (result !== null && result !== undefined) {
          return result as T;
        }
      }
    }
    return null;
  }

  /**
   * 执行 transformParams 钩子 - 链式参数转换
   * 每个插件返回 Partial<TParams>，逐步合并到原始参数
   *
   * @param initialValue - 初始参数
   * @param context - AI 请求上下文
   * @returns 转换后的参数
   */
  async executeTransformParams(
    initialValue: TParams,
    context: AiRequestContext<TParams, TResult>,
  ): Promise<TParams> {
    let result = initialValue;

    for (const plugin of this.plugins) {
      if (plugin.transformParams) {
        const partial = await plugin.transformParams(result, context);
        // 合并 Partial 到现有参数
        result = { ...result, ...partial };
      }
    }

    return result;
  }

  /**
   * 执行 transformResult 钩子 - 链式结果转换
   * 每个插件接收并返回完整的 TResult
   *
   * @param initialValue - 初始结果
   * @param context - AI 请求上下文
   * @returns 转换后的结果
   */
  async executeTransformResult(
    initialValue: TResult,
    context: AiRequestContext<TParams, TResult>,
  ): Promise<TResult> {
    let result = initialValue;

    for (const plugin of this.plugins) {
      if (plugin.transformResult) {
        const transformed = await plugin.transformResult(result, context);
        result = transformed;
      }
    }

    return result;
  }

  /**
   * 执行 configureContext 钩子 - 串行配置上下文
   *
   * @param context - AI 请求上下文
   */
  async executeConfigureContext(
    context: AiRequestContext<TParams, TResult>,
  ): Promise<void> {
    for (const plugin of this.plugins) {
      if (plugin.configureContext) {
        await plugin.configureContext(context);
      }
    }
  }

  /**
   * 执行 Parallel 钩子 - 并行副作用
   *
   * @param hookName - 钩子名称
   * @param context - AI 请求上下文
   * @param result - 请求结果（仅 onRequestEnd）
   * @param error - 请求错误（仅 onError）
   */
  async executeParallel(
    hookName: 'onRequestStart' | 'onRequestEnd' | 'onError',
    context: AiRequestContext<TParams, TResult>,
    result?: TResult,
    error?: Error,
  ): Promise<void> {
    const promises = this.plugins
      .map((plugin) => {
        const hook = plugin[hookName];
        if (!hook) return null;

        if (hookName === 'onError' && error !== undefined) {
          return (hook as NonNullable<typeof plugin.onError>)(error, context);
        } else if (hookName === 'onRequestEnd' && result !== undefined) {
          return (hook as NonNullable<typeof plugin.onRequestEnd>)(
            context,
            result,
          );
        } else if (hookName === 'onRequestStart') {
          return (hook as NonNullable<typeof plugin.onRequestStart>)(context);
        }
        return null;
      })
      .filter((p): p is Promise<void> => p !== null);

    // 使用 Promise.all 让插件错误能够正确传播
    await Promise.all(promises);
  }

  /**
   * 收集所有流转换器
   *
   * @param params - 请求参数
   * @param context - AI 请求上下文
   * @returns TransformStream 数组
   */
  collectStreamTransforms(
    params: TParams,
    context: AiRequestContext<TParams, TResult>,
  ): unknown[] {
    return this.plugins
      .filter((plugin) => plugin.transformStream)
      .map((plugin) => plugin.transformStream?.(params, context));
  }

  /**
   * 获取所有插件信息
   */
  getPlugins(): AiPlugin<TParams, TResult>[] {
    return [...this.plugins];
  }

  /**
   * 获取插件统计信息
   */
  getStats(): PluginStats {
    const stats: PluginStats = {
      total: this.plugins.length,
      byPhase: { pre: 0, normal: 0, post: 0 },
      byHook: {
        resolveModel: 0,
        loadTemplate: 0,
        configureContext: 0,
        transformParams: 0,
        transformResult: 0,
        onRequestStart: 0,
        onRequestEnd: 0,
        onError: 0,
        transformStream: 0,
      },
    };

    for (const plugin of this.plugins) {
      // 统计 enforce 类型
      if (plugin.enforce === 'pre') stats.byPhase.pre++;
      else if (plugin.enforce === 'post') stats.byPhase.post++;
      else stats.byPhase.normal++;

      // 统计钩子数量
      if (plugin.resolveModel) stats.byHook.resolveModel++;
      if (plugin.loadTemplate) stats.byHook.loadTemplate++;
      if (plugin.configureContext) stats.byHook.configureContext++;
      if (plugin.transformParams) stats.byHook.transformParams++;
      if (plugin.transformResult) stats.byHook.transformResult++;
      if (plugin.onRequestStart) stats.byHook.onRequestStart++;
      if (plugin.onRequestEnd) stats.byHook.onRequestEnd++;
      if (plugin.onError) stats.byHook.onError++;
      if (plugin.transformStream) stats.byHook.transformStream++;
    }

    return stats;
  }
}
