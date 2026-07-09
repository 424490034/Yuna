// info DeepSeek DSML (DeepSeek Markup Language) 解析器
// info DeepSeek X-Chat 部分模型用 XML 风格标签声明工具调用，而非 function calling
// info 格式：<invoke name="tool_name"><parameter name="param1">value1</parameter></invoke>
// info 本解析器从模型文本输出中提取 DSML 工具调用，转换为 ToolCallPart 数组

import { aiLogger } from '../../logger';

// info 解析出的工具调用
export interface DsmlToolCall {
  // info 工具名称
  name: string;
  // info 参数键值对
  args: Record<string, unknown>;
}

// info 解析 DSML 文本，提取所有 <invoke> 块的工具调用
// info 返回 { calls, strippedText }：calls 是工具调用数组，strippedText 是去除 DSML 后的纯文本
export function parseDeepSeekDsml(text: string): {
  calls: DsmlToolCall[];
  strippedText: string;
} {
  if (!text || typeof text !== 'string') {
    return { calls: [], strippedText: '' };
  }

  const calls: DsmlToolCall[] = [];
  // info 匹配所有 <invoke name="...">...</invoke> 块（非贪婪 + 多行）
  const invokeRegex = /<invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/invoke>/g;
  let match: RegExpExecArray | null;
  let stripped = text;

  while ((match = invokeRegex.exec(text)) !== null) {
    const toolName = match[1];
    const innerXml = match[2];
    const fullMatch = match[0];

    try {
      const args = parseParameters(innerXml);
      calls.push({ name: toolName, args });
    } catch (err) {
      // info 单个 invoke 解析失败不阻断整体，记录日志
      aiLogger.warn(
        `[DSML] 解析 invoke="${toolName}" 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    // info 从原文中剥离已识别的 invoke 块
    stripped = stripped.replace(fullMatch, '');
  }

  // info trim 剥离后残留的多余空白行
  stripped = stripped.replace(/\n{3,}/g, '\n\n').trim();

  return { calls, strippedText: stripped };
}

// info 解析 <parameter name="...">value</parameter> 列表
function parseParameters(innerXml: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const paramRegex = /<parameter\s+name="([^"]+)"\s*>([\s\S]*?)<\/parameter>/g;
  let match: RegExpExecArray | null;

  while ((match = paramRegex.exec(innerXml)) !== null) {
    const paramName = match[1];
    const rawValue = match[2].trim();

    // info 尝试 JSON 解析（支持数字/布尔/对象/数组），失败则作为字符串
    args[paramName] = coerceParameterValue(rawValue);
  }

  return args;
}

// info 将参数字符串值强制转换为合适的类型
function coerceParameterValue(raw: string): unknown {
  // info 空字符串
  if (raw === '') return '';

  // info 反转义 XML 实体（&lt; &gt; &amp; &quot; &apos;）— DSML 是 XML 子集
  const decoded = decodeXmlEntities(raw);

  // info 尝试 JSON 解析（处理 number/boolean/null/object/array）
  try {
    return JSON.parse(decoded);
  } catch {
    // info 不是合法 JSON，回落到字符串
  }

  // info 字符串原样返回（已 trim + 反转义）
  return decoded;
}

// info 反转义 XML 实体 — DSML 参数值可能含 XML 字符的转义形式
function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&'); // info & 必须最后反转义，避免二次替换
}

// info 检测文本是否包含 DSML 工具调用标记
// info 用于流式增量解析的早期判断，避免对纯文本重复正则
export function hasDsmlInvoke(text: string): boolean {
  return text.includes('<invoke') && text.includes('</invoke>');
}

// info 流式增量解析：在 partial 文本中检测完整闭合的 invoke 块
// info 返回新完成的工具调用（自上次调用以来新增的部分）
export function extractCompletedDsmlCalls(
  partialText: string,
  lastProcessedIndex: number,
): { calls: DsmlToolCall[]; nextIndex: number } {
  // info 只在 lastProcessedIndex 之后查找新完成的 invoke
  const searchStart = Math.max(0, lastProcessedIndex);
  const segment = partialText.slice(searchStart);

  // info 找到所有已闭合的 invoke（含完整的 </invoke>）
  const invokeRegex = /<invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/invoke>/g;
  const calls: DsmlToolCall[] = [];
  let match: RegExpExecArray | null;
  let lastEnd = 0;

  while ((match = invokeRegex.exec(segment)) !== null) {
    try {
      const args = parseParameters(match[2]);
      calls.push({ name: match[1], args });
      lastEnd = match.index + match[0].length;
    } catch {
      // info 解析失败跳过
    }
  }

  // info nextIndex 指向已处理段末尾（绝对索引）
  return {
    calls,
    nextIndex: searchStart + lastEnd,
  };
}
