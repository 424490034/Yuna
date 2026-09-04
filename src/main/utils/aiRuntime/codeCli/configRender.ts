// info 配置渲染 helper（JSON/TOML/YAML/dotenv 序列化与通用工具）

import { parse as parseToml, stringify as stringifyToml } from 'smol-toml';
import { parse as parseYaml } from 'yaml';
import { redactSecretsInMessage } from './redact';
import { YUNA_ENV_PREFIX, YUNA_PROVIDER_PREFIX } from './constants';

/** 任意值归一为对象 */
export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/** 移除指定前缀的键 */
export function omitKeysByPrefix(record: Record<string, unknown>, prefix: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !key.startsWith(prefix)));
}

/** 规范化 URL（去尾部斜杠） */
export function normalizeUrl(value: string): string {
  return value ? value.trim().replace(/\/+$/, '') : '';
}

/** 匹配 URL 末尾 API 版本段（含可选 alpha/beta 后缀与尾斜杠，如 /v1、/v2beta） */
const TRAILING_VERSION_REGEX = /\/v\d+(?:alpha|beta)?\/?$/i;
/** 匹配路径中的版本段（如 /v1/chat、/v3alpha/resources） */
const VERSION_REGEX = /\/v\d+(?:alpha|beta)?(?:\/|$)/i;

/** 判断 host/path 是否包含版本段（如 /v1、/v2beta） */
export function hasApiVersion(host?: string): boolean {
  if (!host) return false;
  try {
    return VERSION_REGEX.test(new URL(host).pathname);
  } catch {
    // 非完整 URL 时按路径直接匹配
    return VERSION_REGEX.test(host);
  }
}

/** 去 URL 末尾 API 版本段（仅末尾，中间版本段保留），如 /v1 -> 空、/v2beta/ -> 空 */
export function withoutTrailingApiVersion(url: string): string {
  return url.replace(TRAILING_VERSION_REGEX, '');
}

/** 去尾部单斜杠 */
export function withoutTrailingSlash(url: string): string {
  return url.replace(/\/$/, '');
}

/**
 * 格式化 API host：trim + 去尾部斜杠；空值返回空串；
 * host 以 # 结尾、不支持版本或已含版本段时原样返回，否则追加 apiVersion（默认 /v1）
 */
export function formatApiHost(host?: string, supportApiVersion = true, apiVersion = 'v1'): string {
  const normalizedHost = withoutTrailingSlash((host ?? '').trim());
  if (!normalizedHost) return '';
  const shouldAppend = !(normalizedHost.endsWith('#') || !supportApiVersion || hasApiVersion(normalizedHost));
  return shouldAppend ? `${normalizedHost}/${apiVersion}` : normalizedHost.replace(/#$/, '');
}

/**
 * Pi provider baseUrl（按 api 类型归一化）：
 * google-generative-ai 需 /v1beta（SDK 不再追加）、openai 系列需 /v1、anthropic 仅裸 host
 */
export function piBaseUrl(api: string, baseUrl: string): string {
  if (!baseUrl) return '';
  if (api === 'google-generative-ai') return formatApiHost(baseUrl, true, 'v1beta');
  if (api === 'anthropic-messages') return withoutTrailingSlash(baseUrl);
  return formatApiHost(baseUrl);
}

/** 渲染 JSON（含尾换行） */
export function renderJson(obj: unknown): string {
  return `${JSON.stringify(obj, null, 2)}\n`;
}

/**
 * 去除 JSONC 注释与尾逗号（字符串字面量内的 // /* 与 , 不受影响），输出合法 JSON
 * Claude settings.json 官方允许注释与尾逗号，读取时必须容错，否则会解析成 {} 导致用户配置被清空
 */
export function stripJsonC(text: string): string {
  let out = '';
  let inString = false;
  let i = 0;
  const len = text.length;
  while (i < len) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += text[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }
    // 行注释：跳过到换行
    if (ch === '/' && text[i + 1] === '/') {
      while (i < len && text[i] !== '\n') i += 1;
      continue;
    }
    // 块注释：跳过到 */
    if (ch === '/' && text[i + 1] === '*') {
      i += 2;
      while (i + 1 < len && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    // 尾逗号：其后（含空白）直接是 } 或 ] 时丢弃该逗号
    if (ch === ',') {
      let j = i + 1;
      while (j < len && /\s/.test(text[j])) j += 1;
      if (j < len && (text[j] === '}' || text[j] === ']')) {
        i += 1;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

/** 解析 JSON（兼容 JSONC 注释与尾逗号），失败回退空对象 */
export function parseJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(stripJsonC(text.trim() || '{}')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** 严格解析 JSON：失败返回 null（写回路径识别坏语法，防止覆盖用户原文件） */
export function parseJsonOrNull(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return {};
  try {
    return JSON.parse(stripJsonC(trimmed)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 解析 TOML，失败回退空对象（错误信息可能内嵌源码，不做透出） */
export function parseTomlSafe(text: string): Record<string, unknown> {
  if (!text) return {};
  try {
    return parseToml(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** 严格解析 TOML：失败返回 null（写回路径识别坏语法，防止覆盖用户原文件） */
export function parseTomlOrNull(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return {};
  try {
    return parseToml(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 严格解析 YAML：失败返回 null（写回路径识别坏语法，防止覆盖用户原文件） */
export function parseYamlOrNull(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return {};
  try {
    const parsed = parseYaml(trimmed);
    // 空文件解析为 null（合法但无内容），归一为空对象
    if (parsed === null || parsed === undefined) return {};
    return typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** 解析 TOML，失败抛错且错误消息经脱敏（供 raw 编辑器校验透出，防密钥泄漏） */
export function parseTomlOrThrow(text: string): Record<string, unknown> {
  try {
    return parseToml(text) as Record<string, unknown>;
  } catch (err) {
    // smol-toml 会把出错行（±1 行）的源码 codeblock 直接嵌进消息，必须就地脱敏
    const rawMessage = err instanceof Error ? err.message : String(err);
    throw new Error(redactSecretsInMessage(rawMessage));
  }
}

/** 渲染 TOML（smol-toml 标准序列化） */
export function renderToml(obj: Record<string, unknown>): string {
  return `${stringifyToml(obj as Record<string, unknown>)}\n`;
}

/** 删除 features.goals，空则移除 features 段 */
export function dropFeatureGoalsIfEmpty(target: Record<string, unknown>): void {
  if (!target.features || typeof target.features !== 'object') return;
  const features = { ...(target.features as Record<string, unknown>) };
  delete features.goals;
  if (Object.keys(features).length === 0) delete target.features;
  else target.features = features;
}

/** 清理 JSON section 下受管 keys（空 section 直接删除） */
export function stripManagedSection(
  target: Record<string, unknown>,
  section: string,
  keys: readonly string[]
): void {
  const nextSection = asRecord(target[section]);
  for (const key of keys) delete nextSection[key];
  if (Object.keys(nextSection).length > 0) target[section] = nextSection;
  else delete target[section];
}

/** 应用可写 settings：删除 target 受管键，仅从 source 覆盖可写键（空 section 删除） */
export function applyManagedJsonSettings(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  managedKeys: Record<string, readonly string[]>,
  topLevelKeys: readonly string[] = [],
): void {
  for (const key of topLevelKeys) {
    delete target[key];
    if (source[key] !== undefined) target[key] = source[key];
  }
  for (const [section, keys] of Object.entries(managedKeys)) {
    const nextSection = { ...asRecord(target[section]) };
    for (const key of keys) delete nextSection[key];
    const sourceSection = asRecord(source[section]);
    for (const key of keys) {
      if (sourceSection[key] !== undefined) nextSection[key] = sourceSection[key];
    }
    if (Object.keys(nextSection).length > 0) target[section] = nextSection;
    else delete target[section];
  }
}

/** 模型条目是否由平台注入（envKey 以 YUNA_ 开头） */
export function isYunaManagedModel(item: unknown): boolean {
  const record = asRecord(item);
  return typeof record.envKey === 'string' && record.envKey.startsWith(YUNA_ENV_PREFIX);
}

/** 工具 provider key（含平台前缀） */
export function providerKey(providerName: string): string {
  return `${YUNA_PROVIDER_PREFIX}${providerName.replace(/\./g, '-')}`;
}

/** OpenCode 依赖 npm 包名（按供应商 apiProtocol 推导，缺省 openai-compatible） */
export function openCodeNpmPackage(protocol: string | undefined): string {
  switch (protocol) {
    case 'anthropic-messages':
      return '@ai-sdk/anthropic';
    case 'openai-responses':
      return '@ai-sdk/openai';
    case 'google-gemini':
      return '@ai-sdk/google';
    default:
      return '@ai-sdk/openai-compatible';
  }
}

/** Pi provider api 类型（按供应商 apiProtocol 推导，取值与 Pi 协议标识一致，缺省 openai-completions） */
export function piApiName(protocol: string | undefined): string {
  switch (protocol) {
    case 'anthropic-messages':
      return 'anthropic-messages';
    case 'google-gemini':
      return 'google-generative-ai';
    case 'openai-responses':
      return 'openai-responses';
    default:
      return 'openai-completions';
  }
}
