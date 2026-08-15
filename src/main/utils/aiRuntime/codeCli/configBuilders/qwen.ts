// info Qwen Code 配置 builder：modelProviders/env 合并 + 可写 settings 键

import { QWEN_WRITABLE_SETTINGS_KEYS } from '../constants';
import {
  applyManagedJsonSettings,
  asRecord,
  formatApiHost,
  isCherryManagedModel,
  omitKeysByPrefix,
  parseJson,
  renderJson,
} from '../configRender';
import { sanitizeQwenConfigBlob } from '../sanitize';
import type { BuildConfigContext, ExistingContent } from './context';
import type { CliConfigWriteFile } from './context';

export function buildQwenFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved } = ctx;
  const options = sanitizeQwenConfigBlob(ctx.configBlob);
  const base = parseJson(existing['qwen-settings'] ?? '{}');
  const envKey = 'CHERRY_QWEN_API_KEY';
  const baseModelProviders = asRecord(base.modelProviders);
  const existingModels = Array.isArray(baseModelProviders.openai)
    ? [...(baseModelProviders.openai as unknown[])]
    : [];
  const userModels = existingModels.filter(
    (item) => !isCherryManagedModel(item),
  );
  // info Qwen Code 走 OpenAI 兼容协议，baseUrl 需要完整 /v1 端点；展示名优先模型目录 name
  userModels.push({
    id: resolved.model,
    name: resolved.modelLabel ?? resolved.model,
    baseUrl: formatApiHost(resolved.baseUrl),
    envKey,
  });

  const existingEnv = omitKeysByPrefix(asRecord(base.env), 'CHERRY_');
  existingEnv[envKey] = resolved.apiKey;

  const security = asRecord(base.security);
  const merged = {
    ...base,
    modelProviders: { ...baseModelProviders, openai: userModels },
    env: existingEnv,
    security: {
      ...security,
      auth: { ...asRecord(security.auth), selectedType: 'openai' },
    },
    model: { name: resolved.model },
  };
  applyManagedJsonSettings(merged, options, QWEN_WRITABLE_SETTINGS_KEYS);
  return [{ target: 'qwen-settings', content: renderJson(merged) }];
}
