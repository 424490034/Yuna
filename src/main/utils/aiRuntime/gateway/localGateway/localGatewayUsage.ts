// info 本地模型网关用量落账：把成功轮次用量映射为统一用量事件

import { randomUUID } from 'crypto';

import type { AccumulatedUsage } from '../../core/usageObserver';
import {
  recordUsageEvent,
  type IdeUsageEvent,
} from '../../ide/chat/usageStatsService';

// info 落账入参
export interface LocalGatewayUsageInput {
  // info 网关 id
  gatewayId: string;
  // info 网关展示名
  gatewayName: string;
  // info 底层供应商 id
  providerId: string;
  // info 底层模型 id
  modelId: string;
  // info 成功轮次用量
  usage: AccumulatedUsage;
  // info 事件时间（缺省当前时间）
  at?: number;
}

// info 构造本地网关用量事件（零用量返回 null）
export function buildLocalGatewayUsageEvent(
  input: LocalGatewayUsageInput,
): IdeUsageEvent | null {
  const { inputTokens, outputTokens, cachedTokens, cachedWriteTokens, aiuNano } =
    input.usage;
  const billable =
    inputTokens + outputTokens + cachedTokens + cachedWriteTokens;
  // info 有 token 或明确上报 AI credits 才落账（显式 0 也算已上报）
  if (billable <= 0 && aiuNano === undefined) return null;
  return {
    at: input.at ?? Date.now(),
    modelId: input.modelId,
    providerId: input.providerId,
    purpose: 'local-gateway',
    mode: 'local-gateway',
    gatewayId: input.gatewayId,
    gatewayName: input.gatewayName,
    input: inputTokens,
    output: outputTokens,
    cacheRead: cachedTokens,
    cacheWrite: cachedWriteTokens,
    ...(aiuNano !== undefined ? { aiuNano } : {}),
    usageKey: `lgw:${input.gatewayId}:${randomUUID()}`,
  };
}

// info 记录本地网关用量（受用量统计开关控制）
export function recordLocalGatewayUsage(input: LocalGatewayUsageInput): void {
  const event = buildLocalGatewayUsageEvent(input);
  if (event) recordUsageEvent(event);
}
