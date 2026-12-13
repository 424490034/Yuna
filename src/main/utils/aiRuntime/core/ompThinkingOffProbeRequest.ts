/**
 * ompThinkingOffProbeRequest — 关思考编码探测的极简请求构造与响应解析（纯函数）。
 *
 * 只负责按编码写入关闭字段并读取是否仍产生推理，供 native 模型复用自身端点发起探测；
 * 编码与线上关闭字段一一对应，解析只读取推理 token 与思考块存在性。
 */

import type { OmpThinkingProbeAttemptResult } from '../../aiHelper/ai/provider/omp/thinkingProbe';
import type { OmpThinkingOffEncoding } from '../../aiHelper/ai/provider/omp/thinkingOffProbe';

// info 探测请求输出上限：关闭开关只需观察推理是否起始，取极小值
const PROBE_MAX_TOKENS = 32;

// info 收窄为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 读取有限数值字段
function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// info 读取非空字符串字段
function nonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0;
}

// info 取首个 choice 的 message 对象
function firstMessage(record: Record<string, unknown>): Record<string, unknown> | undefined {
  const choices = record.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return undefined;
  }
  const first = choices[0];
  if (!isRecord(first) || !isRecord(first.message)) {
    return undefined;
  }
  return first.message;
}

/**
 * 构造关思考编码探测请求体
 *
 * @param modelId 模型 id
 * @param encoding 关思考编码（resolved 表示沿用已解析方言，不额外加字段）
 * @returns 极简非流式请求体
 */
export function buildOffProbeBody(
  modelId: string,
  encoding: OmpThinkingOffEncoding,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: modelId,
    messages: [{ role: 'user', content: 'ping' }],
    max_tokens: PROBE_MAX_TOKENS,
    stream: false,
  };
  switch (encoding) {
    case 'none-effort':
      body.reasoning_effort = 'none';
      break;
    case 'chat-template-thinking-false':
      body.chat_template_kwargs = { thinking: false };
      break;
    case 'qwen-enable-thinking-false':
      body.enable_thinking = false;
      break;
    case 'openrouter-enabled-false':
      body.reasoning = { enabled: false };
      break;
    case 'resolved':
    default:
      break;
  }
  return body;
}

/**
 * 解析关思考探测响应：读取推理 token 与思考块存在性
 *
 * @param statusCode HTTP 状态码
 * @param data 响应 JSON（非法时为 undefined）
 * @returns 单次探测结果
 */
export function parseOffProbeResult(
  statusCode: number,
  data: unknown,
): OmpThinkingProbeAttemptResult {
  const record = isRecord(data) ? data : {};
  const usage = isRecord(record.usage) ? record.usage : {};
  const details = isRecord(usage.completion_tokens_details)
    ? usage.completion_tokens_details
    : {};
  const reasoningTokens =
    readNumber(details.reasoning_tokens) ?? readNumber(usage.reasoning_tokens);
  const message = firstMessage(record);
  const hasThinkingBlock =
    message !== undefined &&
    (nonEmptyString(message.reasoning_content) || nonEmptyString(message.reasoning));
  return {
    statusCode,
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
    ...(hasThinkingBlock ? { hasThinkingBlock: true } : {}),
  };
}
