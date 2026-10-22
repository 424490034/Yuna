/**
 * 行内工具协议（公开格式）
 *
 * 口径：
 * - 工具定义以文本目录注入提示词；模型以文本块回写调用（不依赖提供方私有协议）；
 * - 标记必须足够独特，便于增量解析与泄漏检出；
 * - 协议块在用户可见文本中一律视为泄漏，必须修复后才可展示。
 */

/** 工具定义 */
export interface DialectToolDefinition {
  /** 工具名 */
  name: string;
  /** 描述 */
  description?: string;
  /** 参数 JSON Schema */
  parameters?: unknown;
}

/** 工具调用 */
export interface DialectToolCall {
  /** 工具名 */
  name: string;
  /** 参数（解析成功时为对象；失败时为原始文本） */
  args: unknown;
  /** 参数 JSON 是否解析成功 */
  valid: boolean;
}

/** 协议标记 */
export const DIALECT_MARKERS = Object.freeze({
  /** 工具目录开始 */
  catalogOpen: '<tool_catalog>',
  /** 工具目录结束 */
  catalogClose: '</tool_catalog>',
  /** 单个工具开始前缀 */
  toolOpen: '<tool name="',
  /** 工具调用开始前缀 */
  callOpen: '<tool_call name="',
  /** 工具调用结束 */
  callClose: '</tool_call>',
});

/** 判定文本中是否存在协议标记（廉价预检） */
export function containsDialectMarker(text: string): boolean {
  return text.includes('<tool') || text.includes('</tool');
}
