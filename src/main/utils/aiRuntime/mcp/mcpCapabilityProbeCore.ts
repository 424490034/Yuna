/**
 * MCP 能力消费内核
 *
 * 口径：
 * - 把 MCP 运行时状态映射为能力探测结果，连接中视为未探测；
 * - 消费方按四态决策：可用注册、不可用跳过、未探测保留旧工具、探测失败保守回退；
 * - 未探测的惰性探测由连接生命周期完成，本轮不额外发起连接。
 */

import {
  planCapabilityConsumption,
  resolveCapabilityAvailability,
  runCapabilityWithFallback,
  type CapabilityConsumerPlan,
  type CapabilityProbeResult,
} from '../core/capabilityAvailabilityCore';
import type { McpServerRuntimeState } from './types';

/** MCP 能力消费决策：注册新工具或保留旧工具 */
export type McpCapabilityDecision = 'register' | 'keep';

/** 能力消费决策入参 */
export interface McpCapabilityConsumptionInput {
  /** 来源是否启用 */
  enabled: boolean;
  /** MCP 运行时状态 */
  status: McpServerRuntimeState;
  /** 运行时错误说明 */
  error?: string;
}

/** 能力消费决策结果 */
export interface McpCapabilityConsumptionResult {
  /** 四态消费计划 */
  plan: CapabilityConsumerPlan;
  /** 实际执行决策 */
  decision: McpCapabilityDecision;
}

/**
 * 把 MCP 运行时状态映射为能力探测结果
 *
 * 已连接即可用；错误、崩溃、未连接视为探测失败；连接中视为未探测。
 *
 * @param status 运行时状态
 * @param error 运行时错误说明
 * @returns 探测结果；未探测返回 null
 */
export function mapMcpRuntimeProbe(
  status: McpServerRuntimeState,
  error?: string,
): CapabilityProbeResult | null {
  switch (status) {
    case 'connected':
      return { ok: true, available: true };
    case 'error':
    case 'crashed':
      return { ok: false, reason: error ?? `MCP 状态 ${status}` };
    case 'disconnected':
      return { ok: false, reason: error ?? 'MCP 未连接' };
    case 'connecting':
    case 'reconnecting':
    case 'pending-trust':
      return null;
  }
}

/**
 * 生成 MCP 能力消费决策
 *
 * @param input 来源启停与运行时状态
 * @returns 四态计划与实际决策
 */
export function decideMcpCapabilityConsumption(
  input: McpCapabilityConsumptionInput,
): McpCapabilityConsumptionResult {
  const state = resolveCapabilityAvailability({
    enabled: input.enabled,
    probe: mapMcpRuntimeProbe(input.status, input.error),
  });
  const plan = planCapabilityConsumption(state);
  const decision = runCapabilityWithFallback<McpCapabilityDecision>(state, {
    useCapability: () => 'register',
    useFallback: () => 'keep',
    // info 未探测时连接生命周期仍在推进，本轮保留旧工具，等待下次状态收敛
    probe: () => 'keep',
  });
  return { plan, decision };
}
