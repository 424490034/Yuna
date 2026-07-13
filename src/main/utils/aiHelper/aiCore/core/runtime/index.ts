/**
 * Runtime 模块导出
 * 提供运行时执行器的入口和便捷工厂函数
 *
 *  @cherrystudio/ai-core/src/core/runtime/index.ts
 */

// 主要的运行时执行器
export { RuntimeExecutor } from './executor';

// 导出类型
export type {
  EmbedManyParams,
  EmbedManyResult,
  GenerateImageParams,
  GenerateImageResult,
  GenerateTextParams,
  GenerateTextResult,
  RerankParams,
  RerankResult,
  RuntimeConfig,
  StreamTextParams,
  StreamTextResult,
} from './types';

// 导出错误
export {
  ImageGenerationError,
  ImageModelResolutionError,
  ModelNotSupportedError,
  RuntimeInitializationError,
} from './errors';

// ============================================================================
// 便捷工厂函数
// ============================================================================

import type { PlainObject } from '../types';
import type { AiPlugin } from '../plugins/types';
import { extensionRegistry } from '../providers';
import { RuntimeExecutor } from './executor';
import type { GenerateTextParams, StreamTextParams } from './types';

/**
 * 创建运行时执行器
 * 自动从 extensionRegistry 解析 Provider
 *
 * @param providerId - Provider 唯一标识
 * @param options - Provider 配置
 * @param plugins - 插件列表
 * @returns RuntimeExecutor 实例
 */
export async function createExecutor<
  TSettingsMap extends PlainObject = PlainObject,
  T extends string = string,
>(
  providerId: T,
  options: TSettingsMap[T & keyof TSettingsMap],
  plugins?: AiPlugin[],
): Promise<RuntimeExecutor<TSettingsMap, T>> {
  if (!extensionRegistry.has(providerId)) {
    throw new Error(`Provider extension "${providerId}" not registered`);
  }

  // 创建 Provider 实例
  const provider = await extensionRegistry.createProvider(
    providerId,
    (options as PlainObject) || {},
  );

  return RuntimeExecutor.create<TSettingsMap, T>(
    providerId,
    provider,
    options,
    plugins,
  );
}

/**
 * 直接流式文本生成
 *
 * @param providerId - Provider 唯一标识
 * @param options - Provider 配置
 * @param params - 流式文本生成参数
 * @param plugins - 插件列表
 * @returns 流式文本生成结果
 */
export async function streamText<
  TSettingsMap extends PlainObject = PlainObject,
  T extends string = string,
>(
  providerId: T,
  options: TSettingsMap[T & keyof TSettingsMap],
  params: StreamTextParams,
  plugins?: AiPlugin[],
): Promise<unknown> {
  const executor = await createExecutor<TSettingsMap, T>(
    providerId,
    options,
    plugins,
  );
  return executor.streamText(params);
}

/**
 * 直接文本生成
 *
 * @param providerId - Provider 唯一标识
 * @param options - Provider 配置
 * @param params - 文本生成参数
 * @param plugins - 插件列表
 * @returns 文本生成结果
 */
export async function generateText<
  TSettingsMap extends PlainObject = PlainObject,
  T extends string = string,
>(
  providerId: T,
  options: TSettingsMap[T & keyof TSettingsMap],
  params: GenerateTextParams,
  plugins?: AiPlugin[],
): Promise<unknown> {
  const executor = await createExecutor<TSettingsMap, T>(
    providerId,
    options,
    plugins,
  );
  return executor.generateText(params);
}

/**
 * 直接图像生成
 *
 * @param providerId - Provider 唯一标识
 * @param options - Provider 配置
 * @param params - 图像生成参数
 * @param plugins - 插件列表
 * @returns 图像生成结果
 */
export async function generateImage<
  TSettingsMap extends PlainObject = PlainObject,
  T extends string = string,
>(
  providerId: T,
  options: TSettingsMap[T & keyof TSettingsMap],
  params: Record<string, unknown> & { model: string | unknown },
  plugins?: AiPlugin[],
): Promise<unknown> {
  const executor = await createExecutor<TSettingsMap, T>(
    providerId,
    options,
    plugins,
  );
  return executor.generateImage(params);
}

/**
 * 直接批量嵌入文本
 *
 * @param providerId - Provider 唯一标识
 * @param options - Provider 配置
 * @param params - 嵌入参数
 * @param plugins - 插件列表
 * @returns 嵌入结果
 */
export async function embedMany<
  TSettingsMap extends PlainObject = PlainObject,
  T extends string = string,
>(
  providerId: T,
  options: TSettingsMap[T & keyof TSettingsMap],
  params: Record<string, unknown> & { model: string | unknown },
  plugins?: AiPlugin[],
): Promise<unknown> {
  const executor = await createExecutor<TSettingsMap, T>(
    providerId,
    options,
    plugins,
  );
  return executor.embedMany(params);
}

/**
 * 直接重排序
 *
 * @param providerId - Provider 唯一标识
 * @param options - Provider 配置
 * @param params - 重排序参数
 * @param plugins - 插件列表
 * @returns 重排序结果
 */
export async function rerank<
  TSettingsMap extends PlainObject = PlainObject,
  T extends string = string,
>(
  providerId: T,
  options: TSettingsMap[T & keyof TSettingsMap],
  params: Record<string, unknown> & { model: string | unknown },
  plugins?: AiPlugin[],
): Promise<unknown> {
  const executor = await createExecutor<TSettingsMap, T>(
    providerId,
    options,
    plugins,
  );
  return executor.rerank(params);
}

// === Agent ===
export { createAgent } from '../agents';
export type { CreateAgentOptions } from '../agents';
