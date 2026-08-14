// info 配置清理 builders（移除平台受管键，保留用户配置）

import {
  CodeCli,
  type CliConfigWriteFile,
  type CodeCliToolPreset,
} from '../../../../shared/types/codeCli';
import {
  CLAUDE_MANAGED_ENV_KEYS,
  CLAUDE_MANAGED_TOP_LEVEL_KEYS,
  CLAUDE_MANAGED_PERMISSION_KEYS,
  CODEX_MANAGED_TOP_LEVEL_KEYS,
  OPEN_CODE_MANAGED_TOP_LEVEL_KEYS,
  GEMINI_MANAGED_ENV_KEYS,
  GEMINI_WRITABLE_SETTINGS_KEYS,
  QWEN_WRITABLE_SETTINGS_KEYS,
  KIMI_MANAGED_TOP_LEVEL_KEYS,
  KIMI_WRITABLE_SECTION_KEYS,
} from './constants';
import {
  asRecord,
  dropFeatureGoalsIfEmpty,
  omitKeysByPrefix,
  parseJson,
  parseTomlSafe,
  renderJson,
  renderToml,
} from './configRender';
import { parseDotenv, renderDotenvFile } from './dotenv';

// info 现有磁盘文件内容（target -> 文本）
type ExistingContent = Partial<Record<string, string>>;

/** 清理 JSON section 下受管 keys（空 section 直接删除） */
function stripManagedSection(
  target: Record<string, unknown>,
  section: string,
  keys: readonly string[],
): void {
  const nextSection = asRecord(target[section]);
  for (const key of keys) delete nextSection[key];
  if (Object.keys(nextSection).length > 0) target[section] = nextSection;
  else delete target[section];
}

/** Codex auth 是否可恢复为 chatgpt 登录（tokens 与 last_refresh 完整） */
function hasRestorableCodexChatgptAuth(auth: Record<string, unknown>): boolean {
  const tokens = asRecord(auth.tokens);
  const hasCompleteTokens = ['id_token', 'access_token', 'refresh_token'].every(
    (key) =>
      typeof tokens[key] === 'string' &&
      (tokens[key] as string).trim().length > 0,
  );
  const lastRefresh = auth.last_refresh;
  const hasValidLastRefresh =
    typeof lastRefresh === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      lastRefresh,
    ) &&
    Number.isFinite(Date.parse(lastRefresh));
  return hasCompleteTokens && hasValidLastRefresh;
}

/** 清除 Codex apiKey 认证：删除 API key，tokens 完整时恢复 chatgpt 登录，否则返回 null（删除文件） */
export function clearCodexApiKeyAuth(
  existingAuth: Record<string, unknown>,
): Record<string, unknown> | null {
  const nextAuth = { ...existingAuth };
  delete nextAuth.OPENAI_API_KEY;

  if (hasRestorableCodexChatgptAuth(nextAuth)) {
    nextAuth.auth_mode = 'chatgpt';
    return nextAuth;
  }

  return null;
}

function clearClaudeFiles(existing: ExistingContent): CliConfigWriteFile[] {
  const text = existing['claude-settings'];
  if (text === undefined) return [];
  const next = parseJson(text);
  for (const key of CLAUDE_MANAGED_TOP_LEVEL_KEYS) delete next[key];
  stripManagedSection(next, 'permissions', CLAUDE_MANAGED_PERMISSION_KEYS);
  stripManagedSection(next, 'env', CLAUDE_MANAGED_ENV_KEYS);
  return [{ target: 'claude-settings', content: renderJson(next) }];
}

function clearCodexFiles(existing: ExistingContent): CliConfigWriteFile[] {
  const files: CliConfigWriteFile[] = [];
  const authText = existing['codex-auth'];
  if (authText !== undefined) {
    const auth = parseJson(authText);
    if (auth.OPENAI_API_KEY !== undefined || auth.auth_mode === 'apikey') {
      const nextAuth = clearCodexApiKeyAuth(auth);
      if (nextAuth)
        files.push({ target: 'codex-auth', content: renderJson(nextAuth) });
      else files.push({ target: 'codex-auth', delete: true });
    }
  }
  const configText = existing['codex-config'];
  if (configText !== undefined) {
    const next = parseTomlSafe(configText);
    for (const key of CODEX_MANAGED_TOP_LEVEL_KEYS) delete next[key];
    delete next.model;
    delete next.model_provider;
    if (next.model_providers && typeof next.model_providers === 'object') {
      next.model_providers = omitKeysByPrefix(
        next.model_providers as Record<string, unknown>,
        'cherry-',
      );
    }
    dropFeatureGoalsIfEmpty(next);
    files.push({ target: 'codex-config', content: renderToml(next) });
  }
  return files;
}

function clearOpenCodeFiles(existing: ExistingContent): CliConfigWriteFile[] {
  const text = existing['opencode-config'];
  if (text === undefined) return [];
  const next = parseJson(text);
  for (const key of OPEN_CODE_MANAGED_TOP_LEVEL_KEYS) delete next[key];
  stripManagedSection(next, 'compaction', ['auto']);
  if (typeof next.model === 'string' && next.model.startsWith('cherry-'))
    delete next.model;
  if (next.provider && typeof next.provider === 'object') {
    next.provider = omitKeysByPrefix(
      next.provider as Record<string, unknown>,
      'cherry-',
    );
  }
  return [{ target: 'opencode-config', content: renderJson(next) }];
}

function clearGeminiFiles(existing: ExistingContent): CliConfigWriteFile[] {
  const files: CliConfigWriteFile[] = [];
  const envText = existing['gemini-env'];
  if (envText !== undefined) {
    const envMap = parseDotenv(envText);
    for (const key of GEMINI_MANAGED_ENV_KEYS) envMap.delete(key);
    files.push({
      target: 'gemini-env',
      content: renderDotenvFile(envMap, envText),
    });
  }
  const settingsText = existing['gemini-settings'];
  if (settingsText !== undefined) {
    const next = parseJson(settingsText);
    // info 仅清理 build 实际写入的可写键（preferredEditor 等用户键不在受管可写集内，保留）
    for (const [section, keys] of Object.entries(
      GEMINI_WRITABLE_SETTINGS_KEYS,
    )) {
      stripManagedSection(next, section, keys);
    }
    const security = asRecord(next.security);
    const auth = asRecord(security.auth);
    delete auth.selectedType;
    if (Object.keys(auth).length === 0) delete security.auth;
    if (Object.keys(security).length === 0) delete next.security;
    const model = asRecord(next.model);
    delete model.name;
    if (Object.keys(model).length === 0) delete next.model;
    files.push({ target: 'gemini-settings', content: renderJson(next) });
  }
  return files;
}

function clearQwenFiles(existing: ExistingContent): CliConfigWriteFile[] {
  const text = existing['qwen-settings'];
  if (text === undefined) return [];
  const next = parseJson(text);
  next.env = omitKeysByPrefix(asRecord(next.env), 'CHERRY_');
  const openai = asRecord(next.modelProviders).openai;
  if (Array.isArray(openai)) {
    // info 仅移除平台注入的 CHERRY_ 前缀模型条目（envKey 非字符串时安全跳过）
    const filtered = openai.filter((item: unknown) => {
      const envKey = asRecord(item).envKey;
      return typeof envKey !== 'string' || !envKey.startsWith('CHERRY_');
    });
    next.modelProviders = {
      ...asRecord(next.modelProviders),
      openai: filtered,
    };
  }
  // info 仅清理 build 实际写入的可写键（preferredEditor/outputLanguage 等用户键保留）
  for (const [section, keys] of Object.entries(QWEN_WRITABLE_SETTINGS_KEYS)) {
    stripManagedSection(next, section, keys);
  }
  // info 清理 build 注入的 security.auth.selectedType（与 clearGeminiFiles 保持一致，避免残留平台键）
  const qwenSecurity = asRecord(next.security);
  const qwenAuth = asRecord(qwenSecurity.auth);
  delete qwenAuth.selectedType;
  if (Object.keys(qwenAuth).length === 0) delete qwenSecurity.auth;
  if (Object.keys(qwenSecurity).length === 0) delete next.security;
  delete next.model;
  return [{ target: 'qwen-settings', content: renderJson(next) }];
}

function clearKimiFiles(existing: ExistingContent): CliConfigWriteFile[] {
  const text = existing['kimi-config'];
  if (text === undefined) return [];
  const next = parseTomlSafe(text);
  for (const key of KIMI_MANAGED_TOP_LEVEL_KEYS) delete next[key];
  // info 仅清理 build 实际写入的可写键（thinking.effort 等用户键保留）
  for (const [section, keys] of Object.entries(KIMI_WRITABLE_SECTION_KEYS)) {
    stripManagedSection(next, section, keys);
  }
  for (const section of ['providers', 'models']) {
    if (next[section] && typeof next[section] === 'object') {
      next[section] = omitKeysByPrefix(
        next[section] as Record<string, unknown>,
        'cherry-',
      );
    }
  }
  delete next.default_model;
  return [{ target: 'kimi-config', content: renderToml(next) }];
}

function clearPiFiles(existing: ExistingContent): CliConfigWriteFile[] {
  const files: CliConfigWriteFile[] = [];
  const modelsText = existing['pi-models'];
  if (modelsText !== undefined) {
    const next = parseJson(modelsText);
    if (next.providers && typeof next.providers === 'object') {
      next.providers = omitKeysByPrefix(
        next.providers as Record<string, unknown>,
        'cherry-',
      );
    }
    files.push({ target: 'pi-models', content: renderJson(next) });
  }
  const settingsText = existing['pi-settings'];
  if (settingsText !== undefined) {
    const next = parseJson(settingsText);
    if (
      typeof next.defaultProvider === 'string' &&
      next.defaultProvider.startsWith('cherry-')
    ) {
      delete next.defaultProvider;
      delete next.defaultModel;
    }
    files.push({ target: 'pi-settings', content: renderJson(next) });
  }
  return files;
}

/**
 * 生成清理写文件列表（移除平台受管键，保留用户配置）
 * existing 为磁盘现有文件内容（target -> 文本），缺失则跳过
 */
export function clearConfigFiles(
  preset: CodeCliToolPreset,
  existing: ExistingContent = {},
): CliConfigWriteFile[] {
  switch (preset.id) {
    case CodeCli.CLAUDE_CODE:
      return clearClaudeFiles(existing);
    case CodeCli.OPENAI_CODEX:
      return clearCodexFiles(existing);
    case CodeCli.OPEN_CODE:
      return clearOpenCodeFiles(existing);
    case CodeCli.GEMINI_CLI:
      return clearGeminiFiles(existing);
    case CodeCli.QWEN_CODE:
      return clearQwenFiles(existing);
    case CodeCli.KIMI_CODE:
      return clearKimiFiles(existing);
    case CodeCli.PI:
      return clearPiFiles(existing);
    default:
      return [];
  }
}
