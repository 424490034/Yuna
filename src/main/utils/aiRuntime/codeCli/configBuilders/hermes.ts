// info Hermes CLI 配置 builder：yaml model 段受管五键合并 + .env 密钥注入

import { stringify as stringifyYaml } from 'yaml';

import { HERMES_API_KEY_ENV, HERMES_MANAGED_MODEL_KEYS } from '../constants';
import { formatApiHost, parseYamlOrNull, withoutTrailingApiVersion } from '../configRender';
import { parseDotenv, renderDotenvFile } from '../dotenv';
import type { CliConfigWriteFile } from '../../../../../shared/types/codeCli';
import type { BuildConfigContext, ExistingContent } from './context';

// info Hermes api_mode 类型（config.yaml model.api_mode 合法取值）
export type HermesApiMode = 'anthropic_messages' | 'chat_completions' | 'codex_responses';

/** 按供应商协议推导 Hermes api_mode（缺省 chat_completions） */
export function resolveHermesApiMode(protocol: string | undefined): HermesApiMode {
  switch (protocol) {
    case 'anthropic-messages':
      return 'anthropic_messages';
    case 'openai-responses':
      return 'codex_responses';
    default:
      return 'chat_completions';
  }
}

/** 判断 model.api_key 是否为平台受管 env 引用（清理侧保护判据） */
export function isHermesManagedRef(value: unknown): boolean {
  return value === `\${${HERMES_API_KEY_ENV}}`;
}

/**
 * 构建 hermes-env 内容：替换/追加 YUNA_HERMES_API_KEY 真实密钥，其余条目原样保留
 */
function buildHermesEnv(existingText: string, apiKey: string): string {
  const envMap = parseDotenv(existingText);
  envMap.delete(HERMES_API_KEY_ENV);
  if (apiKey) envMap.set(HERMES_API_KEY_ENV, apiKey);
  return renderDotenvFile(envMap, existingText);
}

/**
 * 构建 Hermes 配置写文件列表：
 * - config.yaml：model 段受管五键（provider/default/base_url/api_key/api_mode）合并写入，
 *   api_key 写环境变量引用而非明文；其余段落与用户自定义内容原样保留
 * - .env：写入真实密钥
 */
export function buildHermesFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved, apiProtocol } = ctx;
  // info anthropic 协议由 CLI 自行拼接版本段，baseUrl 去尾部 /v1；其余协议需完整 /v1 端点
  const baseUrl =
    resolveHermesApiMode(apiProtocol) === 'anthropic_messages'
      ? withoutTrailingApiVersion(formatApiHost(resolved.baseUrl, false))
      : formatApiHost(resolved.baseUrl);

  // info 读磁盘已有 yaml：解析失败上游 validateExistingConfigsParseable 已拦截，此处兜底空对象
  const config = parseYamlOrNull(existing['hermes-config'] ?? '') ?? {};
  const modelSection =
    config.model && typeof config.model === 'object' ? { ...(config.model as Record<string, unknown>) } : {};
  modelSection.provider = 'custom';
  modelSection.default = resolved.model;
  modelSection.base_url = baseUrl;
  // info 密钥统一写 env 引用（网关与直连一致）：config.yaml 只留引用，真实密钥落 .env，
  // info 避免明文密钥进 yaml，也保证清理侧能通过引用判据识别受管段
  modelSection.api_key = `\${${HERMES_API_KEY_ENV}}`;
  modelSection.api_mode = resolveHermesApiMode(apiProtocol);
  config.model = modelSection;

  return [
    { target: 'hermes-config', content: `${stringifyYaml(config, { lineWidth: 0 })}\n` },
    { target: 'hermes-env', content: buildHermesEnv(existing['hermes-env'] ?? '', resolved.apiKey) },
  ];
}

// info 受管 keys 重导出（clear 侧单一来源）
export { HERMES_MANAGED_MODEL_KEYS };
