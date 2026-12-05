/**
 * 行内工具协议编码
 *
 * 口径：
 * - 工具目录按名称排序输出（跨轮字节稳定，利于前缀缓存）；
 * - 工具调用编码为固定结构的文本块，参数为单行 JSON（便于增量解析）；
 * - 工具名做白名单字符校验，避免把用户输入拼进标记属性。
 */
import {
  DIALECT_GUIDES,
  DIALECT_MARKERS,
  escapeDialectText,
  getDialectProfile,
  type DialectId,
  type DialectProfile,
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
    // info 标签形状参数以原始 JSON 嵌入：构造键名后手动拼接，避免二次 JSON 编码
    return `${profile.callOpen}{"name":"${call.name}","arguments":${args}}\n${profile.callClose}`;
  }
  if (profile.shape === 'deepseek-token') {
    return `${profile.callOpen}${call.name}${profile.argSeparator}${args}${profile.callClose}`;
  }
  if (profile.shape === 'kimi-token') {
    return `${profile.callOpen}functions.${call.name}:0${profile.argSeparator}${args}${profile.callClose}`;
  }
  if (profile.shape === 'glm-key-value') {
    return `${profile.callOpen}${call.name}\n${encodeGlmPairs(args, profile)}${profile.callClose}`;
  }
  if (profile.shape === 'harmony-channel') {
    return `${profile.callOpen}${call.name}<|message|>${args}${profile.callClose}`;
  }
  if (profile.shape === 'gemini-code') {
    // info Pythonic 调用：参数由 JSON 还原为 Python 关键字形态
    return `${profile.callOpen}\n${renderPythonCall(call.name, rawArgs)}\n${profile.callClose}`;
  }
  if (profile.id === 'minimax') {
    // info minimax 用 <parameter> 子元素承载参数（与教学文本一致，解码双向兼容）
    return `${profile.callOpen}${call.name}">${encodeMinimaxParams(rawArgs)}${profile.callClose}`;
  }
  return `${profile.callOpen}${call.name}">\n${args}\n${profile.callClose}`;
}

/** 转义参数正文中的结束标签（解码侧 unescapeXml 会还原） */
function escapeParameterText(text: string): string {
  return text.split('</parameter>').join('&lt;/parameter&gt;');
}

/** 将单 JSON 参数对象编码为 minimax <parameter> 子元素 */
function encodeMinimaxParams(rawArgs: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    return `<parameter name="value">${escapeParameterText(rawArgs)}</parameter>`;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return `<parameter name="value">${escapeParameterText(rawArgs)}</parameter>`;
  }
  return Object.entries(parsed as Record<string, unknown>)
    .map(([key, value]) => {
      const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
      return `<parameter name="${key.replace(/"/g, '&quot;')}">${escapeParameterText(text)}</parameter>`;
    })
    .join('');
}

/** 将单 JSON 参数对象编码为 glm 键值对（值为 JSON 形态，与解码规则对称） */
function encodeGlmPairs(rawArgs: string, profile: DialectProfile): string {
  let parsed: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(rawArgs);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return rawArgs;
    }
    parsed = value as Record<string, unknown>;
  } catch {
    return rawArgs;
  }
  const argKeyOpen = profile.argKeyOpen ?? '<arg_key>';
  const argKeyClose = profile.argKeyClose ?? '</arg_key>';
  const argValueOpen = profile.argValueOpen ?? '<arg_value>';
  const argValueClose = profile.argValueClose ?? '</arg_value>';
  return Object.entries(parsed)
    .map(
      ([key, value]) =>
        `${argKeyOpen}${key}${argKeyClose}${argValueOpen}${JSON.stringify(value ?? null)}${argValueClose}`,
    )
    .join('');
}

/** 渲染 Python 字符串字面量（反引号以十六进制转义，避免提前闭合围栏） */
function renderPythonString(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(/`/g, '\\x60');
  return `"${escaped}"`;
}

/** 渲染 Python 字面量（字符串/布尔/None/数字/列表/字典） */
function renderPythonValue(value: unknown): string {
  if (value === null || value === undefined) {
    return 'None';
  }
  if (typeof value === 'string') {
    return renderPythonString(value);
  }
  if (typeof value === 'boolean') {
    return value ? 'True' : 'False';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'None';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => renderPythonValue(item)).join(', ')}]`;
  }
  if (typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${renderPythonString(key)}: ${renderPythonValue(item)}`)
      .join(', ')}}`;
  }
  return renderPythonString(String(value));
}

/** 渲染 `default_api.NAME(k=v, ...)` 调用表达式 */
function renderPythonCall(name: string, rawArgs: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    parsed = undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return `default_api.${name}()`;
  }
  const kwargs = Object.entries(parsed as Record<string, unknown>)
    .map(([key, value]) => `${key}=${renderPythonValue(value)}`)
    .join(', ');
  return `default_api.${name}(${kwargs})`;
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
  const example = buildDialectExample(profile);
  const guide = DIALECT_GUIDES[dialectId] ?? [];
  return [
    buildDialectIntro(dialectId),
    catalog,
    ...guide,
    '调用示例：',
    ...example,
  ].join('\n');
}

/** 按方言形态给出参数承载方式的引导句（避免对 Python/参数标签方言误述为单行 JSON） */
function buildDialectIntro(dialectId: DialectId): string {
  const base = '若需调用工具，请使用下面的文本协议；不要使用提供方原生工具消息。';
  if (dialectId === 'gemini') {
    return `${base}所有调用写在 tool_code 围栏内，参数为 Python 字面量。`;
  }
  if (dialectId === 'minimax') {
    return `${base}每个调用用 <minimax:tool_call> 包裹，参数写成 <parameter> 子元素。`;
  }
  if (dialectId === 'harmony') {
    return `${base}每次调用是一条发给函数的 JSON 消息。`;
  }
  return `${base}每次调用一个块，参数为单行 JSON。`;
}

/** 按方言形状构造调用示例（模型据此学习输出形状） */
function buildDialectExample(profile: DialectProfile): string[] {
  if (profile.id === 'minimax') {
    const wrapper = profile.wrappers?.[0];
    const lines = [
      `${profile.callOpen}工具名">`,
      '<parameter name="参数">值</parameter>',
      profile.callClose,
    ];
    return wrapper ? [wrapper[0], ...lines, wrapper[1]] : lines;
  }
  switch (profile.shape) {
    case 'harmony-channel':
      return [`${profile.callOpen}工具名<|message|>{"参数":"值"}`, profile.callClose];
    case 'gemini-code':
      return [profile.callOpen, 'default_api.工具名(参数="值")', profile.callClose];
    case 'json-tag':
      return [`${profile.callOpen}`, '{"name":"工具名","arguments":{"参数":"值"}}', profile.callClose];
    case 'deepseek-token':
      return [`${profile.callOpen}工具名${profile.argSeparator}{"参数":"值"}`, profile.callClose];
    case 'kimi-token':
      return [`${profile.callOpen}functions.工具名:0${profile.argSeparator}{"参数":"值"}`, profile.callClose];
    case 'glm-key-value':
      return [
        `${profile.callOpen}工具名`,
        `${profile.argKeyOpen}参数${profile.argKeyClose}${profile.argValueOpen}值${profile.argValueClose}`,
        profile.callClose,
      ];
    default:
      return [
        `${profile.callOpen}工具名">`,
        profile.shape === 'anthropic-xml'
          ? '<parameter name="参数">值</parameter>'
          : '{"参数":"值"}',
        profile.callClose,
      ];
  }
}
