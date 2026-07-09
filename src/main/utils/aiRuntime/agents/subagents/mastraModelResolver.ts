// info Mastra model 解析器 — 项目 modelRef → Mastra model 配置
// info 标准供应商（openai/anthropic/google 等）用字符串，Mastra model router 自动解析
// info 自建/非标准供应商（zhipu 等）用对象形式 { id, url, apiKey } 走 createOpenAICompatible
// info 源码依据：embedding-router.ts:142（字符串）/ :206（对象形式）

import { parseModelRef } from '../../core/providerResolver';
import { resolveRuntimeConfigForAccount } from '../../core/resolveAIAssistantRuntimeConfig';
import { isStandardVendor } from './mastraProviderRegistry';
import { aiLogger } from '../../../logger';

// info 解析后的 Mastra model（字符串或 OpenAI 兼容对象）
// info 避免与 @mastra/core 的 MastraModelConfig 类型名冲突（结构不同）
export type ResolvedMastraModel = string | { id: string; url: string; apiKey: string };

// info 将项目 modelRef（'providerKey/modelId'）解析为 Mastra model 配置
// info 标准供应商 → 字符串 'providerKey/modelId'
// info 自建供应商 → { id, url, apiKey }（从项目 provider 配置取 baseUrl/apiKey）
export async function resolveMastraModel(modelRef: string): Promise<ResolvedMastraModel> {
  const parsed = parseModelRef(modelRef);
  if (!parsed) {
    throw new Error(`[mastraModelResolver] 无效 modelRef: ${modelRef}`);
  }
  const { providerKey, modelId } = parsed;

  // info 查找 provider 账户配置（拿 vendorId/baseUrl/apiKey）
  const runConfig = await resolveRuntimeConfigForAccount(providerKey);
  if (!runConfig) {
    // info 无账户配置时回退字符串，让 Mastra model router 尝试解析
    aiLogger.warn(`[mastraModelResolver] 未找到 Provider 账户: ${providerKey}，回退字符串形式`);
    return `${providerKey}/${modelId}`;
  }

  // info 标准供应商用字符串（Mastra model router 按 vendor 解析）
  if (isStandardVendor(runConfig.vendorId)) {
    return `${providerKey}/${modelId}`;
  }

  // info 自建/非标准供应商用对象形式（createOpenAICompatible）
  // info 适用于 OpenAI 兼容协议（项目自建 provider 如 zhipu 均为兼容协议）
  return {
    id: `${providerKey}/${modelId}`,
    url: runConfig.baseUrl,
    apiKey: runConfig.apiKey,
  };
}
