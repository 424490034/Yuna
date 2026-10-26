/**
 * 原生工具能力剥离（能力位驱动，三条请求构建路径共用）
 *
 * 口径：
 * - supportsTools=false 表示端点不支持原生 function calling：
 *   chat/completions 与 Responses 请求体剥离 tools/tool_choice，
 *   SDK 调用参数剥离 tools/toolChoice（Anthropic SDK 等协议路径）；
 * - 判定收敛在 shouldStripNativeTools 单一来源，避免散点 if；
 * - supportsTools=true 或能力位缺省时零变化。
 */

import type { LanguageModelV3CallOptions } from '@ai-sdk/provider';
import type { ModelCapabilities } from './types';

/**
 * 判定是否剥离原生工具参数（能力位唯一判定源）
 *
 * @param capabilities 端点能力位
 * @returns 是否剥离
 */
export function shouldStripNativeTools(capabilities?: ModelCapabilities): boolean {
  return capabilities?.supportsTools === false;
}

/**
 * 请求体剥离：移除 tools 与 tool_choice（chat/completions 与 Responses 共用）
 *
 * @param body 请求体（原位修改）
 * @param capabilities 端点能力位
 */
export function stripNativeToolsFromBody(
  body: Record<string, unknown>,
  capabilities?: ModelCapabilities,
): void {
  if (!shouldStripNativeTools(capabilities)) {
    return;
  }
  delete body.tools;
  delete body.tool_choice;
}

/**
 * SDK 调用参数剥离：移除 tools 与 toolChoice（内联工具中间件用）
 *
 * @param options 模型调用参数
 * @returns 剥离后的调用参数（浅拷贝，不改入参）
 */
export function stripNativeToolsFromCallOptions(
  options: LanguageModelV3CallOptions,
): LanguageModelV3CallOptions {
  const next = { ...options };
  delete next.tools;
  delete next.toolChoice;
  return next;
}
