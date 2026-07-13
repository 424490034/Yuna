/**
 * Plugin 模块统一导出
 *  @cherrystudio/ai-core/src/core/plugins/index.ts
 */

// 核心类型 - 使用 export type 导出纯类型
export type { AiPlugin, AiRequestContext, AiRequestMetadata } from './types';

// 插件管理器
export { PluginManager } from './manager';

// ============================================================================
// 工具函数
// ============================================================================

import type { ProviderId } from '../providers/types';
import type { AiPlugin, AiRequestContext } from './types';

/**
 * 创建 AI 请求上下文
 *
 * @param providerId - Provider 唯一标识
 * @param model - 模型 ID 字符串或模型实例
 * @param originalParams - 原始请求参数
 * @returns AI 请求上下文对象
 */
export function createContext<TParams = unknown, TResult = unknown>(
  providerId: ProviderId,
  model: string | unknown,
  originalParams: TParams,
): AiRequestContext<TParams, TResult> {
  const modelIdForRequest =
    typeof model === 'string'
      ? model
      : (model as { modelId?: string })?.modelId || 'unknown';

  return {
    providerId,
    model,
    originalParams,
    metadata: {},
    startTime: Date.now(),
    requestId: `${providerId}-${modelIdForRequest}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    isRecursiveCall: false,
    // 初始化递归深度为 0
    recursiveDepth: 0,
    // 默认最大递归深度为 10
    maxRecursiveDepth: 10,
    extensions: new Map(),
    middlewares: [],
    // 占位递归调用函数，实际使用时会被 PluginEngine 替换
    recursiveCall: () => Promise.resolve(null as unknown as TResult),
  };
}

/**
 * 插件构建器 - 便于创建类型安全的插件
 *
 * @example
 * ```typescript
 * const myPlugin = definePlugin({
 *   name: 'myPlugin',
 *   transformParams: async (params, context) => {
 *     return { ...params, temperature: 0.5 }
 *   }
 * })
 * ```
 */
export function definePlugin<TParams, TResult>(
  plugin: AiPlugin<TParams, TResult>,
): AiPlugin<TParams, TResult>;
export function definePlugin(plugin: AiPlugin): AiPlugin;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function definePlugin<T extends (...args: any[]) => AiPlugin>(
  pluginFactory: T,
): T;
export function definePlugin(
  plugin: AiPlugin | ((...args: unknown[]) => AiPlugin),
) {
  return plugin;
}
