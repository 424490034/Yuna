/**
 * 无头结构化输出（output-schema）提示纯核心。
 * 无头渠道可指定输出 JSON schema：轮次开始时注入约束说明，
 * 按失败次数给出阶梯提醒，轮次结束时重置；最终文本按 JSON 解析回填。
 * 无 IO / 无宿主依赖，便于单测。
 */

/** 输出 schema 模式：strict 校验失败回退 permissive */
export type OutputSchemaMode = 'strict' | 'permissive';

/** 解析 schema 为可读 JSON（循环结构降级为占位文本） */
function safeStringify(schema: unknown): string {
  try {
    return JSON.stringify(schema, null, 2) ?? 'null';
  } catch {
    return '[无法序列化的 schema]';
  }
}

/**
 * 渲染轮次开始注入的 output-schema 约束说明块。
 * @param schema 目标 JSON schema
 * @param mode 校验模式（影响回退说明）
 * @returns 系统提示片段
 */
export function renderOutputSchemaInstruction(schema: unknown, mode: OutputSchemaMode): string {
  const modeLine =
    mode === 'strict'
      ? '严格模式：最终答复必须是符合 schema 的 JSON。'
      : '宽松模式：尽量输出符合 schema 的 JSON，无法满足时回退普通文本。';
  return [
    '<output-schema>',
    modeLine,
    '给出最终答复时只输出一个 JSON 值，不要包裹解释或 Markdown 代码块。',
    'JSON Schema：',
    safeStringify(schema),
    '</output-schema>',
  ].join('\n');
}

/** 提醒阶梯阈值：失败次数达到 1/3/5 次时逐步增强提醒 */
export const OUTPUT_SCHEMA_REMINDER_THRESHOLDS = [1, 3, 5] as const;

/**
 * 按失败次数返回提醒文案阶梯；未达阈值返回 null。
 * @param attempt 已失败次数（>=1）
 * @returns 提醒文案或 null
 */
export function buildOutputSchemaReminder(attempt: number): string | null {
  if (attempt >= OUTPUT_SCHEMA_REMINDER_THRESHOLDS[2]) {
    return '再次提醒：最终答复必须严格是符合 output-schema 的 JSON，且不得包含任何多余文本。';
  }
  if (attempt >= OUTPUT_SCHEMA_REMINDER_THRESHOLDS[1]) {
    return '提醒：上一条答复不是有效 JSON，请仅输出符合 output-schema 的 JSON。';
  }
  if (attempt >= OUTPUT_SCHEMA_REMINDER_THRESHOLDS[0]) {
    return '请确认最终答复是符合 output-schema 的单个 JSON 值。';
  }
  return null;
}

/** 轮次结束重置提醒计数（新一轮从零开始，返回空提醒） */
export function resetOutputSchemaReminder(): null {
  return null;
}

/** 结构化输出解析结论 */
export type StructuredOutputResult =
  | { ok: true; value: unknown }
  | { ok: false };

/** 剥离外层 Markdown 代码围栏（```json … ```） */
function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1]!.trim() : trimmed;
}

/**
 * 从模型最终文本提取结构化输出：剥离代码围栏后尝试 JSON 解析。
 * @param text 模型最终文本
 * @returns 解析成功返回 value，失败返回 ok=false
 */
export function extractStructuredOutput(text: string): StructuredOutputResult {
  const candidate = stripCodeFence(text);
  if (!candidate) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch {
    return { ok: false };
  }
}
