/**
 * 行内工具协议编码
 *
 * 口径：
 * - 工具目录按名称排序输出（跨轮字节稳定，利于前缀缓存）；
 * - 工具调用编码为固定结构的文本块，参数为单行 JSON（便于增量解析）；
 * - 工具名做白名单字符校验，避免把用户输入拼进标记属性。
 */
import {
  DIALECT_MARKERS,
  escapeDialectText,
  getDialectProfile,
  type DialectId,
  type DialectToolCall,
  type DialectToolDefinition,
} from './types';

/** 工具名合法形态 */
const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * 校验工具名
 *
 * @param name 工具名
 * @returns 是否合法
 */
export function isValidToolName(name: string): boolean {
  return TOOL_NAME_PATTERN.test(name);
}

/**
 * 渲染工具目录
 *
 * @param tools 工具定义
 * @returns 目录文本（无工具时为空串）
 */
export function renderToolCatalog(tools: readonly DialectToolDefinition[]): string {
  const usable = tools.filter((tool) => isValidToolName(tool.name));
  if (usable.length === 0) {
    return '';
  }
  const sorted = [...usable].sort((left, right) => left.name.localeCompare(right.name));
  const lines: string[] = [DIALECT_MARKERS.catalogOpen];
  for (const tool of sorted) {
    lines.push(`${DIALECT_MARKERS.toolOpen}${tool.name}">`);
    if (tool.description) {
      lines.push(`<description>${tool.description}</description>`);
    }
    if (tool.parameters !== undefined) {
      lines.push(`<parameters>${stableJson(tool.parameters)}</parameters>`);
    }
    lines.push('</tool>');
  }
  lines.push(DIALECT_MARKERS.catalogClose);
  return lines.join('\n');
}

/** 稳定序列化（键排序） */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }
  if (!value || typeof value !== 'object') {
    return JSON.stringify(value ?? null);
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
}

/**
 * 编码一次工具调用
 * @param call 工具调用
 * @param dialectId 方言标识（决定参数转义规则）
 * @returns 文本块
 */
export function encodeToolCall(call: DialectToolCall, dialectId: DialectId = 'yuan'): string {
  if (!isValidToolName(call.name)) {
    throw new Error(`非法工具名：${call.name}`);
  }
  const profile = getDialectProfile(dialectId);
  const rawArgs = typeof call.args === 'string' ? call.args : JSON.stringify(call.args ?? {});
  const args = escapeDialectText(rawArgs, profile);
  if (profile.shape === 'json-tag') {
    return `${profile.callOpen}${JSON.stringify({ name: call.name, arguments: args })}\n${profile.callClose}`;
  }
  return `${profile.callOpen}${call.name}">\n${args}\n${profile.callClose}`;
}

/**
 * 构造注入系统提示的工具协议段
 * @param tools 工具定义
 * @param dialectId 方言标识
 * @returns 提示词片段（无工具时为空串）
 */
export function buildDialectSystemSection(
  tools: readonly DialectToolDefinition[],
  dialectId: DialectId = 'yuan',
): string {
  const catalog = renderToolCatalog(tools);
  if (!catalog) {
    return '';
  }
  const profile = getDialectProfile(dialectId);
  const example =
    profile.shape === 'json-tag'
      ? [`${profile.callOpen}`, '{"name":"工具名","arguments":{"参数":"值"}}', profile.callClose]
      : [
          `${profile.callOpen}工具名">`,
          profile.shape === 'anthropic-xml'
            ? '<parameter name="参数">值</parameter>'
            : '{"参数":"值"}',
          profile.callClose,
        ];
  return [
    '若需调用工具，请使用下面的文本协议；每次调用一个块，参数为单行 JSON。',
    catalog,
    '调用示例：',
    ...example,
  ].join('\n');
}
