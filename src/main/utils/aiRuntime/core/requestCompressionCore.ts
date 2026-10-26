/**
 * 请求体压缩纯核心（判定 + 执行 + 会话级锁存记忆）
 *
 * 口径：
 * - 仅对声明压缩能力且命中 provider 自身端点的请求启用 gzip；
 * - 拒绝嫌疑分两类：host（JSON 400/415）与 proxy（非 JSON 400/403/415）；
 * - 禁压与「代理同样拒绝」两类锁存均为会话级记忆，进程内生效。
 */

import { gzip as gzipCallback } from 'node:zlib';
import type { ZlibOptions } from 'node:zlib';
import { promisify } from 'node:util';
import type { ModelCapabilities } from './types';

/** 宽松 fetch 形态（兼容 AI SDK FetchFunction 与原生 fetch） */
export type FetchLike = (
  url: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

/** zlib 默认压缩级别：多 MB 会话体积与 CPU 的平衡点 */
const GZIP_LEVEL = 6;

/** 压缩阈值环境变量名 */
const MIN_BODY_BYTES_ENV = 'YUNA_LLM_COMPRESS_MIN_BYTES';

/** 缺省压缩阈值：小于一个典型请求增量的 body 压缩收益有限 */
const DEFAULT_MIN_BODY_BYTES = 32 * 1024;

/**
 * provider 自身端点 host 表（vendor → 官方 API host）。
 * 声明于表内的 vendor+host 组合才允许压缩与预热；网关/中转 host 永不命中。
 */
const VENDOR_OWNED_HOSTS: Record<string, readonly string[]> = {
  anthropic: ['api.anthropic.com'],
  openai: ['api.openai.com'],
  deepseek: ['api.deepseek.com'],
  zhipu: ['open.bigmodel.cn'],
  zai: ['api.z.ai', 'open.bigmodel.cn'],
  moonshot: ['api.moonshot.cn'],
  kimi: ['api.moonshot.cn'],
  minimax: ['api.minimax.chat'],
  siliconflow: ['api.siliconflow.cn'],
  ark: ['ark.cn-beijing.volces.com'],
};

/** 解析压缩最小 body 字节数：环境变量 > 缺省 32KB（非法值回退缺省） */
export function resolveCompressionMinBodyBytes(): number {
  const raw = parseInt(process.env[MIN_BODY_BYTES_ENV] || '', 10);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return DEFAULT_MIN_BODY_BYTES;
}

/** 判定是否压缩目标请求（能力位声明 + https + provider 自身 host） */
export function isCompressionTarget(
  capabilities: ModelCapabilities | undefined,
  vendorId: string,
  url: string,
): boolean {
  if (capabilities?.supportsRequestBodyCompression !== true) return false;
  return isProviderOwnedEndpoint(vendorId, url);
}

/** 判定 URL 是否 provider 自身端点：https 且 host 命中 vendor 官方表 */
export function isProviderOwnedEndpoint(vendorId: string, url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const hosts = VENDOR_OWNED_HOSTS[vendorId];
    return hosts?.includes(parsed.hostname) === true;
  } catch {
    return false;
  }
}

/** gzip 压缩请求体（异步避免大 body 阻塞事件循环；返回可作 fetch body 的字节视图） */
export async function compressRequestBody(
  body: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const gzip = promisify(gzipCallback) as (
    data: Uint8Array,
    options?: ZlibOptions,
  ) => Promise<Buffer>;
  const compressed = await gzip(new TextEncoder().encode(body), {
    level: GZIP_LEVEL,
  });
  const out = new Uint8Array(compressed.byteLength);
  out.set(compressed);
  return out;
}

/** 拒绝嫌疑分类结果（host=端点本体拒绝编码；proxy=前置代理拒绝） */
export type RejectionSuspect = 'host' | 'proxy';

/**
 * 按状态码与响应体文本分类编码拒绝嫌疑：
 * - 非 JSON 体的 400/403/415 → proxy（provider API 报错均为 JSON，非 JSON 推定来自代理/网关）；
 * - JSON 体的 400/415 → host（端点本体解码失败）；
 * - JSON 体的 403 → 权限类业务错误，与编码无关。
 */
export function classifyEncodingRejection(
  status: number,
  bodyText: string,
): RejectionSuspect | undefined {
  if (status !== 400 && status !== 403 && status !== 415) return undefined;
  if (!isJsonBody(bodyText)) return 'proxy';
  if (status === 403) return undefined;
  return 'host';
}

/** 判定文本是否合法 JSON（JSON 体即推定来自端点本体） */
export function isJsonBody(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

// ─── 会话级锁存记忆 ───

/** 已确认拒绝压缩体的 origin（重发成功后锁存，后续请求直接未压缩） */
const compressionDisabledOrigins = new Set<string>();

/** 代理对未压缩请求同样拒绝的 `<origin> <status>` 对（后续同状态跳过重发） */
const encodingUnrelatedRefusals = new Set<string>();

/** 判定 origin 是否已锁存禁压 */
export function isCompressionDisabled(origin: string): boolean {
  return compressionDisabledOrigins.has(origin);
}

/** 锁存 origin 禁压（仅未压缩重发成功时调用，真实业务错误不锁存） */
export function disableCompression(origin: string): void {
  compressionDisabledOrigins.add(origin);
}

/** 判定该 origin+status 是否已锁存「代理同样拒绝」（跳过重发） */
export function hasEncodingUnrelatedRefusal(origin: string, status: number): boolean {
  return encodingUnrelatedRefusals.has(`${origin} ${status}`);
}

/** 锁存 origin+status 的「代理同样拒绝」标记 */
export function markEncodingUnrelatedRefusal(origin: string, status: number): void {
  encodingUnrelatedRefusals.add(`${origin} ${status}`);
}

/** 测试钩子：清空全部锁存记忆 */
export function resetRequestCompressionStateForTesting(): void {
  compressionDisabledOrigins.clear();
  encodingUnrelatedRefusals.clear();
}
