/**
 * Agent 创建工厂
 *  @cherrystudio/ai-core/src/core/agents/createAgent.ts
 *
 * 复用 createExecutor 的 provider 解析 + 插件管线来构建 Agent
 */

import type { PlainObject } from '../types';
import type { AiPlugin } from '../plugins';
import type { CoreProviderSettingsMap } from '../providers/types';
import { createExecutor } from '../runtime';

/**
 * 创建 Agent 的配置选项
 *
 * @typeParam TSettingsMap - Provider Settings Map
 * @typeParam T - Provider ID 类型
 */
export interface CreateAgentOptions<
  TSettingsMap extends PlainObject = CoreProviderSettingsMap,
  T extends string = string,
> {
  /** Provider 唯一标识 */
  providerId: T;
  /** Provider 配置 */
  providerSettings: TSettingsMap[T & keyof TSettingsMap];
  /** 模型标识符 */
  modelId: string;
  /** 插件列表 */
  plugins?: AiPlugin[];
  /** Agent 设置 */
  // TODO: F12 替换为具体的 ToolLoopAgentSettings
  agentSettings: {
    /** 工具集 */
    tools?: PlainObject;
    /** 系统提示 */
    system?: string;
    /** 其他 AI SDK ToolLoopAgent 配置 */
    [key: string]: unknown;
  };
}

/**
 * 创建 AI Agent
 * 流程：createExecutor -> 注册内部插件 -> pluginEngine.resolveModel -> 构建 Agent
 *
 * @param options - Agent 配置选项
 * @returns Agent 实例
 *
 * TODO: F12 替换 ToolLoopAgent 类型
 */
export async function createAgent<
  TSettingsMap extends PlainObject = CoreProviderSettingsMap,
  T extends string = string,
>(options: CreateAgentOptions<TSettingsMap, T>): Promise<unknown> {
  const { providerId, providerSettings, modelId, plugins, agentSettings } =
    options;

  // 1. 创建 Executor（extensionRegistry 解析 provider）
  const executor = await createExecutor<TSettingsMap, T>(
    providerId,
    providerSettings,
    plugins,
  );

  // 2. 注册内部插件（与 streamText/generateText 一致）
  executor.pluginEngine.usePlugins([
    executor.createResolveModelPlugin(),
    executor.createConfigureContextPlugin(),
  ]);

  // 3. 通过 pluginEngine 解析模型（含 middleware 应用）
  const resolvedModel = await executor.pluginEngine.resolveModel(modelId);

  // 4. 构建 Agent
  // TODO: F12 替换为实际的 ToolLoopAgent 构造
  // return new ToolLoopAgent({
  //   ...agentSettings,
  //   model: resolvedModel
  // })
  void agentSettings;
  void resolvedModel;
  throw new Error('F12: ToolLoopAgent not yet implemented');
}
