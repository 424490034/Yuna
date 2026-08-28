// info Pi CLI 配置 builder：models/settings 合并 + api 类型归一化

import { CHERRY_PROVIDER_PREFIX } from '../constants';
import {
  asRecord,
  omitKeysByPrefix,
  parseJson,
  piApiName,
  piBaseUrl,
  providerKey,
  renderJson,
} from '../configRender';
import { mergeMcpServers } from './mcp';
import type { BuildConfigContext, ExistingContent } from './context';
import type { CliConfigWriteFile } from './context';

export function buildPiFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved, preset, apiProtocol } = ctx;
  const key = providerKey(ctx.providerName);
  // info api 类型按供应商协议推导：anthropic 用 messages、gemini 用 generative-ai、responses 用 openai-responses
  const api = piApiName(apiProtocol ?? preset.modelProtocol ?? undefined);
  // info 供应商自定义请求头（string 值过滤，空不写；部分代理供应商必须携带）
  const providerHeaders = Object.fromEntries(
    Object.entries(resolved.headers ?? {}).filter(
      ([, v]) => typeof v === 'string' && v !== '',
    ),
  ) as Record<string, string>;
  const modelsBase = parseJson(existing['pi-models'] ?? '{}');
  const models: Record<string, unknown> = {
    ...modelsBase,
    providers: {
      ...omitKeysByPrefix(
        asRecord(modelsBase.providers),
        CHERRY_PROVIDER_PREFIX,
      ),
      [key]: {
        // info baseUrl 按 Pi api 类型归一化：google 需 /v1beta、openai 需 /v1、anthropic 裸 host
        baseUrl: piBaseUrl(api, resolved.baseUrl),
        api,
        apiKey: resolved.apiKey,
        // info 供应商自定义请求头（string 值过滤后非空才写）
        ...(Object.keys(providerHeaders).length > 0 ? { headers: providerHeaders } : {}),
        // info 模型元数据：展示名回退 id，推理能力按模型目录标记，contextWindow 有效时写入
        // info 多模型展开：主模型置首并携带模型目录元数据，备用模型复用同一份账户级元数据
        models: [
          {
            id: resolved.model,
            name: resolved.modelLabel ?? resolved.model,
            reasoning: resolved.supportsReasoning === true,
            // info 图像输入按模型目录标记（多模态模型写 ['text','image']）
            input: resolved.supportsImage === true ? ['text', 'image'] : ['text'],
            ...(typeof resolved.contextWindow === 'number' &&
            resolved.contextWindow > 0
              ? { contextWindow: resolved.contextWindow }
              : {}),
          },
          ...(resolved.fallbackModels ?? []).map((fallbackModel) => ({
            id: fallbackModel,
            name: fallbackModel,
            reasoning: resolved.supportsReasoning === true,
            input:
              resolved.supportsImage === true ? ['text', 'image'] : ['text'],
            ...(typeof resolved.contextWindow === 'number' &&
            resolved.contextWindow > 0
              ? { contextWindow: resolved.contextWindow }
              : {}),
          })),
        ],
      },
    },
  };
  const settingsBase = parseJson(existing['pi-settings'] ?? '{}');
  // info 平台 MCP 注入：settings.json mcpServers 映射合并（磁盘已有 → 平台目录，平台同名让步已有）
  const baseMcpServers = asRecord(settingsBase.mcpServers);
  const platformMcpServers = asRecord(ctx.platformMcp?.map);
  const mergedMcpServers = mergeMcpServers(
    Object.keys(baseMcpServers).length > 0 ? baseMcpServers : undefined,
    platformMcpServers,
  );
  const settings = {
    ...settingsBase,
    ...(mergedMcpServers ? { mcpServers: mergedMcpServers } : {}),
    defaultProvider: key,
    defaultModel: resolved.model,
  };
  return [
    { target: 'pi-models', content: renderJson(models) },
    { target: 'pi-settings', content: renderJson(settings) },
  ];
}
