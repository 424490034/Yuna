// info Kimi CLI 配置 builder：TOML providers/models 合并 + 可写 settings

import { CHERRY_PROVIDER_PREFIX } from '../constants';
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
