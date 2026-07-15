/**
 * Feature 插件引擎
 *  @cherrystudio/ai-core/src/core/runtime/pluginEngine.ts
 *
 * 核心职责：
 * 1. 管理插件集合
 * 2. 执行插件管线的完整生命周期（请求前/中/后）
 * 3. 处理递归调用和深度控制
 * 4. 支持流式和非流式两种执行路径
 */

import { ModelResolutionError, RecursiveDepthError } from '../errors';
import type { AiPlugin, AiRequestContext } from '../plugins/types';
import { PluginManager, createContext } from '../plugins';

/**
 * 插件增强的 AI 运行时引擎
 * 专注于插件管线处理，协调请求生命周期中的各个钩子
 */
export class PluginEngine<T extends string = string> {
  /** 基础插件存储 */
  private basePlugins: AiPlugin[] = [];

  /**
   * @param providerId - Provider 唯一标识
   * @param plugins - 初始插件列表
   */
  constructor(
    private readonly providerId: T,
    plugins: AiPlugin[] = [],
  ) {
    this.basePlugins = plugins;
  }

  /**
   * 添加单个插件
   */
  use(plugin: AiPlugin): this {
    this.basePlugins.push(plugin);
    return this;
  }

  /**
   * 批量添加插件
   */
  usePlugins(plugins: AiPlugin[]): this {
    this.basePlugins.push(...plugins);
    return this;
  }

  /**
   * 移除插件
   *
   * @param pluginName - 插件名称
   */
  removePlugin(pluginName: string): this {
    this.basePlugins = this.basePlugins.filter((p) => p.name !== pluginName);
    return this;
  }

  /**
   * 获取插件统计
   */
  getPluginStats() {
    const tempManager = new PluginManager(this.basePlugins);
    return tempManager.getStats();
  }

  /**
   * 获取所有插件
   */
  getPlugins(): AiPlugin[] {
    return [...this.basePlugins];
  }

  /**
   * 通过插件管线解析模型
   * configureContext -> resolveModel
   * 返回可用于外部消费者（如 ToolLoopAgent）的模型实例
   *
   * @param modelId - 模型标识符
   * @returns 解析后的模型实例
   */
  async resolveModel(modelId: string): Promise<unknown> {
    const context = createContext(this.providerId, modelId, {});
    const manager = new PluginManager(this.basePlugins);

    // 1. configureContext - 收集 middlewares 等
    await manager.executeConfigureContext(context);

    // 2. resolveModel - 字符串 -> 模型实例
    const resolved = await manager.executeFirst<unknown>(
      'resolveModel',
      modelId,
      context,
    );
    if (!resolved) {
      throw new ModelResolutionError(modelId, this.providerId);
    }

    return resolved;
  }

  /**
   * 执行带插件的非流式操作
   * 完整生命周期：configureContext -> onRequestStart -> resolveModel -> transformParams -> executor -> transformResult -> onRequestEnd
   *
   * @param methodName - 方法名称
   * @param params - 请求参数
   * @param executor - 实际执行函数
   * @param context - 可选的请求上下文
   * @returns 执行结果
   */
  async executeWithPlugins<TParams extends Record<string, unknown>, TResult>(
    methodName: string,
    params: TParams,
    executor: (model: unknown, transformedParams: TParams) => TResult,
    context?: AiRequestContext<TParams, TResult>,
  ): Promise<TResult> {
    // 统一处理模型解析
    let resolvedModel: unknown | undefined;
    let modelId: string;
    const { model } = params;

    if (typeof model === 'string') {
      modelId = model;
    } else {
      resolvedModel = model;
      modelId = (model as { modelId?: string }).modelId ?? 'unknown';
    }

    // 创建类型安全的 context
    const ctx =
      context ??
      createContext<TParams, TResult>(this.providerId, model, params);

    // 创建类型化的 manager
    const manager = new PluginManager<TParams, TResult>(
      this.basePlugins as AiPlugin<TParams, TResult>[],
    );

    // 递归调用函数（增加深度限制）
    ctx.recursiveCall = async <R = TResult>(
      newParams: Partial<TParams>,
    ): Promise<R> => {
      if (ctx.recursiveDepth >= ctx.maxRecursiveDepth) {
        throw new RecursiveDepthError(
          ctx.requestId,
          ctx.recursiveDepth,
          ctx.maxRecursiveDepth,
        );
      }

      const previousDepth = ctx.recursiveDepth;
      const wasRecursive = ctx.isRecursiveCall;

      try {
        ctx.recursiveDepth = previousDepth + 1;
        ctx.isRecursiveCall = true;

        return (await this.executeWithPlugins(
          methodName,
          { ...params, ...newParams } as TParams,
          executor,
          ctx,
        )) as unknown as R;
      } finally {
        // finally 确保状态恢复
        ctx.recursiveDepth = previousDepth;
        ctx.isRecursiveCall = wasRecursive;
      }
    };

    try {
      // 0. 配置上下文
      await manager.executeConfigureContext(ctx);

      // 1. 触发请求开始事件
      await manager.executeParallel('onRequestStart', ctx);

      // 2. 解析模型（如果是字符串）
      if (typeof model === 'string') {
        const resolved = await manager.executeFirst<unknown>(
          'resolveModel',
          modelId,
          ctx,
        );
        if (!resolved) {
          throw new ModelResolutionError(modelId, this.providerId);
        }
        resolvedModel = resolved;
      }

      if (!resolvedModel) {
        throw new ModelResolutionError(modelId, this.providerId);
      }

      // 3. 转换请求参数
      const transformedParams = await manager.executeTransformParams(
        params,
        ctx,
      );

      // 4. 执行具体的 API 调用
      const result = await executor(resolvedModel, transformedParams);

      // 5. 转换结果
      const transformedResult = await manager.executeTransformResult(
        result,
        ctx,
      );

      // 6. 触发完成事件
      await manager.executeParallel('onRequestEnd', ctx, transformedResult);

      return transformedResult;
    } catch (error) {
      // 7. 触发错误事件
      await manager.executeParallel('onError', ctx, undefined, error as Error);
      throw error;
    }
  }

  /**
   * 执行带插件的流式操作
   * 完整生命周期：configureContext -> onRequestStart -> resolveModel -> transformParams -> collectStreamTransforms -> executor -> transformResult -> onRequestEnd
   *
   * @param methodName - 方法名称
   * @param params - 请求参数
   * @param executor - 实际执行函数（接收 model + transformedParams + streamTransforms）
   * @param context - 可选的请求上下文
   * @returns 流式结果
   */
  async executeStreamWithPlugins<
    TParams extends Record<string, unknown>,
    TResult,
  >(
    methodName: string,
    params: TParams,
    executor: (
      model: unknown,
      transformedParams: TParams,
      streamTransforms: unknown[],
    ) => TResult,
    context?: AiRequestContext<TParams, TResult>,
  ): Promise<TResult> {
    // 统一处理模型解析
    let resolvedModel: unknown | undefined;
    let modelId: string;
    const { model } = params;

    if (typeof model === 'string') {
      modelId = model;
    } else {
      resolvedModel = model;
      modelId = (model as { modelId?: string }).modelId ?? 'unknown';
    }

    // 创建类型安全的 context
    const ctx =
      context ??
      createContext<TParams, TResult>(this.providerId, model, params);

    // 创建类型化的 manager
    const manager = new PluginManager<TParams, TResult>(
      this.basePlugins as AiPlugin<TParams, TResult>[],
    );

    // 递归调用函数（增加深度限制）
    ctx.recursiveCall = async <R = TResult>(
      newParams: Partial<TParams>,
    ): Promise<R> => {
      if (ctx.recursiveDepth >= ctx.maxRecursiveDepth) {
        throw new RecursiveDepthError(
          ctx.requestId,
          ctx.recursiveDepth,
          ctx.maxRecursiveDepth,
        );
      }

      const previousDepth = ctx.recursiveDepth;
      const wasRecursive = ctx.isRecursiveCall;

      try {
        ctx.recursiveDepth = previousDepth + 1;
        ctx.isRecursiveCall = true;

        return (await this.executeStreamWithPlugins(
          methodName,
          { ...params, ...newParams } as TParams,
          executor,
          ctx,
        )) as unknown as R;
      } finally {
        // finally 确保状态恢复
        ctx.recursiveDepth = previousDepth;
        ctx.isRecursiveCall = wasRecursive;
      }
    };

    try {
      // 0. 配置上下文
      await manager.executeConfigureContext(ctx);

      // 1. 触发请求开始事件
      await manager.executeParallel('onRequestStart', ctx);

      // 2. 解析模型（如果是字符串）
      if (typeof model === 'string') {
        const resolved = await manager.executeFirst<unknown>(
          'resolveModel',
          modelId,
          ctx,
        );
        if (!resolved) {
          throw new ModelResolutionError(modelId, this.providerId);
        }
        resolvedModel = resolved;
        // 更新 context.model 为已解析的实例
        ctx.model = resolvedModel;
      }

      if (!resolvedModel) {
        throw new ModelResolutionError(modelId, this.providerId);
      }

      // 3. 转换请求参数
      const transformedParams = await manager.executeTransformParams(
        params,
        ctx,
      );

      // 4. 收集流转换器
      const streamTransforms = manager.collectStreamTransforms(
        transformedParams,
        ctx,
      );

      // 5. 执行流式 API 调用
      const result = executor(
        resolvedModel,
        transformedParams,
        streamTransforms,
      );

      // 6. 转换结果
      const transformedResult = await manager.executeTransformResult(
        result,
        ctx,
      );

      // 7. 触发完成事件
      await manager.executeParallel('onRequestEnd', ctx, transformedResult);

      return transformedResult;
    } catch (error) {
      // 8. 触发错误事件
      await manager.executeParallel('onError', ctx, undefined, error as Error);
      throw error;
    }
  }

  /**
   * 执行带插件的图像生成操作
   * 完整生命周期：configureContext -> onRequestStart -> resolveModel -> transformParams -> executor -> transformResult -> onRequestEnd
   *
   * @param methodName - 方法名称
   * @param params - 请求参数
   * @param executor - 实际执行函数
   * @param context - 可选的请求上下文
   * @returns 图像生成结果
   */
  async executeImageWithPlugins<
    TParams extends Record<string, unknown>,
    TResult,
  >(
    methodName: string,
    params: TParams,
    executor: (model: unknown, transformedParams: TParams) => TResult,
    context?: AiRequestContext<TParams, TResult>,
  ): Promise<TResult> {
    // 统一处理模型解析
    let resolvedModel: unknown | undefined;
    let modelId: string;
    const { model } = params;

    if (typeof model === 'string') {
      modelId = model;
    } else {
      resolvedModel = model;
      modelId = (model as { modelId?: string }).modelId ?? 'unknown';
    }

    // 创建类型安全的 context
    const ctx =
      context ??
      createContext<TParams, TResult>(this.providerId, model, params);

    // 创建类型化的 manager
    const manager = new PluginManager<TParams, TResult>(
      this.basePlugins as AiPlugin<TParams, TResult>[],
    );

    // 递归调用函数（增加深度限制）
    ctx.recursiveCall = async <R = TResult>(
      newParams: Partial<TParams>,
    ): Promise<R> => {
      if (ctx.recursiveDepth >= ctx.maxRecursiveDepth) {
        throw new RecursiveDepthError(
          ctx.requestId,
          ctx.recursiveDepth,
          ctx.maxRecursiveDepth,
        );
      }

      const previousDepth = ctx.recursiveDepth;
      const wasRecursive = ctx.isRecursiveCall;

      try {
        ctx.recursiveDepth = previousDepth + 1;
        ctx.isRecursiveCall = true;

        return (await this.executeImageWithPlugins(
          methodName,
          { ...params, ...newParams } as TParams,
          executor,
          ctx,
        )) as unknown as R;
      } finally {
        // finally 确保状态恢复
        ctx.recursiveDepth = previousDepth;
        ctx.isRecursiveCall = wasRecursive;
      }
    };

    try {
      // 0. 配置上下文
      await manager.executeConfigureContext(ctx);

      // 1. 触发请求开始事件
      await manager.executeParallel('onRequestStart', ctx);

      // 2. 解析模型（如果是字符串）
      if (typeof model === 'string') {
        const resolved = await manager.executeFirst<unknown>(
          'resolveModel',
          modelId,
          ctx,
        );
        if (!resolved) {
          throw new ModelResolutionError(modelId, this.providerId);
        }
        resolvedModel = resolved;
      }

      if (!resolvedModel) {
        throw new ModelResolutionError(modelId, this.providerId);
      }

      // 3. 转换请求参数
      const transformedParams = await manager.executeTransformParams(
        params,
        ctx,
      );

      // 4. 执行图像生成
      const result = await executor(resolvedModel, transformedParams);

      // 5. 转换结果
      const transformedResult = await manager.executeTransformResult(
        result,
        ctx,
      );

      // 6. 触发完成事件
      await manager.executeParallel('onRequestEnd', ctx, transformedResult);

      return transformedResult;
    } catch (error) {
      // 7. 触发错误事件
      await manager.executeParallel('onError', ctx, undefined, error as Error);
      throw error;
    }
  }
}
