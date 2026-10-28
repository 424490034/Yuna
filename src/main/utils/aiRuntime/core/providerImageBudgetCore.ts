/**
 * providerImageBudgetCore — per-provider 图片字节预算纯核心（洋葱圈 Core 层）
 * 内联图片字节预算与请求体字节上限按 provider 差异解析：已知 provider 命中各自
 * 预算（仅当请求抵达其自有宿主），自定义网关与未知 provider 回退全局保守值
 * （内联 4MB / 请求体 32MB）；请求体超限时按「保最新、剔最旧」剔除历史图片块。
 */

/** 全局内联图片字节预算（未知 provider / 非预算宿主的保守地板） */
export const GLOBAL_INLINE_IMAGE_BYTE_BUDGET = 4 * 1024 * 1024;

/** 全局请求体字节上限（主流官方接口最严文档化上限，兜底未知宿主） */
export const GLOBAL_REQUEST_BODY_BYTE_LIMIT = 32_000_000;

/** 请求体图片预算预留（system/工具声明/JSON 框架等请求外壳字节的保守估计） */
export const REQUEST_ENVELOPE_BYTES = 64_000;

/** 图片剔除占位文本（图片清空的消息保底，防空 content 消息被序列化层丢弃） */
export const IMAGE_OMISSION_TEXT = '[image omitted: provider image limit]';

/**
 * 预算身份入参：vendorId 为 provider 厂商 id（如 'anthropic'、'deepseek'、'custom'）；
 * apiProtocol 限定协议；baseUrl 缺省视为 provider 自有宿主默认端点；
 * oauthProvider 用于 custom 厂商的本地登录 provider（claude/codex）身份识别。
 */
export interface ProviderImageBudgetIdentity {
  vendorId: string;
  apiProtocol?: string;
  baseUrl?: string;
  oauthProvider?: string;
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

/** 图片预算截断的消息结构（发送消息的结构化子集，核心层不耦合 SDK 类型） */
export interface ImageBudgetMessageLike {
  role: unknown;
  content: unknown;
}

/** 可剔除图片块定位（块键 = 消息:块[:内层]）与 inline 字节数 */
interface ImageBlockRef {
  key: string;
  messageIndex: number;
  bytes: number;
  isUserMessage: boolean;
  isToolMessage: boolean;
}

/** 判定值为记录对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 单个图片块 inline 字节数（http(s) 引用不计入；data URL 取 base64 载荷；二进制按线上 base64 形态估算） */
function imagePartBytes(part: Record<string, unknown>): number {
  const image = part.image;
  if (typeof image === 'string') {
    if (!image.startsWith('data:')) return 0;
    const idx = image.indexOf(';base64,');
    return idx >= 0 ? image.length - idx - 8 : 0;
  }
  return image instanceof Uint8Array ? Math.ceil(image.length / 3) * 4 : 0;
}

/** 列出全部消息的可剔除图片块与 assistant 未发送图片字节（后者占请求体但不占预算） */
function listAllImageBlocks(
  messages: readonly ImageBudgetMessageLike[],
): { blocks: ImageBlockRef[]; unsentAssistantBytes: number } {
  const blocks: ImageBlockRef[] = [];
  let unsentAssistantBytes = 0;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (!message || !Array.isArray(message.content)) continue;
    const role = String(message.role);
    const content = message.content as ReadonlyArray<unknown>;
    // info assistant 图片是模型输出不回读：占请求体但不参与计费与剔除
    if (role === 'assistant') {
      for (const part of content) {
        if (isRecord(part) && part.type === 'image') unsentAssistantBytes += imagePartBytes(part);
      }
      continue;
    }
    if (role === 'system') continue;
    for (let partIndex = 0; partIndex < content.length; partIndex++) {
      const part = content[partIndex];
      if (!isRecord(part)) continue;
      if (part.type === 'image') {
        const bytes = imagePartBytes(part);
        if (bytes > 0) {
          blocks.push({ key: `${i}:${partIndex}`, messageIndex: i, bytes, isUserMessage: role === 'user', isToolMessage: false });
        }
        continue;
      }
      if (part.type !== 'tool-result' || !isRecord(part.output) || !Array.isArray(part.output.value)) continue;
      const value = part.output.value as ReadonlyArray<unknown>;
      for (let valueIndex = 0; valueIndex < value.length; valueIndex++) {
        const sub = value[valueIndex];
        if (!isRecord(sub) || sub.type !== 'file-data' || typeof sub.data !== 'string' || sub.data.length === 0) continue;
        blocks.push({
          key: `${i}:${partIndex}:${valueIndex}`,
          messageIndex: i,
          bytes: sub.data.length,
          isUserMessage: false,
          isToolMessage: true,
        });
      }
    }
  }
  return { blocks, unsentAssistantBytes };
}

/** 计算受保护图片块键集：最新 user 消息与最新工具结果消息的图片（整条装进剩余空间才保） */
function resolveProtectedKeys(blocks: readonly ImageBlockRef[], imageRoom: number): Set<string> {
  const kept = new Set<string>();
  let keptBytes = 0;
  let userDone = false;
  let toolDone = false;
  for (let i = blocks.length - 1; i >= 0 && !(userDone && toolDone); i--) {
    const anchor = blocks[i];
    if (!anchor || (anchor.isUserMessage && userDone) || (anchor.isToolMessage && toolDone)) continue;
    if (anchor.isUserMessage) userDone = true;
    else toolDone = true;
    // info 同消息多图按消息整体保护：装得下全保，装不下放弃保护（参与最旧剔除）
    const sameMessage = blocks.filter((block) => block.messageIndex === anchor.messageIndex);
    const messageBytes = sameMessage.reduce((sum, block) => sum + block.bytes, 0);
    if (keptBytes + messageBytes <= imageRoom) {
      for (const block of sameMessage) kept.add(block.key);
      keptBytes += messageBytes;
    }
  }
  return kept;
}

/** 重建单条消息：剔除命中块；工具结果内层清空补占位；消息图片全空补占位文本 */
function rebuildMessageWithDrops<T extends ImageBudgetMessageLike>(
  message: T,
  messageIndex: number,
  droppedKeys: ReadonlySet<string>,
): T | null {
  const content = message.content;
  if (!Array.isArray(content)) return null;
  let changed = false;
  const nextContent: unknown[] = [];
  const parts = content as ReadonlyArray<unknown>;
  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const part = parts[partIndex];
    if (isRecord(part) && part.type === 'tool-result' && isRecord(part.output) && Array.isArray(part.output.value)) {
      const value = part.output.value as ReadonlyArray<unknown>;
      const nextValue = value.filter((_, valueIndex) => !droppedKeys.has(`${messageIndex}:${partIndex}:${valueIndex}`));
      if (nextValue.length !== value.length) {
        changed = true;
        // info 内层图片清空的工具结果补占位文本，保留工具配对结构
        const finalValue = nextValue.length > 0 ? nextValue : [{ type: 'text', text: IMAGE_OMISSION_TEXT }];
        nextContent.push({ ...part, output: { ...part.output, value: finalValue } });
        continue;
      }
    }
    if (droppedKeys.has(`${messageIndex}:${partIndex}`)) {
      changed = true;
      continue;
    }
    nextContent.push(part);
  }
  if (!changed) return null;
  // info 图片全空的消息补占位文本（防空 content 消息被序列化层静默丢弃）
  if (nextContent.length === 0) nextContent.push({ type: 'text', text: IMAGE_OMISSION_TEXT });
  return { ...message, content: nextContent };
}

/**
 * 发送前按 provider 请求体字节上限截断历史图片块：无图片或未超限原样返回（单图
 * 小请求零变化）；超限时保护最新 user/工具消息图片（装得下才保），其余最旧优先
 * 剔除；copy-on-write，原数组与未触及消息保持原引用。
 */
export function clampMessagesToImageBodyBudget<T extends ImageBudgetMessageLike>(
  messages: T[],
  identity: ProviderImageBudgetIdentity,
): T[] {
  const { blocks, unsentAssistantBytes } = listAllImageBlocks(messages);
  // info 快速通道：无图片块不触发序列化，零开销直通
  if (blocks.length === 0) return messages;
  const bodyLimit = resolveRequestBodyByteLimit(identity);
  const totalBytes = Buffer.byteLength(JSON.stringify(messages));
  if (totalBytes <= bodyLimit) return messages;
  const inlineBytes = blocks.reduce((sum, block) => sum + block.bytes, 0);
  // info 图片可用空间 = 请求体上限 − 请求外壳预留 − 非图片字节（assistant 输出图片不回读不计）
  const imageRoom = bodyLimit - REQUEST_ENVELOPE_BYTES - (totalBytes - inlineBytes - unsentAssistantBytes);
  if (inlineBytes <= imageRoom) return messages;
  const protectedKeys = resolveProtectedKeys(blocks, imageRoom);
  const droppedKeys = new Set<string>();
  let remaining = inlineBytes;
  for (const block of blocks) {
    if (remaining <= imageRoom) break;
    if (protectedKeys.has(block.key)) continue;
    droppedKeys.add(block.key);
    remaining -= block.bytes;
  }
  if (droppedKeys.size === 0) return messages;
  return messages.map((message, index) => rebuildMessageWithDrops(message, index, droppedKeys) ?? message);
}
