// info OpenCode 配置 builder：provider/models 合并 + 模型 limit/推理 options

import {
  OPEN_CODE_MANAGED_TOP_LEVEL_KEYS,
  OPENCODE_SCHEMA,
  YUNA_PROVIDER_PREFIX,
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

// info OpenCode 供应商请求 options：headers 过滤出 string 值条目（空对象不写）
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

// info OpenCode 推理模型 options（按供应商协议写对应协议字段）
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
// info forceReasoning：面板「启用推理」开关，开启时无视模型能力标记强制写入 reasoning
function buildOpenCodeModelConfig(
  resolved: BuildConfigContext['resolved'],
  protocol: string | undefined,
  forceReasoning = false,
): Record<string, unknown> {
  const modelLimit = buildOpenCodeModelLimit(resolved.contextWindow);
  const modelConfig: Record<string, unknown> = {
    name: resolved.modelLabel ?? resolved.model,
    ...(modelLimit !== undefined ? { limit: modelLimit } : {}),
  };
  buildOpenCodeModelOptions(
    modelConfig,
    protocol,
    forceReasoning || resolved.supportsReasoning === true,
  );
  // info 多模态：图片输入按能力标记写 modalities（schema：input/output 均必填，对话场景输出固定 text）
  // info 主模型与备用模型共用本函数，备用条目自动按主模型能力兜底
  if (resolved.supportsImage === true) {
    modelConfig.modalities = { input: ['text', 'image'], output: ['text'] };
  }
  return modelConfig;
}

// info 存量坏条目自愈：历史版本 stdio 投影曾写 command:"npx" 字符串 + args 分离 + env 字段名 +
// info 无 enabled（opencode 校验拒绝 "Expected array" / "Missing key enabled"）。
// info 归一化磁盘既有条目为合法形状（argv 合并 / environment 迁移 / local 补 enabled），
// info 避免合并"磁盘优先"让坏条目永生（用户手修后仍被覆盖感知为复发）。
function normalizeOpenCodeMcpEntry(entry: unknown): unknown {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return entry;
  }
  const next: Record<string, unknown> = { ...(entry as Record<string, unknown>) };
  // info command 字符串 → argv 数组合并（command 已为数组时不并入 args，最小干预用户手写条目）
  if (typeof next.command === 'string') {
    const args = Array.isArray(next.args) ? next.args : [];
    next.command = [next.command, ...args];
    delete next.args;
  }
  // info env → environment 字段名迁移
  if (next.env && !next.environment) {
    next.environment = next.env;
    delete next.env;
  }
  // info local 条目补 enabled 缺省（opencode 校验必填，缺省语义即启用）
  if (next.type === 'local' && next.enabled === undefined) {
    next.enabled = true;
  }
  return next;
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
    YUNA_PROVIDER_PREFIX,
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
            options.reasoningEnabled === true,
          ),
          ...Object.fromEntries(
            (resolved.fallbackModels ?? []).map((fallbackModel) => [
              fallbackModel,
              // info 备用模型清空 modelLabel，name 回退裸模型 id，避免与主模型同名无法区分
              buildOpenCodeModelConfig(
                { ...resolved, model: fallbackModel, modelLabel: undefined },
                apiProtocol ?? preset.modelProtocol ?? undefined,
                options.reasoningEnabled === true,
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
  // info 平台 MCP 注入：顶层 mcp 映射合并（磁盘已有先归一化自愈坏条目 → 平台目录，平台同名让步已有）
  const baseMcp = asRecord(base.mcp);
  const normalizedBaseMcp = Object.fromEntries(
    Object.entries(baseMcp).map(([name, entry]) => [name, normalizeOpenCodeMcpEntry(entry)]),
  );
  const platformMcp = asRecord(ctx.platformMcp?.map);
  const mergedMcp = mergeMcpServers(
    Object.keys(normalizedBaseMcp).length > 0 ? normalizedBaseMcp : undefined,
    platformMcp,
  );
  if (mergedMcp) merged.mcp = mergedMcp;
  else delete merged.mcp;
  return [{ target: 'opencode-config', content: renderJson(merged) }];
}
