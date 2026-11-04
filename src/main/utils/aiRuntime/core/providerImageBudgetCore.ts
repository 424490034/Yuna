/**
 * providerImageBudgetCore — per-provider 图片预算纯核心（洋葱圈 Core 层）
 * 内联图片字节预算、请求体字节上限与图片条数预算按 provider 差异解析：已知
 * provider 命中各自预算（仅当请求抵达其自有宿主），自定义网关与未知 provider
 * 回退全局保守值；请求体字节超限按「保最新、剔最旧」剔除历史图片块，条数
 * 超限同样最旧优先剔除（两轴独立判定，剔除后相互复核收敛）。
 */
import {
  listAllImageBlocks,
  rebuildMessageWithDrops,
  resolveCountDroppedKeys,
  resolveProtectedKeys,
  type ImageBudgetMessageLike,
} from './providerImageBudgetClampCore';
import { resolveImageCountBudget } from './providerImageCountBudgetCore';

/** 条数轴共用机械与条数预算解析的调用面收敛（保持既有模块导入路径不变） */
export { IMAGE_OMISSION_TEXT, type ImageBudgetMessageLike } from './providerImageBudgetClampCore';
export { GLOBAL_IMAGE_COUNT_FLOOR, resolveImageCountBudget } from './providerImageCountBudgetCore';

/** 全局内联图片字节预算（未知 provider / 非预算宿主的保守地板） */
export const GLOBAL_INLINE_IMAGE_BYTE_BUDGET = 4 * 1024 * 1024;

/** 全局请求体字节上限（主流官方接口最严文档化上限，兜底未知宿主） */
export const GLOBAL_REQUEST_BODY_BYTE_LIMIT = 32_000_000;

/** 请求体图片预算预留（system/工具声明/JSON 框架等请求外壳字节的保守估计） */
export const REQUEST_ENVELOPE_BYTES = 64_000;

/**
 * 预算身份入参：vendorId 为 provider 厂商 id（如 'anthropic'、'deepseek'、'custom'）；
 * apiProtocol 限定协议；baseUrl 缺省视为 provider 自有宿主默认端点；
 * oauthProvider 用于 custom 厂商的本地登录 provider（claude/codex）身份识别；
 * modelId 供条数预算窄窗口档与模型降档判定，缺省按现代默认档。
 */
export interface ProviderImageBudgetIdentity {
  vendorId: string;
  apiProtocol?: string;
  baseUrl?: string;
  oauthProvider?: string;
  modelId?: string;
}

/** 解析出的图片预算（内联字节预算 + 请求体字节上限） */
export interface ProviderImageBudget {
  inlineImageByteBudget: number;
  requestBodyByteLimit: number;
}

/** 宿主判定模式：官方端点（official）或托管网关自有端点（catalog-endpoint） */
type BudgetHostMode = 'official' | 'catalog-endpoint';

/** 已知 provider 预算行（各自预算仅在该 provider 自有宿主上生效） */
interface ProviderImageBudgetRow {
  vendorId: string;
  hostMode: BudgetHostMode;
  endpointHosts: readonly string[];
  inlineImageByteBudget: number;
  requestBodyByteLimit?: number;
  apiProtocols?: readonly string[];
  oauthProvider?: string;
}

/**
 * 预算表：anthropic 官方 32MB 请求体扣 8MB 文本/框架预留 → 内联 24MB；deepseek
 * 48MiB 请求体扣 8MiB 预留 → 内联 40MiB；factory-droid 托管路由内联 3.5MB、
 * 请求体 4.5MB（超限 413）；codex 托管后端内联沿用 24MB 档。
 */
const PROVIDER_IMAGE_BUDGET_ROWS: readonly ProviderImageBudgetRow[] = [
  { vendorId: 'anthropic', apiProtocols: ['anthropic-messages'], hostMode: 'official', endpointHosts: ['api.anthropic.com'], inlineImageByteBudget: 24_000_000 },
  { vendorId: 'custom', oauthProvider: 'claude', hostMode: 'official', endpointHosts: ['api.anthropic.com'], inlineImageByteBudget: 24_000_000 },
  { vendorId: 'deepseek', hostMode: 'catalog-endpoint', endpointHosts: ['api.deepseek.com'], inlineImageByteBudget: 41_943_040 },
  { vendorId: 'factory-droid', hostMode: 'catalog-endpoint', endpointHosts: ['api.factory.ai', 'api.eu.factory.ai'], inlineImageByteBudget: 3_500_000, requestBodyByteLimit: 4_500_000 },
  { vendorId: 'custom', oauthProvider: 'codex', hostMode: 'official', endpointHosts: ['chatgpt.com'], inlineImageByteBudget: 24_000_000 },
];

/** 按身份匹配预算行（厂商 + 协议限定 + OAuth 限定全部命中） */
function findBudgetRow(identity: ProviderImageBudgetIdentity): ProviderImageBudgetRow | undefined {
  return PROVIDER_IMAGE_BUDGET_ROWS.find(
    (row) =>
      row.vendorId === identity.vendorId &&
      (!row.apiProtocols || (identity.apiProtocol !== undefined && row.apiProtocols.includes(identity.apiProtocol))) &&
      (!row.oauthProvider || row.oauthProvider === identity.oauthProvider),
  );
}

/**
 * 判定请求是否抵达预算行描述的自有宿主：缺省 baseUrl 走 provider 默认端点视为抵达；
 * 显式 baseUrl 仅在 https 且 host 命中登记端点时视为抵达（自定义网关保留自身限额）。
 */
export function reachesBudgetedHost(identity: ProviderImageBudgetIdentity): boolean {
  const row = findBudgetRow(identity);
  if (!row) return false;
  const baseUrl = identity.baseUrl?.trim();
  if (!baseUrl) return true;
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'https:') return false;
    return row.endpointHosts.includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** 解析内联图片字节预算：预算宿主返回各自预算，否则回退全局保守值 4MB */
export function resolveInlineImageByteBudget(identity: ProviderImageBudgetIdentity): number {
  const row = findBudgetRow(identity);
  if (row && reachesBudgetedHost(identity)) return row.inlineImageByteBudget;
  return GLOBAL_INLINE_IMAGE_BYTE_BUDGET;
}

/** 解析请求体字节上限：预算宿主命中登记值，未登记或非预算宿主回退全局上限 32MB */
export function resolveRequestBodyByteLimit(identity: ProviderImageBudgetIdentity): number {
  const row = findBudgetRow(identity);
  if (row && reachesBudgetedHost(identity) && row.requestBodyByteLimit !== undefined) {
    return row.requestBodyByteLimit;
  }
  return GLOBAL_REQUEST_BODY_BYTE_LIMIT;
}

/** 一次性解析双预算（内联图片 + 请求体上限） */
export function resolveProviderImageBudget(identity: ProviderImageBudgetIdentity): ProviderImageBudget {
  return { inlineImageByteBudget: resolveInlineImageByteBudget(identity), requestBodyByteLimit: resolveRequestBodyByteLimit(identity) };
}

/**
 * 发送前按 provider 预算截断历史图片块：字节轴按请求体上限、条数轴按单请求
 * 图片条数上限，两轴独立判定、各自保最新剔最旧；字节剔除后复核条数收敛
 * （剔除只减不增，字节轴天然保持收敛）。copy-on-write，原数组与未触及消息
 * 保持原引用。
 */
export function clampMessagesToImageBodyBudget<T extends ImageBudgetMessageLike>(
  messages: T[],
  identity: ProviderImageBudgetIdentity,
): T[] {
  const { blocks, unsentAssistantBytes } = listAllImageBlocks(messages);
  // info 快速通道：无图片块不触发序列化，零开销直通
  if (blocks.length === 0) return messages;
  const droppedKeys = new Set<string>();
  // info 字节轴：请求体超限时保最新剔最旧（assistant 输出图片不回读不计）
  const bodyLimit = resolveRequestBodyByteLimit(identity);
  const totalBytes = Buffer.byteLength(JSON.stringify(messages));
  if (totalBytes > bodyLimit) {
    const inlineBytes = blocks.reduce((sum, block) => sum + block.bytes, 0);
    // info 图片可用空间 = 请求体上限 − 请求外壳预留 − 非图片字节（assistant 输出图片不回读不计）
    const imageRoom = bodyLimit - REQUEST_ENVELOPE_BYTES - (totalBytes - inlineBytes - unsentAssistantBytes);
    if (inlineBytes > imageRoom) {
      const protectedKeys = resolveProtectedKeys(blocks, imageRoom);
      let remaining = inlineBytes;
      for (const block of blocks) {
        if (remaining <= imageRoom) break;
        if (protectedKeys.has(block.key)) continue;
        droppedKeys.add(block.key);
        remaining -= block.bytes;
      }
    }
  }
  // info 条数轴：字节剔除后复核收敛，仍超条数预算再最旧优先剔除（保最新语义与字节轴一致）
  const countBudget = resolveImageCountBudget(identity, reachesBudgetedHost(identity));
  const surviving = blocks.filter((block) => !droppedKeys.has(block.key));
  if (surviving.length > countBudget) {
    for (const key of resolveCountDroppedKeys(surviving, countBudget)) droppedKeys.add(key);
  }
  if (droppedKeys.size === 0) return messages;
  return messages.map((message, index) => rebuildMessageWithDrops(message, index, droppedKeys) ?? message);
}

/**
 * 发送前按端点单图限额剔除超限图片块
 *
 * 端点声明的单图字节上限（anthropic-messages 5MB / google-gemini 20MB）按编码后载荷独立判定：
 * 超限块替换为占位文本（保留消息骨架，避免空 content 被序列化层丢弃），
 * 未声明上限或未超限时原数组逐位返回（copy-on-write，零开销直通）。
 *
 * @param messages 待发送消息
 * @param maxImagePayloadBytes 单图字节上限（undefined 表示不限制）
 * @returns 剔除超限图片后的消息数组（无剔除时返回原引用）
 */
export function clampMessagesToImagePayloadLimits<T extends ImageBudgetMessageLike>(
  messages: T[],
  maxImagePayloadBytes: number | undefined,
): T[] {
  if (maxImagePayloadBytes === undefined) return messages;
  const { blocks } = listAllImageBlocks(messages);
  if (blocks.length === 0) return messages;
  const droppedKeys = new Set<string>();
  for (const block of blocks) {
    if (block.bytes > maxImagePayloadBytes) droppedKeys.add(block.key);
  }
  if (droppedKeys.size === 0) return messages;
  return messages.map((message, index) => rebuildMessageWithDrops(message, index, droppedKeys) ?? message);
}
