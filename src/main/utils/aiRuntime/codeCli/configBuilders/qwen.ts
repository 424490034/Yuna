// info Qwen Code 配置 builder：modelProviders/env 合并 + 可写 settings 键

import { QWEN_API_KEY_ENV, QWEN_WRITABLE_SETTINGS_KEYS, YUNA_ENV_PREFIX } from '../constants';
import {
  applyManagedJsonSettings,
  asRecord,
  formatApiHost,
  isYunaManagedModel,
  omitKeysByPrefix,
  parseJson,
  renderJson,
} from '../configRender';
import { sanitizeQwenConfigBlob } from '../sanitize';
import { mergeMcpServerList } from './mcp';
import type { BuildConfigContext, ExistingContent } from './context';
import type { CliConfigWriteFile } from './context';

export function buildQwenFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved } = ctx;
  const options = sanitizeQwenConfigBlob(ctx.configBlob);
  const base = parseJson(existing['qwen-settings'] ?? '{}');
  const envKey = QWEN_API_KEY_ENV;
  const baseModelProviders = asRecord(base.modelProviders);
  const existingModels = Array.isArray(baseModelProviders.openai)
    ? [...(baseModelProviders.openai as unknown[])]
    : [];
  const userModels = existingModels.filter(
    (item) => !isYunaManagedModel(item),
  );
  // info Qwen Code 走 OpenAI 兼容协议，baseUrl 需要完整 /v1 端点；展示名优先模型目录 name
  userModels.push({
    id: resolved.model,
    name: resolved.modelLabel ?? resolved.model,
    baseUrl: formatApiHost(resolved.baseUrl),
    envKey,
  });

  const existingEnv = omitKeysByPrefix(asRecord(base.env), YUNA_ENV_PREFIX);
  existingEnv[envKey] = resolved.apiKey;

  const security = asRecord(base.security);
  const merged: Record<string, unknown> = {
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
  // info 平台 MCP 注入：mcpServers 数组按 name 去重合并（磁盘已有优先，平台同名让步）
  const mergedMcpList = mergeMcpServerList(
    Array.isArray(base.mcpServers) ? base.mcpServers : undefined,
    ctx.platformMcp?.list,
  );
  if (mergedMcpList.length > 0) merged.mcpServers = mergedMcpList;
  else delete merged.mcpServers;
  return [{ target: 'qwen-settings', content: renderJson(merged) }];
}
