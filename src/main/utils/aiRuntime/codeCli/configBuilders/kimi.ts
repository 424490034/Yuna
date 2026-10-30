// info Kimi CLI 配置 builder：TOML providers/models 合并 + 可写 settings

import { YUNA_PROVIDER_PREFIX } from '../constants';
import {
  asRecord,
  formatApiHost,
  omitKeysByPrefix,
  parseTomlSafe,
  providerKey,
  renderToml,
} from '../configRender';
import { applyWritableTomlSettings } from '../sanitize';
import { sanitizeKimiConfigBlob } from '../sanitize';
import { mergeMcpServers } from './mcp';
import type { BuildConfigContext, ExistingContent } from './context';
import type { CliConfigWriteFile } from './context';

export function buildKimiFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved } = ctx;
  const options = sanitizeKimiConfigBlob(ctx.configBlob);
  const key = providerKey(ctx.providerName);
  const base = parseTomlSafe(existing['kimi-config'] ?? '');
  const providerTable = omitKeysByPrefix(
    asRecord(base.providers),
    YUNA_PROVIDER_PREFIX,
  );
  // info Kimi 走 OpenAI 兼容协议，base_url 需要完整 /v1 端点
  providerTable[key] = {
    type: 'openai',
    base_url: formatApiHost(resolved.baseUrl),
    api_key: resolved.apiKey,
  };
  const modelsTable = omitKeysByPrefix(
    asRecord(base.models),
    YUNA_PROVIDER_PREFIX,
  );
  // info max_context_size 优先模型目录 contextWindow，缺省 128000
  modelsTable[key] = {
    provider: key,
    model: resolved.model,
    max_context_size: resolved.contextWindow ?? 128000,
  };
  // info 备用模型展开：以 `${key}/${model}` 为 key 追加条目（主模型条目与 default_model 引用保持不变），
  // info 备用模型按主模型能力兜底（同一供应商账户共用上下文窗口）
  for (const fallbackModel of resolved.fallbackModels ?? []) {
    modelsTable[`${key}/${fallbackModel}`] = {
      provider: key,
      model: fallbackModel,
      max_context_size: resolved.contextWindow ?? 128000,
    };
  }
  const merged: Record<string, unknown> = {
    ...base,
    default_model: key,
    providers: providerTable,
    models: modelsTable,
  };
  applyWritableTomlSettings(merged, options);
  // info 平台 MCP 注入：mcp_servers 表合并（磁盘已有 → 平台目录，平台同名让步已有）
  const baseMcpServers = asRecord(base.mcp_servers);
  const platformMcpServers = asRecord(ctx.platformMcp?.map);
  const mergedMcpServers = mergeMcpServers(
    Object.keys(baseMcpServers).length > 0 ? baseMcpServers : undefined,
    platformMcpServers,
  );
  if (mergedMcpServers) merged.mcp_servers = mergedMcpServers;
  else delete merged.mcp_servers;
  return [{ target: 'kimi-config', content: renderToml(merged) }];
}
