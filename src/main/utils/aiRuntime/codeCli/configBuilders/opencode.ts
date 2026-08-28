// info OpenCode 配置 builder：provider/models 合并 + 模型 limit/推理 options

import {
  CHERRY_PROVIDER_PREFIX,
  OPEN_CODE_MANAGED_TOP_LEVEL_KEYS,
  OPENCODE_SCHEMA,
} from '../constants';
import {
  asRecord,
  formatApiHost,
  omitKeysByPrefix,
  openCodeNpmPackage,
  parseJson,
  providerKey,
  renderJson,
} from '../configRender';
import { isOpenCodePermissionMode } from '../permissionModes';
import { sanitizeOpenCodeConfigBlob } from '../sanitize';
import { mergeMcpServers } from './mcp';
import type { BuildConfigContext, ExistingContent } from './context';
import type { CliConfigWriteFile } from './context';

// info OpenCode 模型 limit：contextWindow 为正整数时写 limit.context（无 maxOutputTokens 数据源，仅写 context）
function buildOpenCodeModelLimit(
  contextWindow?: number,
): { context: number } | undefined {
  if (
    typeof contextWindow === 'number' &&
    Number.isInteger(contextWindow) &&
    contextWindow > 0
  ) {
    return { context: contextWindow };
  }
  return undefined;
}

// info OpenCode 供应商请求 options：headers 过滤出 string 值条目（对齐原版空对象不写）
function buildOpenCodeProviderOptions(
  resolved: BuildConfigContext['resolved'],
): { apiKey: string; baseURL: string; headers?: Record<string, string> } {
  const options: { apiKey: string; baseURL: string; headers?: Record<string, string> } = {
    apiKey: resolved.apiKey,
    // info OpenCode 的 AI SDK 会追加 /messages，baseURL 需要完整 /v1 端点
    baseURL: formatApiHost(resolved.baseUrl),
  };
  // info headers 值逐项 typeof 过滤（resolved.headers 值类型宽，需收窄为 string）
  const headers = Object.fromEntries(
    Object.entries(resolved.headers ?? {})
      .filter(([, value]) => typeof value === 'string')
      .map(([key, value]) => [key, value as string]),
  ) as Record<string, string>;
  if (Object.keys(headers).length > 0) options.headers = headers;
  return options;
}

// info OpenCode 推理模型 options（按供应商协议写对应协议字段，与 cherry 对齐）
// info anthropic 写 thinking 预算、google 写 thinkingConfig、openai 兼容写 reasoningEffort
function buildOpenCodeModelOptions(
  modelConfig: Record<string, unknown>,
  protocol: string | undefined,
  reasoning: boolean,
): void {
  if (protocol === 'anthropic-messages') {
    if (reasoning) {
      modelConfig.reasoning = true;
      modelConfig.options = {
        thinking: { budgetTokens: 10000, type: 'enabled' },
      };
    }
    return;
  }
  if (protocol === 'google-gemini') {
    if (reasoning) {
      modelConfig.reasoning = true;
      modelConfig.options = {
        thinkingConfig: { includeThoughts: true, thinkingBudget: -1 },
      };
    }
    return;
  }
  if (reasoning) {
    modelConfig.reasoning = true;
    modelConfig.options = { reasoningEffort: 'medium' };
  }
}

// info 组装 OpenCode 模型条目：展示名回退 id + limit + 推理 options
function buildOpenCodeModelConfig(
  resolved: BuildConfigContext['resolved'],
  protocol: string | undefined,
): Record<string, unknown> {
  const modelLimit = buildOpenCodeModelLimit(resolved.contextWindow);
  const modelConfig: Record<string, unknown> = {
    name: resolved.modelLabel ?? resolved.model,
    ...(modelLimit !== undefined ? { limit: modelLimit } : {}),
  };
  buildOpenCodeModelOptions(
    modelConfig,
    protocol,
    resolved.supportsReasoning === true,
  );
  return modelConfig;
}

export function buildOpenCodeFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved, preset, apiProtocol } = ctx;
  const options = sanitizeOpenCodeConfigBlob(ctx.configBlob);
  const key = providerKey(ctx.providerName);
  // info npm 包按供应商协议推导：anthropic 选 @ai-sdk/anthropic、responses 选 @ai-sdk/openai
  const npm = openCodeNpmPackage(
    apiProtocol ?? preset.modelProtocol ?? undefined,
  );
  const base = parseJson(existing['opencode-config'] ?? '{}');
  const preservedProviders = omitKeysByPrefix(
    asRecord(base.provider),
    CHERRY_PROVIDER_PREFIX,
  );
  const cleaned: Record<string, unknown> = { ...base };
  for (const managedKey of OPEN_CODE_MANAGED_TOP_LEVEL_KEYS)
    delete cleaned[managedKey];
  const compaction = asRecord(base.compaction);
  delete cleaned.compaction;
  delete compaction.auto;
  if (options.autoCompact === true) compaction.auto = true;

  const merged: Record<string, unknown> = {
    $schema: OPENCODE_SCHEMA,
    ...cleaned,
    model: `${key}/${resolved.model}`,
    provider: {
      ...preservedProviders,
      [key]: {
        npm,
        name: key,
        options: buildOpenCodeProviderOptions(resolved),
        // info 模型元数据：展示名回退 id，contextWindow 有效时写 limit.context，推理模型按协议写 options
        // info 多模型展开：主模型携带模型目录元数据，备用模型按主模型能力兜底（同一供应商账户共用元数据）
        models: {
          [resolved.model]: buildOpenCodeModelConfig(
            resolved,
            apiProtocol ?? preset.modelProtocol ?? undefined,
          ),
          ...Object.fromEntries(
            (resolved.fallbackModels ?? []).map((fallbackModel) => [
              fallbackModel,
              // info 备用模型清空 modelLabel，name 回退裸模型 id，避免与主模型同名无法区分
              buildOpenCodeModelConfig(
                { ...resolved, model: fallbackModel, modelLabel: undefined },
                apiProtocol ?? preset.modelProtocol ?? undefined,
              ),
            ]),
          ),
        },
      },
    },
  };
  if (Object.keys(compaction).length > 0) merged.compaction = compaction;
  if (isOpenCodePermissionMode(options.permissionMode))
    merged.permission = options.permissionMode;
  // info 平台 MCP 注入：顶层 mcp 映射合并（磁盘已有 → 平台目录，平台同名让步已有）
  const baseMcp = asRecord(base.mcp);
  const platformMcp = asRecord(ctx.platformMcp?.map);
  const mergedMcp = mergeMcpServers(
    Object.keys(baseMcp).length > 0 ? baseMcp : undefined,
    platformMcp,
  );
  if (mergedMcp) merged.mcp = mergedMcp;
  else delete merged.mcp;
  return [{ target: 'opencode-config', content: renderJson(merged) }];
}
