/**
 * toolDefsCacheCore — MCP 工具定义持久化缓存纯核心
 * 启动加速：把每个 server 的工具定义落库，重启后先读缓存立即可见，
 * 再由预热/连接异步刷新；以「连接相关配置 hash」做失效校验，配置变更自动作废。
 */

import crypto from 'node:crypto';

/** 缓存载荷版本（结构变更时递增使旧数据失效） */
export const TOOLS_CACHE_VERSION = 1;
/** 缓存有效期（30 天，超期后即使配置未变也视为失效） */
export const TOOLS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** 连接相关配置字段（任一变化即缓存失效） */
export interface ToolsCacheConfigInput {
  transport?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  baseUrl?: string;
  headers?: Record<string, string>;
  builtinId?: string;
}

/** 缓存载荷结构 */
interface ToolsCachePayload {
  version: number;
  configHash: string;
  savedAt: number;
  tools: unknown[];
}

/**
 * 计算连接相关配置的稳定 hash（sha256，字段按键名排序保证稳定）
 * @param config server 配置快照
 * @param sha256Hex sha256 十六进制实现（注入便于测试；缺省用 node:crypto）
 */
export function computeToolsCacheHash(
  config: ToolsCacheConfigInput,
  sha256Hex?: (input: string) => string,
): string {
  const stable = JSON.stringify({
    args: config.args ?? null,
    baseUrl: config.baseUrl ?? null,
    builtinId: config.builtinId ?? null,
    command: config.command ?? null,
    env: config.env ?? null,
    headers: config.headers ?? null,
    transport: config.transport ?? null,
  });
  if (sha256Hex) {
    return sha256Hex(stable);
  }
  return crypto.createHash('sha256').update(stable).digest('hex');
}

/**
 * 解析并校验缓存载荷：版本/配置 hash/TTL/工具数组四重校验，任一不符返回 null
 * @param raw 落库的原始 JSON 字符串（null/空视为无缓存）
 * @param currentHash 当前配置 hash
 * @param nowMs 当前时间（注入便于测试）
 * @param ttlMs 有效期（默认 30 天）
 */
export function parseToolsCachePayload(
  raw: string | null | undefined,
  currentHash: string,
  nowMs: number,
  ttlMs = TOOLS_CACHE_TTL_MS,
): unknown[] | null {
  if (!raw) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return null;
  }
  const p = payload as Partial<ToolsCachePayload>;
  if (p.version !== TOOLS_CACHE_VERSION) return null;
  if (typeof p.configHash !== 'string' || p.configHash !== currentHash) return null;
  if (typeof p.savedAt !== 'number' || nowMs - p.savedAt > ttlMs) return null;
  if (!Array.isArray(p.tools)) return null;
  return p.tools;
}

/**
 * 序列化缓存载荷（工具数组为空时返回 null 表示无需落库）
 * @param tools 工具定义列表（已规范化后的 McpTool 形状）
 * @param currentHash 当前配置 hash
 * @param nowMs 保存时间戳（注入便于测试）
 */
export function serializeToolsCachePayload(
  tools: unknown[],
  currentHash: string,
  nowMs: number,
): string | null {
  if (tools.length === 0) return null;
  const payload: ToolsCachePayload = {
    version: TOOLS_CACHE_VERSION,
    configHash: currentHash,
    savedAt: nowMs,
    tools,
  };
  return JSON.stringify(payload);
}
