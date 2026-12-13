/**
 * Anthropic 接口版本解析（单一出口）
 *
 * 缺省恒为 2023-06-01（零行为变化）；provider 配置 anthropicApiVersion 时
 * opt-in 覆盖（如 2026-10-21）。已知清单外视为非法配置，告警一次并回退缺省。
 */
import { aiLogger } from '../../logger';

/** 缺省接口版本（未配置时的全部请求版本号，与历史行为逐字节一致） */
export const ANTHROPIC_API_VERSION_DEFAULT = '2023-06-01';

/** 覆盖接口版本（opt-in 档位，需端点与账号支持） */
export const ANTHROPIC_API_VERSION_OVERRIDE = '2026-10-21';

/** 已知版本清单（清单外的配置值视为非法） */
export const ANTHROPIC_API_VERSIONS = [
  ANTHROPIC_API_VERSION_DEFAULT,
  ANTHROPIC_API_VERSION_OVERRIDE,
] as const;

/** 已记录的非法配置值（同类非法值仅告警一次，避免日志风暴） */
let warnedInvalidApiVersion: string | undefined;

/** 判定配置值是否为已知版本 */
function isKnownAnthropicApiVersion(value: string): boolean {
  return (ANTHROPIC_API_VERSIONS as readonly string[]).includes(value);
}

/** 判定 baseUrl 是否官方 Anthropic API（缺省视为官方，url 匹配要求精确 origin 或路径边界） */
function isOfficialAnthropicHost(baseUrl?: string): boolean {
  if (!baseUrl) {
    return true;
  }
  const lower = baseUrl.toLowerCase().replace(/\/+$/, '');
  return lower === 'https://api.anthropic.com' || lower.startsWith('https://api.anthropic.com/');
}

/**
 * 解析可选版本覆盖（仅显式配置且合法时返回；未配置/非法返回 undefined）
 *
 * 非官方兼容端点恒回退缺省（各部署对新版本放行节奏不同）；
 * baseUrl 缺省时保持历史口径（仅按配置值判定，零行为变化）。
 * SDK 路径消费：undefined 时不注入头，保持 SDK 内置缺省零变化。
 */
export function resolveAnthropicApiVersionOverride(
  configured?: string,
  baseUrl?: string,
): string | undefined {
  if (baseUrl !== undefined && !isOfficialAnthropicHost(baseUrl)) {
    return undefined;
  }
  const trimmed = configured?.trim() ?? '';
  if (!trimmed) {
    return undefined;
  }
  if (isKnownAnthropicApiVersion(trimmed)) {
    return trimmed;
  }
  if (warnedInvalidApiVersion !== trimmed) {
    warnedInvalidApiVersion = trimmed;
    aiLogger.warn(
      `[aiRuntime] anthropicApiVersion 配置非法，回退缺省版本: configured=${trimmed}, ` +
        `supported=${ANTHROPIC_API_VERSIONS.join('/')}, using=${ANTHROPIC_API_VERSION_DEFAULT}`,
    );
  }
  return undefined;
}

/**
 * 解析请求使用的接口版本（压缩探针 / 压缩客户端共用出口）
 *
 * 未配置或非法时返回缺省版本，保证裸 HTTP 路径版本号恒有值。
 */
export function resolveAnthropicApiVersion(configured?: string, baseUrl?: string): string {
  return resolveAnthropicApiVersionOverride(configured, baseUrl) ?? ANTHROPIC_API_VERSION_DEFAULT;
}

/**
 * 组装 SDK 请求头中的版本覆盖项（未配置/非法/非官方端点返回空对象）
 *
 * 摊开进 createAnthropic headers：未配置零注入（SDK 内置缺省不变），
 * 配置后覆盖 SDK 内置 anthropic-version。
 */
export function buildAnthropicApiVersionHeaders(
  configured?: string,
  baseUrl?: string,
): Record<string, string> {
  const override = resolveAnthropicApiVersionOverride(configured, baseUrl);
  return override ? { 'anthropic-version': override } : {};
}
