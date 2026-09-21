// info MCP 工具结果消毒器（对标 omp coerceToolResult 的防御思路）
// info MCP 工具由第三方实现，结果不可信：malformed 内容若直接进入模型消息会污染对话历史
// info（空 error 块被 Anthropic 拒绝、超长结果撑爆上下文、消毒自身抛错沿 AI SDK 调用链传播）
import { aiLogger } from '../../logger';

// info 空结果兜底文案（对标 omp EMPTY_ERROR_TOOL_RESULT_TEXT：Anthropic 拒绝空内容的 tool_result 块）
export const MCP_EMPTY_TOOL_RESULT_TEXT = 'Tool failed with no output.';
// info 消毒自身抛错时的兜底文案（绝不向上抛错）
export const MCP_SANITIZER_FAILURE_TEXT = 'Tool result could not be processed.';
// info 消毒后文本长度上限（512KB）：独立于摘要层 32KB 截断的最后防线
const MCP_RESULT_MAX_LENGTH = 512 * 1024;
// info 截断标注预留空间（字符）：标注实际长度远小于此，保证截断结果总长严格不超上限
const MCP_TRUNCATION_MARKER_RESERVED = 128;

// info 将任意产物规整为非空、限长文本：string 直接用 / number、boolean 转 String / null、undefined 兜底 / 对象、数组 JSON 化
// info @param raw 摘要生产函数的返回值（类型不可信）
// info @returns 保证非空、限长的字符串
function coerceToSafeText(raw: unknown): string {
  // info 按类型分流规整
  let text: string;
  if (typeof raw === 'string') {
    text = raw;
  } else if (
    typeof raw === 'number' ||
    typeof raw === 'boolean' ||
    typeof raw === 'bigint'
  ) {
    text = String(raw);
  } else if (raw === null || raw === undefined) {
    return MCP_EMPTY_TOOL_RESULT_TEXT;
  } else {
    // info 对象/数组（含 Symbol 等无法 JSON 化的值）→ JSON 字符串；stringify 抛错由外层兜底捕获
    const serialized = JSON.stringify(raw);
    if (typeof serialized !== 'string') {
      return MCP_EMPTY_TOOL_RESULT_TEXT;
    }
    text = serialized;
  }
  // info 空字符串/纯空白 → 兜底文案，防止 Anthropic 拒绝空 tool_result 内容
  if (text.trim().length === 0) {
    return MCP_EMPTY_TOOL_RESULT_TEXT;
  }
  // info 超长截断：保留前缀 + 截断标注（预留空间内），总长严格不超上限且必短于原文
  if (text.length > MCP_RESULT_MAX_LENGTH) {
    const keep = MCP_RESULT_MAX_LENGTH - MCP_TRUNCATION_MARKER_RESERVED;
    return `${text.slice(0, keep)}...[MCP tool result truncated: kept ${keep} of ${text.length} chars]`;
  }
  return text;
}

// info MCP 工具结果消毒收口：produce 执行与产物规整全程兜底，任何异常都降级为错误文案而不向上抛
// info @param produce 结果摘要生产函数（如 mcpResultToTextSummary 包装，可能因 malformed 输入抛错）
// info @returns 保证非空、限长的字符串，永不因消毒失败抛错
export function sanitizeMcpToolResult(produce: () => unknown): string {
  try {
    return coerceToSafeText(produce());
  } catch (err) {
    // info 消毒过程自身抛错（如 output 为 undefined 触发 TypeError、循环引用 JSON 化失败）：兜底错误文案
    aiLogger.warn(
      `[McpResultSanitizer] 消毒失败已兜底: ${err instanceof Error ? err.message : String(err)}`,
    );
    return MCP_SANITIZER_FAILURE_TEXT;
  }
}
