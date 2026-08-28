// info own-login 配置构建（CLI 使用自身登录态，仅写入工具参数，剥离全部受管凭证/模型键）

import { CodeCli, type CliConfigWriteFile } from '../../../../shared/types/codeCli';
import {
  CHERRY_PROVIDER_PREFIX,
  CODEX_MANAGED_TOP_LEVEL_KEYS,
  GEMINI_MANAGED_ENV_KEYS,
  GEMINI_MANAGED_SETTINGS_KEYS,
  QWEN_MANAGED_SETTINGS_KEYS,
} from './constants';
import {
  applyManagedJsonSettings,
  asRecord,
  dropFeatureGoalsIfEmpty,
  isCherryManagedModel,
  omitKeysByPrefix,
  parseJson,
  parseTomlSafe,
  renderJson,
  renderToml,
} from './configRender';
import { codexPermissionModeToConfig, isCodexPermissionMode, isCodexReasoningEffort } from './permissionModes';
import {
  applyWritableTomlSettings,
  sanitizeCodexConfigBlob,
  sanitizeGeminiConfigBlob,
  sanitizeKimiConfigBlob,
  sanitizeQwenConfigBlob,
} from './sanitize';
import { parseDotenv, renderDotenvFile } from './dotenv';
import { buildConfigFiles, type BuildConfigContext, type ExistingContent } from './configBuilders';
import { clearCodexApiKeyAuth } from './configClear';
import { clearHermesFiles } from './configClear/hermesTools';

// info 剥离 security.auth.selectedType（own-login 时 CLI 使用自身登录，不应残留平台选中的鉴权方式），空段一并删除
function dropSecurityAuthSelectedType(config: Record<string, unknown>): void {
  const security = asRecord(config.security);
  const auth = asRecord(security.auth);
  delete auth.selectedType;
  if (Object.keys(auth).length === 0) delete security.auth;
  if (Object.keys(security).length === 0) delete config.security;
  else config.security = security;
}

// info Codex own-login：剥离受管顶层键与 model/model_provider，仅注入工具参数
function buildCodexOwnLoginFiles(ctx: Omit<BuildConfigContext, 'resolved'>, existing: ExistingContent): CliConfigWriteFile[] {
  const options = sanitizeCodexConfigBlob(ctx.configBlob);
  const existingToml = parseTomlSafe(existing['codex-config'] ?? '');
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(existingToml)) {
    if (
      !(CODEX_MANAGED_TOP_LEVEL_KEYS as readonly string[]).includes(key) &&
      key !== 'model' &&
      key !== 'model_provider'
    ) {
      next[key] = value;
    }
  }
  if (next.model_providers && typeof next.model_providers === 'object') {
    next.model_providers = omitKeysByPrefix(
      asRecord(next.model_providers),
      CHERRY_PROVIDER_PREFIX,
    );
  }
  if (options.disableResponseStorage === true) next.disable_response_storage = true;
  if (isCodexPermissionMode(options.permissionMode)) {
    Object.assign(next, codexPermissionModeToConfig(options.permissionMode));
  }
  if (isCodexReasoningEffort(options.reasoningEffort)) next.model_reasoning_effort = options.reasoningEffort;
  if (options.goalMode === true) {
    const features = asRecord(next.features);
    features.goals = true;
    next.features = features;
  } else {
    dropFeatureGoalsIfEmpty(next);
  }
  const files: CliConfigWriteFile[] = [{ target: 'codex-config', content: renderToml(next) }];
  // info own-login 时剥离 codex-auth 残留的平台 apikey 凭证，恢复 CLI 自有登录态
  const authText = existing['codex-auth'];
  if (authText !== undefined) {
    const existingAuth = parseJson(authText);
    if (existingAuth.OPENAI_API_KEY !== undefined || existingAuth.auth_mode === 'apikey') {
      const nextAuth = clearCodexApiKeyAuth(existingAuth);
      if (nextAuth) files.push({ target: 'codex-auth', content: renderJson(nextAuth) });
      else files.push({ target: 'codex-auth', delete: true });
    }
  }
  return files;
}

// info Gemini own-login：剥离受管 settings 与 model.name，仅注入可写工具参数
// info env 凭证文件同步剥离受管键（GEMINI_API_KEY 等），避免 CLI 优先读 env 覆盖自身登录态
function buildGeminiOwnLoginFiles(ctx: Omit<BuildConfigContext, 'resolved'>, existing: ExistingContent): CliConfigWriteFile[] {
  const options = sanitizeGeminiConfigBlob(ctx.configBlob);
  const settingsBase = parseJson(existing['gemini-settings'] ?? '{}');
  const settings: Record<string, unknown> = { ...settingsBase };
  applyManagedJsonSettings(settings, options, GEMINI_MANAGED_SETTINGS_KEYS);
  if (settings.model && typeof settings.model === 'object') {
    delete (settings.model as Record<string, unknown>).name;
    if (Object.keys(settings.model as Record<string, unknown>).length === 0) delete settings.model;
  }
  dropSecurityAuthSelectedType(settings);
  const files: CliConfigWriteFile[] = [{ target: 'gemini-settings', content: renderJson(settings) }];
  const envText = existing['gemini-env'];
  if (envText !== undefined) {
    const envMap = parseDotenv(envText);
    for (const key of GEMINI_MANAGED_ENV_KEYS) envMap.delete(key);
    files.push({ target: 'gemini-env', content: renderDotenvFile(envMap, envText) });
  }
  return files;
}

// info Qwen own-login：剥离 CHERRY_ 凭证/模型与 model 段，仅注入可写工具参数
function buildQwenOwnLoginFiles(ctx: Omit<BuildConfigContext, 'resolved'>, existing: ExistingContent): CliConfigWriteFile[] {
  const options = sanitizeQwenConfigBlob(ctx.configBlob);
  const base = parseJson(existing['qwen-settings'] ?? '{}');
  const next: Record<string, unknown> = { ...base };
  if (next.env && typeof next.env === 'object') {
    next.env = omitKeysByPrefix(asRecord(next.env), 'CHERRY_');
  }
  const baseModelProviders = asRecord(next.modelProviders);
  if (Array.isArray(baseModelProviders.openai)) {
    next.modelProviders = {
      ...baseModelProviders,
      openai: (baseModelProviders.openai as unknown[]).filter((item) => !isCherryManagedModel(item)),
    };
  }
  applyManagedJsonSettings(next, options, QWEN_MANAGED_SETTINGS_KEYS);
  dropSecurityAuthSelectedType(next);
  delete next.model;
  return [{ target: 'qwen-settings', content: renderJson(next) }];
}

// info Kimi own-login：剥离 CHERRY_ providers/models 与 default_model，仅注入可写工具参数
function buildKimiOwnLoginFiles(ctx: Omit<BuildConfigContext, 'resolved'>, existing: ExistingContent): CliConfigWriteFile[] {
  const options = sanitizeKimiConfigBlob(ctx.configBlob);
  const base = parseTomlSafe(existing['kimi-config'] ?? '');
  const next: Record<string, unknown> = { ...base };
  for (const table of ['providers', 'models'] as const) {
    if (next[table] && typeof next[table] === 'object') {
      next[table] = omitKeysByPrefix(asRecord(next[table]), CHERRY_PROVIDER_PREFIX);
    }
  }
  applyWritableTomlSettings(next, options);
  delete next.default_model;
  return [{ target: 'kimi-config', content: renderToml(next) }];
}

// info Pi own-login：剥离 cherry- 前缀 providers 与 defaultProvider/defaultModel，恢复 CLI 自身登录
function buildPiOwnLoginFiles(ctx: Omit<BuildConfigContext, 'resolved'>, existing: ExistingContent): CliConfigWriteFile[] {
  const files: CliConfigWriteFile[] = [];
  const modelsText = existing['pi-models'];
  if (modelsText !== undefined) {
    const next = parseJson(modelsText);
    if (next.providers && typeof next.providers === 'object') {
      next.providers = omitKeysByPrefix(asRecord(next.providers), CHERRY_PROVIDER_PREFIX);
    }
    files.push({ target: 'pi-models', content: renderJson(next) });
  }
  const settingsText = existing['pi-settings'];
  if (settingsText !== undefined) {
    const next = parseJson(settingsText);
    if (typeof next.defaultProvider === 'string' && next.defaultProvider.startsWith(CHERRY_PROVIDER_PREFIX)) {
      delete next.defaultProvider;
      delete next.defaultModel;
    }
    files.push({ target: 'pi-settings', content: renderJson(next) });
  }
  return files;
}

/**
 * 构建 own-login 配置写文件列表（OpenCode 无 own-login，返回空数组）
 * Claude 复用常规构建：resolved 全空即剥离凭证/主模型，仅保留工具参数
 */
export function buildOwnLoginFiles(
  ctx: Omit<BuildConfigContext, 'resolved'>,
  existing: ExistingContent = {},
): CliConfigWriteFile[] {
  switch (ctx.preset.id) {
    case CodeCli.CLAUDE_CODE:
      return buildConfigFiles({ ...ctx, resolved: { apiKey: '', baseUrl: '', model: '' } }, existing);
    case CodeCli.OPENAI_CODEX:
      return buildCodexOwnLoginFiles(ctx, existing);
    case CodeCli.GEMINI_CLI:
      return buildGeminiOwnLoginFiles(ctx, existing);
    case CodeCli.QWEN_CODE:
      return buildQwenOwnLoginFiles(ctx, existing);
    case CodeCli.KIMI_CODE:
      return buildKimiOwnLoginFiles(ctx, existing);
    case CodeCli.PI:
      return buildPiOwnLoginFiles(ctx, existing);
    // info Hermes own-login：剥离受管 model 段与 .env 密钥（无交互式登录，复用清理逻辑）
    case CodeCli.HERMES:
      return clearHermesFiles(existing);
    default:
      return [];
  }
}
