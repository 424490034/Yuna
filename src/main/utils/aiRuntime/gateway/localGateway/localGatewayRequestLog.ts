/**
 * 本地模型网关的最近请求用量环形记录。
 *
 * 仅保存在主进程内存中，最多保留每个网关最近 50 条；重启清空，不写磁盘。
 */
import type { AccumulatedUsage } from '../../core/usageObserver';

// 单个网关保留的最大请求数
const MAX_ENTRIES_PER_GATEWAY = 50;

// 最近请求用量条目
export interface LocalGatewayRequestLogEntry {
  // 记录时间（毫秒时间戳）
  at: number;
  // 网关 ID
  gatewayId: string;
  // 网关名称
  gatewayName: string;
  // 供应商 ID
  providerId: string;
  // 模型 ID
  modelId: string;
  // 输入 token 数
  inputTokens: number;
  // 输出 token 数
  outputTokens: number;
  // 缓存读取 token 数
  cacheReadTokens: number;
  // 缓存写入 token 数
  cacheWriteTokens: number;
  // 合计 token 数
  totalTokens: number;
}

// 按网关分组的最近请求记录
const entriesByGateway = new Map<string, LocalGatewayRequestLogEntry[]>();

// 记录一次网关请求用量
export function recordLocalGatewayRequest(input: {
  gatewayId: string;
  gatewayName: string;
  providerId: string;
  modelId: string;
  usage: AccumulatedUsage;
  at?: number;
}): void {
  const entry: LocalGatewayRequestLogEntry = {
    at: input.at ?? Date.now(),
    gatewayId: input.gatewayId,
    gatewayName: input.gatewayName,
    providerId: input.providerId,
    modelId: input.modelId,
    inputTokens: input.usage.inputTokens,
    outputTokens: input.usage.outputTokens,
    cacheReadTokens: input.usage.cachedTokens,
    cacheWriteTokens: input.usage.cachedWriteTokens,
    totalTokens:
      input.usage.inputTokens +
      input.usage.outputTokens +
      input.usage.cachedTokens +
      input.usage.cachedWriteTokens,
  };
  const current = entriesByGateway.get(input.gatewayId) ?? [];
  current.push(entry);
  if (current.length > MAX_ENTRIES_PER_GATEWAY) {
    current.splice(0, current.length - MAX_ENTRIES_PER_GATEWAY);
  }
  entriesByGateway.set(input.gatewayId, current);
}

// 读取所有网关最近请求，按时间倒序
export function getLocalGatewayRequestLog(limit = 50): LocalGatewayRequestLogEntry[] {
  const all: LocalGatewayRequestLogEntry[] = [];
  for (const entries of entriesByGateway.values()) {
    all.push(...entries);
  }
  all.sort((left, right) => right.at - left.at);
  return all.slice(0, Math.max(1, Math.min(limit, 200)));
}

// 清空请求记录（测试使用）
export function clearLocalGatewayRequestLog(): void {
  entriesByGateway.clear();
}
