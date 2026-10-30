/**
 * 无头轮次纯函数：工具门包装与系统提示覆盖。
 *
 * 仅供 runIdeChatTurn 在显式传入无头参数时使用；缺省参数零行为变化。
 */

import type { HeadlessToolGate } from '../../core/types';
import { wrapToolsWithHeadlessGate } from '../../core/toolAdapter';

/**
 * 无头工具门包装
 * @param tools 工具集
 * @param gate 无头工具门（缺省时原样返回）
 * @returns 包装后的工具集（放行/拒绝语义由现有门实现决定）
 */
export function applyHeadlessToolGate<T extends Record<string, unknown>>(
  tools: T,
  gate?: HeadlessToolGate,
): T {
  if (!gate) {
    return tools;
  }
  return wrapToolsWithHeadlessGate(tools, gate) as unknown as T;
}

/**
 * 解析无头轮次生效的系统提示词
 * @param baseSystem IDE 基座系统提示
 * @param override 渠道系统提示覆盖值
 * @returns 覆盖值非空时替换基座，否则沿用基座
 */
export function resolveHeadlessSystemPrompt(
  baseSystem: string,
  override?: string,
): string {
  const trimmed = typeof override === 'string' ? override.trim() : '';
  return trimmed.length > 0 ? trimmed : baseSystem;
}
