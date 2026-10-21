// info 配置清理 JSON 类工具（claude/opencode/qwen/pi）

import type { CliConfigWriteFile } from '../../../../../shared/types/codeCli';
import {
  CLAUDE_MANAGED_ENV_KEYS,
  CLAUDE_MANAGED_TOP_LEVEL_KEYS,
  CLAUDE_MANAGED_PERMISSION_KEYS,
  OPEN_CODE_MANAGED_TOP_LEVEL_KEYS,
  QWEN_WRITABLE_SETTINGS_KEYS,
  YUNA_ENV_PREFIX,
  YUNA_PROVIDER_PREFIX,
} from '../constants';
import {
  asRecord,
  omitKeysByPrefix,
  parseJson,
  renderJson,
} from '../configRender';
import type { ExistingContent } from './shared';
import { stripManagedSection } from './shared';

export function clearClaudeFiles(
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const text = existing['claude-settings'];
  if (text === undefined) return [];
  const next = parseJson(text);
  for (const key of CLAUDE_MANAGED_TOP_LEVEL_KEYS) delete next[key];
  stripManagedSection(next, 'permissions', CLAUDE_MANAGED_PERMISSION_KEYS);
  stripManagedSection(next, 'env', CLAUDE_MANAGED_ENV_KEYS);
  return [{ target: 'claude-settings', content: renderJson(next) }];
}

export function clearOpenCodeFiles(
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const text = existing['opencode-config'];
  if (text === undefined) return [];
  const next = parseJson(text);
  for (const key of OPEN_CODE_MANAGED_TOP_LEVEL_KEYS) delete next[key];
  stripManagedSection(next, 'compaction', ['auto']);
  if (typeof next.model === 'string' && next.model.startsWith(YUNA_PROVIDER_PREFIX))
    delete next.model;
  if (next.provider && typeof next.provider === 'object') {
    next.provider = omitKeysByPrefix(
      next.provider as Record<string, unknown>,
      YUNA_PROVIDER_PREFIX,
    );
  }
  return [{ target: 'opencode-config', content: renderJson(next) }];
}

export function clearQwenFiles(
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const text = existing['qwen-settings'];
  if (text === undefined) return [];
  const next = parseJson(text);
  // info env 段存在时才剥离 YUNA_ 前缀键（无 env 键时避免产出空 "env": {}）
  if (next.env && typeof next.env === 'object') {
    next.env = omitKeysByPrefix(asRecord(next.env), YUNA_ENV_PREFIX);
  }
  const openai = asRecord(next.modelProviders).openai;
  // info 平台注入的模型名（清理时据此判断顶层 model 是否由平台写入，用户自选模型保留）
  const managedModelNames = new Set<string>();
  if (Array.isArray(openai)) {
    // info 仅移除平台注入的 YUNA_ 前缀模型条目（envKey 非字符串时安全跳过）
    const filtered = openai.filter((item: unknown) => {
      const entry = asRecord(item);
      const envKey = entry.envKey;
      const isManaged = typeof envKey === 'string' && envKey.startsWith(YUNA_ENV_PREFIX);
      if (isManaged) {
        for (const field of ['id', 'name'] as const) {
          const value = entry[field];
          if (typeof value === 'string' && value) managedModelNames.add(value);
        }
      }
      return !isManaged;
    });
    next.modelProviders = {
      ...asRecord(next.modelProviders),
      openai: filtered,
    };
  }
  // info 顶层 model 仅在指向平台注入模型时移除（与 OpenCode 清理语义一致，避免误删用户自配）
  const currentModel = asRecord(next.model).name;
  if (typeof currentModel === 'string' && managedModelNames.has(currentModel)) {
    delete next.model;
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
  return [{ target: 'qwen-settings', content: renderJson(next) }];
}

export function clearPiFiles(
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const files: CliConfigWriteFile[] = [];
  const modelsText = existing['pi-models'];
  if (modelsText !== undefined) {
    const next = parseJson(modelsText);
    if (next.providers && typeof next.providers === 'object') {
      next.providers = omitKeysByPrefix(
        next.providers as Record<string, unknown>,
        YUNA_PROVIDER_PREFIX,
      );
    }
    files.push({ target: 'pi-models', content: renderJson(next) });
  }
  const settingsText = existing['pi-settings'];
  if (settingsText !== undefined) {
    const next = parseJson(settingsText);
    if (
      typeof next.defaultProvider === 'string' &&
      next.defaultProvider.startsWith(YUNA_PROVIDER_PREFIX)
    ) {
      delete next.defaultProvider;
      delete next.defaultModel;
    }
    files.push({ target: 'pi-settings', content: renderJson(next) });
  }
  return files;
}
