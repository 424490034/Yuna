// info 配置生成 builders（读回磁盘已有配置合并，仅改写受管键，保留用户自定义内容）

import {
  CodeCli,
  CLI_CONFIG_FILE_SPECS,
  type CliConfigTarget,
  type CliConfigWriteFile,
  type CodeCliToolPreset,
} from '../../../../shared/types/codeCli';
import {
  CHERRY_PROVIDER_PREFIX,
  CLAUDE_MANAGED_ENV_KEYS,
  CLAUDE_MANAGED_PERMISSION_KEYS,
  CLAUDE_MANAGED_TOP_LEVEL_KEYS,
  CODEX_MANAGED_TOP_LEVEL_KEYS,
  GEMINI_MANAGED_ENV_KEYS,
  GEMINI_WRITABLE_SETTINGS_KEYS,
  OPEN_CODE_MANAGED_TOP_LEVEL_KEYS,
  OPENCODE_SCHEMA,
  QWEN_WRITABLE_SETTINGS_KEYS,
} from './constants';
import {
  applyManagedJsonSettings,
  asRecord,
  dropFeatureGoalsIfEmpty,
  formatApiHost,
  isCherryManagedModel,
  omitKeysByPrefix,
  openCodeNpmPackage,
  parseJson,
  parseJsonOrNull,
  parseTomlSafe,
  parseTomlOrNull,
  piApiName,
  piBaseUrl,
  providerKey,
  renderJson,
  renderToml,
  withoutTrailingApiVersion,
} from './configRender';
import { parseDotenv, renderDotenvFile } from './dotenv';
import {
  codexPermissionModeToConfig,
  isOpenCodePermissionMode,
} from './permissionModes';
import {
  applyWritableTomlSettings,
  sanitizeClaudeConfigBlob,
  sanitizeCodexConfigBlob,
  sanitizeGeminiConfigBlob,
  sanitizeKimiConfigBlob,
  sanitizeOpenCodeConfigBlob,
  sanitizeQwenConfigBlob,
} from './sanitize';
import { clearConfigFiles } from './configClear';

export type { CliConfigWriteFile };

// info 构建上下文：preset + 语义 providerName + 已解析凭证 + 原始 configBlob
export interface BuildConfigContext {
  preset: CodeCliToolPreset;
  providerName: string;
  resolved: {
    apiKey: string;
    baseUrl: string;
    model: string;
    // info 模型展示名（缺省回退 model id，Qwen/Pi/OpenCode 写入 name/modelLabel）
    modelLabel?: string;
    // info 模型上下文窗口（Kimi max_context_size / OpenCode/Pi contextWindow）
    contextWindow?: number;
    // info 模型是否支持推理（OpenCode/Pi reasoning 标记）
    supportsReasoning?: boolean;
  };
  // info 供应商协议：OpenCode npm 包 / Pi api 类型按此推导（缺省按 openai-completions 处理）
  apiProtocol?:
    | 'openai-completions'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'google-gemini';
  configBlob?: Record<string, unknown>;
  // info 网关模式：真实 key 不落盘，gemini 需强制 v1beta
  gateway?: boolean;
}

// info 现有磁盘文件内容（target -> 文本）
export type ExistingContent = Partial<Record<CliConfigTarget, string>>;

/**
 * 校验磁盘已有配置均可解析：全部可解析返回 null，否则返回错误提示。
 * 写回前调用，防止磁盘文件语法错误时静默解析为空对象、覆盖清空用户原有配置。
 * dotenv 目标无结构语法，跳过校验。
 */
export function validateExistingConfigsParseable(existing: ExistingContent): string | null {
  const entries = Object.entries(existing ?? {}) as [CliConfigTarget, string][];
  for (const [target, text] of entries) {
    if (!text || !text.trim()) continue;
    const spec = CLI_CONFIG_FILE_SPECS[target];
    if (!spec || spec.language === 'dotenv') continue;
    const parsed =
      spec.language === 'toml' ? parseTomlOrNull(text) : parseJsonOrNull(text);
    if (parsed === null) {
      return `配置文件 ${spec.label} 语法错误，已中止写入，请先在 Raw 编辑器中修复后重试`;
    }
  }
  return null;
}

/** Codex provider 展示名：remoteCompaction 开启时必须为 "OpenAI"，否则避让同名规避误判 */
function resolveCodexProviderDisplayName(
  providerName: string,
  remoteCompaction: boolean,
): string {
  if (remoteCompaction) return 'OpenAI';
  return providerName === 'OpenAI' ? 'OpenAI (Cherry)' : providerName;
}

function buildClaudeFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved } = ctx;
  const userBlob = sanitizeClaudeConfigBlob(ctx.configBlob);
  const configEnv = asRecord(userBlob.env);
  // info env 值统一转字符串（Claude settings.json env 段仅接受字符串，布尔开关转 'true'/'false'）
  const envBlock: Record<string, string> = {};
  for (const [key, value] of Object.entries(configEnv)) {
    envBlock[key] = String(value);
  }
  // info Claude Code 二进制会自行追加 /v1/messages，ANTHROPIC_BASE_URL 必须去掉末尾 /v1，否则 404
  if (resolved.baseUrl)
    envBlock.ANTHROPIC_BASE_URL = withoutTrailingApiVersion(resolved.baseUrl);
  if (resolved.apiKey) envBlock.ANTHROPIC_AUTH_TOKEN = resolved.apiKey;
  if (resolved.model) envBlock.ANTHROPIC_MODEL = resolved.model;

  const base = parseJson(existing['claude-settings'] ?? '{}');
  const existingEnv = asRecord(base.env);
  for (const key of CLAUDE_MANAGED_ENV_KEYS) {
    if (!(key in envBlock)) delete existingEnv[key];
  }

  const merged: Record<string, unknown> = { ...base, ...userBlob };
  for (const key of CLAUDE_MANAGED_TOP_LEVEL_KEYS) {
    if (!(key in userBlob)) delete merged[key];
  }
  const nextPermissions = asRecord(base.permissions);
  for (const key of CLAUDE_MANAGED_PERMISSION_KEYS) delete nextPermissions[key];
  const userPermissions = asRecord(userBlob.permissions);
  for (const key of CLAUDE_MANAGED_PERMISSION_KEYS) {
    if (userPermissions[key] !== undefined)
      nextPermissions[key] = userPermissions[key];
  }
  if (Object.keys(nextPermissions).length > 0)
    merged.permissions = nextPermissions;
  else delete merged.permissions;
  merged.env = { ...existingEnv, ...envBlock };
  return [{ target: 'claude-settings', content: renderJson(merged) }];
}

function buildCodexFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved } = ctx;
  const options = sanitizeCodexConfigBlob(ctx.configBlob);
  const key = providerKey(ctx.providerName);
  const existingToml = parseTomlSafe(existing['codex-config'] ?? '');
  const preservedProviders = omitKeysByPrefix(
    asRecord(existingToml.model_providers),
    CHERRY_PROVIDER_PREFIX,
  );
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(existingToml)) {
    if (!(CODEX_MANAGED_TOP_LEVEL_KEYS as readonly string[]).includes(k))
      cleaned[k] = v;
  }
  dropFeatureGoalsIfEmpty(cleaned);

  const merged: Record<string, unknown> = {
    ...cleaned,
    model: resolved.model,
    model_provider: key,
    model_providers: {
      ...preservedProviders,
      [key]: {
        name: resolveCodexProviderDisplayName(
          ctx.providerName,
          options.remoteCompaction === true,
        ),
        // info Codex 需要完整 /v1 端点，缺失时补齐（与 OpenAI Responses API 地址约定一致）
        base_url: formatApiHost(resolved.baseUrl),
        wire_api: 'responses',
        requires_openai_auth: true,
      },
    },
  };
  if (options.disableResponseStorage === true)
    merged.disable_response_storage = true;
  if (options.goalMode === true) {
    const features = asRecord(merged.features);
    features.goals = true;
    merged.features = features;
  }
  const permissionMode = options.permissionMode;
  if (
    typeof permissionMode === 'string' &&
    permissionMode in codexPermissionModeToConfigMap
  ) {
    Object.assign(merged, codexPermissionModeToConfigMap[permissionMode]);
  }
  if (typeof options.reasoningEffort === 'string')
    merged.model_reasoning_effort = options.reasoningEffort;

  const authBase = parseJson(existing['codex-auth'] ?? '{}');
  const authText = renderJson({
    ...authBase,
    ...asRecord(ctx.configBlob?.auth),
    auth_mode: 'apikey',
    OPENAI_API_KEY: resolved.apiKey,
  });
  return [
    { target: 'codex-config', content: renderToml(merged) },
    { target: 'codex-auth', content: authText },
  ];
}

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

function buildOpenCodeFiles(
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
        options: {
          apiKey: resolved.apiKey,
          // info OpenCode 的 AI SDK 会追加 /messages，baseURL 需要完整 /v1 端点
          baseURL: formatApiHost(resolved.baseUrl),
        },
        // info 模型元数据：展示名回退 id，contextWindow 有效时写 limit.context，推理模型按协议写 options
        models: {
          [resolved.model]: buildOpenCodeModelConfig(
            resolved,
            apiProtocol ?? preset.modelProtocol ?? undefined,
          ),
        },
      },
    },
  };
  if (Object.keys(compaction).length > 0) merged.compaction = compaction;
  if (isOpenCodePermissionMode(options.permissionMode))
    merged.permission = options.permissionMode;
  return [{ target: 'opencode-config', content: renderJson(merged) }];
}

function buildGeminiFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved } = ctx;
  const options = sanitizeGeminiConfigBlob(ctx.configBlob);
  const envText = existing['gemini-env'] ?? '';
  const envMap = parseDotenv(envText);
  for (const key of GEMINI_MANAGED_ENV_KEYS) envMap.delete(key);
  if (resolved.apiKey) envMap.set('GEMINI_API_KEY', resolved.apiKey);
  // info gemini 的 @google/genai SDK 会自行追加 /v1beta，GOOGLE_GEMINI_BASE_URL 必须去掉末尾版本段
  if (resolved.baseUrl)
    envMap.set(
      'GOOGLE_GEMINI_BASE_URL',
      withoutTrailingApiVersion(resolved.baseUrl),
    );
  // info 网关模式强制 v1beta，避免用户 shell 环境中的旧版本号导致请求 404
  if (ctx.gateway) envMap.set('GOOGLE_GENAI_API_VERSION', 'v1beta');

  const settingsBase = parseJson(existing['gemini-settings'] ?? '{}');
  const settings: Record<string, unknown> = { ...settingsBase };
  // info 仅管理可写键（与 cherry 一致），保留用户手动配置的非可写受管键（preferredEditor 等）
  applyManagedJsonSettings(settings, options, GEMINI_WRITABLE_SETTINGS_KEYS);
  settings.model = { ...asRecord(settings.model), name: resolved.model };
  const security = asRecord(settings.security);
  settings.security = {
    ...security,
    auth: { ...asRecord(security.auth), selectedType: 'gemini-api-key' },
  };
  return [
    { target: 'gemini-env', content: renderDotenvFile(envMap, envText) },
    { target: 'gemini-settings', content: renderJson(settings) },
  ];
}

function buildQwenFiles(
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

function buildKimiFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved } = ctx;
  const options = sanitizeKimiConfigBlob(ctx.configBlob);
  const key = providerKey(ctx.providerName);
  const base = parseTomlSafe(existing['kimi-config'] ?? '');
  const providerTable = omitKeysByPrefix(
    asRecord(base.providers),
    CHERRY_PROVIDER_PREFIX,
  );
  // info Kimi 走 OpenAI 兼容协议，base_url 需要完整 /v1 端点
  providerTable[key] = {
    type: 'openai',
    base_url: formatApiHost(resolved.baseUrl),
    api_key: resolved.apiKey,
  };
  const modelsTable = omitKeysByPrefix(
    asRecord(base.models),
    CHERRY_PROVIDER_PREFIX,
  );
  // info max_context_size 优先模型目录 contextWindow，缺省 128000
  modelsTable[key] = {
    provider: key,
    model: resolved.model,
    max_context_size: resolved.contextWindow ?? 128000,
  };
  const merged = {
    ...base,
    default_model: key,
    providers: providerTable,
    models: modelsTable,
  };
  applyWritableTomlSettings(merged, options);
  return [{ target: 'kimi-config', content: renderToml(merged) }];
}

function buildPiFiles(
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

/**
 * 构建工具配置写文件列表（provider-less 工具返回空数组）
 * existing 为磁盘已有配置，缺失 target 时视为空配置
 */
export function buildConfigFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent = {},
): CliConfigWriteFile[] {
  const { preset } = ctx;
  switch (preset.id) {
    case CodeCli.CLAUDE_CODE:
      return buildClaudeFiles(ctx, existing);
    case CodeCli.OPENAI_CODEX:
      return buildCodexFiles(ctx, existing);
    case CodeCli.OPEN_CODE:
      return buildOpenCodeFiles(ctx, existing);
    case CodeCli.GEMINI_CLI:
      return buildGeminiFiles(ctx, existing);
    case CodeCli.QWEN_CODE:
      return buildQwenFiles(ctx, existing);
    case CodeCli.KIMI_CODE:
      return buildKimiFiles(ctx, existing);
    case CodeCli.PI:
      return buildPiFiles(ctx, existing);
    default:
      return [];
  }
}

// info Codex 权限模式映射表（permissionMode -> approval_policy/sandbox_mode）
const codexPermissionModeToConfigMap: Record<
  string,
  { approval_policy: string; sandbox_mode: string }
> = {
  readOnly: codexPermissionModeToConfig('readOnly'),
  workspace: codexPermissionModeToConfig('workspace'),
  fullAccess: codexPermissionModeToConfig('fullAccess'),
};

export { clearConfigFiles };
