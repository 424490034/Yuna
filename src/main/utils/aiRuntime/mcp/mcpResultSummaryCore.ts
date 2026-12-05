// info MCP 工具结果文本摘要核心
// info 将 content 各部分转为模型可读文本，并渲染 structuredContent；
// info structuredContent 与文本块重复时只保留一次，避免同一载荷进入上下文两次

import type { McpCallToolResponse } from './types';

// info 摘要最大长度上限 — 超大结果（大文件内容/长日志）截断，避免撑爆模型上下文
export const MAX_MCP_RESULT_SUMMARY_LENGTH = 32 * 1024;

// info 判断值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 深比较（JSON 域内的数组/对象/标量）
function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]));
}

// info 文本块是否已携带目标值：逐字字符串相等，或 JSON 解析后深相等
function textCarries(trimmed: string, parsed: unknown, value: unknown): boolean {
  if (typeof value === 'string' && trimmed === value) return true;
  return parsed !== undefined && deepEqual(parsed, value);
}

// info 收集 content 中的非空文本块（附带 JSON 解析结果）
function collectTextBlocks(
  content: McpCallToolResponse['content'],
): Array<{ trimmed: string; parsed: unknown }> {
  const blocks: Array<{ trimmed: string; parsed: unknown }> = [];
  for (const item of content) {
    if (item.type !== 'text') continue;
    const trimmed = item.text.trim();
    if (trimmed.length === 0) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = undefined;
    }
    blocks.push({ trimmed, parsed });
  }
  return blocks;
}

/**
 * 文本块是否已完整携带 structuredContent。
 * 除逐字回显外，兼容 SDK 对非对象返回值自动包装的 `{ result: value }`；
 * 仅部分命中不算重复，仍渲染完整结构化载荷。
 */
function structuredContentAlreadyInText(
  structured: Record<string, unknown>,
  content: McpCallToolResponse['content'],
): boolean {
  const blocks = collectTextBlocks(content);
  const wrapped =
    Object.hasOwn(structured, 'result') && Object.keys(structured).length === 1
      ? structured.result
      : undefined;
  const wrappedItems = Array.isArray(wrapped) ? wrapped : undefined;

  for (const block of blocks) {
    if (textCarries(block.trimmed, block.parsed, structured)) return true;
    if (wrapped !== undefined && textCarries(block.trimmed, block.parsed, wrapped)) {
      return true;
    }
  }

  // info SDK 包装的列表返回：文本块逐项与列表元素一一对应时视为已携带
  return (
    wrappedItems !== undefined &&
    blocks.length > 0 &&
    blocks.length === wrappedItems.length &&
    wrappedItems.every((value, index) => {
      const block = blocks[index];
      return block !== undefined && textCarries(block.trimmed, block.parsed, value);
    })
  );
}

// info 将结构化载荷渲染为围栏 JSON 块（序列化失败时返回空串）
function formatStructuredContent(structured: unknown): string {
  try {
    const json = JSON.stringify(structured, null, 2);
    if (json === undefined) return '';
    return '```json\n' + json + '\n```';
  } catch {
    return '';
  }
}

// info 按 base64 文本长度估算解码后字节数（摘要展示用）
function approxBase64Bytes(data: string): number {
  const normalized = data.replace(/\s+/g, '');
  if (normalized.length === 0) return 0;
  const padding = normalized.endsWith('==') ? 2 : normalized.endsWith('=') ? 1 : 0;
  return Math.floor((normalized.length * 3) / 4) - padding;
}

// info 渲染资源链接：标题优先，附带 mime 与描述
function formatResourceLink(item: {
  uri: string;
  name?: string;
  title?: string;
  description?: string;
  mimeType?: string;
}): string {
  const label = item.title ?? item.name ?? item.uri;
  const details = [item.mimeType, item.description].filter((value): value is string => Boolean(value));
  const suffix = details.length > 0 ? ` (${details.join(', ')})` : '';
  return `[Resource link: ${label}${suffix}, uri=${item.uri}]`;
}

// info 将 MCP 工具调用响应转为模型可读文本摘要
export function mcpResultToTextSummary(result: McpCallToolResponse): string {
  // info 响应异常时退化为 JSON 字符串，避免模型看到空内容
  if (!result || !result.content || !Array.isArray(result.content)) {
    return JSON.stringify(result).slice(0, MAX_MCP_RESULT_SUMMARY_LENGTH);
  }

  const parts: string[] = [];
  for (const item of result.content) {
    switch (item.type) {
      case 'text':
        parts.push(item.text || '');
        break;
      case 'image':
        parts.push(`[Image: ${item.mimeType || 'image/png'}, delivered to user]`);
        break;
      case 'audio':
        parts.push(
          `[Audio: ${item.mimeType || 'audio/*'}, ${approxBase64Bytes(item.data)} bytes, delivered to user]`,
        );
        break;
      case 'resource_link':
        parts.push(formatResourceLink(item));
        break;
      case 'resource':
        // info blob 资源（二进制）标注为已交付，text 资源直接取文本
        if (item.resource?.blob) {
          parts.push(
            `[Resource: ${item.resource.mimeType || 'application/octet-stream'}, uri=${item.resource.uri || 'unknown'}, delivered to user]`,
          );
        } else {
          parts.push(item.resource?.text || JSON.stringify(item));
        }
        break;
      default:
        // info 未知类型（如 audio）退化为 JSON 字符串，避免信息丢失
        parts.push(JSON.stringify(item));
        break;
    }
  }

  // info structuredContent 去重：文本块已完整携带时不再重复渲染
  const structured = result.structuredContent;
  if (structured !== undefined) {
    const alreadyInText = isRecord(structured)
      ? structuredContentAlreadyInText(structured, result.content)
      : false;
    if (!alreadyInText) {
      const rendered = formatStructuredContent(structured);
      if (rendered.length > 0) parts.push(rendered);
    }
  }

  const summary = parts.join('\n');
  // info 超出上限时截断并标注，保留模型决策所需的前缀信息
  if (summary.length > MAX_MCP_RESULT_SUMMARY_LENGTH) {
    return `${summary.slice(0, MAX_MCP_RESULT_SUMMARY_LENGTH)}\n...[MCP 工具结果过长已截断，原始长度 ${summary.length} 字符]`;
  }
  return summary;
}
