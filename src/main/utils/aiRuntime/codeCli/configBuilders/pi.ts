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
        // info 模型元数据：展示名回退 id，推理能力按模型目录标记，contextWindow 有效时写入
        models: [
          {
            id: resolved.model,
            name: resolved.modelLabel ?? resolved.model,
            reasoning: resolved.supportsReasoning === true,
            input: ['text'],
            ...(typeof resolved.contextWindow === 'number' &&
            resolved.contextWindow > 0
              ? { contextWindow: resolved.contextWindow }
              : {}),
          },
        ],
      },
    },
  };
  const settingsBase = parseJson(existing['pi-settings'] ?? '{}');
  const settings = {
    ...settingsBase,
    defaultProvider: key,
    defaultModel: resolved.model,
  };
  return [
    { target: 'pi-models', content: renderJson(models) },
    { target: 'pi-settings', content: renderJson(settings) },
  ];
}
