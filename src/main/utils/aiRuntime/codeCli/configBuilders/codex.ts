// info Codex 配置 builder：TOML 合并 + 受管 model_providers/auth 写回

import {
  CHERRY_PROVIDER_PREFIX,
  CODEX_MANAGED_TOP_LEVEL_KEYS,
} from '../constants';
import {
  asRecord,
  dropFeatureGoalsIfEmpty,
  formatApiHost,
  omitKeysByPrefix,
  parseJson,
  parseTomlSafe,
  providerKey,
  renderJson,
  renderToml,
} from '../configRender';
import { sanitizeCodexConfigBlob } from '../sanitize';
import { codexPermissionModeToConfig } from '../permissionModes';
import { mergeMcpServers } from './mcp';
import type { BuildConfigContext, ExistingContent } from './context';
import type { CliConfigWriteFile } from './context';

/** Codex provider 展示名：remoteCompaction 开启时必须为 "OpenAI"，否则避让同名规避误判 */
function resolveCodexProviderDisplayName(
  providerName: string,
  remoteCompaction: boolean,
): string {
  if (remoteCompaction) return 'OpenAI';
  return providerName === 'OpenAI' ? 'OpenAI (Cherry)' : providerName;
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

export function buildCodexFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved } = ctx;
  const options = sanitizeCodexConfigBlob(ctx.configBlob);
  const key = providerKey(ctx.providerName);
  // info Codex 需要完整 /v1 端点；baseUrl 缺失时中止构建（避免落盘 base_url: '' 导致 CLI 请求空地址）
  if (!resolved.baseUrl || resolved.baseUrl.trim() === '') {
    throw new Error('Codex 供应商缺少 baseUrl，请先在供应商设置中配置');
  }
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
        // info Codex 需要完整 /v1 端点，缺失时补齐（上方已校验非空）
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
  // info 平台 MCP 注入：mcp_servers 表合并（磁盘已有 → 平台目录，平台同名让步已有）
  const baseMcpServers = asRecord(existingToml.mcp_servers);
  const platformMcpServers = asRecord(ctx.platformMcp?.map);
  const mergedMcpServers = mergeMcpServers(
    Object.keys(baseMcpServers).length > 0 ? baseMcpServers : undefined,
    platformMcpServers,
  );
  if (mergedMcpServers) merged.mcp_servers = mergedMcpServers;
  else delete merged.mcp_servers;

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
