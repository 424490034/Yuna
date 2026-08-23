// info Gemini CLI 配置 builder：env 合并 + settings.json 可写键合并

import {
  GEMINI_MANAGED_ENV_KEYS,
  GEMINI_WRITABLE_SETTINGS_KEYS,
} from '../constants';
import {
  applyManagedJsonSettings,
  asRecord,
  parseJson,
  renderJson,
  withoutTrailingApiVersion,
} from '../configRender';
import { parseDotenv, renderDotenvFile } from '../dotenv';
import { sanitizeGeminiConfigBlob } from '../sanitize';
import { mergeMcpServerList } from './mcp';
import type { BuildConfigContext, ExistingContent } from './context';
import type { CliConfigWriteFile } from './context';

export function buildGeminiFiles(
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
  // info 平台 MCP 注入：mcpServers 数组按 name 去重合并（磁盘已有优先，平台同名让步）
  settings.mcpServers = mergeMcpServerList(
    Array.isArray(settingsBase.mcpServers) ? settingsBase.mcpServers : undefined,
    ctx.platformMcp?.list,
  );
  if ((settings.mcpServers as unknown[]).length === 0) delete settings.mcpServers;
  return [
    { target: 'gemini-env', content: renderDotenvFile(envMap, envText) },
    { target: 'gemini-settings', content: renderJson(settings) },
  ];
}
